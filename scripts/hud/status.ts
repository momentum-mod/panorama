import { PanelHandler } from 'util/module-helpers';
import { HideHud } from 'common/state';
import { TimerState } from 'common/timer';
import { TrackType } from 'common/web/enums/track-type.enum';
import { Style } from 'common/web/enums/style.enum';
import { getRunStyleName } from 'common/style';

import { CustomizerPropertyType, registerHUDCustomizerComponent } from 'common/hud-customizer';
import { getTextShadowFast } from 'common/hud-customizer';

@PanelHandler()
class HudStatusHandler {
	readonly panels = {
		cp: $.GetContextPanel<MomHudStatus>(),
		label: $<Label>('#HudStatusLabel')!
	};

	constructor() {
		$.GetContextPanel<MomHudStatus>().hiddenHUDBits = HideHud.TABMENU;

		$.RegisterForUnhandledEvent('OnObservedTimerStateChange', () => {
			this.hasTimerStateUpdated = true;
			this.update();
		});

		$.RegisterForUnhandledEvent('OnObservedTimerCheckpointProgressed', () => {
			this.hasTimerStateUpdated = true;
			this.update();
		});

		$.RegisterForUnhandledEvent('OnObservedTimerStyleChanged', () => {
			this.hasTimerStateUpdated = true;
			this.update();
		});

		$.RegisterForUnhandledEvent('OnObservedTimerReplaced', () => {
			// Don't show savestate stuff if we start watching replay/specing
			// Though note you don't get savestate stuff back on exiting replay/specing
			// until you do savestate stuff again - don't have a good solution to that.
			this.saveStatesActive = false;
			this.update();
		});

		$.RegisterForUnhandledEvent('OnMomentumPlayerPracticeModeStateChange', (enabled) => {
			this.inPracticeMode = enabled;
			this.update();
		});

		// Called when savestates added, removed, all removed, teleported to, menu closed
		$.RegisterForUnhandledEvent('OnSaveStateUpdate', (count, current, usingMenu) => {
			// usingMenu has very specific behaviour; defaults to false,
			// set true when you teleport to a saveloc (incl with console command), not on saveloc ceration
			// set false when menu is closed, and on level shutdown
			//
			// So toggling whether we show savestate info in status based on this is okay - presumably intended.
			// It becomes enabled until you actually teleport to a savestate,
			// then stays enabled until menu closes or level changes.
			this.saveStatesActive = usingMenu;
			this.saveStateCount = count;
			this.saveStateCurrent = current + 1; // need 1-indexing for display

			this.update();
		});

		$.RegisterForUnhandledEvent('LevelInitPostEntity', () => {
			this.saveStatesActive = false;
			this.inPracticeMode = false;
			this.update();
		});

		registerHUDCustomizerComponent($.GetContextPanel(), {
			name: $.Localize('#Customizer_Status_Name'),
			resizeX: true,
			resizeY: false,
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
					targetPanel: '.hudstatus__label',
					styleProperty: 'fontFamily',
					valueFn: (value) => `"${value}"`
				},
				fontSize: {
					name: $.Localize('#Customizer_FontSize'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: '.hudstatus__label',
					styleProperty: 'fontSize'
				},
				fontColor: {
					name: $.Localize('#Customizer_FontColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: '.hudstatus__label',
					styleProperty: 'color',
					callbackFunc: (panel, value) =>
						(panel.style.textShadowFast = getTextShadowFast(value as rgbaColor, 0.675))
				},
				backgroundColor: {
					name: $.Localize('#Customizer_BackgroundColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: '.hudstatus',
					styleProperty: 'backgroundColor'
				},
				alignText: {
					name: $.Localize('#Customizer_AlignText'),
					type: CustomizerPropertyType.DROPDOWN,
					options: [
						{ label: 'Left', value: 'left' },
						{ label: 'Center', value: 'center' },
						{ label: 'Right', value: 'right' }
					],
					targetPanel: '.hudstatus',
					styleProperty: 'horizontalAlign'
				}
			}
		});
	}

	saveStatesActive = false;
	saveStateCount = 0;
	saveStateCurrent = 0;

	inPracticeMode = false;

	// Whether timer state has changed at all. Starting false means we won't show timer
	// status at all until you first enter a start zone. Avoids map with no zones showing
	// "Timer Disabled" all the time, or when starting in the spawn area of a map.
	hasTimerStateUpdated = false;

	update() {
		const strings = this.hasTimerStateUpdated ? [this.getTimerText()] : [];

		if (this.saveStatesActive) {
			strings.unshift(`${this.strs.saveState} ${this.saveStateCurrent}/${this.saveStateCount}`);
		}

		if (this.inPracticeMode) {
			strings.unshift(this.strs.practiceMode);
		}

		this.panels.cp.SetHasClass(
			'hudstatus--hidden',
			!this.saveStatesActive && !this.inPracticeMode && !this.hasTimerStateUpdated
		);

		this.panels.label.text = strings.join(' | ');
	}

	private getTimerText(): string {
		const { state, trackId, segmentsCount, segmentCheckpointsCount, majorNum, minorNum, style } =
			MomentumTimerAPI.GetObservedTimerStatus();

		const gamemode = GameModeAPI.GetCurrentGameMode();
		const segmentTerm = $.Localize(GameModeAPI.GetGameModeSegmentToken(gamemode));
		const checkpointTerm = $.Localize(GameModeAPI.GetGameModeCheckpointToken(gamemode));

		if (state === TimerState.DISABLED) {
			return this.strs.disabled;
		}

		// Timer has been interacted with if it's not disabled
		this.hasTimerStateUpdated = true;

		if (state === TimerState.PRIMED) {
			let str = this.strs.primed + ' | ';
			if (trackId.type === TrackType.MAIN) {
				str += this.strs.mainTrack;
			} else if (trackId.type === TrackType.STAGE) {
				str += `${segmentTerm} ${trackId.number}`;
			} else {
				str += `${this.strs.bonus} ${trackId.number}`;
			}

			if (style !== Style.NORMAL) {
				str += ` | ${$.Localize(getRunStyleName(style))}`;
			}

			return str;
		}

		if (state === TimerState.FINISHED) {
			return this.strs.finished;
		}

		// Use the subsegment count as the checkpoint number if checkpoints aren't ordered
		const splits = MomentumTimerAPI.GetObservedTimerRunSplits();

		let checkpointNum: number;
		const segment = splits.segments?.[majorNum - 1];
		if (segment) {
			checkpointNum = segment.checkpointsOrdered ? minorNum : segment.subsegments.length;
		} else {
			// If a start zone and cancel zone are very close together, it's possible that OnObservedTimerStateChange
			// fires multiple times in one tick, first for timer starting, then for cancelling. But the splits networked
			// to the client are the same for both, i.e. no segments, because the timer disabling cleared them.
			// If that happens, just let checkpointNum be 1 -- the only time this should ever happen is if we just left
			// a start zone.
			checkpointNum = 1;
		}

		// state is TimerState.RUNNING
		let str = '';
		if (trackId.type === TrackType.MAIN) {
			if (segmentsCount === 1) {
				str =
					segmentCheckpointsCount > 1 ? `${checkpointTerm} ${checkpointNum}/${segmentCheckpointsCount}` : '';
			} else {
				str =
					segmentCheckpointsCount > 1
						? `${segmentTerm} ${majorNum}/${segmentsCount} | ${checkpointTerm} ${checkpointNum}/${segmentCheckpointsCount}`
						: `${segmentTerm} ${majorNum}/${segmentsCount}`;
			}
		} else if (trackId.type === TrackType.STAGE) {
			str =
				segmentCheckpointsCount > 1
					? `${segmentTerm} ${trackId.number} | ${checkpointTerm} ${checkpointNum}/${segmentCheckpointsCount}`
					: `${segmentTerm} ${trackId.number}`;
		} else {
			// Bonus
			str =
				segmentCheckpointsCount > 1
					? `${this.strs.bonus} ${trackId.number} | ${checkpointTerm} ${checkpointNum}/${segmentCheckpointsCount}`
					: `${this.strs.bonus} ${trackId.number}`;
		}

		if (style !== Style.NORMAL) {
			str += ` | ${$.Localize(getRunStyleName(style))}`;
		}

		return str;
	}

	// Cache strings to save endless $.Localize calls
	readonly strs = {
		disabled: $.Localize('#Timer_Disabled'),
		primed: $.Localize('#Timer_Primed'),
		finished: $.Localize('#Timer_Finished'),
		mainTrack: $.Localize('#Timer_Main_Track'),
		bonus: $.Localize('#Timer_Bonus'),
		saveState: $.Localize('#Timer_SaveState'),
		practiceMode: $.Localize('#Timer_PracticeMode')
	};
}
