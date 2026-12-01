import { PanelHandler } from 'util/module-helpers';
import { Gamemode } from 'common/web/enums/gamemode.enum';
import { rgbaStringToTuple } from 'util/colors';

import { CustomizerPropertyType, registerHUDCustomizerComponent, getTextShadowFast } from 'common/hud-customizer';

enum QuadReloadStyle {
	BAR = 'bar',
	RING = 'ring'
}

enum QuadReloadLabelMode {
	REMAINING_TIME = 0,
	AMMO = 1,
	REMAINING_TIME_AND_AMMO = 2,
	HIDE = 3
}

@PanelHandler()
class QuadReloadHandler {
	readonly panels = {
		cp: $.GetContextPanel(),
		reloadContainer: $<Panel>('#QuadReloadContainer'),
		reloadMeter: $<ProgressBar>('#QuadReloadMeter'),
		reloadFill: $<Panel>('#QuadReloadMeter_Left'),
		reloadLabel: $<Label>('#QuadReloadLabel'),
		ring: $<Panel>('#QuadReloadRing'),
		ringBackground: $<Image>('#QuadReloadRingBackground'),
		ringMeter: $<Image>('#QuadReloadRingMeter'),
		ringLabel: $<Label>('#QuadReloadRingLabel')
	};

	units = $.Localize('#Run_Stat_Unit_Second');
	style = QuadReloadStyle.RING;
	unfill = false;
	ringUnfill = false;
	labelMode = QuadReloadLabelMode.REMAINING_TIME;
	ringLabelMode = QuadReloadLabelMode.REMAINING_TIME;
	fontColor = 'rgba(255, 255, 255, 1)';
	ringFontColor = 'rgba(255, 255, 255, 1)';

	// Bar style
	slowReloadGradient = 'rgba(0, 0, 0, 0)';
	fastReloadGradient = 'rgba(0, 0, 0, 0)';

	// Ring style
	slowReloadColor = 'rgba(24, 150, 211, 1)';
	fastReloadColor = 'rgba(255, 106, 106, 1)';
	colorLabel = false;

	// Caches so styles are only touched when something actually changes
	lastMeterColor = '';
	lastLabelColor = '';

	constructor() {
		const labelModeOptions = [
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
			},
			{
				label: $.Localize('#Customizer_QuadReload_LabelMode_Hide'),
				value: QuadReloadLabelMode.HIDE.toString()
			}
		];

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
				style: {
					name: $.Localize('#Customizer_QuadReload_Style'),
					type: CustomizerPropertyType.DROPDOWN,
					options: [
						{ label: $.Localize('#Customizer_QuadReload_Style_Ring'), value: QuadReloadStyle.RING },
						{ label: $.Localize('#Customizer_QuadReload_Style_Bar'), value: QuadReloadStyle.BAR }
					],
					children: [
						{ styleID: 'ringSize', showWhen: QuadReloadStyle.RING },
						{ styleID: 'ringUnfill', showWhen: QuadReloadStyle.RING },
						{ styleID: 'ringLabelMode', showWhen: QuadReloadStyle.RING },
						{ styleID: 'colorLabel', showWhen: QuadReloadStyle.RING },
						{ styleID: 'ringFontStyling', showWhen: QuadReloadStyle.RING },
						{ styleID: 'ringColors', showWhen: QuadReloadStyle.RING },
						{ styleID: 'unfill', showWhen: QuadReloadStyle.BAR },
						{ styleID: 'labelMode', showWhen: QuadReloadStyle.BAR },
						{ styleID: 'fontStyling', showWhen: QuadReloadStyle.BAR },
						{ styleID: 'borderStyling', showWhen: QuadReloadStyle.BAR },
						{ styleID: 'colors', showWhen: QuadReloadStyle.BAR }
					],
					callbackFunc: (_, value) => {
						this.style = value === QuadReloadStyle.BAR ? QuadReloadStyle.BAR : QuadReloadStyle.RING;
						this.panels.reloadContainer.visible = this.style === QuadReloadStyle.BAR;
						this.panels.ring.visible = this.style === QuadReloadStyle.RING;
						this.invalidateCaches();
					},
					onChanged: () => this.updateReloadState()
				},
				unfill: {
					name: $.Localize('#Customizer_Conc_Unfill'),
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => (this.unfill = value),
					onChanged: () => this.updateReloadState()
				},
				labelMode: {
					name: $.Localize('#Customizer_QuadReload_LabelMode'),
					type: CustomizerPropertyType.DROPDOWN,
					options: labelModeOptions,
					callbackFunc: (_, value) => {
						this.labelMode = +value;
						this.panels.reloadLabel.style.visibility =
							this.labelMode === QuadReloadLabelMode.HIDE ? 'collapse' : 'visible';
					},
					onChanged: () => this.updateReloadState()
				},
				ringSize: {
					name: $.Localize('#Customizer_Size'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => {
						this.panels.ringBackground.SetSvgTextureSize(value, value);
						this.panels.ringMeter.SetSvgTextureSize(value, value);

						this.panels.ring.style.width = `${value}px`;
						this.panels.ring.style.height = `${value}px`;
					}
				},
				ringLabelMode: {
					name: $.Localize('#Customizer_QuadReload_LabelMode'),
					type: CustomizerPropertyType.DROPDOWN,
					options: labelModeOptions,
					callbackFunc: (_, value) => {
						this.ringLabelMode = +value;
						this.panels.ringLabel.style.visibility =
							this.ringLabelMode === QuadReloadLabelMode.HIDE ? 'collapse' : 'visible';
					},
					onChanged: () => this.updateReloadState()
				},
				ringUnfill: {
					name: $.Localize('#Customizer_Conc_Unfill'),
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => (this.ringUnfill = value),
					onChanged: () => this.updateReloadState()
				},
				colorLabel: {
					name: $.Localize('#Customizer_QuadReload_ColorLabel'),
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => {
						this.colorLabel = value;
						this.invalidateCaches();
					},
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
					targetPanel: '#QuadReloadLabel',
					styleProperty: 'fontFamily',
					valueFn: (value) => `"${value}"`
				},
				fontSize: {
					name: $.Localize('#Customizer_FontSize'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: '#QuadReloadLabel',
					styleProperty: 'fontSize',
					valueFn: (value) => `${value}px`
				},
				fontColor: {
					name: $.Localize('#Customizer_FontColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => {
						this.fontColor = value;
						this.invalidateCaches();
					},
					onChanged: () => this.updateReloadState()
				},

				// Bar style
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
					callbackFunc: (_, value) => {
						this.slowReloadGradient = `gradient(linear, 0% 0%, 100% 0%, from (${value[0]}), to(${value[1]}))`;
					},
					onChanged: () => this.updateReloadState()
				},
				fastReloadGradient: {
					name: $.Localize('#Customizer_QuadReload_FastReloadGradient'),
					type: CustomizerPropertyType.GRADIENT_PICKER,
					callbackFunc: (_, value) => {
						this.fastReloadGradient = `gradient(linear, 0% 0%, 100% 0%, from (${value[0]}), to(${value[1]}))`;
					},
					onChanged: () => this.updateReloadState()
				},

				// Ring style
				ringFontStyling: {
					name: $.Localize('#Customizer_FontStyling'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [{ styleID: 'ringFont' }, { styleID: 'ringFontSize' }, { styleID: 'ringFontColor' }]
				},
				ringFont: {
					name: $.Localize('#Customizer_Font'),
					type: CustomizerPropertyType.FONT_PICKER,
					targetPanel: '#QuadReloadRingLabel',
					styleProperty: 'fontFamily',
					valueFn: (value) => `"${value}"`
				},
				ringFontSize: {
					name: $.Localize('#Customizer_FontSize'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: '#QuadReloadRingLabel',
					styleProperty: 'fontSize',
					valueFn: (value) => `${value}px`
				},
				ringFontColor: {
					name: $.Localize('#Customizer_FontColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => {
						this.ringFontColor = value;
						this.invalidateCaches();
					},
					onChanged: () => this.updateReloadState()
				},
				ringColors: {
					name: $.Localize('#Customizer_Colors'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [
						{ styleID: 'ringBackgroundColor' },
						{ styleID: 'slowReloadColor' },
						{ styleID: 'fastReloadColor' }
					]
				},
				ringBackgroundColor: {
					name: $.Localize('#Customizer_Background'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: '.quadreload-ring__background',
					callbackFunc: (panel, value) => this.setImageColor(panel as Image, value)
				},
				slowReloadColor: {
					name: $.Localize('#Customizer_QuadReload_SlowReloadGradient'),
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => {
						this.slowReloadColor = value;
						this.invalidateCaches();
					},
					onChanged: () => this.updateReloadState()
				},
				fastReloadColor: {
					name: $.Localize('#Customizer_QuadReload_FastReloadGradient'),
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => {
						this.fastReloadColor = value;
						this.invalidateCaches();
					},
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

		if (this.style === QuadReloadStyle.RING) {
			const progress = this.ringUnfill ? 1 - data.progress : data.progress;
			const fill = +(Math.min(Math.max(progress, 0), 1) * 360).toFixed(2) - 360;
			this.panels.ringMeter.style.clip = `radial(50% 50%, 0deg, ${fill}deg)`;

			const meterColor = data.firstReloadInCycle ? this.slowReloadColor : this.fastReloadColor;
			if (meterColor !== this.lastMeterColor) {
				this.lastMeterColor = meterColor;
				this.setImageColor(this.panels.ringMeter, meterColor);
			}

			this.setLabelColor(this.panels.ringLabel, this.colorLabel ? meterColor : this.ringFontColor);
			this.panels.ringLabel.text = this.getLabelText(data, this.ringLabelMode);
		} else {
			this.panels.reloadMeter.value = this.unfill ? 1 - data.progress : data.progress;
			this.panels.reloadFill.style.backgroundColor = (
				data.firstReloadInCycle ? this.slowReloadGradient : this.fastReloadGradient
			) as color;

			this.setLabelColor(this.panels.reloadLabel, this.fontColor);
			this.panels.reloadLabel.text = this.getLabelText(data, this.labelMode);
		}
	}

	setImageColor(image: Image, color: string) {
		const [r, g, b, alpha] = rgbaStringToTuple(color as rgbaColor);
		image.style.washColor = `rgb(${r}, ${g}, ${b})`;
		image.style.opacity = alpha / 255;
	}

	setLabelColor(label: Label, color: string) {
		if (color === this.lastLabelColor) return;
		this.lastLabelColor = color;

		label.style.color = color;
		label.style.textShadowFast = getTextShadowFast(color as rgbaColor, 0.9);
	}

	invalidateCaches() {
		this.lastMeterColor = '';
		this.lastLabelColor = '';
	}

	getLabelText(data: MomentumWeaponAPI.QuadReloadData, mode: QuadReloadLabelMode) {
		const time = `${data.timeRemaining.toFixed(2)}${this.units}`;
		const ammo = `${data.ammo === -1 ? '∞' : data.ammo} / ${data.clipSize}`;

		switch (mode) {
			case QuadReloadLabelMode.HIDE:
				return '';
			case QuadReloadLabelMode.AMMO:
				return ammo;
			case QuadReloadLabelMode.REMAINING_TIME_AND_AMMO:
				return `${time} (${ammo})`;
			default:
				return time;
		}
	}
}
