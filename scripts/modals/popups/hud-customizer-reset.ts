import { OnPanelLoad, PanelHandler } from 'util/module-helpers';
import type { ResetOptions } from 'hud/customizer';

export interface HudCustomizerResetData {
	title: string;
	message: string;
	onSubmit: (options: ResetOptions) => void;
}

type RadioOption = keyof typeof RadioButtonMap;

enum RadioButtonMap {
	position = 1 << 0,
	styles = 1 << 1,
	both = position | styles
}

@PanelHandler()
class HudCustomizerResetHandler implements OnPanelLoad {
	readonly panels = {
		cp: $.GetContextPanel<Panel & HudCustomizerResetData>(),
		title: $<Label>('#TitleLabel'),
		message: $<Label>('#MessageLabel'),
		resetPosition: $<RadioButton>('#ResetPositionButton'),
		resetStyles: $<RadioButton>('#ResetStylesButton'),
		resetBoth: $<RadioButton>('#ResetBothButton')
	};

	resetOptions: ResetOptions = { position: false, styles: false };

	onPanelLoad() {
		this.panels.title.text = this.panels.cp.title;
		this.panels.message.text = this.panels.cp.message;

		this.panels.resetBoth.checked = true;
		this.setResetOptions('both');
	}

	setResetOptions(option: RadioOption) {
		const val = RadioButtonMap[option];
		this.resetOptions = {
			position: !!(val & RadioButtonMap.position),
			styles: !!(val & RadioButtonMap.styles)
		};
	}

	onResetSelectedPressed() {
		this.panels.cp.onSubmit(this.resetOptions);

		UiToolkitAPI.CloseAllVisiblePopups();
	}
}
