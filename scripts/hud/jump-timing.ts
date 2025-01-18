import { PanelHandler } from 'util/module-helpers';
import { RgbaTuple, tupleToRgbaString } from 'util/colors';
import { Gamemode, GamemodeCategory, GamemodeCategoryToGamemode } from 'common/web/enums/gamemode.enum';
import { CustomizerPropertyType, registerHUDCustomizerComponent } from 'common/hud-customizer';

const Colors = {
	RED: [255, 0, 0, 255] as RgbaTuple,
	GREEN: [0, 255, 0, 255] as RgbaTuple,
	DARK_RED: [80, 0, 0, 255] as RgbaTuple,
	DARK_GREEN: [0, 80, 0, 255] as RgbaTuple,
	WHITE: [255, 255, 255, 255] as RgbaTuple
};

const PREVIEW_PERF_PERCENT = 0.75;

@PanelHandler()
class JumpTimingHandler {
	readonly panels = {
		container: $<Panel>('#JumpTimingContainer'),
		bar: $<Panel>('#JumpBar'),
		earlyLabel: $<Label>('#JumpEarlyLabel'),
		lateLabel: $<Label>('#JumpLateLabel'),
		tick: $<Panel>('#JumpTick'),
		tickSign: $<Label>('#JumpTickSign'),
		tickLabel: $<Label>('#JumpTickLabel'),
		tickSignSpacer: $<Label>('#JumpTickSignSpacer'),
		bufferedJumpZones: $<Panel>('#BufferedJumpZones'),
		scrollZones: $<Panel>('#ScrollZones'),
		earlyTimingZone: $<Panel>('#JumpEarlyZone'),
		perfectTimingZone: $<Panel>('#JumpPerfectZone'),
		lateTimingZone: $<Panel>('#JumpLateZone'),
		scrollLateZone1: $<Panel>('#ScrollLateZone1'),
		scrollLateZone2: $<Panel>('#ScrollLateZone2'),
		perfPercentLabel: $<Label>('#JumpPerfPercentLabel'),
		barLine: $<Panel>('#JumpBarLine'),
		tickMarker: $<Panel>('#JumpTickMarker')
	};

	// Customizable
	showBar = true;
	maxEarlyTiming = 4;
	maxLateTiming = 3;
	barStyle: 'zones' | 'line' = 'zones';
	/** Layout pixels */
	tickWidth = 3;
	colorTick = false;
	showText = true;
	colorByTiming = false;
	timingColors = {
		perfect: 'rgba(0, 220, 80, 1)' as rgbaColor,
		nearPerfect: 'rgba(255, 170, 0, 1)' as rgbaColor,
		off: 'rgba(235, 40, 40, 1)' as rgbaColor,
		early: 'rgba(60, 150, 255, 1)' as rgbaColor
	};
	fontColor = 'rgba(255, 255, 255, 1)' as rgbaColor;
	/** Seconds */
	displayTime = 2;
	showPerfPercent = true;

	perfWindow: number;
	nearPerfWindow: number;
	bufferedJumpingEnabled: boolean;
	lastJumpTiming = 0;
	displayStartTime = 0;
	previewing = false;

	constructor() {
		registerHUDCustomizerComponent($.GetContextPanel(), {
			name: $.Localize('#Customizer_Jump_Timing_Name'),
			resizeX: true,
			resizeY: false,
			gamemode: [Gamemode.BHOP_STAMINA, ...GamemodeCategoryToGamemode.get(GamemodeCategory.CLIMB)],
			events: [
				{
					event: 'JumpTimingDataUpdate',
					panel: this.panels.container,
					callbackFn: (jumpTiming, perfPercent) => this.onJumpTimingUpdate(jumpTiming, perfPercent)
				},
				// Dispatched to this panel only, so an unhandled-event handler never sees it
				{ event: 'HudThink', panel: $.GetContextPanel(), callbackFn: () => this.updateVisibility() }
			],
			unhandledEvents: [
				{ event: 'JumpTimingSettingChanged', callbackFn: () => this.onSettingsChanged() },
				{ event: 'HudCustomizer_Opened', callbackFn: () => this.startPreview() },
				{ event: 'HudCustomizer_Closed', callbackFn: () => this.stopPreview() }
			],
			dynamicStyles: {
				showBar: {
					name: $.Localize('#Customizer_Jump_Timing_ShowBar'),
					type: CustomizerPropertyType.CHECKBOX,
					children: [
						{ styleID: 'earlyRange', showWhen: true },
						{ styleID: 'lateRange', showWhen: true },
						{ styleID: 'barStyle', showWhen: true },
						{ styleID: 'tickWidth', showWhen: true },
						{ styleID: 'colorTick', showWhen: true }
					],
					callbackFunc: (_, value) => (this.showBar = value),
					onChanged: () => this.onSettingsChanged()
				},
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
				barStyle: {
					name: $.Localize('#Customizer_Jump_Timing_BarStyle'),
					type: CustomizerPropertyType.DROPDOWN,
					options: [
						{ label: $.Localize('#Customizer_Jump_Timing_BarStyle_Zones'), value: 'zones' },
						{ label: $.Localize('#Customizer_Jump_Timing_BarStyle_Line'), value: 'line' }
					],
					callbackFunc: (_, value) => (this.barStyle = value as 'zones' | 'line'),
					onChanged: () => this.onSettingsChanged()
				},
				tickWidth: {
					name: $.Localize('#Customizer_Jump_Timing_TickWidth'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					settingProps: { min: 1, max: 10 },
					callbackFunc: (_, value) => (this.tickWidth = value),
					onChanged: () => this.onSettingsChanged()
				},
				colorTick: {
					name: $.Localize('#Customizer_Jump_Timing_ColorTick'),
					tooltip: $.Localize('#Customizer_Jump_Timing_ColorTick_Tooltip'),
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => (this.colorTick = value),
					onChanged: () => this.onSettingsChanged()
				},
				showText: {
					name: $.Localize('#Customizer_Jump_Timing_ShowText'),
					tooltip: $.Localize('#Customizer_Jump_Timing_ShowText_Tooltip'),
					type: CustomizerPropertyType.CHECKBOX,
					children: { styleID: 'colorByTiming', showWhen: true },
					callbackFunc: (_, value) => (this.showText = value),
					onChanged: () => this.onSettingsChanged()
				},
				colorByTiming: {
					name: $.Localize('#Customizer_Jump_Timing_ColorByTiming'),
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => (this.colorByTiming = value),
					onChanged: () => this.onSettingsChanged()
				},
				timingColors: {
					name: $.Localize('#Customizer_Jump_Timing_TimingColors'),
					tooltip: $.Localize('#Customizer_Jump_Timing_TimingColors_Tooltip'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [
						{ styleID: 'perfectColor' },
						{ styleID: 'nearPerfectColor' },
						{ styleID: 'offColor' },
						{ styleID: 'earlyColor' }
					]
				},
				perfectColor: {
					name: $.Localize('#Customizer_Jump_Timing_Perfect'),
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => (this.timingColors.perfect = value as rgbaColor),
					onChanged: () => this.onSettingsChanged()
				},
				nearPerfectColor: {
					name: $.Localize('#Customizer_Jump_Timing_NearPerfect'),
					tooltip: $.Localize('#Customizer_Jump_Timing_NearPerfect_Tooltip'),
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => (this.timingColors.nearPerfect = value as rgbaColor),
					onChanged: () => this.onSettingsChanged()
				},
				offColor: {
					name: $.Localize('#Customizer_Jump_Timing_Off'),
					tooltip: $.Localize('#Customizer_Jump_Timing_Off_Tooltip'),
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => (this.timingColors.off = value as rgbaColor),
					onChanged: () => this.onSettingsChanged()
				},
				earlyColor: {
					name: $.Localize('#Customizer_Jump_Timing_Early'),
					tooltip: $.Localize('#Customizer_Jump_Timing_Early_Tooltip'),
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => (this.timingColors.early = value as rgbaColor),
					onChanged: () => this.onSettingsChanged()
				},
				displayTime: {
					name: $.Localize('#Customizer_Jump_Timing_DisplayTime'),
					type: CustomizerPropertyType.SLIDER,
					settingProps: { min: 0.5, max: 5, increment: 0.1 },
					callbackFunc: (_, value) => (this.displayTime = value)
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
					styleProperty: 'color',
					callbackFunc: (_, value) => (this.fontColor = value as rgbaColor),
					onChanged: () => this.updateTickLabels()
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
		this.nearPerfWindow = GameInterfaceAPI.GetSettingInt('mom_mv_buffered_jump_near_perf_window');
		this.bufferedJumpingEnabled = GameInterfaceAPI.GetSettingInt('mom_mv_autohop_mode') === 2;

		this.panels.bar.visible = this.showBar;
		this.panels.tick.visible = !this.showBar && this.showText;
		// Hide only the bar's labels, so their columns keep the bar's width
		this.panels.earlyLabel.SetHasClass('transparent', !this.showText);
		this.panels.lateLabel.SetHasClass('transparent', !this.showText);

		this.panels.earlyLabel.visible = this.bufferedJumpingEnabled;
		const showZones = this.barStyle === 'zones';
		this.panels.bufferedJumpZones.visible = this.bufferedJumpingEnabled && showZones;
		this.panels.scrollZones.visible = !this.bufferedJumpingEnabled && showZones;
		this.panels.barLine.visible = !showZones;

		if (!this.showPerfPercent) this.panels.perfPercentLabel.visible = false;

		this.updateTickLabels();
		this.updateTickMarkerColor();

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
		this.lastJumpTiming = jumpTiming;

		if (this.showBar) this.updateBar(jumpTiming);
		this.updateTickLabels();
		this.updateTickMarkerColor();

		// Display perfect jump percent
		if (!this.showPerfPercent || perfPercent < 0) {
			this.panels.perfPercentLabel.visible = false;
		} else {
			this.panels.perfPercentLabel.visible = true;
			this.panels.perfPercentLabel.SetDialogVariable('perf_percent', Math.round(perfPercent * 100).toString());
		}
	}

	/** Early buffered jumps follow the movement penalty tiers: the perfect window, then the near-perfect window */
	getTimingColor(jumpTiming: number): rgbaColor {
		if (jumpTiming > 0) return jumpTiming === 1 ? this.timingColors.nearPerfect : this.timingColors.off;

		const earlyTicks = -jumpTiming;
		if (earlyTicks <= this.perfWindow) return this.timingColors.perfect;
		return earlyTicks <= this.nearPerfWindow ? this.timingColors.nearPerfect : this.timingColors.early;
	}

	updateTickMarkerColor() {
		this.panels.tickMarker.style.backgroundColor = this.colorTick
			? this.getTimingColor(this.lastJumpTiming)
			: tupleToRgbaString(Colors.WHITE);
	}

	updateTickLabels() {
		const jumpTiming = this.lastJumpTiming;

		this.panels.earlyLabel.text = jumpTiming < 0 ? jumpTiming : 0;
		this.panels.lateLabel.text = jumpTiming > 0 ? jumpTiming : 0;
		const sign = jumpTiming > 0 ? '+' : jumpTiming < 0 ? '-' : '';
		this.panels.tickSign.text = sign;
		this.panels.tickSignSpacer.text = sign;
		this.panels.tickLabel.text = Math.abs(jumpTiming);

		// Only the bar label holding the timing is colored
		const color = this.colorByTiming ? this.getTimingColor(jumpTiming) : this.fontColor;
		this.panels.earlyLabel.style.color = jumpTiming <= 0 ? color : this.fontColor;
		this.panels.lateLabel.style.color = jumpTiming >= 0 ? color : this.fontColor;
		this.panels.tickSign.style.color = color;
		this.panels.tickLabel.style.color = color;
	}

	/** Both edges land on whole screen pixels, or the marker's drawn width changes with its position */
	positionTickMarker(fraction: number) {
		const marker = this.panels.tickMarker;
		const track = marker.GetParent();
		const scale = track.actualuiscale_x;
		const trackWidth = track.actuallayoutwidth;
		const trackX = (track.GetPositionWithinWindow() as { x: number; y: number }).x;

		// A bar that hasn't been laid out since it was shown has no position yet
		if (!Number.isFinite(trackX) || trackWidth <= 0) {
			marker.style.width = `${this.tickWidth}px`;
			marker.style.marginLeft = `${fraction * 100}%`;
			return;
		}

		const width = Math.max(1, Math.round(this.tickWidth * scale));
		const left = Math.round(trackX + Math.min(fraction * trackWidth, trackWidth - width)) - trackX;

		marker.style.width = `${width / scale}px`;
		marker.style.marginLeft = `${left / scale}px`;
	}

	updateBar(jumpTiming: number) {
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

		this.positionTickMarker(tickPosition / 100);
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
	}
}
