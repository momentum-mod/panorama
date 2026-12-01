import { PanelHandler } from 'util/module-helpers';
import { GamemodeCategory, GamemodeCategoryToGamemode } from 'common/web/enums/gamemode.enum';

import { CustomizerPropertyType, registerHUDCustomizerComponent } from 'common/hud-customizer';
import { getTextShadowFast } from 'common/hud-customizer';

@PanelHandler()
class GrenadeCookHandler {
	readonly panels = {
		cp: $.GetContextPanel<MomHudGrenadeCookTime>(),
		cookMeter: $<ProgressBar>('#GrenadeCookMeter'),
		cookLabel: $<Label>('#GrenadeCookTime')
	};

	units = $.Localize('#Run_Stat_Unit_Second');
	isLabelEnabled: boolean;
	countDown = false;
	unfill = true;

	constructor() {
		registerHUDCustomizerComponent($.GetContextPanel(), {
			name: $.Localize('#Customizer_Conc_Cook_Time_Name'),
			resizeX: true,
			resizeY: false,
			gamemode: GamemodeCategoryToGamemode.get(GamemodeCategory.TFC),
			events: {
				event: 'HudThink',
				panel: this.panels.cp,
				callbackFn: () => this.onUpdate()
			},
			dynamicStyles: {
				countDown: {
					name: $.Localize('#Customizer_Conc_CountDown'),
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => (this.countDown = value),
					onChanged: () => this.onUpdate()
				},
				unfill: {
					name: $.Localize('#Customizer_Conc_Unfill'),
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => (this.unfill = value),
					onChanged: () => this.onUpdate()
				},
				showLabel: {
					name: $.Localize('#Customizer_ShowLabel'),
					type: CustomizerPropertyType.CHECKBOX,
					children: { styleID: 'fontStyling', showWhen: true },
					callbackFunc: (_, value) => (this.isLabelEnabled = value),
					onChanged: () => this.onUpdate()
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
					targetPanel: '.cooktime__label',
					styleProperty: 'fontFamily',
					valueFn: (value) => `"${value}"`
				},
				fontSize: {
					name: $.Localize('#Customizer_FontSize'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: '.cooktime__label',
					styleProperty: 'fontSize',
					valueFn: (value) => `${value}px`
				},
				fontColor: {
					name: $.Localize('#Customizer_FontColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: '.cooktime__label',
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
					targetPanel: '.cooktime__meter',
					styleProperty: 'borderWidth',
					valueFn: (value) => `${value}px`
				},
				borderColor: {
					name: $.Localize('#Customizer_BorderColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: '.cooktime__meter',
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
					targetPanel: '.cooktime__meter',
					styleProperty: 'borderRadius',
					valueFn: (value) => `${value}px`,
					settingProps: { min: 0, max: 10 }
				},
				fillRadius: {
					name: $.Localize('#Customizer_Fill'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: '#GrenadeCookMeter_Left',
					styleProperty: 'borderRadius',
					valueFn: (value) => `${value}px`,
					settingProps: { min: 0, max: 10 }
				},
				colors: {
					name: $.Localize('#Customizer_Colors'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [{ styleID: 'backgroundGradient' }, { styleID: 'fillGradient' }]
				},
				backgroundGradient: {
					name: $.Localize('#Customizer_Background'),
					type: CustomizerPropertyType.GRADIENT_PICKER,
					targetPanel: '.cooktime__meter',
					callbackFunc: (panel, value) => {
						const progressBarRight = panel.GetLastChild();
						panel.style.backgroundColor =
							`gradient(linear, 0% 0%, 100% 0%, from (${value[0]}), to(${value[1]}))` as color;
						progressBarRight.style.backgroundColor =
							`gradient(linear, 0% 0%, 100% 0%, from (${value[0]}), to(${value[1]}))` as color;
					}
				},
				fillGradient: {
					name: $.Localize('#Customizer_Fill'),
					type: CustomizerPropertyType.GRADIENT_PICKER,
					targetPanel: '#GrenadeCookMeter_Left',
					styleProperty: 'backgroundColor',
					valueFn: (value) => {
						return `gradient(linear, 0% 0%, 100% 0%, from (${value[0]}), to(${value[1]}))` as color;
					}
				}
			}
		});
	}

	onUpdate() {
		const cookData = MomentumWeaponAPI.GetGrenadeCookData();

		this.panels.cp.visible = cookData.hasGrenade;
		if (!cookData.hasGrenade) {
			return;
		}

		this.panels.cookMeter.value = this.unfill ? 1 - cookData.progress : cookData.progress;

		if (!this.isLabelEnabled) {
			this.panels.cookLabel.text = '';
			return;
		}

		const displayTime = this.countDown ? cookData.fuseTime - cookData.cookedTime : cookData.cookedTime;
		this.panels.cookLabel.text = `${displayTime.toFixed(2)}${this.units}`;
	}
}
