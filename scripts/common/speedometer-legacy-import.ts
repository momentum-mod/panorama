import { GamemodeInfo, isDefaultLayoutName } from 'common/gamemode';
import {
	addProfilesToBase,
	normalizeColorProfiles,
	normalizeSpeedometers,
	RangeColorProfile,
	SpeedometerColorType,
	SpeedometerSettings,
	SpeedometerType
} from 'common/speedometer';
import { isObject } from 'util/functions';
import { resolveLayers } from 'common/hud-keyed-lists';
import { BASE_FILE_PREFIX, equalData, parseBaseFile, parseBaseRenames, serializeBaseFile } from 'common/hud-layers';

const IMPORTED_FLAG = 'hud-customizer.speedometerLegacyImported';
const SHOWN_FLAG = 'hud-customizer.speedometerShown';
const IMPORTED_PRESET = 'imported';

const PREV_HORIZ: SpeedometerSettings = {
	custom_label: '#Speedometer_Preset_Name_HorizontalSpeed',
	type: SpeedometerType.OVERALL_VELOCITY,
	enabled_axes: [true, true, false],
	color_type: SpeedometerColorType.COMPARISON,
	range_color_profile: ''
};
const PREV_ABS: SpeedometerSettings = {
	custom_label: '#Speedometer_Preset_Name_AbsoluteSpeed',
	type: SpeedometerType.OVERALL_VELOCITY,
	enabled_axes: [true, true, true],
	color_type: SpeedometerColorType.COMPARISON,
	range_color_profile: ''
};
const PREV_JUMP: SpeedometerSettings = {
	custom_label: '#Speedometer_Preset_Name_JumpSpeed',
	type: SpeedometerType.JUMP_VELOCITY,
	enabled_axes: [true, true, true],
	color_type: SpeedometerColorType.COMPARISON_SEP,
	range_color_profile: ''
};
const PREV_ZONE_EXIT: SpeedometerSettings = {
	custom_label: '#Speedometer_Preset_Name_ZoneExitHorizontalSpeed',
	type: SpeedometerType.ZONE_VELOCITY,
	enabled_axes: [true, true, false],
	color_type: SpeedometerColorType.COMPARISON_SEP,
	range_color_profile: ''
};
const PREV_RAMP: SpeedometerSettings = {
	custom_label: '#Speedometer_Preset_Name_RampSpeed',
	type: SpeedometerType.RAMP_VELOCITY,
	enabled_axes: [true, true, true],
	color_type: SpeedometerColorType.COMPARISON_SEP,
	range_color_profile: ''
};
const PREV_ROCKET: SpeedometerSettings = {
	custom_label: '#Speedometer_Preset_Name_RocketJumpSpeed',
	type: SpeedometerType.EXPLOSION_VELOCITY,
	enabled_axes: [true, true, true],
	color_type: SpeedometerColorType.COMPARISON_SEP,
	range_color_profile: ''
};
const PREV_ROCKET_HORIZ: SpeedometerSettings = {
	custom_label: '#Speedometer_Preset_Name_HorizontalSpeed',
	type: SpeedometerType.OVERALL_VELOCITY,
	enabled_axes: [true, true, false],
	color_type: SpeedometerColorType.RANGE,
	range_color_profile: '#RangeColorProfile_Preset_Name_RocketSpeed'
};
const PREV_EXPLOSIVE: SpeedometerSettings = {
	custom_label: '#Speedometer_Preset_Name_ExplosiveSpeed',
	type: SpeedometerType.EXPLOSION_VELOCITY,
	enabled_axes: [true, true, true],
	color_type: SpeedometerColorType.COMPARISON_SEP,
	range_color_profile: ''
};

/**
 * Shipped defaults from before game commit ee602ed (March 2025). Legacy files generated before that update still hold
 * these lists even if the player never customized their speedometers, so matching them also counts as unedited.
 */
const PREVIOUS_SHIPPED_DEFAULTS: Readonly<Record<string, readonly SpeedometerSettings[]>> = {
	surf: [PREV_RAMP, PREV_HORIZ, PREV_ZONE_EXIT],
	bhop: [PREV_HORIZ, PREV_JUMP, PREV_ZONE_EXIT],
	bhop_hl: [PREV_HORIZ, PREV_JUMP, PREV_ZONE_EXIT],
	rj: [PREV_ROCKET, PREV_ROCKET_HORIZ, PREV_ZONE_EXIT],
	ahop: [PREV_HORIZ, PREV_JUMP, PREV_ZONE_EXIT],
	conc: [PREV_ABS, PREV_HORIZ, PREV_JUMP],
	df_cpm: [PREV_HORIZ, PREV_EXPLOSIVE, PREV_JUMP],
	df_vq3: [PREV_HORIZ, PREV_EXPLOSIVE, PREV_JUMP],
	df_vtg: [PREV_HORIZ, PREV_EXPLOSIVE, PREV_JUMP]
};

/**
 * One-time import of the legacy cfg/speedometer/speedometer.kv3 and speedometer_colorprof.kv3 into HUD presets.
 *
 * For every gamemode whose legacy speedometers differ from the HUD default, the speedometers are written into the
 * preset the player currently has selected for that gamemode, or into a new "imported" preset if they're on the
 * default preset (which is read-only). A selected preset that already has speedometers made in the customizer is kept
 * as it is and stays selected, the legacy ones go into the "imported" preset. The legacy files are left on disk
 * untouched.
 *
 * A preset that follows a base profile (base_<preset name> exists) takes its color profiles from the base, so for those
 * the legacy profiles are added to the base's instead (see addProfilesToBase).
 *
 * @returns Whether any preset file was written.
 */
export function importLegacySpeedometers(customizer: HudCustomizer): boolean {
	if ($.persistentStorage.getItem(IMPORTED_FLAG)) return false;

	// Binaries that predate the legacy reader don't have these, nothing we can import from.
	if (
		typeof SpeedometerSettingsAPI?.GetLegacySettings !== 'function' ||
		typeof SpeedometerSettingsAPI?.GetLegacyColorProfiles !== 'function'
	) {
		showHiddenSpeedometer();
		return false;
	}

	// The official defaults, as those tell whether the player ever changed the legacy speedometers
	const general = customizer.loadLayout('hud_default');
	if (!general) return false; // Don't set the flag, try again next time

	const rawLegacyProfiles = SpeedometerSettingsAPI.GetLegacyColorProfiles();
	const parsedLegacyProfiles = rawLegacyProfiles ? normalizeColorProfiles(rawLegacyProfiles) : null;
	// An empty legacy color profile file would wipe shipped range profiles (e.g. RJ/SJ), so treat it as missing
	const legacyProfiles = parsedLegacyProfiles && parsedLegacyProfiles.length > 0 ? parsedLegacyProfiles : null;
	const defaultProfiles = normalizeColorProfiles(getSpeedometerStyles(general).rangeColorProfiles);
	const profilesDiffer = legacyProfiles !== null && !equalData(legacyProfiles, defaultProfiles);

	const savedPresets = new Set(customizer.listLayouts());
	let wroteAny = false;
	let failed = false;

	for (const [gamemode, info] of GamemodeInfo) {
		// Done on an earlier try that failed for another gamemode
		const importedKey = `${IMPORTED_FLAG}.${info.id}`;
		if ($.persistentStorage.getItem(importedKey)) continue;

		const rawLegacy = SpeedometerSettingsAPI.GetLegacySettings(gamemode);
		if (!rawLegacy) continue;

		const legacy = normalizeSpeedometers(rawLegacy);

		// Gamemode defaults may store list deltas on the shipped base's lists
		const modeDefault = resolveLayers([general, customizer.loadLayout(`${info.id}_default`) ?? {}]);
		const { speedometers: modeSpeedometers, rangeColorProfiles: modeProfiles } = getSpeedometerStyles(modeDefault);
		const defaultSpeedometers = normalizeSpeedometers(modeSpeedometers);

		const previousDefault = PREVIOUS_SHIPPED_DEFAULTS[info.id];
		const matchesShipped =
			equalData(legacy, defaultSpeedometers) ||
			(previousDefault !== undefined && equalData(legacy, previousDefault));
		const usesRangeProfiles = legacy.some(({ color_type }) => color_type === SpeedometerColorType.RANGE);
		if (matchesShipped && !(profilesDiffer && usesRangeProfiles)) continue;

		// Whether a preset already has speedometers or color profiles made in the customizer, which must not be replaced
		const isEdited = (name: string): boolean => {
			const fullName = `${info.id}_${name}`;
			if (!savedPresets.has(fullName)) return false;
			const preset = customizer.loadLayout(fullName) ?? {};
			const hasBase = savedPresets.has(BASE_FILE_PREFIX + name);
			const base = hasBase ? parseBaseFile(customizer.loadLayout(BASE_FILE_PREFIX + name)) : {};
			const styles = getSpeedometerStyles(resolveLayers([modeDefault, base, preset]));
			if (!equalData(normalizeSpeedometers(styles.speedometers), defaultSpeedometers)) return true;
			// With a base the legacy color profiles are added to the existing ones, so those can't be lost
			return (
				!hasBase &&
				!equalData(normalizeColorProfiles(styles.rangeColorProfiles), normalizeColorProfiles(modeProfiles))
			);
		};

		const presetKey = `hud-customizer.preset.${info.id}`;
		const currentPreset = $.persistentStorage.getItem<string>(presetKey);
		const hasOwnPreset =
			currentPreset && !isDefaultLayoutName(currentPreset) && savedPresets.has(`${info.id}_${currentPreset}`);
		let presetName = hasOwnPreset ? currentPreset : IMPORTED_PRESET;
		for (let i = hasOwnPreset ? 1 : 2; isEdited(presetName); i++) {
			presetName = i === 1 ? IMPORTED_PRESET : `${IMPORTED_PRESET}_${i}`;
		}
		const fullPresetName = `${info.id}_${presetName}`;

		// Only touch the speedometer keys of the target, leave anything else in the preset alone.
		const layout = (customizer.loadLayout(fullPresetName) ?? {}) as Record<string, any>;
		const speedometerLayout = isObject(layout.Speedometer) ? { ...layout.Speedometer } : {};
		const dynamicStyles = isObject(speedometerLayout.dynamicStyles) ? { ...speedometerLayout.dynamicStyles } : {};
		delete dynamicStyles.speedometersDelta;
		if (legacyProfiles && savedPresets.has(BASE_FILE_PREFIX + presetName)) {
			const repointed = addLegacyProfilesToBase(customizer, presetName, legacyProfiles, legacy, defaultProfiles);
			if (!repointed) {
				failed = true;
				continue;
			}
			dynamicStyles.speedometers = repointed;
		} else {
			dynamicStyles.speedometers = legacy;
			if (legacyProfiles) dynamicStyles.rangeColorProfiles = legacyProfiles;
		}
		speedometerLayout.dynamicStyles = dynamicStyles;
		layout.Speedometer = speedometerLayout;

		if (customizer.saveLayout(fullPresetName, layout)) {
			if (!hasOwnPreset) $.persistentStorage.setItem(presetKey, presetName);
			$.persistentStorage.setItem(importedKey, true);
			wroteAny = true;
		} else {
			$.Warning(`Failed to import legacy speedometers into ${fullPresetName}`);
			failed = true;
		}
	}

	// Try again next time if a preset couldn't be written
	if (!failed) $.persistentStorage.setItem(IMPORTED_FLAG, true);

	return wroteAny;
}

/**
 * Binaries that predate the legacy reader still hide the speedometer with mom_hud_speedometer_show, which has no setting
 * anymore. Turn it back on once, from then on the customizer's visibility toggle is what hides it.
 */
function showHiddenSpeedometer(): void {
	if ($.persistentStorage.getItem(SHOWN_FLAG)) return;
	GameInterfaceAPI.SetSettingInt('mom_hud_speedometer_show', 1);
	$.persistentStorage.setItem(SHOWN_FLAG, true);
}

function getSpeedometerStyles(layout: object): Record<string, unknown> {
	const { Speedometer: entry } = layout as Record<string, unknown>;
	return isObject(entry) && isObject(entry.dynamicStyles) ? entry.dynamicStyles : {};
}

/**
 * Adds the legacy color profiles to those of base_<name> (see addProfilesToBase) and writes the base if that changed
 * anything. Returns the speedometers pointed at profiles that had to be renamed, or null if saving the base failed.
 */
function addLegacyProfilesToBase(
	customizer: HudCustomizer,
	name: string,
	profiles: RangeColorProfile[],
	speedometers: SpeedometerSettings[],
	shippedProfiles: RangeColorProfile[]
): SpeedometerSettings[] | null {
	const fileName = BASE_FILE_PREFIX + name;
	const raw = customizer.loadLayout(fileName);
	const result = addProfilesToBase(parseBaseFile(raw), shippedProfiles, profiles, speedometers);

	if (result.changed) {
		const data = serializeBaseFile(result.base, parseBaseRenames(raw));
		if (!customizer.saveLayout(fileName, data)) {
			$.Warning(`Failed to add legacy color profiles to ${fileName}`);
			return null;
		}
	}
	return result.speedometers;
}
