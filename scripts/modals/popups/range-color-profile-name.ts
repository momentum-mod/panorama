import { OnPanelLoad, PanelHandler } from 'util/module-helpers';

export interface RangeColorProfileNameData {
	profileNames: string[];
	prefilledText: string;
	okButtonText: string;
	onSubmit: (name: string) => void;
}

@PanelHandler()
class RangeColorProfileNamePopupHandler implements OnPanelLoad {
	readonly panels = {
		cp: $.GetContextPanel<Panel & RangeColorProfileNameData>(),
		textEntry: $<TextEntry>('#RangeColorProfileName'),
		invalidName: $<Label>('#InvalidNameLabel')
	};

	onPanelLoad() {
		this.panels.cp.SetDialogVariable('OKBtnText', this.panels.cp.okButtonText);

		this.panels.invalidName.visible = false;
		this.panels.textEntry.text = this.panels.cp.prefilledText;
	}

	onTextSubmitted() {
		const text = this.panels.textEntry.text;
		if (text === '' || text === $.Localize('Settings_Speedometer_ColorProfile_Type0') || text.includes(',')) {
			this.invalidNameSubmitted();
			return;
		}

		if (this.panels.cp.profileNames.some((profileName) => text.toUpperCase() === profileName.toUpperCase())) {
			this.invalidNameSubmitted();
			return;
		}

		this.panels.cp.onSubmit(text);
		UiToolkitAPI.CloseAllVisiblePopups();
	}

	invalidNameSubmitted() {
		this.panels.invalidName.visible = true;
	}

	onOkPressed() {
		this.onTextSubmitted();
	}
}
