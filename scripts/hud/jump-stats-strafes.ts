import { PanelHandler } from 'util/module-helpers';
import { CustomizerPropertyType, getTextShadowFast } from 'common/hud-customizer';
import { JumpStats, JumpStatsComponent, StrafeKeyNames, jumpStatsToggle } from 'common/jump-stats';

/** Matches MAX_JUMPSTATS_STRAFES in C++ */
const MAX_ROWS = 18;

const COLUMNS = ['key', 'gain', 'loss', 'ticks', 'sync', 'max-speed', 'width'] as const;
type Column = (typeof COLUMNS)[number];

@PanelHandler()
class JumpStatsStrafesHandler extends JumpStatsComponent {
	readonly panels = {
		cp: $.GetContextPanel<MomHudJumpStatsStrafes>(),
		container: $<Panel>('#JumpStatsStrafesContainer')!,
		rows: $<Panel>('#JumpStatsStrafesRows')!
	};

	rows: Array<{ row: Panel; cells: Record<Column, Label> }> = [];

	constructor() {
		super($<Panel>('#JumpStatsStrafesContainer')!);

		// Rows exist before the customizer applies the column settings to them
		for (let i = 0; i < MAX_ROWS; i++) {
			const row = $.CreatePanel('Panel', this.panels.rows, '', { class: 'jumpstats-strafes__row' });
			const cells = {} as Record<Column, Label>;
			for (const column of COLUMNS) {
				cells[column] = $.CreatePanel('Label', row, '', {
					class: `jumpstats-strafes__text jumpstats-strafes__cell jumpstats-strafes__cell--${column}`
				});
			}
			this.rows.push({ row, cells });
		}

		$.CreatePanel('Label', this.panels.rows, '', {
			class: 'jumpstats-strafes__text jumpstats-strafes__line--more',
			text: '#JumpStats_Strafes_More'
		});

		const column = (name: Column) => jumpStatsToggle(`.jumpstats-strafes__cell--${name}`);
		const line = (name: string) => jumpStatsToggle(`.jumpstats-strafes__line--${name}`);

		this.register({
			name: $.Localize('#Customizer_Jump_Stats_Strafes_Name'),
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
					targetPanel: '.jumpstats-strafes__text',
					styleProperty: 'fontFamily',
					valueFn: (value) => `"${value}"`
				},
				fontSize: {
					name: $.Localize('#Customizer_FontSize'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: '.jumpstats-strafes__text',
					styleProperty: 'fontSize',
					valueFn: (value) => `${value}px`,
					settingProps: { min: 8, max: 48 }
				},
				fontColor: {
					name: $.Localize('#Customizer_FontColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: '.jumpstats-strafes__text',
					styleProperty: 'color',
					callbackFunc: (panel, value) =>
						(panel.style.textShadowFast = getTextShadowFast(value as rgbaColor, 0.9))
				},
				backgroundColor: {
					name: $.Localize('#Customizer_BackgroundColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: '.jumpstats-strafes__container',
					styleProperty: 'backgroundColor'
				},
				...this.filterSettings(),
				columns: {
					name: $.Localize('#Customizer_Jump_Stats_Strafes_Columns'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [
						{ styleID: 'showHeader' },
						{ styleID: 'showKey' },
						{ styleID: 'showGain' },
						{ styleID: 'showLoss' },
						{ styleID: 'showTicks' },
						{ styleID: 'showSync' },
						{ styleID: 'showMaxSpeed' },
						{ styleID: 'showWidth' }
					]
				},
				showHeader: {
					name: $.Localize('#Customizer_Jump_Stats_Strafes_ShowHeader'),
					...jumpStatsToggle('.jumpstats-strafes__header')
				},
				showKey: { name: $.Localize('#Customizer_Jump_Stats_Strafes_ShowKey'), ...column('key') },
				showGain: { name: $.Localize('#Customizer_ShowGain'), ...column('gain') },
				showLoss: { name: $.Localize('#Customizer_Jump_Stats_Strafes_ShowLoss'), ...column('loss') },
				showTicks: { name: $.Localize('#Customizer_Jump_Stats_Strafes_ShowTicks'), ...column('ticks') },
				showSync: { name: $.Localize('#Customizer_Jump_Stats_ShowStrafeSync'), ...column('sync') },
				showMaxSpeed: {
					name: $.Localize('#Customizer_Jump_Stats_ShowMaxSpeed'),
					...column('max-speed')
				},
				showWidth: { name: $.Localize('#Customizer_Jump_Stats_Strafes_ShowWidth'), ...column('width') },
				lines: {
					name: $.Localize('#Customizer_Jump_Stats_Strafes_Lines'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [
						{ styleID: 'showCrouched' },
						{ styleID: 'showEdge' },
						{ styleID: 'showLandEdge' },
						{ styleID: 'showBlock' }
					]
				},
				showCrouched: { name: $.Localize('#Customizer_Jump_Stats_Strafes_ShowCrouched'), ...line('crouched') },
				showEdge: { name: $.Localize('#Customizer_Jump_Stats_Strafes_ShowEdge'), ...line('edge') },
				showLandEdge: {
					name: $.Localize('#Customizer_Jump_Stats_Strafes_ShowLandEdge'),
					...jumpStatsToggle(['.jumpstats-strafes__line--land-edge', '.jumpstats-strafes__line--miss'])
				},
				showBlock: { name: $.Localize('#Customizer_Jump_Stats_Strafes_ShowBlock'), ...line('block') }
			}
		});
	}

	protected render(stats: JumpStats) {
		this.rows.forEach(({ row, cells }, i) => {
			const strafe = stats.strafes[i];
			row.SetHasClass('hide', !strafe);
			if (!strafe) return;

			cells.key.text = StrafeKeyNames.get(strafe.key) ?? '';
			cells.gain.text = strafe.gain.toFixed(1);
			cells.loss.text = strafe.loss.toFixed(1);
			cells.ticks.text = strafe.ticks.toFixed(0);
			cells.sync.text = `${(strafe.sync * 100).toFixed(0)}%`;
			cells['max-speed'].text = strafe.maxSpeed.toFixed(1);
			cells.width.text = `${strafe.width.toFixed(1)}°`;
		});

		const moreStrafes = stats.strafeCount - stats.strafes.length;

		const cp = this.panels.cp;
		cp.SetDialogVariableInt('more_strafes', moreStrafes);
		cp.SetDialogVariableInt('crouched', stats.crouchedTicks);
		cp.SetDialogVariable('edge', stats.edge.toFixed(3));
		cp.SetDialogVariable('land_edge', stats.landEdge.toFixed(3));
		cp.SetDialogVariable('miss', stats.miss.toFixed(3));
		cp.SetDialogVariableInt('block', stats.block);

		// Measurements that weren't taken stay hidden regardless of the line settings
		const container = this.panels.container;
		container.SetHasClass('jumpstats-strafes__container--no-more', moreStrafes <= 0);
		container.SetHasClass('jumpstats-strafes__container--no-crouch', stats.crouchedTicks === 0);
		container.SetHasClass('jumpstats-strafes__container--no-edge', stats.edge < 0);
		container.SetHasClass('jumpstats-strafes__container--no-land-edge', stats.landEdge < 0);
		container.SetHasClass('jumpstats-strafes__container--no-miss', stats.miss < 0);
		container.SetHasClass('jumpstats-strafes__container--no-block', stats.block <= 0);
	}
}
