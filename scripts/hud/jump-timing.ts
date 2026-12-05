import { PanelHandler } from 'util/module-helpers';
import { RgbaTuple, tupleToRgbaString } from 'util/colors';
import { GamemodeCategory, GamemodeCategoryToGamemode } from 'common/web/enums/gamemode.enum';
import { CustomizerPropertyType, registerHUDCustomizerComponent } from 'common/hud-customizer';

const Colors = {
	RED: [255, 0, 0, 255] as RgbaTuple,
	GREEN: [0, 255, 0, 255] as RgbaTuple,
	DARK_RED: [80, 0, 0, 255] as RgbaTuple,
	DARK_GREEN: [0, 80, 0, 255] as RgbaTuple
};

const PREVIEW_PERF_PERCENT = 0.75;

@PanelHandler()
class JumpTimingHandler {
	readonly panels = {
		container: $<Panel>('#JumpTimingContainer'),
		earlyLabel: $<Label>('#JumpEarlyLabel'),
		lateLabel: $<Label>('#JumpLateLabel'),
		bufferedJumpZones: $<Panel>('#BufferedJumpZones'),
		scrollZones: $<Panel>('#ScrollZones'),
		earlyTimingZone: $<Panel>('#JumpEarlyZone'),
		perfectTimingZone: $<Panel>('#JumpPerfectZone'),
		lateTimingZone: $<Panel>('#JumpLateZone'),
		scrollLateZone1: $<Panel>('#ScrollLateZone1'),
		scrollLateZone2: $<Panel>('#ScrollLateZone2'),
		perfPercentLabel: $<Label>('#JumpPerfPercentLabel'),
		tickMarker: $<Panel>('#JumpTickMarker')
	};

	// Customizable
	maxEarlyTiming = 4;
	maxLateTiming = 3;
	/** Seconds */
	displayTime = 2;
	showPerfPercent = true;

	perfWindow: number;
	bufferedJumpingEnabled: boolean;
	displayStartTime = 0;
	previewing = false;

	constructor() {
		registerHUDCustomizerComponent($.GetContextPanel(), {
			name: $.Localize('#Customizer_Jump_Timing_Name'),
			resizeX: true,
			resizeY: false,
			gamemode: GamemodeCategoryToGamemode.get(GamemodeCategory.CLIMB),
			events: {
				event: 'JumpTimingDataUpdate',
				panel: this.panels.container,
				callbackFn: (jumpTiming, perfPercent) => this.onJumpTimingUpdate(jumpTiming, perfPercent)
			},
			unhandledEvents: [
				{ event: 'JumpTimingSettingChanged', callbackFn: () => this.onSettingsChanged() },
				{ event: 'HudThink', callbackFn: () => this.updateVisibility() },
				{ event: 'HudCustomizer_Opened', callbackFn: () => this.startPreview() },
				{ event: 'HudCustomizer_Closed', callbackFn: () => this.stopPreview() }
			],
			dynamicStyles: {
				earlyRange: {
					name: $.Localize('#Customizer_Jump_Timing_EarlyRange'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					settingProps: { min: 1, max: 8 },
					callbackFunc: (_, value) => (this.maxEarlyTiming = value),
					onChanged: () => this.onSettingsChanged()
				},
				lateRange: {
					name: $.Localize('#Customizer_Jump_Timing_LateRange'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					settingProps: { min: 1, max: 8 },
					callbackFunc: (_, value) => (this.maxLateTiming = value),
					onChanged: () => this.onSettingsChanged()
				},
				displayTime: {
					name: $.Localize('#Customizer_Jump_Timing_DisplayTime'),
					type: CustomizerPropertyType.SLIDER,
					settingProps: { min: 0.5, max: 5, increment: 0.1 },
					callbackFunc: (_, value) => (this.displayTime = value)
				},
				showText: {
					name: $.Localize('#Customizer_Jump_Timing_ShowText'),
					type: CustomizerPropertyType.CHECKBOX,
					// Only the labels, so their columns keep the bar's width
					targetPanel: '.bhopjump__text',
					callbackFunc: (panel, value) => panel.SetHasClass('transparent', !value)
				},
				showPerfPercent: {
					name: $.Localize('#Customizer_Jump_Timing_ShowPerfPercent'),
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => (this.showPerfPercent = value),
					onChanged: () => this.onSettingsChanged()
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
					targetPanel: ['.bhopjump__text', '.bhopjump__perf-percent'],
					styleProperty: 'fontFamily',
					valueFn: (value) => `"${value}"`
				},
				fontSize: {
					name: $.Localize('#Customizer_FontSize'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: '.bhopjump__text',
					styleProperty: 'fontSize',
					valueFn: (value) => `${value}px`,
					// The tick labels sit in fixed-width columns beside the bar
					settingProps: { min: 8, max: 32 }
				},
				fontColor: {
					name: $.Localize('#Customizer_FontColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: ['.bhopjump__text', '.bhopjump__perf-percent'],
					styleProperty: 'color'
				}
			},
			postInit: () => this.updateSettings()
		});

		this.panels.scrollLateZone1.style.backgroundColor = tupleToRgbaString(Colors.RED);
		this.panels.scrollLateZone2.style.backgroundColor = tupleToRgbaString(Colors.DARK_RED);
	}

	onSettingsChanged() {
		this.updateSettings();
		if (this.previewing) this.showPreview();
	}

	updateSettings() {
		this.perfWindow = GameInterfaceAPI.GetSettingInt('mom_mv_buffered_jump_perf_window');
		this.bufferedJumpingEnabled = GameInterfaceAPI.GetSettingInt('mom_mv_autohop_mode') === 2;

		this.panels.earlyLabel.visible = this.bufferedJumpingEnabled;
		this.panels.bufferedJumpZones.visible = this.bufferedJumpingEnabled;
		this.panels.scrollZones.visible = !this.bufferedJumpingEnabled;

		if (!this.showPerfPercent) this.panels.perfPercentLabel.visible = false;

		if (this.bufferedJumpingEnabled) {
			const maxTimingWindow = this.maxEarlyTiming + this.maxLateTiming;
			if (maxTimingWindow > 0) {
				const earlyTimingZoneWidthPercent = ((this.maxEarlyTiming - this.perfWindow) / maxTimingWindow) * 100;
				this.panels.earlyTimingZone.style.width = `${earlyTimingZoneWidthPercent}%`;

				const perfZoneWidthPercent = (this.perfWindow / maxTimingWindow) * 100;
				this.panels.perfectTimingZone.style.width = `${perfZoneWidthPercent}%`;

				const lateTimingZoneWidthPercent = (this.maxLateTiming / maxTimingWindow) * 100;
				this.panels.lateTimingZone.style.width = `${lateTimingZoneWidthPercent}%`;
			}
		}
	}

	startPreview() {
		this.previewing = true;
		this.showPreview();
	}

	stopPreview() {
		this.previewing = false;
		this.setShown(false);
	}

	showPreview() {
		// One tick early, or one tick late when scrolling
		this.onJumpTimingUpdate(this.bufferedJumpingEnabled ? -1 : 1, PREVIEW_PERF_PERCENT);
	}

	setShown(shown: boolean) {
		this.panels.container.SetHasClass('bhopjump__outer-container--hidden', !shown);
	}

	updateVisibility() {
		if (this.previewing) return;

		if (MomentumMovementAPI.GetCurrentTime() - this.displayStartTime > this.displayTime) {
			this.setShown(false);
		}
	}

	onJumpTimingUpdate(jumpTiming: number, perfPercent: float) {
		this.setShown(true);
		this.displayStartTime = MomentumMovementAPI.GetCurrentTime();

		const clampedJumpTiming = Math.max(Math.min(jumpTiming, this.maxLateTiming), -this.maxEarlyTiming);

		// Position tick marker based on jump timing
		let tickPosition: number;
		if (this.bufferedJumpingEnabled) {
			const totalRange = this.maxEarlyTiming + this.maxLateTiming;
			tickPosition = ((clampedJumpTiming + this.maxEarlyTiming) / totalRange) * 100;
		} else {
			// Scroll
			tickPosition = (clampedJumpTiming / this.maxLateTiming) * 100;
		}

		if (tickPosition < 100) {
			this.panels.tickMarker.style.marginLeft = `${tickPosition}%`;
			this.panels.tickMarker.style.horizontalAlign = 'left';
		} else {
			// Note: This is needed to prevent the tick from going past the full width of the bar
			this.panels.tickMarker.style.marginLeft = '0%';
			this.panels.tickMarker.style.horizontalAlign = 'right';
		}

		this.panels.tickMarker.visible = true;

		// Update zones based on jump timing
		if (this.bufferedJumpingEnabled) {
			if (jumpTiming < -this.perfWindow) {
				this.panels.earlyTimingZone.style.backgroundColor = tupleToRgbaString(Colors.RED);
				this.panels.perfectTimingZone.style.backgroundColor = tupleToRgbaString(Colors.DARK_GREEN);
				this.panels.lateTimingZone.style.backgroundColor = tupleToRgbaString(Colors.DARK_RED);
			} else if (jumpTiming >= -this.perfWindow && jumpTiming <= 0) {
				this.panels.earlyTimingZone.style.backgroundColor = tupleToRgbaString(Colors.DARK_RED);
				this.panels.perfectTimingZone.style.backgroundColor = tupleToRgbaString(Colors.GREEN);
				this.panels.lateTimingZone.style.backgroundColor = tupleToRgbaString(Colors.DARK_RED);
			} else {
				this.panels.earlyTimingZone.style.backgroundColor = tupleToRgbaString(Colors.DARK_RED);
				this.panels.perfectTimingZone.style.backgroundColor = tupleToRgbaString(Colors.DARK_GREEN);
				this.panels.lateTimingZone.style.backgroundColor = tupleToRgbaString(Colors.RED);
			}
		} else {
			// Scroll
			this.panels.scrollLateZone1.style.width = `${tickPosition}%`;
			this.panels.scrollLateZone2.style.width = `${100 - tickPosition}%`;
		}

		// Update jump timing labels
		if (this.bufferedJumpingEnabled) {
			this.panels.earlyLabel.text = jumpTiming < 0 ? jumpTiming : 0;
		}

		this.panels.lateLabel.text = jumpTiming > 0 ? jumpTiming : 0;

		// Display perfect jump percent
		if (!this.showPerfPercent || perfPercent < 0) {
			this.panels.perfPercentLabel.visible = false;
		} else {
			this.panels.perfPercentLabel.visible = true;
			this.panels.perfPercentLabel.SetDialogVariable('perf_percent', Math.round(perfPercent * 100).toString());
		}
	}
}
