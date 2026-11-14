import { OnPanelLoad, PanelHandler } from 'util/module-helpers';
import { readPopupData } from 'util/functions';

export interface RangeColorProfileNamePopupData {
	profileNames: string[];
	prefilledText: string;
	okBtnText: string;
	callback: (name: string) => void;
}

@PanelHandler()
class RangeColorProfileNamePopupHandler implements OnPanelLoad {
	readonly panels = {
		cp: $.GetContextPanel<Panel>(),
		textEntry: $<TextEntry>('#RangeColorProfileName'),
		invalidName: $<Label>('#InvalidNameLabel')
	};

	data?: RangeColorProfileNamePopupData;

	onPanelLoad() {
		this.panels.invalidName.visible = false;
		this.data = readPopupData<RangeColorProfileNamePopupData>(this.panels.cp);

		this.panels.cp.SetDialogVariable('OKBtnText', this.data?.okBtnText ?? '');
		this.panels.textEntry.text = this.data?.prefilledText ?? '';
	}

	onTextSubmitted() {
		const text = this.panels.textEntry.text;
		const existing = this.data?.profileNames ?? [];
		if (text === '' || text === $.Localize('#Settings_Speedometer_ColorProfile_Type0')) {
			this.invalidNameSubmitted();
			return;
		}

		if (existing.some((profileName) => text.toUpperCase() === profileName.toUpperCase())) {
			this.invalidNameSubmitted();
			return;
		}

		const callback = this.data?.callback;
		UiToolkitAPI.CloseAllVisiblePopups();
		callback?.(text);
	}

	invalidNameSubmitted() {
		this.panels.invalidName.visible = true;
	}

	onOkPressed() {
		this.onTextSubmitted();
	}
}
