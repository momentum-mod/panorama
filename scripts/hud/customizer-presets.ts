import type { CustomizerComponentProperties } from 'common/hud-customizer';
import { GamemodeInfo, GamemodeInfoList, getGamemodeForFile, isDefaultLayoutName } from 'common/gamemode';
import { Gamemode } from 'common/web/enums/gamemode.enum';
import { resolveLayers } from 'common/hud-keyed-lists';
import { CopyToOtherPresetsData } from 'modals/popups/hud-customizer-copy-to-other-presets';
import { compareDeepAsymmetric, compareDeepIgnoreNull, mergeDeep } from 'util/functions';
import type { ActiveGamemodeInfo, ComponentLayout, HudLayout } from 'hud/customizer';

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
 * Manages HUD customizer preset files, layout loading/saving, and the preset controls UI.
 */
export class HudCustomizerPresets {
	presetList: Set<string>;
	unsavedPresets: Set<string> = new Set();

	presetLayout: HudLayout;
	defaultLayout: HudLayout;
	currentPreset: string;

	private readonly host: HudCustomizerPresetHost;

	constructor(host: HudCustomizerPresetHost) {
		this.host = host;
	}

	/** Reloads the cached list of layout filenames from cfg/hud/. */
	refreshPresetList(): void {
		this.presetList = new Set(this.host.customizer.listLayouts());
	}

	/** Names of every layout file in /cfg/hud, without the extension */
	getLayoutNames(): string[] {
		this.presetList ??= new Set(this.host.customizer.listLayouts());
		return [...this.presetList];
	}

	/** Saved and unsaved preset filenames for popups that list all presets */
	getAllPresetNames(): string[] {
		return [...this.presetList, ...this.unsavedPresets];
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

			// Filters presetList + this.unsavedPresets to only those that match gamemodeID_<name> pattern, then strips gamemodeID + _
			// Custom defaults (default_<id>) are merged into default, so they aren't listed
			// Sorts by name except for default which is always at the top
			const presets = [...this.presetList, ...this.unsavedPresets]
				.filter((name) => getGamemodeForFile(name) === gamemodeID)
				.map((name) => name.slice(gamemodeID.length + 1))
				.filter((name) => name === 'default' || !isDefaultLayoutName(name))
				.sort((a, b) => {
					if (a === 'default') return -1;
					if (b === 'default') return 1;
					return a.localeCompare(b);
				});

			for (const preset of presets) {
				const optionPanel = $.CreatePanel('Label', dropdown, preset);
				optionPanel.text = preset;
				dropdown.AddOption(optionPanel);
			}

			dropdown.SetSelected(this.currentPreset ?? 'default');

			dropdown.SetPanelEvent('oninputsubmit', () => {
				//Attempt to save when changing presets
				if (this.host.customizerReady()) this.save();

				const value = dropdown.GetSelected().id;
				this.changePreset(value);
			});
		};

		const createButtons = (parent: GenericPanel) => {
			const panel = $.CreatePanel('Panel', parent, '');
			panel.LoadLayoutSnippet('preset-buttons');

			const isDefaultPreset = this.currentPreset === 'default';

			const createPreset = panel.FindChild('PresetCreateNew');
			const createPresetLabel = createPreset.GetFirstChild() as Label;
			createPresetLabel.text = $.Localize('#Customizer_Preset_CreateNew');

			createPreset.SetPanelEvent('onactivate', () => {
				UiToolkitAPI.ShowCustomLayoutPopupParameters(
					'CreateNewPreset',
					'file://{resources}/layout/modals/popups/hud-customizer-layout-name.xml',
					`title=${$.Localize('#Customizer_Preset_CreateNew_Header')}&input_label=${$.Localize('#Customizer_Preset_CreateNew_InputLabel')}&ok_btn_label=${$.Localize('#Customizer_Preset_CreateNew')}&callback=${UiToolkitAPI.RegisterJSCallback(
						(name: string) => {
							this.save();
							this.createNewPreset(name);
						}
					)}`
				);
			});

			const renamePreset = panel.FindChild('PresetRename');
			const renamePresetLabel = renamePreset.GetFirstChild() as Label;
			renamePresetLabel.text = $.Localize('#Customizer_Preset_Rename');

			renamePreset.enabled = !isDefaultPreset;

			const renamePresetInputLabel = $.Localize('#Customizer_Preset_Rename_InputLabel').replace(
				'{currentPreset}',
				this.currentPreset
			);

			renamePreset.SetPanelEvent('onactivate', () => {
				UiToolkitAPI.ShowCustomLayoutPopupParameters(
					'RenamePreset',
					'file://{resources}/layout/modals/popups/hud-customizer-layout-name.xml',
					`title=${$.Localize('#Customizer_Preset_Rename_Header')}&input_label=${renamePresetInputLabel}&ok_btn_label=${$.Localize('#Customizer_Preset_Rename')}&callback=${UiToolkitAPI.RegisterJSCallback(
						(name: string) => this.renamePreset(this.currentPreset, name)
					)}`
				);
			});

			const deletePreset = panel.FindChild('PresetDelete');
			const deletePresetLabel = deletePreset.GetFirstChild() as Label;
			deletePresetLabel.text = $.Localize('#Common_Delete');

			deletePreset.enabled = !isDefaultPreset;

			let deletePresetPopupLabel = $.Localize('#Customizer_Preset_Delete_PopupLabel');
			deletePresetPopupLabel = deletePresetPopupLabel.replace('{currentPreset}', this.currentPreset);

			deletePreset.SetPanelEvent('onactivate', () => {
				UiToolkitAPI.ShowGenericPopupYesNo(
					`${$.Localize('#Customizer_Preset_Delete_Header')}`,
					deletePresetPopupLabel,
					'',
					() => this.deletePreset(this.currentPreset),
					() => UiToolkitAPI.CloseAllVisiblePopups()
				);
			});

			const copyPresetData = () => {
				return {
					title: $.Localize('#Customizer_Preset_Copy_Header'),
					gamemodes: GamemodeInfoList,
					presetList: [...this.presetList, ...this.unsavedPresets],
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
			copyPreset.SetPanelEvent('onmouseover', () =>
				UiToolkitAPI.ShowTextTooltip(copyPreset.id, $.Localize('#Customizer_Preset_Copy_Tooltip'))
			);
			copyPreset.SetPanelEvent('onmouseout', () => UiToolkitAPI.HideTextTooltip());
		};

		const wrapper = $.CreatePanel('Panel', panel, 'ParentWrapper', {
			class: 'hud-customizer-settings__row-wrapper'
		});

		createDropdown(wrapper);
		createButtons(wrapper);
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

	createNewPreset(newPreset: string): boolean {
		if (!this.validatePresetName(newPreset)) return false;

		const gamemodeID = this.host.gamemodeInfo().id;

		const presets = [...this.getLayoutNames(), ...this.unsavedPresets];

		if (presets.includes(`${gamemodeID}_${newPreset}`)) {
			displayToast(
				$.Localize('#Customizer_Toast_CreateFailed_Header'),
				$.Localize('#Customizer_Toast_PresetExists').replace('{presetName}', newPreset)
			);
			return false;
		}

		this.unsavedPresets.add(`${gamemodeID}_${newPreset}`);
		this.changePreset(newPreset);
		this.updatePresetSettings();

		return true;
	}

	/**
	 * Changes the preset based on it's name. Updates the presetLayout, currentPreset and persistentStorage
	 * @param name Name of the preset
	 */
	changePreset(name: string): void {
		const gamemodeID = this.host.gamemodeInfo().id;
		const fullPresetName = `${gamemodeID}_${name}`;

		if (this.presetList.has(fullPresetName)) {
			const layout = this.getPresetLayout(name);
			this.presetLayout = layout ? layout : { ...this.defaultLayout };
		}

		this.currentPreset = name;
		$.persistentStorage.setItem(`hud-customizer.preset.${gamemodeID}`, name);
		this.host.reloadLayout();

		if (name === 'default') {
			this.host.defaultPresetStateOn();
		} else {
			this.host.defaultPresetStateOff();
		}
	}

	renamePreset(oldName: string, newName: string): void {
		if (oldName === 'default') {
			displayToast(
				$.Localize('#Customizer_Toast_ReservedName_Header'),
				$.Localize('#Customizer_Toast_RenameDefault')
			);
			return;
		}
		if (!this.validatePresetName(newName)) return;

		const gamemodeID = this.host.gamemodeInfo().id;

		const fullOldName = `${gamemodeID}_${oldName}`;
		const fullNewName = `${gamemodeID}_${newName}`;

		this.host.customizer.renameLayout(fullOldName, fullNewName);

		this.presetList.delete(fullOldName);
		this.presetList.add(fullNewName);

		this.changePreset(newName);
		this.updatePresetSettings();
	}

	deletePreset(name: string): void {
		if (name === 'default') {
			displayToast(
				$.Localize('#Customizer_Toast_DeleteFailed_Header'),
				$.Localize('#Customizer_Toast_DeleteDefault')
			);
			return;
		}

		const gamemodeID = this.host.gamemodeInfo().id;
		const fullPresetName = `${gamemodeID}_${name}`;

		const deleteSuccessful = this.host.customizer.deleteLayout(fullPresetName);

		// Delete saved presets when file deletion is successful
		// Always delete unsaved presets
		const deletedSaved = deleteSuccessful ? this.presetList.delete(fullPresetName) : false;
		const deletedUnsaved = this.unsavedPresets.delete(fullPresetName);

		if (deletedSaved || deletedUnsaved) {
			this.changePreset('default');
			this.updatePresetSettings();
		} else {
			$.Warning(`Failed to delete /cfg/hud/${fullPresetName}.kv3`);
		}
	}

	copyPreset(presetList: { gamemodeID: string; presetName: string }[]): void {
		const getAvailableGamemodes = (gamemodes: Gamemode | Gamemode[]) => {
			if (gamemodes === undefined || gamemodes === null) {
				return Object.values(Gamemode).filter((v) => typeof v === 'number') as Gamemode[];
			}
			return Array.isArray(gamemodes) ? gamemodes : [gamemodes];
		};

		const components = this.host.getComponents();
		for (const { gamemodeID, presetName } of presetList) {
			const fullPresetName = `${gamemodeID}_${presetName}`;
			const layout: HudLayout = this.host.customizer.loadLayout(fullPresetName) ?? {};

			// layers are positions in this gamemode's stack, so other gamemodes, whose stacks have different members,
			// keep their own
			const bSameGamemode = gamemodeID === this.host.gamemodeInfo().id;

			for (const [componentID, component] of Object.entries(components)) {
				const availableGamemodes = getAvailableGamemodes(component.properties.gamemode);

				const componentAvailable = availableGamemodes.some(
					(gamemode) => GamemodeInfo.get(gamemode)?.id === gamemodeID
				);

				if (!componentAvailable) continue;

				if (bSameGamemode) {
					layout[componentID] = component.getLayout();
				} else {
					const { layer: _layer, ...componentData } = component.getLayout();
					const existingLayer = layout[componentID]?.layer;
					layout[componentID] = {
						...componentData,
						...(existingLayer !== undefined && { layer: existingLayer })
					};
				}
			}

			const saveData = this.getLayoutDelta(layout, this.defaultLayout);
			const saveSuccessful = this.host.customizer.saveLayout(fullPresetName, saveData);

			if (saveSuccessful) {
				$.persistentStorage.setItem(`hud-customizer.preset.${gamemodeID}`, presetName);
				this.presetList.add(fullPresetName);
				this.updatePresetSettings();
			}
		}
	}

	copyPanelToOtherPresets(componentID: string, presetList: { gamemodeID: string; presetName: string }[]): void {
		const componentLayout = this.host.getComponents()[componentID].getLayout();
		const { layer: _layer, ...componentData } = componentLayout;

		for (const { gamemodeID, presetName } of presetList) {
			const fullPresetName = `${gamemodeID}_${presetName}`;

			const existingLayout: HudLayout = this.host.customizer.loadLayout(fullPresetName) ?? {};

			// layers are positions in this gamemode's stack, so other gamemodes, whose stacks have different members,
			// keep their own
			const bSameGamemode = gamemodeID === this.host.gamemodeInfo().id;
			const existingLayer = existingLayout[componentID]?.layer;
			const updatedLayout: HudLayout = {
				...existingLayout,
				[componentID]: bSameGamemode
					? componentLayout
					: { ...componentData, ...(existingLayer !== undefined && { layer: existingLayer }) }
			};

			const saveSuccessful = this.host.customizer.saveLayout(fullPresetName, updatedLayout);

			if (saveSuccessful) {
				$.persistentStorage.setItem(`hud-customizer.preset.${gamemodeID}`, presetName);
				this.presetList.add(fullPresetName);
				this.updatePresetSettings();
			}
		}
	}

	/** Serializes all components and saves the current preset. */
	save(): void {
		if (this.currentPreset === 'default') return;

		const currentLayout = Object.fromEntries(
			Object.entries(this.host.getComponents()).map(([id, component]) => [id, component.getLayout()])
		);

		// TODO: Check we don't potentially lose data if a component fails to register once, which would
		// cause previous data to get wiped.
		const saveData = this.getLayoutDelta(currentLayout, this.defaultLayout);
		const savedPreset = this.getLayoutDelta(this.presetLayout, this.defaultLayout);

		//Check if remaining components are the same as current preset
		//This is done to not save unnecessarily when switching between presets
		if (compareDeepIgnoreNull(saveData, savedPreset)) return;

		const gamemodeID = this.host.gamemodeInfo().id;
		const fullPresetName = `${gamemodeID}_${this.currentPreset}`;
		// Serialization done in C++.
		const isSaved = this.host.customizer.saveLayout(fullPresetName, saveData);

		if (isSaved) {
			this.unsavedPresets.delete(fullPresetName);
			this.presetList.add(fullPresetName);
			this.presetLayout = this.getPresetLayout(this.currentPreset);
			ToastAPI.CreateToast(
				'',
				$.Localize('#Customizer_Toast_Saved_Header'),
				$.Localize('#Customizer_Toast_Saved').replace('{presetName}', this.currentPreset),
				2,
				5,
				'',
				'blue'
			);
		}
	}

	getPresetLayout(preset: string): HudLayout | null {
		if (preset === 'default') {
			return this.getDefaultLayout();
		}
		const gamemodeID = this.host.gamemodeInfo().id;
		if (!gamemodeID) {
			throw new Error(`Could not find gamemode id for gamemode: ${this.host.gamemodeInfo().name}`);
		}

		const defaultLayout = this.getDefaultLayout();
		const presetLayout = this.host.customizer.loadLayout(`${gamemodeID}_${preset}`);

		if (!presetLayout) {
			$.persistentStorage.setItem(`hud-customizer.preset.${gamemodeID}`, 'default');
			$.Warning(`Could not load ${gamemodeID}_${preset}.kv3 from /cfg/hud`);
			return null;
		}

		return mergeDeep(defaultLayout, presetLayout) as HudLayout;
	}

	getDefaultLayout(): HudLayout {
		const gamemodeID = this.host.gamemodeInfo().id;
		if (!gamemodeID) {
			throw new Error(`Could not find gamemode id for gamemode: ${this.host.gamemodeInfo().name}`);
		}

		// Custom defaults (hud_default_<id>, <gamemode>_default_<id>) let unofficial HUDs override official values
		// without replacing hud_default.kv3, so new official values still apply after updates.
		// They're merged last so they can override anything.
		const layoutNames = this.getLayoutNames();
		const layoutsToMerge = [
			'hud_default',
			`${gamemodeID}_default`,
			...layoutNames.filter((name) => name.startsWith('hud_default_')),
			...layoutNames.filter((name) => name.startsWith(`${gamemodeID}_default_`))
		];

		const layers = layoutsToMerge.map((name) => {
			const layout = this.host.customizer.loadLayout(name);
			if (!layout) {
				throw new Error(`Could not load ${name}.kv3 from /cfg/hud`);
			}
			return layout;
		});

		// Layers may store list deltas on the lists below them (e.g. KZ adds the jump speedometer to hud_default's)
		return resolveLayers<HudLayout>(layers);
	}

	getLayoutDelta(layoutA: HudLayout, layoutB: HudLayout): HudLayout {
		const delta: HudLayout = {};
		for (const [id, componentLayout] of Object.entries(layoutA)) {
			// default layouts have no layers, which compareDeepAsymmetric skips over
			if (!compareDeepAsymmetric(componentLayout, layoutB[id]) || componentLayout.layer !== layoutB[id]?.layer) {
				delta[id] = componentLayout;
			}
		}
		return delta;
	}

	/** Loads default and current preset layouts, returning the IDs of all default components across gamemodes. */
	initializeLayouts(): Set<string> {
		const gamemodeID = this.host.gamemodeInfo().id;
		const preset = $.persistentStorage.getItem(`hud-customizer.preset.${gamemodeID}`) as string;

		this.defaultLayout = this.getDefaultLayout();

		// Every default in every gamemode, custom ones included, so components only unofficial HUDs add don't split layer stacks
		const customizerPanelIDs = new Set(
			this.getLayoutNames()
				.filter((name) => this.isDefaultLayoutFile(name))
				.flatMap((name) => Object.keys(this.host.customizer.loadLayout(name) ?? {}))
		);

		const savedLayout = preset && this.getPresetLayout(preset);
		this.currentPreset = savedLayout ? preset : 'default';
		this.presetLayout = savedLayout ? savedLayout : { ...this.defaultLayout };

		return customizerPanelIDs;
	}
}

function displayToast(title: string, message: string): void {
	ToastAPI.CreateToast('', title, message, 2, 10, '', 'red');
}
