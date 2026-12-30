import { OnPanelLoad, PanelHandler } from 'util/module-helpers';

export interface HudCustomizerLayoutNameData {
	title: string;
	inputLabel: string;
	okButtonText: string;
	onSubmit: (name: string) => void;
}

@PanelHandler()
class HudCustomizerLayoutNameHandler implements OnPanelLoad {
	readonly panels = {
		cp: $.GetContextPanel<Panel & HudCustomizerLayoutNameData>(),
		title: $<Label>('#TitleLabel'),
		input: $<Label>('#InputLabel'),
		textEntry: $<TextEntry>('#TextEntry'),
		invalidName: $<Label>('#InvalidNameLabel'),
		okButtonLabel: $<Label>('#OkButtonLabel')
	};

	onPanelLoad() {
		this.panels.title.text = this.panels.cp.title;
		this.panels.input.text = this.panels.cp.inputLabel;
		this.panels.okButtonLabel.text = this.panels.cp.okButtonText;

		this.panels.invalidName.visible = false;
	}

	onTextSubmitted() {
		if (!this.validateTextEntry()) return;

		this.panels.cp.onSubmit(this.panels.textEntry.text.toLowerCase());

		UiToolkitAPI.CloseAllVisiblePopups();
	}

	validateTextEntry(): boolean {
		const text = this.panels.textEntry.text.toLowerCase();
		const regex = /^[\w-]+$/;
		const legalName = regex.test(text);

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
