import { PanelHandler } from 'util/module-helpers';
import { Gamemode } from 'common/web/enums/gamemode.enum';

import { CustomizerPropertyType, registerHUDCustomizerComponent, getTextShadowFast } from 'common/hud-customizer';

enum QuadReloadLabelMode {
	REMAINING_TIME = 0,
	AMMO = 1,
	REMAINING_TIME_AND_AMMO = 2
}

@PanelHandler()
class QuadReloadHandler {
	readonly panels = {
		cp: $.GetContextPanel(),
		reloadContainer: $<Panel>('#QuadReloadContainer'),
		reloadMeter: $<ProgressBar>('#QuadReloadMeter'),
		reloadFill: $<Panel>('#QuadReloadMeter_Left'),
		reloadLabel: $<Label>('#QuadReloadLabel')
	};

	units = $.Localize('#Run_Stat_Unit_Second');
	unfill = false;
	labelMode = QuadReloadLabelMode.REMAINING_TIME;
	slowReloadGradient = 'rgba(0, 0, 0, 0)';
	fastReloadGradient = 'rgba(0, 0, 0, 0)';

	constructor() {
		registerHUDCustomizerComponent($.GetContextPanel(), {
			name: $.Localize('#Customizer_QuadReload_Name'),
			resizeX: true,
			resizeY: false,
			gamemode: Gamemode.QUAD,
			events: [
				{
					event: 'HudThink',
					panel: this.panels.cp,
					callbackFn: () => this.updateReloadState()
				}
			],
			dynamicStyles: {
				unfill: {
					name: $.Localize('#Customizer_Conc_Unfill'),
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => (this.unfill = value),
					onChanged: () => this.updateReloadState()
				},
				labelMode: {
					name: $.Localize('#Customizer_QuadReload_LabelMode'),
					type: CustomizerPropertyType.DROPDOWN,
					options: [
						{
							label: $.Localize('#Customizer_QuadReload_LabelMode_RemainingTime'),
							value: QuadReloadLabelMode.REMAINING_TIME.toString()
						},
						{
							label: $.Localize('#Customizer_QuadReload_LabelMode_Ammo'),
							value: QuadReloadLabelMode.AMMO.toString()
						},
						{
							label: $.Localize('#Customizer_QuadReload_LabelMode_RemainingTimeAndAmmo'),
							value: QuadReloadLabelMode.REMAINING_TIME_AND_AMMO.toString()
						}
					],
					callbackFunc: (_, value) => (this.labelMode = +value),
					onChanged: () => this.updateReloadState()
				},
				fontStyling: {
					name: $.Localize('#Customizer_FontStyling'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [{ styleID: 'font' }, { styleID: 'fontSize' }, { styleID: 'fontColor' }]
				},
				font: {
					name: $.Localize('#Customizer_Font'),
					type: CustomizerPropertyType.FONT_PICKER,
					targetPanel: '.quadreload__label',
					styleProperty: 'fontFamily',
					valueFn: (value) => `"${value}"`
				},
				fontSize: {
					name: $.Localize('#Customizer_FontSize'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: '.quadreload__label',
					styleProperty: 'fontSize',
					valueFn: (value) => `${value}px`
				},
				fontColor: {
					name: $.Localize('#Customizer_FontColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: '.quadreload__label',
					styleProperty: 'color',
					callbackFunc: (panel, value) => {
						panel.style.textShadowFast = getTextShadowFast(value as rgbaColor, 0.9);
					}
				},
				borderStyling: {
					name: $.Localize('#Customizer_BorderStyling'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [{ styleID: 'borderWidth' }, { styleID: 'borderColor' }, { styleID: 'borderRadius' }]
				},
				borderWidth: {
					name: $.Localize('#Customizer_BorderWidth'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: '.quadreload__meter',
					styleProperty: 'borderWidth',
					valueFn: (value) => `${value}px`
				},
				borderColor: {
					name: $.Localize('#Customizer_BorderColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: '.quadreload__meter',
					styleProperty: 'borderColor'
				},
				borderRadius: {
					name: $.Localize('#Customizer_BorderRadius'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [{ styleID: 'backgroundRadius' }, { styleID: 'fillRadius' }]
				},
				backgroundRadius: {
					name: $.Localize('#Customizer_Background'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: '.quadreload__meter',
					styleProperty: 'borderRadius',
					valueFn: (value) => `${value}px`,
					settingProps: { min: 0, max: 10 }
				},
				fillRadius: {
					name: $.Localize('#Customizer_Fill'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: '#QuadReloadMeter_Left',
					styleProperty: 'borderRadius',
					valueFn: (value) => `${value}px`,
					settingProps: { min: 0, max: 10 }
				},
				colors: {
					name: $.Localize('#Customizer_Colors'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [
						{ styleID: 'backgroundGradient' },
						{ styleID: 'slowReloadGradient' },
						{ styleID: 'fastReloadGradient' }
					]
				},
				backgroundGradient: {
					name: $.Localize('#Customizer_Background'),
					type: CustomizerPropertyType.GRADIENT_PICKER,
					targetPanel: '.quadreload__meter',
					callbackFunc: (panel, value) => {
						const progressBarRight = panel.GetLastChild();
						panel.style.backgroundColor =
							`gradient(linear, 0% 0%, 100% 0%, from (${value[0]}), to(${value[1]}))` as color;
						progressBarRight.style.backgroundColor =
							`gradient(linear, 0% 0%, 100% 0%, from (${value[0]}), to(${value[1]}))` as color;
					}
				},
				slowReloadGradient: {
					name: $.Localize('#Customizer_QuadReload_SlowReloadGradient'),
					type: CustomizerPropertyType.GRADIENT_PICKER,
					callbackFunc: (_, value) =>
						(this.slowReloadGradient = `gradient(linear, 0% 0%, 100% 0%, from (${value[0]}), to(${value[1]}))`),
					onChanged: () => this.updateReloadState()
				},
				fastReloadGradient: {
					name: $.Localize('#Customizer_QuadReload_FastReloadGradient'),
					type: CustomizerPropertyType.GRADIENT_PICKER,
					callbackFunc: (_, value) =>
						(this.fastReloadGradient = `gradient(linear, 0% 0%, 100% 0%, from (${value[0]}), to(${value[1]}))`),
					onChanged: () => this.updateReloadState()
				}
			}
		});
	}

	updateReloadState() {
		const data = MomentumWeaponAPI.GetQuadReloadData();
		if (!data.hasLauncher) {
			this.panels.cp.visible = false;
			return;
		}
		this.panels.cp.visible = true;

		this.panels.reloadMeter.value = this.unfill ? 1 - data.progress : data.progress;
		this.panels.reloadFill.style.backgroundColor = (
			data.firstReloadInCycle ? this.slowReloadGradient : this.fastReloadGradient
		) as color;
		this.panels.reloadLabel.text = this.getLabelText(data);
	}

	getLabelText(data: MomentumWeaponAPI.QuadReloadData) {
		const time = `${data.timeRemaining.toFixed(2)}${this.units}`;
		const ammo = `${data.ammo === -1 ? '∞' : data.ammo} / ${data.clipSize}`;

		switch (this.labelMode) {
			case QuadReloadLabelMode.AMMO:
				return ammo;
			case QuadReloadLabelMode.REMAINING_TIME_AND_AMMO:
				return `${time} (${ammo})`;
			default:
				return time;
		}
	}
}
