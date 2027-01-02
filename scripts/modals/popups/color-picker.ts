import { OnPanelLoad, PanelHandler } from 'util/module-helpers';

export interface ColorPickerPopupData {
	color: color;
}

@PanelHandler()
class ColorPickerPopup implements OnPanelLoad {
	constructor() {
		$.RegisterEventHandler('ColorPickerSave', $.GetContextPanel(), () => this.onSaveColor());
		$.RegisterEventHandler('ColorPickerCancel', $.GetContextPanel(), () => this.onDiscardColor());
	}

	onPanelLoad() {
		const { color } = $.GetContextPanel<Panel & ColorPickerPopupData>();
		const colorPicker = $<ColorPicker>('#ColorPicker');
		colorPicker.prevColor = color;
		colorPicker.currColor = color;
	}

	onSaveColor() {
		UiToolkitAPI.CloseAllVisiblePopups();
	}

	onDiscardColor() {
		UiToolkitAPI.CloseAllVisiblePopups();
	}
}
