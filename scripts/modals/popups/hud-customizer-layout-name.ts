import { OnPanelLoad, PanelHandler } from 'util/module-helpers';
import { PRESET_NAME_PATTERN } from 'common/hud-layers';
import { readPopupData } from 'util/functions';

export interface HudCustomizerLayoutNamePopupData {
	title: string;
	inputLabel: string;
	okBtnLabel: string;
	note: string;
	prefilledText?: string;
	callback: (name: string) => void;
}

@PanelHandler()
class HudCustomizerLayoutNameHandler implements OnPanelLoad {
	readonly panels = {
		cp: $.GetContextPanel<Panel>(),
		title: $<Label>('#TitleLabel'),
		input: $<Label>('#InputLabel'),
		textEntry: $<TextEntry>('#TextEntry'),
		invalidName: $<Label>('#InvalidNameLabel'),
		note: $<Label>('#NoteLabel'),
		okButtonLabel: $<Label>('#OkButtonLabel')
	};

	data?: HudCustomizerLayoutNamePopupData;

	onPanelLoad() {
		this.data = readPopupData<HudCustomizerLayoutNamePopupData>(this.panels.cp);

		this.panels.title.text = this.data?.title ?? 'Input';
		this.panels.input.text = this.data?.inputLabel ?? 'Input Value';
		this.panels.okButtonLabel.text = this.data?.okBtnLabel ?? $.Localize('#Common_OK');
		this.panels.textEntry.text = this.data?.prefilledText ?? '';

		this.panels.invalidName.visible = false;

		// Optional extra line under the entry, e.g. which names already have a base
		this.panels.note.text = this.data?.note ?? '';
		this.panels.note.visible = this.panels.note.text !== '';
	}

	onTextSubmitted() {
		if (!this.validateTextEntry()) return;

		const name = this.panels.textEntry.text.toLowerCase();
		const callback = this.data?.callback;
		UiToolkitAPI.CloseAllVisiblePopups();
		callback?.(name);
	}

	validateTextEntry(): boolean {
		const text = this.panels.textEntry.text.toLowerCase();
		const legalName = PRESET_NAME_PATTERN.test(text);

		if (!legalName) {
			this.panels.invalidName.text = 'You may only use characters a-z, 0-9, -, _';
			this.panels.invalidName.visible = true;
			return false;
		}

		return true;
	}

	onOkButtonPressed() {
		this.panels.textEntry.Submit();
	}
}
