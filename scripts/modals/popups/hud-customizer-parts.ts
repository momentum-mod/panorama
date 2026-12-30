import { OnPanelLoad, PanelHandler } from 'util/module-helpers';
import type { LayerParts } from 'common/hud-presets';
import { readPopupData } from 'util/functions';

export interface HudCustomizerPartsPopupData {
	title: string;
	message: string;
	okText: string;
	callback: (parts: LayerParts) => void;
}

type PartsOption = keyof typeof PartsBits;

enum PartsBits {
	position = 1 << 0,
	styles = 1 << 1,
	both = position | styles
}

/**
 * Asks which parts of a HUD component an action is for: its position, its styles, or both. Used by Reset and Apply to
 * base.
 */
@PanelHandler()
class HudCustomizerPartsHandler implements OnPanelLoad {
	readonly panels = {
		cp: $.GetContextPanel<Panel>(),
		title: $<Label>('#TitleLabel'),
		message: $<Label>('#MessageLabel'),
		okLabel: $<Label>('#OkLabel'),
		both: $<RadioButton>('#BothButton')
	};

	data?: HudCustomizerPartsPopupData;
	parts: LayerParts = { position: false, styles: false };

	onPanelLoad() {
		this.data = readPopupData<HudCustomizerPartsPopupData>(this.panels.cp);

		this.panels.title.text = this.data?.title ?? $.Localize('#Settings_General_Reset');
		this.panels.message.text = this.data?.message ?? '';
		this.panels.okLabel.text = this.data?.okText ?? $.Localize('#Common_OK');

		this.panels.both.checked = true;
		this.setParts('both');
	}

	setParts(option: PartsOption) {
		const bits = PartsBits[option];
		this.parts = {
			position: !!(bits & PartsBits.position),
			styles: !!(bits & PartsBits.styles)
		};
	}

	onOkPressed() {
		const callback = this.data?.callback;
		const parts = this.parts;
		UiToolkitAPI.CloseAllVisiblePopups();
		callback?.(parts);
	}
}
