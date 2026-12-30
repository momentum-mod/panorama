import { OnPanelLoad, PanelHandler } from 'util/module-helpers';
import { SpeedometerDispNames, SpeedometerType } from 'common/speedometer';
import * as Enum from 'util/enum';

export interface SpeedometerSelectData {
	speedometerNames: string[];
	onSubmit: (type: SpeedometerType, name: string) => void;
}

@PanelHandler()
class SpeedometerSelectPopupHandler implements OnPanelLoad {
	readonly panels = {
		cp: $.GetContextPanel<Panel & SpeedometerSelectData>(),
		container: $<Panel>('#SpeedometerSelectContainer'),
		textEntry: $<TextEntry>('#SpeedometerName'),
		invalidName: $<Label>('#InvalidNameLabel')
	};

	selected = 0;

	onPanelLoad() {
		this.panels.invalidName.visible = false;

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

		this.panels.cp.onSubmit(this.selected, this.panels.textEntry.text);
		UiToolkitAPI.CloseAllVisiblePopups();
	}

	validateSpeedometerNames() {
		const text = this.panels.textEntry.text;

		return !(
			text === '' ||
			text.includes(',') ||
			this.panels.cp.speedometerNames.some((name) => text.toUpperCase() === name.toUpperCase())
		);
	}

	invalidNameSubmitted() {
		this.panels.invalidName.visible = true;
	}

	onAddButtonPressed() {
		this.panels.textEntry.Submit();
	}
}
