import type { CustomizerComponentProperties, StyleID } from 'common/hud-customizer';
import {
	GamemodeInfo,
	GamemodeInfoList,
	GamemodeInfoProperties,
	getGamemodeForFile,
	isDefaultLayoutName
} from 'common/gamemode';
import {
	BASE_FILE_PREFIX,
	baseNames,
	baseOrphanedByDelete,
	cloneData,
	DEFAULT_PRESET,
	equalData,
	EXPORT_FILE_PREFIX,
	LayerObject,
	parseBaseFile,
	parseBaseRenames,
	planProfileRename,
	PRESET_NAME_PATTERN,
	PresetFile,
	profileFiles,
	profileNames,
	serializeBaseFile,
	splitPresetFile
} from 'common/hud-layers';
import {
	componentLayerDelta,
	dynamicStylesOf,
	normalizeKeyedDelta,
	resolveLayers,
	SPEEDOMETER_LIST
} from 'common/hud-keyed-lists';
import {
	addUsedShippedProfiles,
	applyComponentToBase,
	explicitComponents,
	LayerParts,
	onlyBaseStyles,
	pickParts,
	prepareSiblingForNewBase,
	pruneRenames,
	reducePresetToDelta,
	repointProfileRefs,
	resolvePreset,
	SPEEDOMETER_PROFILES,
	withBaseStyles,
	withoutBaseStyles
} from 'common/hud-presets';
import { addProfilesToBase, mergeColorProfiles, SpeedometerColorType } from 'common/speedometer';
import type { CopyToOtherPresetsData } from 'modals/popups/hud-customizer-copy-to-other-presets';
import type { HudCustomizerLayoutNamePopupData } from 'modals/popups/hud-customizer-layout-name';
import type { HudCustomizerPartsPopupData } from 'modals/popups/hud-customizer-parts';
import type { ActiveGamemodeInfo, ComponentLayout, HudLayout } from 'hud/customizer';

/** The dropdown entry that creates a new preset. The name popup only accepts PRESET_NAME_PATTERN, which has no '~' */
const NEW_PRESET_OPTION = 'PresetNew~';

/** A loaded base_<name> file */
interface LoadedBase {
	layout: LayerObject;
	renames: Record<string, string>;
}

export interface PresetComponent {
	readonly id: string;
	readonly properties: Readonly<CustomizerComponentProperties>;
	getLayout(): ComponentLayout;
}

export interface HudCustomizerPresetHost {
	readonly customizer: HudCustomizer;
	readonly settings: Panel;
	readonly presetSettingList: Panel;
	customizerReady(): boolean;
	gamemodeInfo(): ActiveGamemodeInfo;
	getComponents(): Record<string, PresetComponent>;
	reloadLayout(): void;
	defaultPresetStateOn(): void;
	defaultPresetStateOff(): void;
}

/**
 * Manages HUD customizer preset files, base profiles, layer resolution, and the preset controls UI.
 */
export class HudCustomizerPresets {
	/** Every cfg/hud layout file name: presets, bases and exports */
	presetList: Set<string>;

	/** What the components show: the resolved layout of the current preset */
	presetLayout: HudLayout;
	/** Shipped layout of the current gamemode, custom defaults included (L0 + L1), see getShippedLayout */
	defaultLayout: HudLayout;
	/** What the current preset is saved relative to, and what Reset goes back to: L0 + L1 + its base (L2) */
	parentLayout: HudLayout;

	/**
	 * Fields of base_<current preset> (L2), null when that file doesn't exist. The preset follows the base whenever
	 * it exists. Always null for the default preset, which follows the shipped hud_default.
	 */
	baseLayout: LayerObject | null = null;
	/** Color profile renames recorded in the base, see hud-layers' parseBaseRenames */
	baseRenames: Record<string, string> = {};
	/** Color profiles renamed in the editor since the last save, written into the base on save */
	pendingRenames: Record<string, string> = {};
	/** The current preset file as stored (L3). Null for the default preset */
	presetFile: PresetFile | null = null;

	currentPreset: string;

	/** Each component's own settings in the current preset, as they are now; see getExplicitEntry */
	explicitEntries = new Map<string, LayerObject | undefined>();

	private readonly host: HudCustomizerPresetHost;

	constructor(host: HudCustomizerPresetHost) {
		this.host = host;
	}

	/** Reloads the cached list of layout filenames from cfg/hud/. */
	refreshPresetList(): void {
		this.presetList = new Set(this.host.customizer.listLayouts());
	}

	/** Every cfg/hud layout file name: presets, bases and exports. */
	getLayoutNames(): string[] {
		this.presetList ??= new Set(this.host.customizer.listLayouts());
		return [...this.presetList];
	}

	/** Names of a gamemode's presets, without the gamemode prefix. Includes default. */
	getPresetNames(gamemodeID: string = this.host.gamemodeInfo().id): string[] {
		const names = this.getLayoutNames()
			.filter((name) => getGamemodeForFile(name) === gamemodeID)
			.map((name) => name.slice(gamemodeID.length + 1))
			// Custom defaults (default_<id>) are merged into default, so they aren't presets
			.filter((name) => name && !isDefaultLayoutName(name));
		return [...new Set([DEFAULT_PRESET, ...names])];
	}

	/** Other gamemodes' presets with the same profile name. */
	getOtherPresets(name: string = this.currentPreset): string[] {
		const current = this.getFullPresetName(name);
		return profileFiles(this.getLayoutNames(), name).presets.filter((preset) => preset !== current);
	}

	/** Whether a layout file is an official or custom default layout, rather than a user preset */
	isDefaultLayoutFile(name: string): boolean {
		if (name === 'hud_default' || name.startsWith('hud_default_')) return true;
		const gamemodeID = getGamemodeForFile(name);
		return gamemodeID !== undefined && isDefaultLayoutName(name.slice(gamemodeID.length + 1));
	}

	/**
	 * Recreates the preset setting list
	 */
	updatePresetSettings(): void {
		const panel = this.host.presetSettingList;
		panel.RemoveAndDeleteChildren();

		const gamemodeID = this.host.gamemodeInfo().id;

		this.getLayoutNames(); // Fills presetList

		const settingsHeader = $.Localize('#Customizer_PresetSettings_Header').replace(
			'{gamemodeName}',
			this.host.gamemodeInfo().name
		);

		this.host.settings.SetDialogVariable('preset_name', settingsHeader);

		const createDropdown = (parent: GenericPanel) => {
			const panel = $.CreatePanel('Panel', parent, '');
			panel.LoadLayoutSnippet('dynamic-dropdown');
			panel.SetDialogVariable('name', $.Localize('#Customizer_PresetSettings_Label'));
			const dropdown = panel.FindChildTraverse<DropDown>('DropDown')!;

			// This gamemode's presets, plus every profile name another gamemode or a base uses. Picking one of those
			// creates the preset here, following base_<name> when it exists. Default is always at the top
			const ownPresets = this.getPresetNames(gamemodeID);
			// Without names this gamemode can't use, see validatePresetName
			const otherProfiles = profileNames(this.getLayoutNames()).filter(
				(name) => getGamemodeForFile(this.getFullPresetName(name)) === gamemodeID
			);
			const names = [...new Set([...ownPresets, ...otherProfiles])];
			names.sort((a, b) => {
				if (a === DEFAULT_PRESET) return -1;
				if (b === DEFAULT_PRESET) return 1;
				return a.localeCompare(b);
			});

			for (const preset of names) {
				const optionPanel = $.CreatePanel('Label', dropdown, preset);
				optionPanel.text = preset;
				dropdown.AddOption(optionPanel);
			}

			const newOption = $.CreatePanel('Label', dropdown, NEW_PRESET_OPTION);
			newOption.text = $.Localize('#Customizer_Preset_NewEntry');
			dropdown.AddOption(newOption);

			dropdown.SetSelected(this.currentPreset ?? DEFAULT_PRESET);

			dropdown.SetPanelEvent('oninputsubmit', () => {
				const value = dropdown.GetSelected()?.id;
				if (!value || value === this.currentPreset) return;

				if (value === NEW_PRESET_OPTION) {
					// Fires this event again, with the current preset
					dropdown.SetSelected(this.currentPreset);
					this.showNewPresetPopup();
					return;
				}

				// Next frame: creating a preset rebuilds this list, which must not delete the dropdown while its own
				// event runs
				$.Schedule(0, () => {
					// Attempt to save when changing presets; stay on the current preset if saving fails
					if (this.host.customizerReady() && !this.save()) {
						if (dropdown.IsValid()) dropdown.SetSelected(this.currentPreset);
						return;
					}

					if (ownPresets.includes(value)) {
						this.changePreset(value);
						this.updatePresetSettings();
					} else {
						this.createPreset(value);
					}
				});
			});
		};

		const createButtons = (parent: GenericPanel) => {
			const panel = $.CreatePanel('Panel', parent, '');
			panel.LoadLayoutSnippet('preset-buttons');

			const isDefaultPreset = this.currentPreset === DEFAULT_PRESET;

			const saveAsNew = panel.FindChild('PresetCreateNew');
			(saveAsNew.GetFirstChild() as Label).text = $.Localize('#Customizer_Preset_SaveAsNew');
			saveAsNew.SetPanelEvent('onactivate', () =>
				this.showNamePopup(
					$.Localize('#Customizer_Preset_SaveAsNew_Header'),
					$.Localize('#Customizer_Preset_CreateNew_InputLabel'),
					$.Localize('#Customizer_Preset_SaveAsNew'),
					this.getJoinBaseNote(),
					(name) => this.saveAsNewPreset(name)
				)
			);
			setTooltip(saveAsNew, $.Localize('#Customizer_Preset_SaveAsNew_Tooltip'));

			const renamePreset = panel.FindChild('PresetRename');
			const renamePresetLabel = renamePreset.GetFirstChild() as Label;
			renamePresetLabel.text = $.Localize('#Customizer_Preset_Rename');

			renamePreset.enabled = !isDefaultPreset;

			renamePreset.SetPanelEvent('onactivate', () => {
				const files = profileFiles(this.getLayoutNames(), this.currentPreset);
				const renamed = [...(files.base ? [files.base] : []), ...files.presets];
				if (!renamed.includes(this.getFullPresetName())) renamed.push(this.getFullPresetName());
				this.showNamePopup(
					$.Localize('#Customizer_Preset_Rename_Header'),
					$.Localize('#Customizer_Preset_Rename_InputLabel').replace('{currentPreset}', this.currentPreset),
					$.Localize('#Customizer_Preset_Rename'),
					$.Localize('#Customizer_Base_RenameNote').replace('{files}', renamed.join(', ')),
					(name) => this.renameProfile(name)
				);
			});

			const deletePreset = panel.FindChild('PresetDelete');
			const deletePresetLabel = deletePreset.GetFirstChild() as Label;
			deletePresetLabel.text = $.Localize('#Common_Delete');

			deletePreset.enabled = !isDefaultPreset;

			deletePreset.SetPanelEvent('onactivate', () => {
				const preset = this.currentPreset;
				const orphanedBase = baseOrphanedByDelete(this.getLayoutNames(), this.getFullPresetName(preset));

				if (orphanedBase) {
					UiToolkitAPI.ShowGenericPopupThreeOptions(
						$.Localize('#Customizer_Preset_Delete_Header'),
						$.Localize('#Customizer_Base_DeleteWithPreset')
							.replace('{currentPreset}', preset)
							.replace('{base}', orphanedBase),
						'',
						$.Localize('#Customizer_Base_DeleteWithPreset_Keep'),
						() => this.deletePreset(preset, false),
						$.Localize('#Customizer_Base_DeleteWithPreset_Both'),
						() => this.deletePreset(preset, true),
						$.Localize('#Common_Cancel'),
						() => UiToolkitAPI.CloseAllVisiblePopups()
					);
					return;
				}

				UiToolkitAPI.ShowGenericPopupYesNo(
					$.Localize('#Customizer_Preset_Delete_Header'),
					$.Localize('#Customizer_Preset_Delete_PopupLabel').replace('{currentPreset}', preset),
					'',
					() => this.deletePreset(preset, false),
					() => UiToolkitAPI.CloseAllVisiblePopups()
				);
			});

			const copyPresetData = () => {
				return {
					title: $.Localize('#Customizer_Preset_Copy_Header'),
					gamemodes: GamemodeInfoList,
					presetList: this.getLayoutNames(),
					onConfirm: (_, presetList: { gamemodeID: string; presetName: string }[]) =>
						this.copyPreset(presetList)
				} as CopyToOtherPresetsData;
			};

			const copyPreset = panel.FindChild('PresetCopy');
			const copyPresetLabel = copyPreset.GetFirstChild() as Label;
			copyPresetLabel.text = $.Localize('#Customizer_Preset_Copy');

			copyPreset.enabled = !isDefaultPreset;
			copyPreset.SetPanelEvent('onactivate', () =>
				UiToolkitAPI.ShowCustomLayoutPopupParameters(
					'CopyToOtherPresets',
					'file://{resources}/layout/modals/popups/hud-customizer-copy-to-other-presets.xml',
					`data=${UiToolkitAPI.RegisterJSCallback(() => copyPresetData())}`
				)
			);
			setTooltip(copyPreset, $.Localize('#Customizer_Preset_Copy_Tooltip'));
		};

		const wrapper = $.CreatePanel('Panel', panel, 'ParentWrapper', {
			class: 'hud-customizer-settings__row-wrapper'
		});

		createDropdown(wrapper);
		createButtons(wrapper);
		this.createBaseControls(wrapper);
	}

	/**
	 * Under the preset buttons: which base the profile has and how many gamemodes use it, then Use preset as base
	 * and Export / Import
	 */
	createBaseControls(parent: GenericPanel): void {
		const isDefaultPreset = this.currentPreset === DEFAULT_PRESET;
		const container = $.CreatePanel('Panel', parent, '');
		container.LoadLayoutSnippet('preset-base-buttons');

		const info = container.FindChildTraverse<Label>('PresetProfileInfo')!;
		info.visible = !isDefaultPreset;
		if (!isDefaultPreset) {
			info.text = $.Localize(this.baseLayout ? '#Customizer_Base_Follows' : '#Customizer_Base_None')
				.replaceAll('{profile}', this.currentPreset)
				.replace('{count}', String(this.getFollowerCount()));
		}

		const setupButton = (id: string, tooltipToken: string, onActivate: () => void) => {
			const button = container.FindChildTraverse(id)!;
			button.SetPanelEvent('onactivate', onActivate);
			setTooltip(button, $.Localize(tooltipToken));
			return button;
		};

		const usePreset = setupButton('PresetUseAsBase', '#Customizer_Base_UsePreset_Tooltip', () =>
			this.confirmUsePresetAsBase()
		);
		usePreset.enabled = !isDefaultPreset;
		const exportPreset = setupButton('PresetExport', '#Customizer_Preset_Export_Tooltip', () =>
			this.exportPreset()
		);
		exportPreset.enabled = !isDefaultPreset;
		setupButton('PresetImport', '#Customizer_Preset_Import_Tooltip', () => this.showImportMenu());
	}

	/** The name popup's note about names that already have a base, which a new preset of that name follows */
	getJoinBaseNote(): string {
		const bases = baseNames(this.getLayoutNames());
		return bases.length > 0
			? $.Localize('#Customizer_Preset_JoinBaseNote').replace('{bases}', bases.join(', '))
			: '';
	}

	showNamePopup(
		title: string,
		inputLabel: string,
		okLabel: string,
		note: string,
		callback: (name: string) => void,
		prefilledText = ''
	): void {
		const popupData: HudCustomizerLayoutNamePopupData = {
			title,
			inputLabel,
			okBtnLabel: okLabel,
			note,
			prefilledText,
			callback
		};
		UiToolkitAPI.ShowCustomLayoutPopupParameters(
			'PresetName',
			'file://{resources}/layout/modals/popups/hud-customizer-layout-name.xml',
			`data=${UiToolkitAPI.RegisterJSCallback(() => popupData)}`
		);
	}

	showNewPresetPopup(): void {
		this.showNamePopup(
			$.Localize('#Customizer_Preset_CreateNew_Header'),
			$.Localize('#Customizer_Preset_CreateNew_InputLabel'),
			$.Localize('#Customizer_Preset_CreateNew'),
			this.getJoinBaseNote(),
			(name: string) => {
				if (!this.save()) return;
				this.createNewPreset(name);
			}
		);
	}

	/**
	 * Whether a preset name can be used in the current gamemode. Shows a toast if not.
	 * Rejects names reserved for default layouts, and names whose filename would belong to another gamemode
	 * (e.g. "hl_x" in bhop would be saved as bhop_hl_x.kv3, a bhop_hl preset).
	 */
	validatePresetName(name: string): boolean {
		if (isDefaultLayoutName(name)) {
			displayToast(
				$.Localize('#Customizer_Toast_ReservedName_Header'),
				$.Localize('#Customizer_Toast_ReservedName_Default')
			);
			return false;
		}

		const gamemodeID = this.host.gamemodeInfo().id;
		if (getGamemodeForFile(`${gamemodeID}_${name}`) !== gamemodeID) {
			displayToast(
				$.Localize('#Customizer_Toast_ReservedName_Header'),
				$.Localize('#Customizer_Toast_ReservedName_Gamemode').replace('{presetName}', name)
			);
			return false;
		}

		return true;
	}

	/** Whether `name` can be a new preset of this gamemode. Shows a toast when it can't. */
	checkNewPresetName(name: string): boolean {
		if (!this.validatePresetName(name)) return false;
		// The name popup only accepts valid names
		if (!PRESET_NAME_PATTERN.test(name)) return false;

		if (this.getPresetNames().includes(name)) {
			displayToast(
				$.Localize('#Customizer_Toast_CreateFailed_Header'),
				$.Localize('#Customizer_Toast_PresetExists').replace('{presetName}', name)
			);
			return false;
		}
		return true;
	}

	/**
	 * New (the last dropdown entry): a clean preset of this gamemode, with nothing of its own, so it shows the shipped
	 * default, or base_<name> when that exists.
	 */
	createNewPreset(newPreset: string): boolean {
		if (!this.checkNewPresetName(newPreset)) return false;
		return this.createPreset(newPreset);
	}

	/** Creates and selects an empty preset of this gamemode. It follows base_<name> if that exists. */
	createPreset(name: string): boolean {
		if (!this.addUsedShippedProfilesToNamedBase(name)) return false;
		if (!this.writePresetFile(name, { components: {} })) return false;
		this.changePreset(name);
		this.updatePresetSettings();
		if (this.baseLayout) {
			displayInfoToast(
				$.Localize('#Customizer_Preset_CreateNew_Header'),
				$.Localize('#Customizer_Base_Joined')
					.replace('{preset}', name)
					.replace('{base}', this.getBaseFileName())
			);
		}
		return true;
	}

	/**
	 * Save as new: a new preset of this gamemode that looks like the current one. Without base_<new>, the current base
	 * (if any) is copied to it and the new preset gets the current one's own settings. With base_<new>, the new preset
	 * follows it and stores whatever differs from it. The color profiles it uses are added to that base. Asks first if
	 * creating base_<new> will affect other presets.
	 */
	saveAsNewPreset(name: string): void {
		if (!this.checkNewPresetName(name)) return;

		const targetBase = BASE_FILE_PREFIX + name;
		const loaded = this.loadBase(name);
		const others = !loaded && this.baseLayout ? this.getOtherPresets(name) : [];
		if (others.length > 0) {
			UiToolkitAPI.ShowGenericPopupYesNo(
				$.Localize('#Customizer_Preset_SaveAsNew_Header'),
				$.Localize('#Customizer_Preset_SaveAsNew_CreateBaseConfirm')
					.replace('{base}', targetBase)
					.replace('{presets}', others.join(', ')),
				'',
				() => this.writeNewPreset(name),
				() => UiToolkitAPI.CloseAllVisiblePopups()
			);
			return;
		}

		this.writeNewPreset(name);
	}

	writeNewPreset(name: string): void {
		if (!this.save(false)) return;
		const current = this.getCurrentLayoutForDelta();
		const targetBase = BASE_FILE_PREFIX + name;

		const loaded = this.loadBase(name);
		let base: LayerObject | null = loaded?.layout ?? null;
		let renames: Record<string, string> = loaded?.renames ?? {};
		let saveSiblings: (() => void) | undefined;
		if (!base && this.baseLayout) {
			base = cloneData(this.baseLayout);
			renames = { ...this.baseRenames };
			const prepared = this.prepareSiblingsForNewBase(name, base);
			base = prepared.base;
			const data = serializeBaseFile(base, renames);
			if (!this.host.customizer.saveLayout(targetBase, data)) {
				this.showSaveFailedToast(targetBase);
				return;
			}
			this.presetList.add(targetBase);
			saveSiblings = prepared.saveSiblings;
		} else if (base) {
			const updated = this.addProfilesToNamedBase(name, base, renames, current);
			if (!updated) return;
			base = updated;
		}

		const defaults = this.defaultLayout;
		const parent = resolvePreset(defaults, base, {}, renames).parent;
		const components = explicitComponents(parent, current, base !== null);
		if (!this.writePresetFile(name, { components })) return;
		saveSiblings?.();

		this.changePreset(name);
		this.updatePresetSettings();
		this.showSavedToast();
	}

	/**
	 * Adds the color profiles `layout` uses to the profiles of base_<name> (see addProfilesToBase), writes the base
	 * when that changed it, and points `layout`'s speedometers at renamed clashes. Returns the updated base, or null
	 * if saving the base failed.
	 */
	addProfilesToNamedBase(
		name: string,
		base: LayerObject,
		renames: Record<string, string>,
		layout: HudLayout,
		shipped: HudLayout = this.defaultLayout
	): LayerObject | null {
		const styles = layout.Speedometer?.dynamicStyles;
		if (!styles?.rangeColorProfiles) return base;

		const result = addProfilesToBase(
			base,
			shipped.Speedometer?.dynamicStyles?.rangeColorProfiles,
			styles.rangeColorProfiles,
			styles.speedometers
		);
		if (result.changed) {
			const baseFile = BASE_FILE_PREFIX + name;
			const data = serializeBaseFile(result.base, renames);
			if (!this.host.customizer.saveLayout(baseFile, data)) {
				this.showSaveFailedToast(baseFile);
				return null;
			}
		}
		if (styles.speedometers !== undefined) styles.speedometers = result.speedometers;
		styles.rangeColorProfiles = result.profiles;
		return result.base;
	}

	/**
	 * Adds the shipped color profiles this gamemode's speedometers need to base_<name>, for a new preset that follows
	 * it (see addUsedShippedProfiles). Returns false if saving the base failed.
	 */
	addUsedShippedProfilesToNamedBase(name: string): boolean {
		const loaded = this.loadBase(name);
		if (!loaded) return true;

		const { parent } = resolvePreset(this.defaultLayout, loaded.layout, {}, loaded.renames);
		const { base, changed } = addUsedShippedProfiles(
			loaded.layout,
			this.defaultLayout.Speedometer?.dynamicStyles?.rangeColorProfiles,
			parent.Speedometer?.dynamicStyles?.speedometers
		);
		if (!changed) return true;

		const baseFile = BASE_FILE_PREFIX + name;
		if (this.host.customizer.saveLayout(baseFile, serializeBaseFile(base, loaded.renames))) return true;
		this.showSaveFailedToast(baseFile);
		return false;
	}

	/**
	 * When a brand-new base_<name> is created, prepares every existing sibling preset (<other_mode>_<name>): merges
	 * any custom color profiles into `base`, repoints clashes, and strips shipped-default fields from pre-base saves
	 * so siblings inherit from the new base. Call `saveSiblings` after the new base is written to disk.
	 */
	prepareSiblingsForNewBase(name: string, base: LayerObject): { base: LayerObject; saveSiblings: () => void } {
		const shippedProfiles = this.defaultLayout.Speedometer?.dynamicStyles?.rangeColorProfiles;
		let mergedBase = base;
		const updates: Array<{ gamemodeID: string; file: PresetFile }> = [];

		for (const sibling of this.getOtherPresets(name)) {
			const mode = getGamemodeForFile(sibling);
			if (!mode) continue;
			const raw = this.host.customizer.loadLayout(sibling);
			if (!raw) continue;
			const prepared = prepareSiblingForNewBase(
				this.getShippedLayout(mode),
				mergedBase,
				shippedProfiles,
				splitPresetFile(raw)
			);
			mergedBase = prepared.base;
			if (prepared.file) updates.push({ gamemodeID: mode, file: prepared.file });
		}

		return {
			base: mergedBase,
			saveSiblings: () => {
				for (const { gamemodeID, file } of updates) this.writePresetFile(name, file, gamemodeID);
			}
		};
	}

	/** Whether the current preset follows a base profile. */
	hasBase(): boolean {
		return this.baseLayout !== null;
	}

	/** Records a color profile rename to be written into the base on save. */
	recordRename(from: string, to: string): void {
		if (this.baseLayout && from !== to) this.pendingRenames[from] = to;
	}

	/**
	 * Parent layout for Reset, with any unsaved color profile renames applied so Reset never points speedometers at
	 * a renamed-away profile name.
	 */
	getResetParent(componentID: string): ComponentLayout {
		const parent = this.parentLayout[componentID];
		if (!this.baseLayout || Object.keys(this.pendingRenames).length === 0) return parent;
		const current = this.host.getComponents()[componentID]?.getLayout();
		if (!current) return parent;
		const withLiveProfiles = withBaseStyles(componentID, parent, current);
		return repointProfileRefs(componentID, withLiveProfiles, {
			...this.baseRenames,
			...this.pendingRenames
		}) as ComponentLayout;
	}

	showSaveFailedToast(fileName: string): void {
		$.Warning(`Failed to save /cfg/hud/${fileName}.kv3`);
		displayToast(
			$.Localize('#Customizer_Toast_SaveFailed_Header'),
			$.Localize('#Customizer_Toast_SaveFailed').replace('{file}', fileName)
		);
	}

	showSavedToast(): void {
		displayInfoToast(
			$.Localize('#Customizer_Toast_Saved_Header'),
			$.Localize('#Customizer_Toast_Saved').replace('{presetName}', this.currentPreset)
		);
	}

	/**
	 * Changes the preset based on its name. Loads the preset and its base, updates the layers, currentPreset and
	 * persistentStorage
	 * @param name Name of the preset
	 */
	changePreset(name: string): void {
		const gamemodeID = this.host.gamemodeInfo().id;

		this.currentPreset = name;
		this.presetFile = name === DEFAULT_PRESET ? null : (this.loadPresetFile(name) ?? { components: {} });
		this.setBase(name === DEFAULT_PRESET ? null : this.loadBase(name));
		this.updateLayers();

		$.persistentStorage.setItem(`hud-customizer.preset.${gamemodeID}`, name);
		this.host.reloadLayout();

		if (name === DEFAULT_PRESET) {
			this.host.defaultPresetStateOn();
		} else {
			this.host.defaultPresetStateOff();
		}
	}

	/**
	 * Renames the whole profile: base_<old> and the <old> preset of every gamemode become <new>. Nothing is copied and
	 * nothing looks different. Refused when <new> is used by any preset or base. When a file can't be renamed, the ones
	 * renamed before it are renamed back.
	 */
	renameProfile(newName: string): void {
		const oldName = this.currentPreset;
		if (oldName === DEFAULT_PRESET) {
			displayToast(
				$.Localize('#Customizer_Toast_ReservedName_Header'),
				$.Localize('#Customizer_Toast_RenameDefault')
			);
			return;
		}
		if (!this.validatePresetName(newName)) return;

		if (!this.save(false)) return;

		const plan = planProfileRename(this.getLayoutNames(), oldName, newName);
		if (plan.ok === false && plan.reason === 'gamemode') {
			displayToast(
				$.Localize('#Customizer_Toast_ReservedName_Header'),
				$.Localize('#Customizer_Toast_ReservedName_Gamemode').replace('{presetName}', newName)
			);
			return;
		}
		if (plan.ok === false) {
			displayToast(
				$.Localize('#Customizer_Preset_Rename_Header'),
				$.Localize(
					plan.reason === 'exists' ? '#Customizer_Base_NameTaken' : '#Customizer_Base_NameInvalid'
				).replace('{name}', newName)
			);
			return;
		}

		const done: Array<[string, string]> = [];
		for (const [from, to] of plan.renames) {
			if (this.host.customizer.renameLayout(from, to)) {
				done.push([from, to]);
				continue;
			}

			for (const [renamedFrom, renamedTo] of done.toReversed()) {
				if (!this.host.customizer.renameLayout(renamedTo, renamedFrom)) {
					$.Warning(`Failed to rename /cfg/hud/${renamedTo}.kv3 back to ${renamedFrom}.kv3`);
				}
			}
			this.refreshPresetList();
			displayToast(
				$.Localize('#Customizer_Preset_Rename_Header'),
				$.Localize('#Customizer_Base_RenameFailed').replace('{file}', from)
			);
			return;
		}

		for (const [from, to] of done) {
			this.presetList.delete(from);
			this.presetList.add(to);

			// Gamemodes that had the old preset selected keep it selected under the new name
			const gamemodeID = getGamemodeForFile(from);
			if (gamemodeID) {
				const key = `hud-customizer.preset.${gamemodeID}`;
				if ($.persistentStorage.getItem(key) === oldName) $.persistentStorage.setItem(key, newName);
			}
		}

		this.changePreset(newName);
		this.updatePresetSettings();
		displayInfoToast(
			$.Localize('#Customizer_Preset_Rename_Header'),
			$.Localize('#Customizer_Base_Renamed').replace('{old}', oldName).replace('{new}', newName)
		);
	}

	/** Deletes a preset of this gamemode, and its base too when `deleteBase` (the last preset of that name went). */
	deletePreset(name: string, deleteBase: boolean): void {
		if (name === DEFAULT_PRESET) {
			displayToast(
				$.Localize('#Customizer_Toast_DeleteFailed_Header'),
				$.Localize('#Customizer_Toast_DeleteDefault')
			);
			return;
		}

		const fullPresetName = this.getFullPresetName(name);
		if (!this.host.customizer.deleteLayout(fullPresetName)) {
			$.Warning(`Failed to delete /cfg/hud/${fullPresetName}.kv3`);
			displayToast(
				$.Localize('#Customizer_Toast_DeleteFailed_Header'),
				$.Localize('#Customizer_Toast_DeleteFailed').replace('{file}', fullPresetName)
			);
			return;
		}
		this.presetList.delete(fullPresetName);

		if (deleteBase) {
			const baseFile = BASE_FILE_PREFIX + name;
			if (this.host.customizer.deleteLayout(baseFile)) {
				this.presetList.delete(baseFile);
			} else {
				$.Warning(`Failed to delete /cfg/hud/${baseFile}.kv3`);
				displayToast(
					$.Localize('#Customizer_Toast_DeleteFailed_Header'),
					$.Localize('#Customizer_Toast_DeleteFailed').replace('{file}', baseFile)
				);
			}
		}

		this.changePreset(DEFAULT_PRESET);
		this.updatePresetSettings();
	}

	/** The gamemodes a component exists in (every gamemode when it doesn't name any). */
	getComponentGamemodes(component: PresetComponent): GamemodeInfoProperties[] {
		const gamemodes = component.properties.gamemode;
		if (gamemodes === undefined || gamemodes === null) return [...GamemodeInfoList];
		return (Array.isArray(gamemodes) ? gamemodes : [gamemodes]).map((gamemode) => GamemodeInfo.get(gamemode));
	}

	/** Whether a registered component exists in the given gamemode. */
	isComponentAvailableIn(component: PresetComponent, gamemodeID: string): boolean {
		return this.getComponentGamemodes(component).some((info) => info?.id === gamemodeID);
	}

	copyPreset(presetList: { gamemodeID: string; presetName: string }[]): void {
		if (!this.save(false)) return;

		const ids = Object.keys(this.host.getComponents());
		for (const { gamemodeID, presetName } of presetList) {
			this.copyComponentsToPreset(gamemodeID, presetName, ids);
		}
	}

	copyPanelToOtherPresets(componentID: string, presetList: { gamemodeID: string; presetName: string }[]): void {
		if (!this.save(false)) return;

		for (const { gamemodeID, presetName } of presetList) {
			this.copyComponentsToPreset(gamemodeID, presetName, [componentID]);
		}
	}

	/**
	 * Copies components of the current preset into another preset, leaving the target's other entries and its meta
	 * block alone. Only components that exist in the target's gamemode are copied. The target gets the values shown
	 * here as its own settings wherever they differ from its parent (its gamemode's shipped default and its base), so
	 * it looks like this preset.
	 * A target that follows a base uses the base's color profiles, so the ones the copied speedometers use are added
	 * to that base.
	 *
	 * Layers are positions in this gamemode's stacks. Other gamemodes' stacks have different members, so their presets
	 * keep their own.
	 */
	copyComponentsToPreset(gamemodeID: string, presetName: string, ids: string[]): void {
		const raw = this.host.customizer.loadLayout(this.getFullPresetName(presetName, gamemodeID));
		const target: PresetFile = raw ? splitPresetFile(raw) : { components: {} };
		const components: LayerObject = { ...target.components };
		const registered = this.host.getComponents();
		const available = ids.filter((id) => this.isComponentAvailableIn(registered[id], gamemodeID));

		const shipped = this.getShippedLayout(gamemodeID);
		const targetBase = this.loadBase(presetName);
		const copied = cloneData(this.getCurrentLayoutForDelta());
		const keepLayers = gamemodeID !== this.host.gamemodeInfo().id;
		let base = targetBase?.layout ?? null;
		if (base && available.includes(SPEEDOMETER_PROFILES.component)) {
			const updated = this.addProfilesToNamedBase(presetName, base, targetBase.renames, copied, shipped);
			if (!updated) return;
			base = updated;
		}

		const shown: LayerObject = {};
		for (const id of available) {
			if (keepLayers) delete copied[id].layer;
			shown[id] = copied[id];
		}
		const parent = resolvePreset(shipped, base, {}, targetBase?.renames ?? {}).parent;
		const explicit = explicitComponents(parent, shown, base !== null);
		for (const id of available) {
			const layer = (target.components[id] as Partial<ComponentLayout> | undefined)?.layer;
			const entry =
				keepLayers && layer !== undefined ? { ...(explicit[id] as LayerObject), layer } : explicit[id];
			if (entry) components[id] = entry;
			else delete components[id];
		}

		if (!this.writePresetFile(presetName, { ...target, components }, gamemodeID)) return;

		$.persistentStorage.setItem(`hud-customizer.preset.${gamemodeID}`, presetName);
		this.updatePresetSettings();
	}

	/**
	 * Serializes all components and saves the current preset: per component, only the fields that differ from its
	 * parent (its base, or the shipped default without one). Entries of components that aren't registered in this
	 * gamemode are kept as they are. In a preset that follows a base, color profile edits are written to the base.
	 * Returns false if writing the base or preset file failed.
	 */
	save(showToast = true): boolean {
		if (this.currentPreset === DEFAULT_PRESET || !this.presetFile) return true;

		const current = this.getCurrentLayoutForDelta();
		const savedBase = this.saveBaseStyles(current);
		if (savedBase === 'failed') {
			// The preset alone can't keep the profile edits (it follows the base's), so save nothing
			displayToast(
				$.Localize('#Customizer_Base_SaveFailed_Header'),
				$.Localize('#Customizer_Base_SaveFailed').replace('{base}', this.getBaseFileName())
			);
			return false;
		}

		const previous = this.presetFile;
		const components: LayerObject = { ...previous.components };
		const explicit = explicitComponents(this.parentLayout, current, this.baseLayout !== null);
		for (const id of Object.keys(current)) {
			if (explicit[id]) components[id] = explicit[id];
			else delete components[id];
		}

		const isNew = !this.presetList.has(this.getFullPresetName());
		const changed = isNew || !equalData(components, previous.components);
		if (!changed && savedBase === 'unchanged') return true;

		if (changed && !this.writePresetFile(this.currentPreset, { ...previous, components })) return false;

		this.presetFile = { ...previous, components };
		this.presetLayout = current;
		if (showToast) this.showSavedToast();
		return true;
	}

	/** File name of the current preset's base, base_<name> */
	getBaseFileName(preset: string = this.currentPreset): string {
		return BASE_FILE_PREFIX + preset;
	}

	/** Sets parentLayout; the explicit entries computed against the old one are dropped. */
	setParentLayout(parent: HudLayout): void {
		this.parentLayout = parent;
		this.explicitEntries.clear();
	}

	/**
	 * In a preset that follows a base, writes edited base styles (color profiles) and profile renames into the base,
	 * and updates parentLayout so the preset stores no difference for them.
	 */
	saveBaseStyles(current: HudLayout): 'unchanged' | 'saved' | 'failed' {
		if (!this.baseLayout) return 'unchanged';

		const { component: id, style } = SPEEDOMETER_PROFILES;
		const base: LayerObject = { ...this.baseLayout };
		const edited = current[id]?.dynamicStyles?.[style];
		let changed = false;
		if (edited !== undefined && !equalData(edited, this.parentLayout[id]?.dynamicStyles?.[style])) {
			const entry = { ...((base[id] as LayerObject | undefined) ?? {}) };
			entry.dynamicStyles = {
				...((entry.dynamicStyles as LayerObject | undefined) ?? {}),
				[style]: cloneData(edited)
			};
			base[id] = entry;
			changed = true;
		}

		// Renames that can't repoint anything anymore are dropped
		const renames = pruneRenames({ ...this.baseRenames, ...this.pendingRenames }, current[id]);
		changed ||= !equalData(renames, this.baseRenames);

		// Kept when the write fails, the next save tries again
		if (changed && !this.writeBaseFile(base, renames, false)) return 'failed';
		this.pendingRenames = {};
		if (!changed) return 'unchanged';

		this.setParentLayout(resolvePreset(this.defaultLayout, this.baseLayout, {}, this.baseRenames).parent);
		return 'saved';
	}

	/** Writes base_<current preset> and keeps baseLayout up to date. */
	writeBaseFile(layout: LayerObject, renames: Record<string, string> = this.baseRenames, showError = true): boolean {
		const data = serializeBaseFile(layout, renames);
		const fileName = this.getBaseFileName();
		const isSaved = this.host.customizer.saveLayout(fileName, data);
		if (isSaved) {
			this.baseLayout = layout;
			this.baseRenames = renames;
			this.presetList.add(fileName);
		} else if (showError) {
			this.showSaveFailedToast(fileName);
		} else {
			$.Warning(`Failed to save /cfg/hud/${fileName}.kv3`);
		}
		return isSaved;
	}

	setBase(base: LoadedBase | null): void {
		this.baseLayout = base?.layout ?? null;
		this.baseRenames = base?.renames ?? {};
		this.pendingRenames = {};
	}

	/** Number of presets, in every gamemode, of the current profile name (they all follow its base). */
	getFollowerCount(): number {
		const files = profileFiles(this.getLayoutNames(), this.currentPreset);
		return new Set([...files.presets, this.getFullPresetName()]).size;
	}

	/**
	 * Apply to base for one component: opens the Position / Styles popup, naming the other presets of this name and
	 * the ones among them that have settings of their own for the component.
	 */
	confirmApplyToBase(component: PresetComponent): void {
		const name = component.properties.name;
		const others = this.getOtherPresets();
		const keeping = others.filter((preset) => {
			const raw = this.host.customizer.loadLayout(preset);
			if (!raw) return false;
			let file = splitPresetFile(raw);
			if (!this.baseLayout) {
				const mode = getGamemodeForFile(preset);
				if (mode) file = reducePresetToDelta(this.getShippedLayout(mode), file, true) ?? file;
			}
			return file.components[component.id] !== undefined;
		});
		const none = $.Localize('#Customizer_Base_NoPresets');
		const message = $.Localize('#Customizer_Base_Apply_Message')
			.replaceAll('{panelName}', name)
			.replace('{base}', this.getBaseFileName())
			.replace('{followers}', others.join(', ') || none)
			.replace('{keeping}', keeping.join(', ') || none);

		this.showPartsPopup(
			$.Localize('#Customizer_Base_Apply'),
			message,
			$.Localize('#Customizer_Base_Apply'),
			(parts) => this.applyToBase([component.id], parts)
		);
	}

	/** The Position / Styles / Both popup used by Reset and Apply to base */
	showPartsPopup(title: string, message: string, okText: string, callback: (parts: LayerParts) => void): void {
		const popupData: HudCustomizerPartsPopupData = { title, message, okText, callback };
		UiToolkitAPI.ShowCustomLayoutPopupParameters(
			'ComponentParts',
			'file://{resources}/layout/modals/popups/hud-customizer-parts.xml',
			`data=${UiToolkitAPI.RegisterJSCallback(() => popupData)}`
		);
	}

	/** Use preset as base: every component's own settings go into the base. Asks first if a base or sibling presets exist. */
	confirmUsePresetAsBase(): void {
		if (this.currentPreset === DEFAULT_PRESET) return;
		const apply = () => this.applyToBase(Object.keys(this.host.getComponents()), { position: true, styles: true });
		const others = this.getOtherPresets();
		if (!this.baseLayout && others.length === 0) {
			apply();
			return;
		}
		const message = this.baseLayout
			? $.Localize('#Customizer_Base_UsePreset_Confirm')
					.replace('{base}', this.getBaseFileName())
					.replace('{count}', String(this.getFollowerCount()))
			: $.Localize('#Customizer_Base_UsePreset_CreateConfirm')
					.replace('{base}', this.getBaseFileName())
					.replace('{presets}', others.join(', '));
		UiToolkitAPI.ShowGenericPopupYesNo($.Localize('#Customizer_Base_UsePreset'), message, '', apply, () =>
			UiToolkitAPI.CloseAllVisiblePopups()
		);
	}

	/**
	 * Moves the preset's own settings of `ids` (the ticked parts) into base_<name>, creating it if needed, merged over
	 * what the base has (see applyComponentToBase). The base is written first, then the preset, which looks exactly
	 * the same afterwards.
	 * A new base starts with the current preset's color profiles, with sibling presets' custom profiles merged in.
	 */
	applyToBase(ids: string[], parts: LayerParts): void {
		if (this.currentPreset === DEFAULT_PRESET || (!parts.position && !parts.styles)) return;

		if (!this.save(false)) return;
		const current = this.getCurrentLayoutForDelta();
		const defaults = this.defaultLayout;
		let base: LayerObject = { ...(this.baseLayout ?? {}) };
		let saveSiblings: (() => void) | undefined;

		if (this.baseLayout === null) {
			// The current preset's own color profiles become the new base's starting profiles as-is, so edited or
			// deleted shipped profiles aren't resurrected or duplicated as "(imported)". Siblings merge in on top.
			const profiles =
				current.Speedometer?.dynamicStyles?.rangeColorProfiles ??
				defaults.Speedometer?.dynamicStyles?.rangeColorProfiles;
			if (profiles !== undefined) {
				base.Speedometer = { dynamicStyles: { rangeColorProfiles: cloneData(profiles) } };
			}
			const prepared = this.prepareSiblingsForNewBase(this.currentPreset, base);
			base = prepared.base;
			saveSiblings = prepared.saveSiblings;
		}

		const parent = this.parentLayout;
		for (const id of ids) {
			if (!current[id]) continue;
			const entry = applyComponentToBase(id, base[id], parent[id], current[id], defaults[id], parts);
			if (entry) base[id] = entry;
			else delete base[id];
		}

		if (!this.writeBaseFile(base)) return;
		saveSiblings?.();

		const newParent = resolvePreset(defaults, base, {}, this.baseRenames).parent;
		this.setParentLayout(newParent);
		const explicit = explicitComponents(newParent, current, true);
		const components: LayerObject = { ...this.presetFile!.components };
		for (const id of Object.keys(current)) {
			if (explicit[id]) components[id] = explicit[id];
			else delete components[id];
		}
		if (!this.writePresetFile(this.currentPreset, { ...this.presetFile!, components })) return;

		this.presetFile = { ...this.presetFile!, components };
		this.updateLayers();
		this.host.reloadLayout();
		this.updatePresetSettings();

		const registered = this.host.getComponents();
		const names = ids.length === 1 ? registered[ids[0]]?.properties.name : $.Localize('#Customizer_Base_AllPanels');
		displayInfoToast(
			$.Localize('#Customizer_Base_Apply'),
			$.Localize('#Customizer_Base_Applied')
				.replace('{panelName}', names)
				.replace('{base}', this.getBaseFileName())
		);
	}

	/** Whether base_<name> has settings for the component, besides its color profiles. */
	baseHasComponent(componentID: string): boolean {
		return withoutBaseStyles(componentID, this.baseLayout?.[componentID]) !== undefined;
	}

	/**
	 * Reset base to default for one component: removes it from base_<name> (keeping color profiles), so
	 * every preset of that name without its own settings shows its gamemode's shipped component again.
	 */
	confirmResetBaseElement(component: PresetComponent): void {
		const addsSpeedometers =
			component.id === SPEEDOMETER_LIST.component &&
			normalizeKeyedDelta(dynamicStylesOf(this.baseLayout?.[component.id])?.[SPEEDOMETER_LIST.deltaStyle]).append
				.length > 0;
		const token = addsSpeedometers
			? '#Customizer_Base_ResetElement_Speedometer_Confirm'
			: '#Customizer_Base_ResetElement_Confirm';
		UiToolkitAPI.ShowGenericPopupYesNo(
			$.Localize('#Customizer_Base_ResetElement'),
			$.Localize(token)
				.replace('{panelName}', component.properties.name)
				.replace('{base}', this.getBaseFileName())
				.replace('{count}', String(this.getFollowerCount())),
			'',
			() => this.resetBaseElement(component),
			() => UiToolkitAPI.CloseAllVisiblePopups()
		);
	}

	resetBaseElement(component: PresetComponent): void {
		if (!this.baseHasComponent(component.id)) return;

		if (!this.save(false)) return;
		const base: LayerObject = { ...this.baseLayout };
		const entry = onlyBaseStyles(component.id, base[component.id]);
		if (entry) base[component.id] = entry;
		else delete base[component.id];
		if (!this.writeBaseFile(base)) return;

		this.updateLayers();
		this.host.reloadLayout();
		displayInfoToast(
			$.Localize('#Customizer_Base_ResetElement'),
			$.Localize('#Customizer_Base_ResetElement_Done')
				.replace('{panelName}', component.properties.name)
				.replace('{base}', this.getBaseFileName())
		);
	}

	/** A component's layout for diffing against layers: without `enabled` when the component can't be disabled. */
	getLayoutForDelta(component: PresetComponent): ComponentLayout {
		const layout = component.getLayout();
		if (component.properties.canDisable === false) delete (layout as Partial<ComponentLayout>).enabled;
		return layout;
	}

	/**
	 * The component's own settings in the current preset as it is now (unsaved edits included), undefined if none.
	 * Cached until the component or the preset's parent changes.
	 */
	getExplicitEntry(component: PresetComponent): LayerObject | undefined {
		if (this.currentPreset === DEFAULT_PRESET) return undefined;
		if (!this.explicitEntries.has(component.id)) {
			const layout = this.getLayoutForDelta(component);
			const parent = this.parentLayout[component.id];
			const edited = this.baseLayout ? withBaseStyles(component.id, layout, parent) : layout;
			this.explicitEntries.set(component.id, componentLayerDelta(component.id, parent, edited));
		}
		return this.explicitEntries.get(component.id);
	}

	getFullPresetName(preset: string = this.currentPreset, gamemodeID: string = this.host.gamemodeInfo().id): string {
		return `${gamemodeID}_${preset}`;
	}

	/** Writes a preset file (of the current gamemode unless given) and keeps the preset list up to date. */
	writePresetFile(preset: string, file: PresetFile, gamemodeID: string = this.host.gamemodeInfo().id): boolean {
		const fullPresetName = this.getFullPresetName(preset, gamemodeID);
		const data = {
			...(file.meta && { meta: file.meta }),
			...file.components
		};

		const isSaved = this.host.customizer.saveLayout(fullPresetName, data);
		if (isSaved) this.presetList.add(fullPresetName);
		else this.showSaveFailedToast(fullPresetName);
		return isSaved;
	}

	/** Loads and splits a preset file of the current gamemode. Null if it doesn't exist. */
	loadPresetFile(preset: string): PresetFile | null {
		if (preset === DEFAULT_PRESET) return null;
		const raw = this.host.customizer.loadLayout(this.getFullPresetName(preset));
		return raw ? splitPresetFile(raw) : null;
	}

	/** Loads base_<name>, null if there is none. */
	loadBase(name: string): LoadedBase | null {
		if (name === DEFAULT_PRESET) return null;
		const raw = this.host.customizer.loadLayout(BASE_FILE_PREFIX + name);
		if (!raw) return null;
		return { layout: parseBaseFile(raw), renames: parseBaseRenames(raw) };
	}

	/**
	 * Recomputes parentLayout and presetLayout from the loaded files: L0 + L1 (defaultLayout), the base (baseLayout)
	 * and the preset (presetFile). Does not touch the components, call reloadLayout() for that.
	 */
	updateLayers(): void {
		const defaults = this.defaultLayout;

		if (this.currentPreset === DEFAULT_PRESET || !this.presetFile) {
			this.setParentLayout(defaults);
			this.presetLayout = { ...defaults };
			return;
		}

		const { parent, resolved } = resolvePreset(
			defaults,
			this.baseLayout,
			this.presetFile.components,
			this.baseRenames
		);
		this.setParentLayout(parent);
		this.presetLayout = resolved;
	}

	/** Current layouts of all registered components, as {@link getLayoutForDelta} gives them. */
	getCurrentLayoutForDelta(): HudLayout {
		return Object.fromEntries(
			Object.entries(this.host.getComponents()).map(([id, component]) => [id, this.getLayoutForDelta(component)])
		) as HudLayout;
	}

	/**
	 * Writes the current preset as a standalone file, cfg/hud/export_<mode>_<preset>.kv3: whole components that differ
	 * from the shipped default, with the base's values in them, so it works without the base.
	 */
	exportPreset(): void {
		if (this.currentPreset === DEFAULT_PRESET) return;

		if (!this.save(false)) return;

		// Whole components, not field deltas, so an export is a complete description of the components it has
		const current = this.getCurrentLayoutForDelta();
		const defaults = this.defaultLayout;
		const components: HudLayout = {};
		for (const [id, layout] of Object.entries(current)) {
			if (id === SPEEDOMETER_PROFILES.component) {
				// Ignore unused color profiles (e.g. from a base for other gamemodes) when deciding whether Speedometer
				// differs from the shipped default
				const styles = layout.dynamicStyles;
				const usedProfiles = getUsedColorProfiles(styles);
				const defaultUsed = getUsedColorProfiles(defaults[id]?.dynamicStyles);
				const nonProfileChanged =
					componentLayerDelta(id, defaults[id], withBaseStyles(id, layout, defaults[id])) !== undefined;
				if (!nonProfileChanged && equalData(usedProfiles, defaultUsed)) continue;
				components[id] = styles
					? { ...layout, dynamicStyles: { ...styles, rangeColorProfiles: usedProfiles } }
					: layout;
				continue;
			}
			if (componentLayerDelta(id, defaults[id], layout) !== undefined) components[id] = layout;
		}

		const fileName = `${EXPORT_FILE_PREFIX}${this.getFullPresetName()}`;

		const write = () => {
			if (this.host.customizer.saveLayout(fileName, components)) {
				this.presetList.add(fileName);
				displayInfoToast(
					$.Localize('#Customizer_Preset_Export'),
					$.Localize('#Customizer_Preset_Exported').replace('{file}', fileName)
				);
			} else {
				this.showSaveFailedToast(fileName);
			}
		};

		if (!this.host.customizer.listLayouts().includes(fileName)) {
			write();
			return;
		}

		UiToolkitAPI.ShowGenericPopupYesNo(
			$.Localize('#Customizer_Preset_Export'),
			$.Localize('#Customizer_Preset_Export_Overwrite').replace('{file}', fileName),
			'',
			write,
			() => UiToolkitAPI.CloseAllVisiblePopups()
		);
	}

	/** File name prefix of the current gamemode's exports, `export_<mode>_`. */
	getExportPrefix(): string {
		return `${EXPORT_FILE_PREFIX}${this.host.gamemodeInfo().id}_`;
	}

	/** Lists the exported presets of the current gamemode to import. */
	showImportMenu(): void {
		const prefix = this.getExportPrefix();
		const gamemodeID = this.host.gamemodeInfo().id;
		// An export is named like the preset it was made from, behind the prefix
		const gamemodeOf = (name: string) =>
			name.startsWith(EXPORT_FILE_PREFIX) ? getGamemodeForFile(name.slice(EXPORT_FILE_PREFIX.length)) : undefined;
		const files = this.host.customizer
			.listLayouts()
			.filter((name) => gamemodeOf(name) === gamemodeID)
			.sort((a, b) => a.localeCompare(b));

		if (files.length === 0) {
			displayToast(
				$.Localize('#Customizer_Preset_Import'),
				$.Localize('#Customizer_Preset_Import_None').replace('{gamemode}', gamemodeID)
			);
			return;
		}

		UiToolkitAPI.ShowSimpleContextMenu(
			'PresetImport',
			'',
			files.map((file) => ({ label: file.slice(prefix.length), jsCallback: () => this.promptImport(file) }))
		);
	}

	promptImport(file: string): void {
		this.showNamePopup(
			$.Localize('#Customizer_Preset_Import_Header'),
			$.Localize('#Customizer_Preset_Import_InputLabel'),
			$.Localize('#Customizer_Preset_Import'),
			this.getJoinBaseNote(),
			(name: string) => this.importPreset(file, name),
			file.slice(this.getExportPrefix().length)
		);
	}

	/**
	 * Imports an exported file (whole components) into a new preset of the current gamemode and selects it, stored as
	 * deltas against its parent like any other preset. With base_<name> the preset follows that base, and the color
	 * profiles the export brings are added to the base's. Without one, they are added to the shipped ones and the
	 * preset keeps them.
	 */
	importPreset(file: string, name: string): void {
		if (!this.checkNewPresetName(name)) return;

		const raw = this.host.customizer.loadLayout(file);
		if (!raw) {
			$.Warning(`Could not load /cfg/hud/${file}.kv3`);
			displayToast(
				$.Localize('#Customizer_Preset_Import'),
				$.Localize('#Customizer_Preset_Import_LoadFailed').replace('{file}', file)
			);
			return;
		}

		// Exports are stored like presets; resolve component entries over shipped defaults
		const { components: importedRaw } = splitPresetFile(raw);
		const defaults = this.defaultLayout;
		const resolved = resolvePreset(defaults, null, importedRaw).resolved;

		if (!this.save(false)) return;
		const loadedBase = this.loadBase(name);
		let base: LayerObject | null = loadedBase?.layout ?? null;
		const renames: Record<string, string> = loadedBase?.renames ?? {};
		if (base) {
			const updated = this.addProfilesToNamedBase(name, base, renames, resolved);
			if (!updated) return;
			base = updated;
		} else {
			const styles = resolved.Speedometer?.dynamicStyles;
			if (styles?.rangeColorProfiles) {
				const shipped = this.defaultLayout.Speedometer?.dynamicStyles?.rangeColorProfiles;
				const merged = mergeColorProfiles(shipped, styles.rangeColorProfiles, styles.speedometers);
				styles.rangeColorProfiles = merged.profiles;
				if (styles.speedometers !== undefined) styles.speedometers = merged.speedometers;
			}
		}

		const parent = resolvePreset(defaults, base, {}, renames).parent;
		const components = explicitComponents(parent, resolved, base !== null);

		if (!this.writePresetFile(name, { components })) return;

		this.changePreset(name);
		this.updatePresetSettings();

		displayInfoToast(
			$.Localize('#Customizer_Preset_Import'),
			$.Localize('#Customizer_Preset_Imported').replace('{file}', file).replace('{preset}', name)
		);
	}

	/**
	 * The shipped layout of a gamemode (L0 + L1): hud_default + <mode>_default, then the custom defaults
	 * (hud_default_<id>, <mode>_default_<id>).
	 *
	 * Custom defaults let unofficial HUDs override official values without replacing hud_default.kv3, so new official
	 * values still apply after updates. They're merged last so they can override anything.
	 */
	getShippedLayout(gamemodeID: string): HudLayout {
		const layoutNames = this.getLayoutNames();
		const layers = [
			'hud_default',
			`${gamemodeID}_${DEFAULT_PRESET}`,
			...layoutNames.filter((name) => name.startsWith('hud_default_')),
			...layoutNames.filter((name) => name.startsWith(`${gamemodeID}_default_`))
		].map((name) => {
			const layout = this.host.customizer.loadLayout(name);
			if (!layout) throw new Error(`Could not load ${name}.kv3 from /cfg/hud`);
			return layout;
		});

		// Layers may store list deltas on the lists below them (e.g. KZ adds the jump speedometer to hud_default's)
		return resolveLayers<HudLayout>(layers);
	}

	/** Loads the layers of the preset persistent storage has selected for this gamemode. */
	initializeLayouts(): Set<string> {
		const gamemodeID = this.host.gamemodeInfo().id;
		const preset = $.persistentStorage.getItem(`hud-customizer.preset.${gamemodeID}`) as string;

		this.defaultLayout = this.getShippedLayout(gamemodeID);

		// Every default in every gamemode, custom ones included, so components only unofficial HUDs add don't split layer stacks
		const customizerPanelIDs = new Set(
			this.getLayoutNames()
				.filter((name) => this.isDefaultLayoutFile(name))
				.flatMap((name) => Object.keys(this.host.customizer.loadLayout(name) ?? {}))
		);

		const presetFile = preset && !isDefaultLayoutName(preset) ? this.loadPresetFile(preset) : null;
		if (preset && preset !== DEFAULT_PRESET && !presetFile) {
			$.persistentStorage.setItem(`hud-customizer.preset.${gamemodeID}`, DEFAULT_PRESET);
			$.Warning(`Could not load ${gamemodeID}_${preset}.kv3 from /cfg/hud`);
		}

		this.currentPreset = presetFile ? preset : DEFAULT_PRESET;
		this.presetFile = presetFile;
		this.setBase(presetFile ? this.loadBase(preset) : null);

		this.updateLayers();

		return customizerPanelIDs;
	}
}

/** Shows `text` as the panel's tooltip while hovered */
export function setTooltip(panel: GenericPanel, text: string): void {
	panel.SetPanelEvent('onmouseover', () => UiToolkitAPI.ShowTextTooltipOnPanel(panel, text));
	panel.SetPanelEvent('onmouseout', () => UiToolkitAPI.HideTextTooltip());
}

/** Whether a component's own settings hold anything Apply to base moves (visibility doesn't move) */
export function canApply(explicit: LayerObject | undefined): boolean {
	return pickParts(explicit, { position: true, styles: true }) !== undefined;
}

function displayToast(title: string, message: string): void {
	ToastAPI.CreateToast('', title, message, 2, 10, '', 'red');
}

function displayInfoToast(title: string, message: string): void {
	ToastAPI.CreateToast('', title, message, 2, 5, '', 'blue');
}

/** Range color profiles actively referenced by a Speedometer's range-colored speedometers */
function getUsedColorProfiles(styles: Record<StyleID, any> | undefined): unknown[] {
	if (!styles || !Array.isArray(styles.rangeColorProfiles)) return [];
	const used = new Set(
		(Array.isArray(styles.speedometers) ? styles.speedometers : [])
			.filter((s: { color_type?: number }) => s.color_type === SpeedometerColorType.RANGE)
			.map((s: { range_color_profile?: string }) => s.range_color_profile)
	);
	return styles.rangeColorProfiles.filter((profile: { profile_name?: string }) => used.has(profile.profile_name));
}
