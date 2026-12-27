import type { TrackType } from 'common/web/enums/track-type.enum';

const WEAPON_PREFIX = 'weapon_momentum_';

export const START_STATE_WEAPONS = [
	'weapon_momentum_pistol',
	'weapon_momentum_shotgun',
	'weapon_momentum_machinegun',
	'weapon_momentum_sniper',
	'weapon_momentum_grenade',
	'weapon_momentum_concgrenade',
	'weapon_momentum_knife',
	'weapon_momentum_rocketlauncher',
	'weapon_momentum_stickylauncher',
	'weapon_momentum_df_plasmagun',
	'weapon_momentum_df_rocketlauncher',
	'weapon_momentum_df_bfg',
	'weapon_momentum_df_grenadelauncher',
	'weapon_momentum_df_machinegun',
	'weapon_momentum_df_railgun',
	'weapon_momentum_df_lightninggun',
	'weapon_momentum_df_shotgun',
	'weapon_momentum_df_knife',
	'weapon_momentum_empty'
];

export const START_STATE_AMMO_TYPES = [
	'rockets',
	'stickybombs',
	'concs',
	'grenades',
	'bullets',
	'shells',
	'lightning',
	'rails',
	'cells',
	'bfg_rockets'
];

/** The player state a run from a region begins with. What is not given is left as the map has it. */
export interface StartState {
	targetname?: string;
	/** Every weapon the player holds */
	weapons?: string[];
	/** Count per ammo type, -1 for no limit */
	ammo?: Record<string, number>;
	ammoLimit?: number;
	health?: number;
	armor?: number;
	/** Powerup time in seconds, -1 for no end */
	haste?: number;
	slick?: number;
	damageBoost?: number;
	gravityScale?: number;
	speedScale?: number;
}

export type StartStateField = keyof StartState;

/** The fields the zone editor shows and compares */
export const START_STATE_FIELDS: ReadonlyArray<{ key: StartStateField; label: string }> = [
	{ key: 'targetname', label: '#Zoning_StartState_Name' },
	{ key: 'weapons', label: '#Zoning_StartState_Weapons' },
	{ key: 'ammo', label: '#Zoning_StartState_Ammo' },
	{ key: 'haste', label: '#Zoning_StartState_Haste' },
	{ key: 'slick', label: '#Zoning_StartState_Slick' },
	{ key: 'damageBoost', label: '#Zoning_StartState_DamageBoost' },
	{ key: 'gravityScale', label: '#Zoning_StartState_Gravity' },
	{ key: 'speedScale', label: '#Zoning_StartState_Speed' }
];

export interface StartRegionId {
	trackId: { type: TrackType; number: number };
	segment: number;
	region: number;
}

export enum StartStateArrivalEnd {
	LANDED = 0,
	LEFT_REGION = 1,
	UNSETTLED = 2,
	NOT_ARRIVED = 3
}

export interface StartStateInput {
	input: string;
	value?: string;
	caller?: string;
	time?: number;
}

export interface StartStateArrival {
	/** What sent the player there. Not given when they played in. */
	via?: string;
	/** How many ways in gave this result */
	ways: number;
	end: StartStateArrivalEnd;
	/** Only what differs from the state the map loads the player with */
	state?: StartState;
	inputs?: StartStateInput[];
}

export interface StartStateDetection {
	id: StartRegionId;
	arrivals?: StartStateArrival[];
}

function formatNumber(value: number): string {
	return String(Number(value.toFixed(3)));
}

/** The text a field is shown and typed as. Empty when the state does not set the field. */
export function formatStartStateField(state: StartState | undefined, key: StartStateField): string {
	const value = state?.[key];
	if (value === undefined || value === '') return '';

	switch (key) {
		case 'targetname':
			return value as string;
		case 'weapons': {
			const weapons = value as string[];
			if (weapons.length === 0) return 'none';
			return START_STATE_WEAPONS.filter((weapon) => weapons.includes(weapon))
				.map((weapon) => weapon.slice(WEAPON_PREFIX.length))
				.join(' ');
		}
		case 'ammo': {
			const ammo = value as Record<string, number>;
			return START_STATE_AMMO_TYPES.filter((type) => ammo[type] !== undefined)
				.map((type) => `${type} ${ammo[type]}`)
				.join(', ');
		}
		default:
			return formatNumber(value as number);
	}
}

/**
 * Sets a field from typed text, or removes it when the text is empty.
 * @returns false when the text is not a value the field can take, leaving the state as it was
 */
export function parseStartStateField(state: StartState, key: StartStateField, text: string): boolean {
	text = text.trim();
	if (text === '') {
		delete state[key];
		return true;
	}

	switch (key) {
		case 'targetname':
			state.targetname = text;
			return true;
		case 'weapons': {
			if (text.toLowerCase() === 'none') {
				state.weapons = [];
				return true;
			}

			const weapons = text
				.toLowerCase()
				.split(/[\s,]+/)
				.filter((name) => name !== '')
				.map((name) => (name.startsWith(WEAPON_PREFIX) ? name : WEAPON_PREFIX + name));
			if (weapons.some((weapon) => !START_STATE_WEAPONS.includes(weapon))) return false;

			state.weapons = START_STATE_WEAPONS.filter((weapon) => weapons.includes(weapon));
			return true;
		}
		case 'ammo': {
			const ammo: Record<string, number> = {};
			for (const entry of text.toLowerCase().split(',')) {
				const match = /^\s*([_a-z]+)[\s:=]+(-?\d+)\s*$/.exec(entry);
				if (!match || !START_STATE_AMMO_TYPES.includes(match[1])) return false;
				ammo[match[1]] = Number(match[2]);
			}

			state.ammo = ammo;
			return true;
		}
		case 'ammoLimit':
		case 'health':
		case 'armor': {
			if (!/^-?\d+$/.test(text)) return false;
			state[key] = Number(text);
			return true;
		}
		default: {
			const value = Number(text);
			if (!Number.isFinite(value)) return false;
			state[key] = value;
			return true;
		}
	}
}

export function startStateFieldsMatch(a: StartState | undefined, b: StartState | undefined, key: StartStateField) {
	return formatStartStateField(a, key).toLowerCase() === formatStartStateField(b, key).toLowerCase();
}

export function startStatesMatch(a: StartState | undefined, b: StartState | undefined): boolean {
	return START_STATE_FIELDS.every(({ key }) => startStateFieldsMatch(a, b, key));
}

export function isStartStateEmpty(state: StartState | undefined): boolean {
	return START_STATE_FIELDS.every(({ key }) => formatStartStateField(state, key) === '');
}

/** Leaves out the fields that are not shown and joins the arrivals that are then alike. */
export function toShownArrivals(arrivals: StartStateArrival[] | undefined): StartStateArrival[] {
	const shown: StartStateArrival[] = [];
	for (const arrival of arrivals ?? []) {
		const state: StartState = {};
		for (const { key } of START_STATE_FIELDS) {
			if (arrival.state?.[key] !== undefined) Object.assign(state, { [key]: arrival.state[key] });
		}

		const arrived = arrival.end !== StartStateArrivalEnd.NOT_ARRIVED;
		const alike = shown.find(
			(other) =>
				(other.end !== StartStateArrivalEnd.NOT_ARRIVED) === arrived && startStatesMatch(other.state, state)
		);
		if (alike) {
			alike.ways += arrival.ways;
		} else {
			shown.push({ ...arrival, state });
		}
	}

	return shown;
}

export function copyStartState(state: StartState | undefined): StartState {
	const copy: StartState = { ...state };
	if (state?.weapons) copy.weapons = [...state.weapons];
	if (state?.ammo) copy.ammo = { ...state.ammo };
	return copy;
}
