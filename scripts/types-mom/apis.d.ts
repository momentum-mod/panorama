type RunMetadata = import('common/timer').RunMetadata;
type RunSplits = import('common/timer').RunSplits;
type Gamemode = import('common/web/enums/gamemode.enum').Gamemode;

declare namespace MomentumAPI {
	/** Whether we're currently authenticated with the backend. */
	function IsAuthenticated(): boolean;

	/** Gets the entire User object with profile and stats. May be disk-cached data. */
	function GetLocalUserData(): import('common/web/types/models/models').User;

	/** Fetch new user data from backend, fires MomAPI_LocalUserUpdate when complete. */
	function RefreshLocalUserData(): void;

	/** Whether local user is allowed to submit runs. */
	function AllowRunSubmission(): boolean;

	/** Kind of communication a timed ban applies to. */
	const enum ChatBanType {
		CHAT = 0,
		VOICE = 1
	}

	/** Whether the local user is currently banned from this kind of communication. */
	function IsChatBanned(type: ChatBanType): boolean;

	/** Seconds until the ban expires. -1 if it never expires, 0 if not banned. */
	function GetChatBanSecondsRemaining(type: ChatBanType): number;

	/** Reason the ban was issued, empty if none was given or not banned. */
	function GetChatBanReason(type: ChatBanType): string;

	const enum ReportCategory {
		OTHER = 0,
		INAPPROPRIATE_CONTENT = 1,
		PLAGIARISM = 2,
		SPAM = 3
	}

	/**
	 * Report another player. Resolves their SteamID against the backend first, so
	 * this makes two requests; fires MomAPI_PlayerReported when complete.
	 */
	function ReportPlayer(steamID: steamID, category: ReportCategory, message: string): void;

	/** Gets the local players level */
	function GetPlayerXp(): int32;

	/** Gets the local players XP */
	function GetPlayerLevel(): int32;

	/** Gets the total XP needed to reach a given level." */
	function GetCosmeticXpForLevel(level: int32): int32;

	/** Gets the amount of money the local player has (Units)." */
	function GetPlayerMoney(): int32;
	/** Gets Momentum's current version information." */

	function GetVersionInfo(): string;

	const enum UserAuthConsent {
		INVALID = 0,
		OUTDATED = 1,
		VALID = 2
	}

	function GetUserAuthConsent(): UserAuthConsent;

	function GrantUserAuthConsent(): void;

	const enum AuthenicationResult {
		SUCCESS = 0,

		// General failure case, could be invalid ticket, using noencryptedticket for prod etc...
		// Should be very rare for normal users.
		FAILURE_UNAUTHORIZED = 1,

		// Whenever Steam won't respond to local user with valid data (Tuesdays!)
		FAILURE_LOCAL_STEAM_CONNECTION = 2,

		// Backend can't get through to Steam (Tuesdays!)
		FAILURE_BACKEND_STEAM_CONNECTION = 3,

		// Backend is down for some reason
		FAILURE_BACKEND_DOWN = 4,

		// Limited (haven't spent £5) Steam account
		FAILURE_ACCOUNT_LIMITED = 5,

		// Signups killswitch is active (hard to know if we'll ever do this)
		FAILURE_SIGNUPS_DISABLED = 6
	}
}

declare namespace MomentumMovementAPI {
	const enum PlayerMoveStatus {
		AIR = 0,
		WALK = 1,
		WATER = 2,
		WATERJUMP = 3
	}

	interface MoveHudData {
		wishVel: vec3;
		moveStatus: PlayerMoveStatus;
		acceleration: float;
		maxspeed: float;
		friction: float;
		hasteTime: int32;
		damageBoostTime: int32;
		slickTime: int32;
		flightTime: int32;
		defragTimer: int32;
		defragTimerFlags: int32;
		airJumpEnabled: boolean;
		canAirJump: boolean;
	}

	interface LastJump {
		jumpCount: int32;
		takeoffSpeed: float;
		jumpSpeedDelta: float;
		takeoffTime: float;
		timeDelta: float;
		strafeSync: float;
		strafeCount: int32;
		speedGain: float;
		enviroAccel: float;
		yawRatio: float;
		heightDelta: float;
		distance: float;
		efficiency: float;
	}

	interface LastTick {
		strafeRight: int32;
		speedGain: float;
		idealGain: float;
		yawRatio: float;
	}

	const enum MoveType {
		NONE = 0,
		ISOMETRIC = 1,
		WALK = 2,
		STEP = 3,
		FLY = 4,
		FLYGRAVITY = 5,
		VPHYSICS = 6,
		PUSH = 7,
		NOCLIP = 8,
		LADDER = 9,
		OBSERVER = 10,
		CUSTOM = 11
	}

	/** Gets the current value of sv_stopspeed. */
	function GetStopspeed(): float;

	/** Gets the physics tick interval in seconds */
	function GetTickInterval(): float;

	/* Gets the current game time in seconds */
	function GetCurrentTime(): float;

	/** Gets the player's movetype (eg. normal, on a ladder, noclip, etc) */
	function GetMoveType(): MoveType;

	/** Gets an object containing the HUD data */
	function GetMoveHudData(): MoveHudData;

	/* Gets an object containing stats from the last jump */
	function GetLastJumpStats(): LastJump;

	/** Gets an object containing gain stats from the last tick */
	function GetLastTickStats(): LastTick;
}

declare namespace MomentumPlayerAPI {
	/** Gets the player or spec target's current velocity */
	function GetVelocity(): vec3;

	/** Gets the player or spec target's current view angles */
	function GetAngles(): vec3;

	/** Gets the player or spec target's current mechanical energy, expressed as the height (in units) reachable above the ground they last touched in their start zone */
	function GetEnergy(): float;

	/** Gets the player or spec target's percentage of sync'd strafe ticks according to calculation type */
	function GetStrafeSync(type: 0 | 1): float;

	/** Gets the player's practice mode state */
	function IsInPracticeMode(): boolean;

	/** Gets the player's current FOV. */
	function GetFOV(): float;

	/** Gets whether the player is ducking. */
	function IsDucking(): boolean;

	/** Gets whether the player is sprinting (ahop only). */
	function IsSprinting(): boolean;

	/** Gets whether the player is walking (ahop only). */
	function IsWalking(): boolean;
}

declare namespace MomentumWeaponAPI {
	interface QuadReloadData {
		hasLauncher: boolean;
		isReloading: boolean;
		firstReloadInCycle: boolean;
		/** Seconds until the current reload finishes, 0 when not reloading */
		timeRemaining: float;
		/** 0..1 progress of the current reload, 0 when not reloading */
		progress: float;
		clipSize: int32;
		/** -1 = infinite */
		ammo: int32;
	}

	interface GrenadeCookData {
		/** A cookable weapon opted in (conc while held, frag later); hide the panel when false */
		hasGrenade: boolean;
		cooking: boolean;
		/** Released before minCookTime, the throw happens once it's reached */
		throwQueued: boolean;
		/** Weapon the data comes from, WEAPON_NONE (0) when hasGrenade is false */
		weaponID: import('common/weapon').WeaponID;
		/** Seconds since the cook started, 0 when not cooking */
		cookedTime: float;
		/** Seconds of cooking until it explodes in hand */
		fuseTime: float;
		/** Seconds; released before this, the throw waits until it */
		minCookTime: float;
		/** 0..1, cookedTime / fuseTime */
		progress: float;
		/** -1 = infinite */
		ammo: int32;
	}

	/**
	 * Gets the weapon slot for a specific weapon ID.
	 * @returns -1 if not found.
	 */
	function GetWeaponSlot(weaponID: import('common/weapon').WeaponID): int32;

	/** Gets the observed player's quad rocket launcher reload state */
	function GetQuadReloadData(): QuadReloadData;

	interface AmmoData {
		/** The active weapon uses ammo */
		hasAmmo: boolean;
		/** -1 = infinite */
		ammo: int32;
		/** The active weapon also shows another ammo type (frags for the quad rocket launcher) */
		hasSecondaryAmmo: boolean;
		/** -1 = infinite */
		secondaryAmmo: int32;
	}

	/** Gets the ammo of the observed player's active weapon, and of the secondary ammo type it shows, if any */
	function GetAmmoData(): AmmoData;

	/** Gets the cook state of the observed player's cooked grenade (conc, frag, ...) */
	function GetGrenadeCookData(): GrenadeCookData;
}

declare namespace MomentumReplayAPI {
	enum ReplayState {
		NONE = 0,
		PLAYING = 1,
		PAUSED = 2
	}

	interface ReplayProgress {
		curtick: int32;
		totalticks: int32;
		curtime: float;
		starttime: float;
		endtime: float;
	}

	function GetReplayState(): ReplayState;

	function GetReplayProgress(): ReplayProgress;

	function GetReplayRunSplits(): RunSplits | null;

	function PlayPause(): void;

	/** Go to some point within the replay, within [0, 1]  */
	function GoTo(position: float): void;

	function GoToStart(): void;

	function GoToEnd(): void;

	function GoToNextTick(): void;

	function GoToPreviousTick(): void;

	function GoToNextChapter(): void;

	function GoToPreviousChapter(): void;
}

declare namespace ChatAPI {
	function ChangeMuteState(steamID: steamID, mute: boolean): void;

	function BIsUserMuted(steamID: steamID): boolean;
}

declare namespace SteamLobbyAPI {
	/**
	 * Request a data update. If new data is available, runs callbacks
	 * @todo Filters haven't been implemented yet. For now, pass an empty object.
	 */
	function RefreshList(filters: Record<string, never>): boolean;

	/** Create a new lobby with the given visibility */
	function Create(type: 0 | 1 | 2, memberLimit: number): void;

	/** Joins a lobby of the given SteamID */
	function Join(steamID: steamID): void;

	/** Leaves the current lobby */
	function Leave(): void;

	/** Set the lobby type */
	function SetType(type: 0 | 1 | 2): void;

	/** Set the member limit */
	function SetMemberLimit(memberLimit: number): void;

	/** Show the Steam Overlay invite dialog if we're in a lobby */
	function ShowInviteDialog(): void;

	/** Get the maximum member limit a lobby may have */
	function GetMaxAllowedMemberLimit(): number;

	/** Returns true if the local player is currently in a lobby */
	function IsInLobby(): boolean;

	/** Returns the member count of the current lobby */
	function GetCurrentLobbyMemberCount(): number;
}

declare namespace GameModeAPI {
	type Gamemode = import('common/web/enums/gamemode.enum').Gamemode;

	/** Gets a random tip for the given gamemode. On first call, will load tips from file. */
	function GetRandomTipForGameMode(gamemode: Gamemode): string;

	/* Gets the current game mode type. */
	function GetCurrentGameMode(): Gamemode;

	/* Gets the game mode used by the game UI. */
	function GetMetaGameMode(): Gamemode;

	/** Gets the name of a given gamemode type. */
	function GetGameModeName(gamemode: Gamemode): string;

	const enum GameModeHUDCapability {
		SYNC = 0,
		SYNC_BAR = 1,
		KEYPRESS_STRAFES = 2,
		KEYPRESS_JUMPS = 3,
		KEYPRESS_ATTACK = 4,
		KEYPRESS_WALK = 5,
		KEYPRESS_SPRINT = 6
	}

	/** Gets whether the current gamemode has the specified HUD capability. */
	function CurrentGameModeHasHUDCapability(capability: GameModeHUDCapability): boolean;

	/**
	 * Get i18n token for the provided gamemode.
	 * Returns #Timer_Stage for most modes, #Timer_Course for modes like RJ.
	 */
	function GetGameModeSegmentToken(gamemode: Gamemode): string;

	/**
	 * Get i18n token for the provided gamemode.
	 * Returns #Timer_Checkpoint for most modes, #Timer_Jump for modes like RJ.
	 */
	function GetGameModeCheckpointToken(gamemode: Gamemode): string;

	/** Gets all valid run styles for the provided gamemode. */
	function GetValidRunStyles(gamemode: Gamemode): number[];

	/** Gets the run style whose leaderboard is shown by default for the provided gamemode. */
	function GetDefaultLeaderboardRunStyle(gamemode: Gamemode): import('common/web/enums/style.enum').Style;
}

declare namespace MomentumTimerAPI {
	type Zones = import('common/web/types/models/models').MapZones;

	/** Gets the observed timer status */
	function GetObservedTimerStatus(): import('common/timer').TimerStatus;

	/** Gets the observed timer run splits */
	function GetObservedTimerRunSplits(): import('common/timer').RunSplits;

	/** Gets the observed run metadata. Returns null if not observing a run replay. */
	function GetObservedRunMetadata(): RunMetadata | null;

	/** Gets the ZoneDefs for the active zones, if any */
	function GetActiveZoneDefs(): Zones;

	/** Replace the active zones with the specified ZoneDefs */
	function SetActiveZoneDefs(zoneDefs: Zones): void;

	/** Save the specified ZoneDefs to newzones file */
	function SaveZoneDefs(zoneDefs: Zones): void;

	/** Load ZoneDefs from newzones file */
	function LoadZoneDefs(useLocal: boolean): boolean;

	/** Check whether local or online zone files exist */
	function GetSavedZoneStatus(): import('pages/zoning/zoning').savedZoneStatus;
}

declare namespace MomentumInputAPI {
	interface KeypressButtons {
		physicalButtons: int32;
		toggledButtons: int32;
		disabledButtons: int32;
		forcedButtons: int32;
	}

	function GetButtons(): KeypressButtons;
}

declare namespace MapCacheAPI {
	interface UserTrackData {
		completed: boolean;
		time: number;
	}
	interface UserData {
		inFavorites: boolean;
		lastPlayed: number;
		// Keys are bitpacked as `gamemode << 24 | trackType << 16 | trackNum << 8 | style`
		tracks: Record<number, UserTrackData>;
	}

	type StaticData = import('common/web/types/models/models').MMap;

	interface MapData {
		staticData: StaticData;
		userData?: UserData;
		mapFileExists: boolean;
	}

	/** Get the current map's name */
	function GetMapName(): string;

	/** Get the metadata for the current map */
	function GetCurrentMapData(): MapData;

	/** Gets the map data for the given mapID */
	function GetMapData(mapID: int32): MapData;

	/** Returns true if the given mapID is queued from download */
	function MapQueuedForDownload(mapID: int32): boolean;

	/** Checks backend for latest static cache versions, download if out-of-date */
	function CheckForUpdates(): void;

	/** Fetches private maps visible to the user */
	function FetchPrivateMaps(): void;

	/**
	 * Gets the local user's cached per-track completions for a map in a gamemode + style, merging
	 * the cached rank/total completions, static track tier, and persistent PB time. Tracks have no
	 * rank or total completions until {@link RefreshCompletions} has populated the cache.
	 */
	function GetCompletions(
		mapID: uint32,
		gamemode: import('common/web/enums/gamemode.enum').Gamemode,
		style: import('common/web/enums/style.enum').Style
	): import('common/maps').MapUserCompletions;

	/**
	 * Refetches a map's completions from online if the cache is stale/missing (60s cooldown),
	 * firing MapCache_CompletionsUpdate when the fetch finishes, including on failure. No-op if
	 * already fresh. Returns whether a fetch was started.
	 */
	function RefreshCompletions(
		mapID: uint32,
		gamemode: import('common/web/enums/gamemode.enum').Gamemode,
		style: import('common/web/enums/style.enum').Style
	): boolean;

	/**
	 * Fetches the local user's PB times for a map into the cache (once per session), firing
	 * MapCache_CompletionsUpdate for the given gamemode + style when they land. Lets a console-loaded
	 * map show PB times without opening it in the map selector first.
	 */
	function RefreshUserPersonalBests(
		mapID: uint32,
		gamemode: import('common/web/enums/gamemode.enum').Gamemode,
		style: import('common/web/enums/style.enum').Style
	): void;

	/**
	 * Reloads the current (offline) map's saved replays off disk and rebuilds the local user's
	 * per-track PBs, computed game-side from only their own replays (matched by SteamID, so
	 * downloaded runs never count). Fires MapCache_CompletionsUpdate (with mapID 0) for the given
	 * gamemode + style when they land.
	 */
	function RefreshLocalCompletions(
		gamemode: import('common/web/enums/gamemode.enum').Gamemode,
		style: import('common/web/enums/style.enum').Style
	): void;
}

declare namespace SpectatorAPI {
	function GetSpecList(): steamID[];
}

declare namespace RunComparisonsAPI {
	/** Gets the RunMetadata for the comparison run, if any */
	function GetComparisonRun(): RunMetadata | null;
}

declare namespace ZonesAPI {
	function GetZoneCount(...args: any[]): any; // TODO: Old API (I think)
	function GetZoneSpeed(...args: any[]): any;
	function GetZoneSpeed(...args: any[]): any;
	function GetCurrentZone(...args: any[]): any;
}

declare namespace NewsAPI {
	interface RSSFeedItem {
		title: string;
		description: string;
		link: string;
		date: string;
		author: string;
		image: string;
	}

	function GetRSSFeed(): void;
}

declare namespace SpeedometerSettingsAPI {
	interface Settings {
		custom_label: string;
		enabled_axes: [boolean, boolean, boolean];
		type: import('common/speedometer').SpeedometerType;
		color_type: import('common/speedometer').SpeedometerColorType;
		range_color_profile?: string;
	}

	/**
	 * The naming of "Range" color as related is a bit confusing but too much work to refactor.
	 * When you see a "RangeColor" it's better thought of as "Color Range".
	 */
	interface RangeColorProfile {
		min: number;
		max: number;
		color: [number, number, number, number];
	}

	interface ColorProfile {
		profile_name: string;
		profile_ranges: RangeColorProfile[];
	}

	/** Gets speedometer settings for the current gamemode */
	function GetCurrentGamemodeSettings(): Settings[];

	/** Gets speedometer settings for a specific gamemode */
	function GetSettings(gamemode: Gamemode): Settings[];

	/** Resets speedometers for a specific gamemode to default */
	function SaveSpeedometersFromJS(gamemode: Gamemode, settings: Settings[]): boolean;

	/** Saves the range color profiles to file */
	function ResetSpeedometersToDefault(gamemode: Gamemode): boolean;

	/** Gets speedometer color profiles */
	function GetColorProfiles(): ColorProfile[];

	/** Gets a specified speedometer color profile */
	function GetColorProfile(name: string): ColorProfile;

	/** Saves the range color profiles to file */
	function SaveColorProfilesFromJS(profiles: ColorProfile[]): boolean;

	/** Resets color profiles to the default */
	function ResetColorProfilesToDefault(): boolean;
}

declare namespace DefragAPI {
	/** Movement values the turnt-meter's optimal turn rate depends on. All zero outside CPM. */
	interface TurntPhysics {
		airAccelerate: float;
		airStrafeAccelerate: float;
		airControl: float;
		airDecelerate: float;
		/** Degrees */
		airDecelerateAngle: float;
	}

	const enum DefragPhysics {
		VQ3 = 0,
		CPM = 1,
		VTG = 2
	}

	/** DF HUD state for one frame, built once per frame by the engine. Angles from the view are in degrees, derived angles in radians. */
	interface HUDFrameState {
		frame: int32;
		valid: boolean;
		viewYaw: float;
		viewPitch: float;
		/** Full horizontal FOV in degrees, scaled by the screen aspect ratio */
		hFov: float;
		/** Full vertical FOV in degrees */
		vFov: float;
		screenWidth: int32;
		screenHeight: int32;
		uiScale: float;
		velocity: vec3;
		speed: float;
		dropSpeed: float;
		wishVel: vec3;
		acceleration: float;
		friction: float;
		maxspeed: float;
		/** Uncapped speed the acceleration adds per tick */
		accelSpeed: float;
		moveStatus: int32;
		hasteTime: int32;
		physicsMode: DefragPhysics;
		tickInterval: float;
		/** Seconds since the last rendered frame */
		frameTime: float;
		wishDir: vec3;
		wishAngle: float;
		velAngle: float;
		forwardMove: int32;
		rightMove: int32;
		inputMode: int32;
		falling: boolean;
		snapShift: boolean;
		airControl: boolean;
	}

	function GetDFPhysicsMode(): DefragPhysics;

	function GetHUDFrameState(): HUDFrameState;

	function GetHUDProjection(): import('common/df-hud').ProjectionMode;
}

declare namespace ToastAPI {
	const enum ToastLocation {
		LEFT = 0,
		CENTER = 1,
		RIGHT = 2
	}

	const enum ToastStyle {
		INFO = 'info',
		SUCCESS = 'success',
		WARNING = 'warning',
		ERROR = 'error',
		BLUE = 'blue',
		RED = 'red',
		GREEN = 'green',
		ORANGE = 'orange'
	}

	function CreateToast(
		id: string,
		title: string,
		message: string,
		location: ToastLocation,
		duration: number,
		icon: string,
		style: string
	): void;

	function CreateToast_Simple(title: string, message: string): void;

	function CreateToast_Custom(
		id: string,
		layoutFile: string,
		location: ToastLocation,
		duration: number,
		params: Record<string, any>
	): void;

	function DeleteToast(id: string): void;

	function ClearToasts(): void;
}
