import { getHandlerInstance, OnPanelLoad, PanelHandler } from 'util/module-helpers';
import { GamemodeInfo } from 'common/gamemode';
import { traverseChildren } from 'util/functions';
import { SettingsPage } from 'pages/settings/page';

/** Keybinders edit the binds shared by all gamemodes when given this instead of a gamemode */
const ALL_GAMEMODES = 0;

@PanelHandler()
class KeybindSettingsHandler implements OnPanelLoad {
	readonly panels = {
		section: $('#KeybindSubSection'),
		gamemode: $<DropDown>('#KeybindGamemodeDropDown'),
		reset: $<Button>('#KeybindResetButton')
	};

	gamemode = ALL_GAMEMODES;

	onPanelLoad() {
		$.RegisterEventHandler('KeyBinderNewBind', this.panels.section, () => this.updateResetButton());

		const dropdown = this.panels.gamemode;

		const allOption = $.CreatePanel('Label', dropdown.AccessDropDownMenu(), 'KeybindGamemodeAll');
		allOption.text = $.Localize('#Settings_Keybinds_AllGamemodes');
		allOption.SetAttributeInt('value', ALL_GAMEMODES);
		dropdown.AddOption(allOption);

		for (const [gamemode, { id, i18n }] of GamemodeInfo.entries()) {
			const option = $.CreatePanel('Label', dropdown.AccessDropDownMenu(), `KeybindGamemode_${id}`);
			option.text = $.Localize(i18n);
			option.SetAttributeInt('value', gamemode);
			dropdown.AddOption(option);
		}

		dropdown.SetSelected('KeybindGamemodeAll');
		this.setGamemode(ALL_GAMEMODES);
	}

	onGamemodeChanged() {
		this.setGamemode(this.panels.gamemode.GetSelected()?.GetAttributeInt('value', ALL_GAMEMODES) ?? ALL_GAMEMODES);
	}

	setGamemode(gamemode: number) {
		this.gamemode = gamemode;

		for (const keybinder of this.getKeybinders()) keybinder.gamemode = gamemode;

		if (gamemode !== ALL_GAMEMODES) {
			this.panels.section.SetDialogVariable('gamemode', $.Localize(GamemodeInfo.get(gamemode).i18n));
		}

		this.updateResetButton();
	}

	/** A gamemode has nothing to reset until it overrides a bind */
	updateResetButton() {
		this.panels.reset.enabled =
			this.gamemode === ALL_GAMEMODES || OptionsMenuAPI.HasGameModeBindOverrides(this.gamemode);
	}

	showResetTooltip() {
		UiToolkitAPI.ShowTextTooltipOnPanel(
			this.panels.reset,
			this.gamemode === ALL_GAMEMODES
				? $.Localize('#Settings_General_Reset')
				: $.Localize('#Settings_Keybinds_ResetGamemode', this.panels.section)
		);
	}

	reset() {
		const gamemode = this.gamemode;
		if (gamemode === ALL_GAMEMODES) {
			getHandlerInstance(SettingsPage).resetControls('KeybindSubSection');
			return;
		}

		UiToolkitAPI.ShowGenericPopupTwoOptionsBgStyle(
			$.Localize('#Settings_General_Reset'),
			$.Localize('#Settings_Keybinds_ResetGamemode_Confirm', this.panels.section),
			'warning-popup',
			$.Localize('#Settings_General_Reset'),
			() => {
				OptionsMenuAPI.RevertGameModeBindOverrides(gamemode);
				for (const keybinder of this.getKeybinders()) keybinder.OnShow();
				this.updateResetButton();
			},
			$.Localize('#Action_Return'),
			() => {},
			'dim'
		);
	}

	getKeybinders() {
		return traverseChildren(this.panels.section).filter(
			(panel): panel is SettingsKeyBinder => panel.paneltype === 'SettingsKeyBinder'
		);
	}
}
