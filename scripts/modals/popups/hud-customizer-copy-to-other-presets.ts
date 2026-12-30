import { OnPanelLoad, PanelHandler } from 'util/module-helpers';
import { GamemodeInfoProperties, getGamemodeForFile, isDefaultLayoutName } from 'common/gamemode';

export interface CopyToOtherPresetsData {
	title: string;
	gamemodes: readonly GamemodeInfoProperties[];
	presetList: string[];
	onConfirm: (presetList: { gamemodeID: string; presetName: string }[]) => void;
}

@PanelHandler()
class HudCustomizerCopyToOtherPresetsHandler implements OnPanelLoad {
	readonly panels = {
		cp: $.GetContextPanel<Panel & CopyToOtherPresetsData>(),
		gamemodePresetContainer: $<Panel>('#GamemodePresetContainer'),
		titleLabel: $<Label>('#TitleLabel')
	};

	buttonList: Map<ToggleButton, { dropDown: DropDown; gamemodeID: string }> = new Map();

	onPanelLoad() {
		this.panels.titleLabel.text = this.panels.cp.title;

		const findFreeIndex = (gamemodeID: string, presetList: string[]) => {
			const prefix = 'preset';
			let i = 1;
			while (presetList.includes(`${gamemodeID}_${prefix}_${i}`)) {
				i++;
			}
			return `${prefix}_${i}`;
		};

		for (const { id: gamemodeID, name: gamemodeName } of this.panels.cp.gamemodes) {
			const panel = $.CreatePanel('Panel', this.panels.gamemodePresetContainer, '', {
				class: 'mt-3',
				style: 'min-width: 400px'
			});
			panel.LoadLayoutSnippet('preset-select');

			const toggleButton = panel.FindChildInLayoutFile<ToggleButton>('ToggleButton');
			const dropdown = panel.FindChildInLayoutFile<DropDown>('DropDown');
			toggleButton.SetPanelEvent('onactivate', () => {
				dropdown.enabled = toggleButton.checked;
			});
			toggleButton.checked = true;

			const toggleButtonLabel = panel.FindChildInLayoutFile<Label>('ToggleButtonLabel');
			toggleButtonLabel.text = gamemodeName;

			const presets = this.panels.cp.presetList
				.filter((name) => getGamemodeForFile(name) === gamemodeID)
				.map((name) => name.slice(gamemodeID.length + 1))
				.filter((name) => !isDefaultLayoutName(name));

			const userPreset = $.persistentStorage.getItem(`hud-customizer.preset.${gamemodeID}`) as string;

			for (const preset of presets) {
				const presetPanel = $.CreatePanel('Label', dropdown, preset);
				presetPanel.text = preset;
				dropdown.AddOption(presetPanel);
			}

			// Add 'Create New' option at the bottom of the preset list
			const createNewOption = findFreeIndex(gamemodeID, this.panels.cp.presetList);
			const presetPanel = $.CreatePanel('Label', dropdown, createNewOption);
			presetPanel.text = $.Localize('#Customizer_Preset_CreateNew');
			dropdown.AddOption(presetPanel);

			dropdown.SetSelected(userPreset ?? createNewOption);

			this.buttonList.set(toggleButton, { dropDown: dropdown, gamemodeID });
		}
	}

	setAllButtons(enabled: boolean) {
		this.buttonList.forEach(({ dropDown }, toggleButton) => {
			toggleButton.checked = enabled;
			dropDown.enabled = enabled;
		});
	}

	onOkButtonPressed() {
		const activeValues = [...this.buttonList.entries()]
			.filter(([toggleButton]) => toggleButton.checked)
			.map(([, { dropDown, gamemodeID }]) => {
				const option = dropDown.GetSelected();
				return { gamemodeID: gamemodeID, presetName: option.id };
			});

		this.panels.cp.onConfirm(activeValues);
		UiToolkitAPI.CloseAllVisiblePopups();
	}
}
