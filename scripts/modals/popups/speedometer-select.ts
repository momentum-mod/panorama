import { OnPanelLoad, PanelHandler } from 'util/module-helpers';
import { SpeedometerDispNames, SpeedometerType } from 'common/speedometer';
import * as Enum from 'util/enum';
import { readPopupData } from 'util/functions';

export interface SpeedometerSelectPopupData {
	speedometerNames: string[];
	callback: (type: SpeedometerType, name: string) => void;
}

@PanelHandler()
class SpeedometerSelectPopupHandler implements OnPanelLoad {
	readonly panels = {
		container: $<Panel>('#SpeedometerSelectContainer'),
		textEntry: $<TextEntry>('#SpeedometerName'),
		invalidName: $<Label>('#InvalidNameLabel')
	};

	selected = 0;
	data?: SpeedometerSelectPopupData;

	onPanelLoad() {
		this.panels.invalidName.visible = false;
		this.data = readPopupData<SpeedometerSelectPopupData>($.GetContextPanel());

		for (const typeNum of Enum.fastValuesNumeric(SpeedometerType)) {
			const speedometer = $.CreatePanel('Panel', this.panels.container, '');
			speedometer.LoadLayoutSnippet('speedometer-radiobutton');
			speedometer.FindChildInLayoutFile<Label>('SpeedometerBtnLabel').text = $.Localize(
				SpeedometerDispNames.get(typeNum)
			);

			const radioBtn = speedometer.FindChildInLayoutFile<RadioButton>('SpeedometerRadioBtn');
			radioBtn.SetPanelEvent('onactivate', () => (this.selected = typeNum));

			// select overall velocity by default
			if (typeNum === SpeedometerType.OVERALL_VELOCITY) {
				radioBtn.SetSelected(true);
			}
		}
	}

	onTextSubmitted() {
		if (!this.validateSpeedometerNames()) {
			this.panels.invalidName.visible = true;
			return;
		}

		const selected = this.selected;
		const name = this.panels.textEntry.text;
		const callback = this.data?.callback;
		UiToolkitAPI.CloseAllVisiblePopups();
		callback?.(selected, name);
	}

	validateSpeedometerNames() {
		const text = this.panels.textEntry.text;
		const existing = this.data?.speedometerNames ?? [];

		return !(text === '' || existing.some((name) => text.toUpperCase() === name.toUpperCase()));
	}

	invalidNameSubmitted() {
		this.panels.invalidName.visible = true;
	}

	onAddButtonPressed() {
		this.panels.textEntry.Submit();
	}
}
