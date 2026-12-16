import { OnPanelLoad, PanelHandler } from 'util/module-helpers';
import { GamemodeInfoList, GamemodeInfoProperties } from 'common/gamemode';

export type PresetRef = { gamemodeID: string; presetName: string };

export type CopyToOtherPresetsData = {
	title: string;
	gamemodes: GamemodeInfoProperties[];
	presetList: string[];
	savedPresetList: string[];
	currentGamemodeID: string;
	currentPreset: string;
	componentID?: string;
	onConfirm: (componentID: string | null, source: PresetRef, targets: PresetRef[]) => void;
};

type Row = {
	rowPanel: Panel;
	button: RadioButton | ToggleButton;
	dropDown: DropDown;
	gamemodeID: string;
};

@PanelHandler()
class HudCustomizerCopyToOtherPresetsHandler implements OnPanelLoad {
	readonly panels = {
		cp: $.GetContextPanel<Panel>(),
		titleLabel: $<Label>('#TitleLabel'),
		sourceContainer: $<Panel>('#SourcePresetContainer'),
		noSourcesLabel: $<Label>('#NoSourcesLabel'),
		gamemodePresetContainer: $<Panel>('#GamemodePresetContainer'),
		confirmButton: $<Button>('#ConfirmButton')
	};

	sourceRows: Row[] = [];
	targetRows: Row[] = [];
	data: CopyToOtherPresetsData;

	onPanelLoad() {
		const callbackHandle = this.panels.cp.GetAttributeInt('data', -1);
		if (callbackHandle !== -1) {
			this.data = UiToolkitAPI.InvokeJSCallback(callbackHandle) as any as CopyToOtherPresetsData;
		} else {
			throw new Error('Missing callback for copy-to-other-presets data');
		}

		this.panels.titleLabel.text = this.data.title;

		const getGamemodeForFile = (name: string) =>
			GamemodeInfoList.find((info) => name.startsWith(info.id + '_'))?.id;

		const presetsFor = (list: string[], gamemodeID: string) => [
			...new Set(
				list
					.filter((name) => getGamemodeForFile(name) === gamemodeID)
					.map((name) => name.slice(gamemodeID.length + 1))
					.filter((name) => name !== 'default')
			)
		];

		const findFreeIndex = (gamemodeID: string, presetList: string[]) => {
			const prefix = 'preset';
			let i = 1;
			while (presetList.includes(`${gamemodeID}_${prefix}_${i}`)) {
				i++;
			}
			return `${prefix}_${i}`;
		};

		// Populate Copy From (single select, saved presets only, none selected by default)
		for (const { id: gamemodeID, name: gamemodeName } of this.data.gamemodes) {
			const presets = presetsFor(this.data.savedPresetList, gamemodeID);
			if (presets.length === 0) continue;

			const row = this.createRow(this.panels.sourceContainer, 'source-select', gamemodeID, gamemodeName, presets);

			const defaultPreset =
				gamemodeID === this.data.currentGamemodeID
					? (presets.find((preset) => preset !== this.data.currentPreset) ?? presets[0])
					: (() => {
							const userPreset = $.persistentStorage.getItem(
								`hud-customizer.preset.${gamemodeID}`
							) as string;
							return presets.includes(userPreset) ? userPreset : presets[0];
						})();
			row.dropDown.SetSelected(defaultPreset);

			this.selectRow(row, false);
			row.button.SetPanelEvent('onactivate', () => this.selectSourceRow(row));

			this.sourceRows.push(row);
		}

		this.panels.noSourcesLabel.visible = this.sourceRows.length === 0;

		// Populate Copy To (multi select, current gamemode/preset enabled by default)
		for (const { id: gamemodeID, name: gamemodeName } of this.data.gamemodes) {
			const presets = presetsFor(this.data.presetList, gamemodeID);
			const row = this.createRow(
				this.panels.gamemodePresetContainer,
				'preset-select',
				gamemodeID,
				gamemodeName,
				presets
			);
			const isCurrentGamemode = gamemodeID === this.data.currentGamemodeID;

			// Add 'Create New' option at the bottom of the preset list
			const createNewOption = findFreeIndex(gamemodeID, this.data.presetList);
			const presetPanel = $.CreatePanel('Label', row.dropDown, createNewOption);
			presetPanel.text = $.Localize('#Customizer_Preset_CreateNew');
			row.dropDown.AddOption(presetPanel);

			const preferredPreset = isCurrentGamemode
				? this.data.currentPreset
				: ($.persistentStorage.getItem(`hud-customizer.preset.${gamemodeID}`) as string);
			const defaultTarget =
				preferredPreset && preferredPreset !== 'default' && presets.includes(preferredPreset)
					? preferredPreset
					: createNewOption;
			row.dropDown.SetSelected(defaultTarget);

			this.selectRow(row, isCurrentGamemode);
			row.button.SetPanelEvent('onactivate', () => {
				this.selectRow(row, row.button.checked);
				this.updateConfirm();
			});

			this.targetRows.push(row);
		}

		this.updateConfirm();
	}

	createRow(container: Panel, snippet: string, gamemodeID: string, gamemodeName: string, presets: string[]): Row {
		const rowPanel = $.CreatePanel('Panel', container, '');
		rowPanel.LoadLayoutSnippet(snippet);

		const button = rowPanel.FindChildInLayoutFile<RadioButton | ToggleButton>('Button');
		const dropDown = rowPanel.FindChildInLayoutFile<DropDown>('DropDown');

		rowPanel.FindChildInLayoutFile<Label>('ButtonLabel').text = gamemodeName;

		for (const preset of presets) {
			const presetPanel = $.CreatePanel('Label', dropDown, preset);
			presetPanel.text = preset;
			dropDown.AddOption(presetPanel);
		}

		dropDown.SetPanelEvent('oninputsubmit', () => this.updateConfirm());

		return { rowPanel, button, dropDown, gamemodeID };
	}

	selectRow(row: Row, enabled: boolean) {
		if (row.button.checked !== enabled) {
			row.button.checked = enabled;
		}
		row.dropDown.enabled = enabled;
		row.rowPanel.SetHasClass('copy-preset-popup__row--selected', enabled);
	}

	selectSourceRow(selected: Row) {
		this.sourceRows.forEach((row) => this.selectRow(row, row === selected));
		this.updateConfirm();
	}

	setAllButtons(enabled: boolean) {
		this.targetRows.forEach((row) => this.selectRow(row, enabled));
		this.updateConfirm();
	}

	getSource(): PresetRef | null {
		const row = this.sourceRows.find(({ button }) => button.checked);
		const option = row?.dropDown.GetSelected();
		if (!row || !option) return null;
		return { gamemodeID: row.gamemodeID, presetName: option.id };
	}

	getTargets(): PresetRef[] {
		const source = this.getSource();
		return this.targetRows
			.filter(({ button }) => button.checked)
			.map(({ dropDown, gamemodeID }) => ({
				gamemodeID,
				presetName: dropDown.GetSelected().id
			}))
			.filter(
				(target) =>
					!source || target.gamemodeID !== source.gamemodeID || target.presetName !== source.presetName
			);
	}

	updateConfirm() {
		this.panels.confirmButton.enabled = Boolean(this.getSource()) && this.getTargets().length > 0;
	}

	onOkButtonPressed() {
		const source = this.getSource();
		const targets = this.getTargets();
		if (!source || targets.length === 0) return;

		const componentID = this.data.componentID ?? null;
		this.data.onConfirm(componentID, source, targets);
		UiToolkitAPI.CloseAllVisiblePopups();
	}
}
