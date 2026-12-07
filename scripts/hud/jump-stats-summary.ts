import { PanelHandler } from 'util/module-helpers';
import { CustomizerPropertyType, getTextShadowFast } from 'common/hud-customizer';
import { JumpStats, JumpStatsComponent, JumpTierColors, JumpTypeNames, jumpStatsToggle } from 'common/jump-stats';

@PanelHandler()
class JumpStatsSummaryHandler extends JumpStatsComponent {
	readonly panels = {
		cp: $.GetContextPanel<MomHudJumpStatsSummary>(),
		distance: $<Label>('#JumpStatsSummaryDistance')!
	};

	fontColor: rgbaColor = 'rgba(255, 255, 255, 1)';

	colorByTier = true;

	constructor() {
		super($<Panel>('#JumpStatsSummaryContainer')!);

		const line = (name: string) => jumpStatsToggle(`.jumpstats-summary__line--${name}`);

		this.register({
			name: $.Localize('#Customizer_Jump_Stats_Summary_Name'),
			dynamicStyles: {
				fontStyling: {
					name: $.Localize('#Customizer_FontStyling'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [{ styleID: 'font' }, { styleID: 'fontSize' }, { styleID: 'fontColor' }]
				},
				font: {
					name: $.Localize('#Customizer_Font'),
					type: CustomizerPropertyType.FONT_PICKER,
					targetPanel: '.jumpstats-summary__line',
					styleProperty: 'fontFamily',
					valueFn: (value) => `"${value}"`
				},
				fontSize: {
					name: $.Localize('#Customizer_FontSize'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: '.jumpstats-summary__line',
					styleProperty: 'fontSize',
					valueFn: (value) => `${value}px`,
					settingProps: { min: 8, max: 48 }
				},
				fontColor: {
					name: $.Localize('#Customizer_FontColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: '.jumpstats-summary__line',
					styleProperty: 'color',
					callbackFunc: (panel, value) => {
						this.fontColor = value as rgbaColor;
						panel.style.textShadowFast = getTextShadowFast(value as rgbaColor, 0.9);
					}
				},
				backgroundColor: {
					name: $.Localize('#Customizer_BackgroundColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: '.jumpstats-summary__container',
					styleProperty: 'backgroundColor'
				},
				colorByTier: {
					name: $.Localize('#Customizer_Jump_Stats_Summary_ColorByTier'),
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => (this.colorByTier = value)
				},
				...this.filterSettings(),
				lines: {
					name: $.Localize('#Customizer_Jump_Stats_ToggleStats'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [
						{ styleID: 'showJumpType' },
						{ styleID: 'showDistance' },
						{ styleID: 'showPrestrafe' },
						{ styleID: 'showStrafes' },
						{ styleID: 'showSync' },
						{ styleID: 'showMaxSpeed' },
						{ styleID: 'showSpeedGain' },
						{ styleID: 'showHeight' },
						{ styleID: 'showAirtime' }
					]
				},
				showJumpType: {
					name: $.Localize('#Customizer_Jump_Stats_Summary_ShowJumpType'),
					...line('type')
				},
				showDistance: { name: $.Localize('#Customizer_Jump_Stats_ShowDistance'), ...line('distance') },
				showPrestrafe: {
					name: $.Localize('#Customizer_Jump_Stats_Summary_ShowPrestrafe'),
					...line('prestrafe')
				},
				showStrafes: { name: $.Localize('#Customizer_Jump_Stats_ShowStrafeCount'), ...line('strafes') },
				showSync: { name: $.Localize('#Customizer_Jump_Stats_ShowStrafeSync'), ...line('sync') },
				showMaxSpeed: {
					name: $.Localize('#Customizer_Jump_Stats_ShowMaxSpeed'),
					...line('max-speed')
				},
				showSpeedGain: {
					name: $.Localize('#Customizer_Jump_Stats_Summary_ShowSpeedGain'),
					...line('speed-gain')
				},
				showHeight: { name: $.Localize('#Customizer_Jump_Stats_Summary_ShowHeight'), ...line('height') },
				showAirtime: {
					name: $.Localize('#Customizer_Jump_Stats_Summary_ShowAirtime'),
					...line('airtime')
				}
			}
		});
	}

	protected render(stats: JumpStats) {
		const cp = this.panels.cp;
		cp.SetDialogVariable('type_name', $.Localize(JumpTypeNames.get(stats.type) ?? ''));
		cp.SetDialogVariable(
			'jump_type',
			$.Localize(stats.failed ? '#JumpStats_Summary_FailedType' : '#JumpStats_Summary_Type', cp)
		);
		cp.SetDialogVariable('distance', stats.distance.toFixed(3));
		cp.SetDialogVariable('prestrafe', stats.prestrafe.toFixed(1));
		cp.SetDialogVariableInt('strafes', stats.strafeCount);
		cp.SetDialogVariable('sync', `${(stats.sync * 100).toFixed(0)}%`);
		cp.SetDialogVariable('max_speed', stats.maxSpeed.toFixed(1));
		cp.SetDialogVariable('speed_gain', (stats.maxSpeed - stats.prestrafe).toFixed(1));
		cp.SetDialogVariable('height', stats.height.toFixed(1));
		cp.SetDialogVariable('airtime', stats.airtime.toFixed(3));

		const distanceColor = (this.colorByTier && !stats.failed && JumpTierColors.get(stats.tier)) || this.fontColor;
		this.panels.distance.style.color = distanceColor;
		this.panels.distance.style.textShadowFast = getTextShadowFast(distanceColor, 0.9);
	}
}
