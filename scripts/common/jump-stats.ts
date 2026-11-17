import {
	CustomizerComponentProperties,
	CustomizerPropertyType,
	getHudCustomizer,
	registerHUDCustomizerComponent
} from 'common/hud-customizer';
import { GamemodeCategory, GamemodeCategoryToGamemode } from 'common/web/enums/gamemode.enum';

/** Mirrors MomJumpType in C++ */
export enum JumpType {
	UNKNOWN = 0,
	LONG_JUMP = 1,
	HIGH_JUMP = 2,
	COUNT_JUMP = 3,
	DOUBLE_COUNT_JUMP = 4,
	MULTI_COUNT_JUMP = 5,
	DROP_COUNT_JUMP = 6,
	WEIRD_JUMP = 7,
	BHOP_JUMP = 8,
	STANDUP_BHOP_JUMP = 9,
	DROP_BHOP_JUMP = 10,
	STANDUP_DROP_BHOP_JUMP = 11,
	BUNNYHOP = 12,
	MULTI_BUNNYHOP = 13
}

/** Mirrors MomStrafeKey in C++ */
export enum StrafeKey {
	NONE = 0,
	LEFT = 1,
	RIGHT = 2,
	FORWARD = 3,
	BACK = 4
}

export interface StrafeStats {
	turnedRight: boolean;
	/** Move key held for most of the strafe */
	key: StrafeKey;
	ticks: int32;
	/** Fraction of ticks that gained speed, 0 to 1 */
	sync: float;
	gain: float;
	loss: float;
	maxSpeed: float;
	/** Degrees of view yaw turned */
	width: float;
}

export interface JumpStats {
	type: JumpType;
	/** Dropped below the takeoff height short of the landing block */
	failed: boolean;
	/** Rank of the distance for the jump type and gamemode, 0 below the lowest, up to {@link MAX_JUMP_TIER} */
	tier: int32;
	/** Horizontal takeoff to landing (or to where a failed jump dropped below takeoff) plus the hull width */
	distance: float;
	prestrafe: float;
	maxSpeed: float;
	height: float;
	/** Landing height minus takeoff height */
	offset: float;
	/** Seconds */
	airtime: float;
	/** Fraction of air ticks that gained speed, 0 to 1 */
	sync: float;
	crouchedTicks: int32;
	deadAirTicks: int32;
	/** All strafes, including any past the end of {@link strafes} */
	strafeCount: int32;
	/** -1 when not measured */
	edge: float;
	/** -1 when not measured */
	landEdge: float;
	/** How far a failed jump's hull fell short of the landing lip; -1 when not measured */
	miss: float;
	/** 0 when not measured */
	block: int32;
	strafes: StrafeStats[];
}

export const JumpTypeNames: ReadonlyMap<JumpType, string> = new Map([
	[JumpType.LONG_JUMP, '#JumpStats_Type_LongJump'],
	[JumpType.HIGH_JUMP, '#JumpStats_Type_HighJump'],
	[JumpType.COUNT_JUMP, '#JumpStats_Type_CountJump'],
	[JumpType.DOUBLE_COUNT_JUMP, '#JumpStats_Type_DoubleCountJump'],
	[JumpType.MULTI_COUNT_JUMP, '#JumpStats_Type_MultiCountJump'],
	[JumpType.DROP_COUNT_JUMP, '#JumpStats_Type_DropCountJump'],
	[JumpType.WEIRD_JUMP, '#JumpStats_Type_WeirdJump'],
	[JumpType.BHOP_JUMP, '#JumpStats_Type_BhopJump'],
	[JumpType.STANDUP_BHOP_JUMP, '#JumpStats_Type_StandupBhopJump'],
	[JumpType.DROP_BHOP_JUMP, '#JumpStats_Type_DropBhopJump'],
	[JumpType.STANDUP_DROP_BHOP_JUMP, '#JumpStats_Type_StandupDropBhopJump'],
	[JumpType.BUNNYHOP, '#JumpStats_Type_Bunnyhop'],
	[JumpType.MULTI_BUNNYHOP, '#JumpStats_Type_MultiBunnyhop']
]);

/** Mirrors MAX_JUMPSTATS_TIER in C++ */
export const MAX_JUMP_TIER = 6;

export const JumpTierColors: ReadonlyMap<int32, rgbaColor> = new Map([
	[1, 'rgba(180, 180, 180, 1)'],
	[2, 'rgba(90, 160, 255, 1)'],
	[3, 'rgba(76, 217, 100, 1)'],
	[4, 'rgba(224, 72, 72, 1)'],
	[5, 'rgba(255, 204, 51, 1)'],
	[6, 'rgba(218, 112, 214, 1)']
]);

export const StrafeKeyNames: ReadonlyMap<StrafeKey, string> = new Map([
	[StrafeKey.NONE, '-'],
	[StrafeKey.LEFT, 'A'],
	[StrafeKey.RIGHT, 'D'],
	[StrafeKey.FORWARD, 'W'],
	[StrafeKey.BACK, 'S']
]);

/** Shown while the HUD customizer is open */
export const PREVIEW_JUMP_STATS: JumpStats = {
	type: JumpType.LONG_JUMP,
	failed: false,
	tier: 4,
	distance: 258.673,
	prestrafe: 274.8,
	maxSpeed: 298.4,
	height: 45.2,
	offset: 0,
	airtime: 0.73,
	sync: 0.86,
	crouchedTicks: 2,
	deadAirTicks: 3,
	strafeCount: 8,
	edge: 0.633,
	landEdge: 0.033,
	miss: -1,
	block: 258,
	strafes: [
		previewStrafe(StrafeKey.LEFT, 10.8, 0, 9, 0.88),
		previewStrafe(StrafeKey.RIGHT, 11.9, 0.4, 10, 0.9),
		previewStrafe(StrafeKey.LEFT, 9.3, 0.2, 9, 0.77),
		previewStrafe(StrafeKey.RIGHT, 10.7, 0, 9, 1),
		previewStrafe(StrafeKey.LEFT, 8.5, 0.3, 9, 0.77),
		previewStrafe(StrafeKey.RIGHT, 8.2, 0, 9, 0.88),
		previewStrafe(StrafeKey.LEFT, 7.5, 0.1, 9, 0.88),
		previewStrafe(StrafeKey.RIGHT, 8.6, 0.1, 12, 0.83)
	]
};

function previewStrafe(key: StrafeKey, gain: float, loss: float, ticks: int32, sync: float): StrafeStats {
	return { turnedRight: key === StrafeKey.RIGHT, key, ticks, sync, gain, loss, maxSpeed: 280, width: 40 };
}

interface JumpStatsFilters {
	/** Seconds */
	displayTime: number;
	minPrestrafe: number;
	minTier: number;
	showFailstats: boolean;
}

/** Customizer checkbox that shows or hides the panels matching a selector */
export function jumpStatsToggle(selector: `.${string}` | `.${string}`[]) {
	return {
		type: CustomizerPropertyType.CHECKBOX as const,
		targetPanel: selector,
		callbackFunc: (panel: GenericPanel, value: boolean) => panel.SetHasClass('hide', !value)
	};
}

/** A HUD component that shows each of the observed player's jumps for a while, then fades out */
export abstract class JumpStatsComponent {
	private readonly filters = {} as JumpStatsFilters;
	private readonly container: GenericPanel;
	private hideSchedule: uuid | undefined;

	/** @param container Panel that receives the jump stats event and carries the `jumpstats-display` class */
	constructor(container: GenericPanel) {
		this.container = container;
	}

	/** Fills the component from a jump */
	protected abstract render(stats: JumpStats): void;

	/** Registers with the HUD customizer, adding the jump stats event and the preview shown while it's open */
	protected register(properties: Pick<CustomizerComponentProperties, 'name' | 'dynamicStyles'>) {
		registerHUDCustomizerComponent($.GetContextPanel(), {
			...properties,
			resizeX: false,
			resizeY: false,
			gamemode: GamemodeCategoryToGamemode.get(GamemodeCategory.CLIMB),
			events: {
				event: 'JumpStatsDataUpdate',
				panel: this.container,
				callbackFn: (stats) => this.onJumpStats(stats)
			},
			unhandledEvents: [
				{ event: 'HudCustomizer_Opened', callbackFn: () => this.show(PREVIEW_JUMP_STATS) },
				{ event: 'HudCustomizer_Closed', callbackFn: () => this.hide() }
			]
		});
	}

	/** Customizer settings for which jumps are shown and for how long */
	protected filterSettings() {
		const filters = this.filters;
		return {
			filters: {
				name: $.Localize('#Customizer_Jump_Stats_Filters'),
				type: CustomizerPropertyType.NONE as const,
				expandable: true,
				children: [
					{ styleID: 'displayTime' },
					{ styleID: 'minPrestrafe' },
					{ styleID: 'minTier' },
					{ styleID: 'showFailstats' }
				]
			},
			displayTime: {
				name: $.Localize('#Customizer_Jump_Stats_DisplayTime'),
				type: CustomizerPropertyType.NUMBER_ENTRY as const,
				settingProps: { min: 1, max: 30 },
				callbackFunc: (_: GenericPanel, value: number) => (filters.displayTime = value)
			},
			minPrestrafe: {
				name: $.Localize('#Customizer_Jump_Stats_MinPrestrafe'),
				type: CustomizerPropertyType.NUMBER_ENTRY as const,
				settingProps: { min: 0, max: 1000 },
				callbackFunc: (_: GenericPanel, value: number) => (filters.minPrestrafe = value)
			},
			minTier: {
				name: $.Localize('#Customizer_Jump_Stats_MinTier'),
				tooltip: $.Localize('#Customizer_Jump_Stats_MinTier_Tooltip'),
				type: CustomizerPropertyType.DROPDOWN as const,
				options: Array.from({ length: MAX_JUMP_TIER + 1 }, (_, tier) => ({
					label: $.Localize(`#Customizer_Jump_Stats_MinTier_${tier}`),
					value: String(tier)
				})),
				callbackFunc: (_: GenericPanel, value: string) => (filters.minTier = Number(value))
			},
			showFailstats: {
				name: $.Localize('#Customizer_Jump_Stats_ShowFailstats'),
				type: CustomizerPropertyType.CHECKBOX as const,
				callbackFunc: (_: GenericPanel, value: boolean) => (filters.showFailstats = value)
			}
		};
	}

	private onJumpStats(stats: JumpStats) {
		// Compare what's displayed, so a prestrafe shown as 250.0 passes a 250 minimum
		const passes =
			JumpTypeNames.has(stats.type) &&
			Number(stats.prestrafe.toFixed(1)) >= this.filters.minPrestrafe &&
			stats.tier >= this.filters.minTier &&
			(!stats.failed || this.filters.showFailstats);

		if (passes && !getHudCustomizer()?.isOpen()) this.show(stats, this.filters.displayTime);
	}

	private show(stats: JumpStats, hideAfter?: number) {
		this.render(stats);

		this.cancelHide();
		this.container.SetHasClass('jumpstats-display--failed', stats.failed);
		this.container.RemoveClass('jumpstats-display--hide');

		if (hideAfter !== undefined) {
			this.hideSchedule = $.Schedule(hideAfter, () => {
				this.hideSchedule = undefined;
				this.container.AddClass('jumpstats-display--hide');
			});
		}
	}

	private hide() {
		this.cancelHide();
		this.container.AddClass('jumpstats-display--hide');
	}

	private cancelHide() {
		if (this.hideSchedule !== undefined) {
			$.CancelScheduled(this.hideSchedule);
			this.hideSchedule = undefined;
		}
	}
}
