import { CustomizerPropertyType, registerHUDCustomizerComponent } from 'common/hud-customizer';
import { SpeedometerColorType, SpeedometerType } from 'common/speedometer';
import { GamemodeCategory, GamemodeCategoryToGamemode } from 'common/web/enums/gamemode.enum';
import { GamemodeCategories } from 'common/web/maps/gamemodes.map';
import { rgbaStringToTuple, RgbaTuple, tupleToRgbaString } from 'util/colors';
import { PanelHandler } from 'util/module-helpers';

interface Range {
	min: number;
	max: number;
	/** Gradient made from the range's color, built once since it's read on every speed update */
	fill: color;
}
type RuntimeSettings = SpeedometerSettingsAPI.Settings & { range_colors?: Range[] };

// Highest speed that can be entered for a bar's max speed and markers
const SPEED_LIMIT = 3500;

// TODO: LOCALIZE_ME
const MARKER_LIST_FIELDS = [{ name: 'Speed', min: 0, max: SPEED_LIMIT }];
const MARKER_LIST_LABELS = {
	item: 'Marker %n%',
	add: 'Add Marker',
	none: 'No Markers',
	delete: 'Delete Marker'
};

// dropdown value for not using a range color profile
const NO_PROFILE = 'noprofile';

// range color highlight amount
const RANGE_HIGHLIGHT = 75;

interface SpeedoBar {
	meter: ProgressBar | VerticalProgressBar;
	/** Sets how much of the meter is filled, from 0 to 1 */
	setValue: (value: number) => void;
	settings: RuntimeSettings;
	/** Speed at which the bar is full */
	maxSpeed: number;
	isVertical: boolean;
	visible: boolean;
	thickness: number;
	markerSpeeds: number[];
	markers: Panel[];
	speed: number;
	fill?: color;
	/** Fill when the bar has no range color profile */
	defaultFill?: color;
	/** Fill for speeds outside of every range */
	outOfRangeFill: color;
}

function createSpeedoBar(
	meter: ProgressBar | VerticalProgressBar,
	setValue: (value: number) => void,
	enabledAxes: [boolean, boolean, boolean],
	isVertical: boolean
): SpeedoBar {
	return {
		meter,
		setValue,
		settings: {
			enabled_axes: enabledAxes,
			custom_label: 'speedoBar',
			type: SpeedometerType.OVERALL_VELOCITY,
			color_type: SpeedometerColorType.NONE
		},
		maxSpeed: 1, // set by the customizer
		isVertical,
		visible: true,
		thickness: 1, // set by the customizer
		markerSpeeds: [],
		markers: [],
		speed: 0,
		outOfRangeFill: createRangeGradient('rgba(255, 255, 255, 1)', isVertical)
	};
}

/** Gradient along the length of a bar, from left to right or from bottom to top */
function createGradient(from: string, to: string, isVertical: boolean): color {
	const points = isVertical ? '0% 100%, 0% 0%' : '0% 0%, 100% 0%';
	return `gradient(linear, ${points}, from (${from}), to(${to}))` as color;
}

function createRangeGradient(rangeColor: rgbaColor, isVertical: boolean): color {
	const [red, green, blue, alpha] = rgbaStringToTuple(rangeColor);
	const highlight = [red, green, blue].map((channel) => Math.min(channel + RANGE_HIGHLIGHT, 255));
	return createGradient(rangeColor, tupleToRgbaString([...highlight, alpha] as RgbaTuple), isVertical);
}

@PanelHandler()
class SpeedoBarHandler {
	readonly panels = {
		cp: $.GetContextPanel<MomHudSpeedoBars>(),
		horizontalContainer: $<Panel>('#HorizontalSpeedoBarContainer'),
		horizontalMeter: $<ProgressBar>('#HorizontalSpeedoBarMeter'),
		verticalMeter: $<VerticalProgressBar>('#VerticalSpeedoBarMeter')
	};

	readonly bars = {
		horizontal: createSpeedoBar(
			this.panels.horizontalMeter,
			(value) => (this.panels.horizontalMeter.value = value),
			[true, true, false],
			false
		),
		vertical: createSpeedoBar(
			this.panels.verticalMeter,
			(value) => (this.panels.verticalMeter.handler.value = value),
			[false, false, true],
			true
		)
	};

	/** Shared by both profile dropdowns. Updated in place, since the customizer keeps a reference to it */
	readonly profileOptions: Array<{ label: string; value: string }> = [];

	markersVisible = true;
	markerWidth = 1;
	markerColor: color | undefined;

	horizontalMeterLength = 0;

	constructor() {
		$.RegisterForUnhandledEvent('HudThink', () => this.updateHorizontalMeterLength());

		// Same events as the speedometers: color profiles load before speedometer settings, but can be saved separately
		$.RegisterForUnhandledEvent('OnSpeedometerSettingsLoaded', (success) => this.onColorProfilesUpdate(success));
		$.RegisterForUnhandledEvent('OnRangeColorProfilesSaved', (success) => this.onColorProfilesUpdate(success));
		this.updateProfileOptions();

		registerHUDCustomizerComponent($.GetContextPanel(), {
			name: 'Speedo Bars', // TODO: LOCALIZE_ME
			resizeX: true,
			resizeY: true,
			gamemode: GamemodeCategoryToGamemode.get(GamemodeCategory.SJ),
			// not OnSpeedometerUpdate, since that only fires while the speedometers are visible
			events: {
				event: 'HudProcessInput',
				panel: $.GetContextPanel(),
				callbackFn: () => this.onSpeedoBarsUpdate()
			},
			dynamicStyles: {
				showHorizontalBar: {
					name: 'Show Horizontal Bar', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => this.setBarVisible(this.bars.horizontal, value)
				},
				showVerticalBar: {
					name: 'Show Vertical Bar', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => this.setBarVisible(this.bars.vertical, value)
				},
				colors: {
					name: $.Localize('#Customizer_Colors'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [
						{ styleID: 'horizontalColorProfile' },
						{ styleID: 'verticalColorProfile' },
						{ styleID: 'fillGradient' },
						{ styleID: 'backgroundGradient' },
						{ styleID: 'markerColor' }
					]
				},
				horizontalColorProfile: {
					name: 'Horizontal Color Profile', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.DROPDOWN,
					options: this.profileOptions,
					callbackFunc: (_, value) => this.setColorProfile(this.bars.horizontal, value)
				},
				verticalColorProfile: {
					name: 'Vertical Color Profile', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.DROPDOWN,
					options: this.profileOptions,
					callbackFunc: (_, value) => this.setColorProfile(this.bars.vertical, value)
				},
				fillGradient: {
					name: 'No Profile Fill', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.GRADIENT_PICKER,
					callbackFunc: (_, value) => {
						for (const bar of [this.bars.horizontal, this.bars.vertical]) {
							bar.defaultFill = createGradient(value[0], value[1], bar.isVertical);
							this.colorBar(bar);
						}
					}
				},
				backgroundGradient: {
					name: $.Localize('#Customizer_Background'),
					type: CustomizerPropertyType.GRADIENT_PICKER,
					callbackFunc: (_, value) => {
						for (const { meter, isVertical } of [this.bars.horizontal, this.bars.vertical]) {
							meter.style.backgroundColor = createGradient(value[0], value[1], isVertical);
						}
					}
				},
				markerColor: {
					name: 'Marker Color', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => {
						this.markerColor = value as color;
						this.updateMarkers(this.bars.horizontal);
						this.updateMarkers(this.bars.vertical);
					}
				},
				markers: {
					name: 'Markers', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [
						{ styleID: 'showMarkers' },
						{ styleID: 'markerWidth' },
						{ styleID: 'horizontalMarkers' },
						{ styleID: 'verticalMarkers' }
					]
				},
				showMarkers: {
					name: 'Show Markers', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => {
						this.markersVisible = value;
						this.updateMarkers(this.bars.horizontal);
						this.updateMarkers(this.bars.vertical);
					}
				},
				markerWidth: {
					name: $.Localize('#Customizer_Width'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => {
						this.markerWidth = value;
						this.updateMarkers(this.bars.horizontal);
						this.updateMarkers(this.bars.vertical);
					},
					settingProps: { min: 1, max: 20 }
				},
				horizontalMarkers: {
					name: 'Horizontal', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.NUMBER_LIST,
					listFields: MARKER_LIST_FIELDS,
					listLabels: MARKER_LIST_LABELS,
					callbackFunc: (_, value) => this.setMarkers(this.bars.horizontal, value)
				},
				verticalMarkers: {
					name: 'Vertical', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.NUMBER_LIST,
					listFields: MARKER_LIST_FIELDS,
					listLabels: MARKER_LIST_LABELS,
					callbackFunc: (_, value) => this.setMarkers(this.bars.vertical, value)
				},
				maxSpeeds: {
					name: 'Max Speed', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [{ styleID: 'horizontalMaxSpeed' }, { styleID: 'verticalMaxSpeed' }]
				},
				horizontalMaxSpeed: {
					name: 'Horizontal', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => this.setMaxSpeed(this.bars.horizontal, value),
					settingProps: { min: 1, max: SPEED_LIMIT }
				},
				verticalMaxSpeed: {
					name: 'Vertical', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => this.setMaxSpeed(this.bars.vertical, value),
					settingProps: { min: 1, max: SPEED_LIMIT }
				},
				thickness: {
					name: 'Bar Thickness', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [{ styleID: 'horizontalThickness' }, { styleID: 'verticalThickness' }]
				},
				horizontalThickness: {
					name: 'Horizontal', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => this.setThickness(this.bars.horizontal, value),
					settingProps: { min: 1, max: 100 }
				},
				verticalThickness: {
					name: 'Vertical', // TODO: LOCALIZE_ME
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => this.setThickness(this.bars.vertical, value),
					settingProps: { min: 1, max: 100 }
				},
				borderStyles: {
					name: $.Localize('#Customizer_Sticky_Charge_BorderStyles'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [{ styleID: 'borderWidth' }, { styleID: 'borderColor' }, { styleID: 'borderRadius' }]
				},
				borderWidth: {
					name: $.Localize('#Customizer_BorderWidth'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: '.speedobar__meter',
					styleProperty: 'borderWidth',
					valueFn: (value) => `${value}px`
				},
				borderColor: {
					name: $.Localize('#Customizer_BorderColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: '.speedobar__meter',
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
					targetPanel: '.speedobar__meter',
					styleProperty: 'borderRadius',
					valueFn: (value) => `${value}px`,
					settingProps: { min: 0, max: 10 }
				},
				fillRadius: {
					name: $.Localize('#Customizer_Fill'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: ['.ProgressBarLeft', '.verticalprogressbar__fill'],
					styleProperty: 'borderRadius',
					valueFn: (value) => `${value}px`,
					settingProps: { min: 0, max: 10 }
				}
			}
		});
	}

	setBarVisible(bar: SpeedoBar, visible: boolean) {
		bar.visible = visible;
		bar.meter.visible = visible;
		this.updateHorizontalLayout();
		this.updateMarkers(bar);
	}

	setThickness(bar: SpeedoBar, thickness: number) {
		bar.thickness = thickness;
		if (bar.isVertical) bar.meter.style.width = `${thickness}px`;
		else bar.meter.style.height = `${thickness}px`;
		this.updateHorizontalLayout();
		this.updateMarkers(bar);
	}

	setMaxSpeed(bar: SpeedoBar, maxSpeed: number) {
		bar.maxSpeed = Math.max(maxSpeed, 1);
		bar.setValue(bar.speed / bar.maxSpeed);
		this.updateMarkers(bar);
	}

	setMarkers(bar: SpeedoBar, speeds: number[]) {
		// a hand-edited value might not be a list
		bar.markerSpeeds = Array.isArray(speeds) ? speeds : [];
		this.updateMarkers(bar);
	}

	/** Matches the bar's marker panels to the bar and marker settings */
	updateMarkers(bar: SpeedoBar) {
		// markers past the end of the bar aren't shown
		const speeds =
			bar.visible && this.markersVisible ? bar.markerSpeeds.filter((speed) => speed <= bar.maxSpeed) : [];

		while (bar.markers.length > speeds.length) bar.markers.pop()!.DeleteAsync(0);
		while (bar.markers.length < speeds.length) {
			bar.markers.push(
				$.CreatePanel('Panel', this.panels.cp, '', {
					class: `speedobar__marker speedobar__marker__${bar.isVertical ? 'vertical' : 'horizontal'}`
				})
			);
		}

		for (const [i, marker] of bar.markers.entries()) {
			const percentage = (speeds[i] / bar.maxSpeed) * 100;
			// offset by half the marker's width, so it's centered on its speed
			if (bar.isVertical) {
				marker.style.position = `0 ${-percentage}% 0`;
				marker.style.width = `${bar.thickness}px`;
				marker.style.height = `${this.markerWidth}px`;
				marker.style.transform = `translateY(${this.markerWidth / 2}px)`;
			} else {
				marker.style.position = `${percentage}% 0 0`;
				marker.style.width = `${this.markerWidth}px`;
				marker.style.height = `${bar.thickness}px`;
				marker.style.marginLeft = `${-this.markerWidth / 2}px`;
			}
			if (this.markerColor) marker.style.backgroundColor = this.markerColor;
		}
	}

	updateHorizontalMeterLength() {
		const { actuallayoutwidth, actualuiscale_x } = this.panels.cp;
		const length = actuallayoutwidth / actualuiscale_x;
		if (!Number.isFinite(length) || length === this.horizontalMeterLength) return;

		this.horizontalMeterLength = length;
		this.updateHorizontalLayout();
	}

	/**
	 * Cuts off the start of the horizontal bar halfway underneath the vertical bar, so it can't show around the vertical
	 * bar's outer edge. The meter keeps its full length, so its speeds still line up with the markers.
	 */
	updateHorizontalLayout() {
		const { horizontalContainer, horizontalMeter } = this.panels;
		const { vertical } = this.bars;
		const start = vertical.visible ? Math.floor(vertical.thickness / 2) : 0;

		horizontalContainer.style.marginLeft = `${start}px`;
		horizontalContainer.style.width = `${Math.max(this.horizontalMeterLength - start, 0)}px`;
		horizontalMeter.style.width = `${this.horizontalMeterLength}px`;
		horizontalMeter.style.position = `${-start}px 0px 0px`;
	}

	onSpeedoBarsUpdate() {
		const velocity = MomentumPlayerAPI.GetVelocity();
		this.updateBar(this.bars.horizontal, velocity);
		this.updateBar(this.bars.vertical, velocity);
	}

	updateBar(bar: SpeedoBar, velocity: vec3) {
		bar.speed = this.getSpeedFromVelocity(velocity, bar.settings);
		bar.setValue(bar.speed / bar.maxSpeed);
		this.colorBar(bar);
	}

	colorBar(bar: SpeedoBar) {
		const fill = this.getFill(bar);
		if (!fill || fill === bar.fill) return;

		bar.fill = fill;
		const fillClass = bar.isVertical ? 'verticalprogressbar__fill' : 'ProgressBarLeft';
		for (const panel of bar.meter.FindChildrenWithClassTraverse(fillClass)) {
			panel.style.backgroundColor = fill;
		}
	}

	getFill({ settings, speed, defaultFill, outOfRangeFill }: SpeedoBar): color | undefined {
		if (settings.color_type !== SpeedometerColorType.RANGE || !settings.range_colors) return defaultFill;

		// Like the speedometers, the last matching range wins, and speeds outside of every range are white
		let fill = outOfRangeFill;
		for (const range of settings.range_colors) {
			if (speed >= range.min && speed <= range.max) fill = range.fill;
		}
		return fill;
	}

	setColorProfile(bar: SpeedoBar, profileName: string) {
		const hasProfile = profileName !== NO_PROFILE;
		bar.settings.color_type = hasProfile ? SpeedometerColorType.RANGE : SpeedometerColorType.NONE;
		bar.settings.range_color_profile = hasProfile ? profileName : undefined;
		this.updateRangeColors(bar);
	}

	/** Reads the ranges of the bar's color profile. Without any, e.g. if it was deleted, the default fill is used */
	updateRangeColors(bar: SpeedoBar) {
		const profile = SpeedometerSettingsAPI.GetColorProfiles()?.find(
			({ profile_name }) => profile_name === bar.settings.range_color_profile
		);
		bar.settings.range_colors = profile?.profile_ranges?.map(({ min, max, color }) => ({
			min,
			max,
			fill: createRangeGradient(tupleToRgbaString(color), bar.isVertical)
		}));
		this.colorBar(bar);
	}

	updateProfileOptions() {
		const profiles = SpeedometerSettingsAPI.GetColorProfiles() ?? [];
		this.profileOptions.splice(
			0,
			this.profileOptions.length,
			{ label: $.Localize('#Settings_Speedometer_ColorProfile_Type0'), value: NO_PROFILE },
			...profiles.map(({ profile_name }) => ({ label: $.Localize(profile_name), value: profile_name }))
		);
	}

	onColorProfilesUpdate(success: boolean) {
		if (!success) {
			$.Warning('Failed to load range color profiles for speedo bars!');
			return;
		}

		this.updateProfileOptions();
		this.updateRangeColors(this.bars.horizontal);
		this.updateRangeColors(this.bars.vertical);
	}

	// copied from `hud/speedometer.ts`, should probably be imported from a util file instead
	getSpeedFromVelocity({ x, y, z }: vec3, settings: SpeedometerSettingsAPI.Settings): float {
		const [xEnabled, yEnabled, zEnabled] = settings.enabled_axes;
		// @ts-expect-error - fastest way to do this, using type coercion (false = 0, true = 1)
		const numAxes = xEnabled + yEnabled + zEnabled;

		if (numAxes > 1) {
			let squaredParts = 0;
			if (xEnabled) squaredParts += x ** 2;
			if (yEnabled) squaredParts += y ** 2;
			if (zEnabled) squaredParts += z ** 2;
			return Math.sqrt(squaredParts);
		} else if (numAxes === 1) {
			if (xEnabled) return Math.abs(x);
			if (yEnabled) return Math.abs(y);
			if (zEnabled) return Math.abs(z);
		} else {
			$.Warning('Speedometer with no enabled axes found');
			return 0;
		}
	}
}
