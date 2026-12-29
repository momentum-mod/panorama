import {
	CustomizerComponentProperties,
	CustomizerPropertyType,
	CustomizerRenderApi,
	DynamicStyleProperties,
	IHudCustomizerHandler,
	QuerySelector,
	registerHUDCustomizerComponent,
	StyleID
} from 'common/hud-customizer';
import * as LayoutUtil from 'common/layout';
import * as Enum from 'util/enum';
import { traverseChildren } from 'util/functions';
import { GamemodeInfo, GamemodeInfoList, getGamemodeForFile, isDefaultLayoutName } from 'common/gamemode';
import { Gamemode } from 'common/web/enums/gamemode.enum';
import { PanelHandler } from 'util/module-helpers';
import { mergeDeep, compareDeepIgnoreNull, compareDeepAsymmetric } from 'util/functions';
import { importLegacySpeedometers } from 'common/speedometer-legacy-import';
import { resolveLayers } from 'common/hud-keyed-lists';
import { CopyToOtherPresetsData } from 'modals/popups/hud-customizer-copy-to-other-presets';

/** Structure of layout stored out to JSON */
interface ComponentLayout {
	/** Whether the panel is visible, and its event handler logic runs (TODO: verify this. does HudPRocessInput and stuff fire when this is off?) */
	enabled: boolean;

	/** Offset from left of entire screen TODO: groups? */
	offsetX: number;

	/** Offset from top of entire screen TODO: groups? */
	offsetY: number;

	/** If not provided, gets fit-children */
	width?: number;

	/** If not provided, gets fit-children */
	height?: number;

	/** Stored dynamicStyle values, usually string / number / bool */
	dynamicStyles?: Record<StyleID, any>;

	/**
	 * Position in its layer stack, 0 being the backmost. If not provided, components keep the order they're in in
	 * hud.xml. @see HudCustomizerHandler.getLayerStack
	 */
	layer?: number;
}

export type ResetOptions = { position: boolean; styles: boolean };

export interface HudLayout extends Record<string, ComponentLayout> {}

enum Axis {
	X = 0,
	Y = 1
}

const Axes = [Axis.X, Axis.Y] as const;

enum DragMode {
	MOVE = 0,
	RESIZE_TOP = 1,
	RESIZE_TOP_RIGHT = 2,
	RESIZE_RIGHT = 3,
	RESIZE_BOTTOM_RIGHT = 4,
	RESIZE_BOTTOM = 5,
	RESIZE_BOTTOM_LEFT = 6,
	RESIZE_LEFT = 7,
	RESIZE_TOP_LEFT = 8
}

type ResizeMode = Exclude<DragMode, DragMode.MOVE>;

interface Gridline {
	panel: Panel;
	offset: number;
}

type GridlineForAxis = [Gridline[], Gridline[]];

/**Returns currently set resolution, not actual window dimensions */
const WINDOW_DIMENSIONS = GameInterfaceAPI.GetWindowDimensions();

/** Panorama assumes 1920x1080 resolution as base */
const DEFAULT_WIDTH = 1920;
const DEFAULT_HEIGHT = 1080;

/** Used to scale absolutely positioned panels on different aspect ratios */
const SCALE_FACTOR = WINDOW_DIMENSIONS.height / DEFAULT_HEIGHT;
const VIRTUAL_WIDTH = WINDOW_DIMENSIONS.width / SCALE_FACTOR;
const VIRTUAL_CENTER_X = VIRTUAL_WIDTH / 2;

/** Minimum width/height (px) a panel can be resized to. Overridden per-panel by in-line min-width/min-height. See onEndDrag() comments for more info */
const MINIMUM_PANEL_SIZE = 10;

// Fraction of grid spacing to snap within
const SNAPPING_THRESHOLD = 0.1;

// Fraction of grid spacing to snap within for the center line
const CENTER_SNAPPING_THRESHOLD = 0.15;

// Margin around the overlay panel. Needed so that resize handles etc. don't get cut off.
const OVERLAY_MARGIN = 32;
/** Size of a resize handle, which sits just outside the component. Matches the knob size in customizer.scss */
const RESIZE_KNOB_SIZE = 14;
/** Distance within which an edge or center snaps to another component's edge or center, in 1080p layout px */
const ELEMENT_SNAPPING_THRESHOLD = 8;

/** Panels the customizer doesn't manage that layered components can be moved past without splitting their stack */
const LAYER_TRANSPARENT_PANEL_TYPES: ReadonlySet<string> = new Set(['MomHudVoice']);

/** Space kept free below the customizer menu, in 1080p layout px */
const SETTINGS_BOTTOM_MARGIN = 16;
/** Smallest height the active component's settings list is squeezed to, in 1080p layout px */
const SETTINGS_MIN_HEIGHT = 120;

interface DynamicStyle {
	properties: Readonly<DynamicStyleProperties>;
	value?: any;
}

type ActiveGamemodeInfo = {
	gamemode: Gamemode;
	id: string;
	name: string; // Localized
};

/**
 * Represents a customizable HUD component, able to be loaded from and serialized to layout files.
 *
 * These classes are responsible for their inner panels's actual layout; updating size, position, enabled etc...
 * update the values saved out to layout, AND update the actual panel's properties.
 *
 * Panorama layouting tends to be very wonky (endless float imprecision, even for nat numbers), so it's easier to store
 * position (offsetX/offsetY) and size (width/height) as JS values, and update the underlying panel's position via
 * setters.
 */
class Component {
	readonly id: string;
	readonly panel: GenericPanel;
	readonly dragPanel?: GenericPanel;
	readonly properties: Readonly<CustomizerComponentProperties>;
	readonly dynamicStyles?: Record<StyleID, DynamicStyle>;

	private _enabled: boolean = undefined!;
	private _offsetX: number = undefined!;
	private _offsetY: number = undefined!;
	private _width: number | undefined = undefined!;
	private _height: number | undefined = undefined!;

	/** @see ComponentLayout.layer */
	layer: number | undefined;

	// A record of CustomizerSettings dynamic styles <StyleID, value>
	static referencedValues: Record<string, any> = {};

	// A record of CustomizerSettings dynamic styles <StyleID, Set of StyleID of components that use that style as reference>
	static referencedValueListeners: Record<string, Map<string, Set<string>>> = {};

	/** @see registerHUDCustomizerComponent */
	static register(panel: GenericPanel, properties: CustomizerComponentProperties): Component {
		if (!HudCustomizerHandler.defaultLayout[panel.id]) return null;
		return new Component(panel, properties);
	}

	private constructor(panel: GenericPanel, properties: CustomizerComponentProperties) {
		this.panel = panel;
		this.dragPanel = properties.dragPanel;
		this.properties = properties;
		this.id = panel.id;

		const componentLayout = HudCustomizerHandler.presetLayout[this.id];

		if (!componentLayout)
			throw new Error(`HudCustomizer: Could not load layout for HUD customizer component ${this.id}`);

		this.enabled = this.properties.canDisable === false ? true : (componentLayout.enabled ?? true);
		this.width = componentLayout.width ?? undefined;
		this.height = componentLayout.height ?? undefined;
		this._offsetY = componentLayout.offsetY; // Stupid, but needed with current setPosition stuff. Move to C++!
		this.offsetX = this.getScaledOffsetX(componentLayout.offsetX);
		this.offsetY = componentLayout.offsetY;
		this.layer = componentLayout.layer ?? undefined;

		if (properties.dynamicStyles) {
			this.dynamicStyles = {};

			for (const [styleID, styleProps] of Object.entries(properties.dynamicStyles)) {
				const value = componentLayout.dynamicStyles?.[styleID as StyleID];

				if (value === undefined) {
					if (styleProps.type === CustomizerPropertyType.NONE) {
						// NONE types have no value
						this.dynamicStyles[styleID] = { properties: styleProps as DynamicStyleProperties };
						continue;
					}
					throw new Error(
						`HudCustomizer: Could not load dynamic style value for ${styleID} in component ${this.id}`
					);
				}

				const dynamicStyle = {
					properties: styleProps as DynamicStyleProperties,
					value
				};

				if (String(value).startsWith('$')) {
					const refKey = value.slice(1);
					if (!Component.referencedValueListeners[refKey]) {
						Component.referencedValueListeners[refKey] = new Map();
					}

					const styleSet = Component.referencedValueListeners[refKey].get(this.id) ?? new Set<StyleID>();
					styleSet.add(styleID as StyleID);
					Component.referencedValueListeners[refKey].set(this.id, styleSet);
				}

				for (const { event, panel, callback } of styleProps.events ?? []) {
					// Register provided callbacks events requested on the given panel. When that event fires, we
					// call the callback with the current DynamicStyle's value, allowing components to style panels
					// they generate.
					// Not cleaning these handlers up since customizer is reloaded at same time as everything else,
					// Panorama cleans them up.
					$.RegisterEventHandler(event, panel, (...args: any[]) => {
						const styleValue =
							dynamicStyle.properties.valueFn?.(dynamicStyle.value as any) ?? dynamicStyle.value;
						(callback as any)(styleValue, ...args);
					});
				}

				for (const { event, callback } of styleProps.unhandledEvents ?? []) {
					$.RegisterForUnhandledEvent(event, (...args: any[]) => {
						const styleValue =
							dynamicStyle.properties.valueFn?.(dynamicStyle.value as any) ?? dynamicStyle.value;
						(callback as any)(styleValue, ...args);
					});
				}

				this.dynamicStyles[styleID] = dynamicStyle;
				this.applyDynamicStyle(dynamicStyle, true);
			}
		}

		properties.postInit?.();
	}

	get enabled(): boolean {
		return this._enabled;
	}

	set enabled(enabled: boolean) {
		this._enabled = enabled;
		this.panel.enabled = enabled;
	}

	get offsetX(): number {
		return this._offsetX;
	}

	set offsetX(x: number) {
		this._offsetX = x;
		LayoutUtil.setPosition(this.panel, this._offsetX, this._offsetY);
	}

	get offsetY(): number {
		return this._offsetY;
	}

	set offsetY(y: number) {
		this._offsetY = y;
		LayoutUtil.setPosition(this.panel, this._offsetX, this._offsetY);
	}

	get width(): number | undefined {
		return this._width;
	}

	set width(width: number | undefined) {
		this._width = width;

		// If we're passed an undefined width, do nothing so that the panel can use fit-children
		if (width !== undefined) {
			LayoutUtil.setWidth(this.panel, width);
		}
	}

	get height(): number | undefined {
		return this._height;
	}

	set height(height: number | undefined) {
		this._height = height;

		if (height !== undefined) {
			LayoutUtil.setHeight(this.panel, height);
		}

		// resizing a component sized by a setting changes the setting, which settles the height on a whole value
		const heightStyle = this.properties.heightStyle;
		const style = heightStyle && this.dynamicStyles?.[heightStyle.styleID];
		if (style && height !== undefined) {
			style.value = Math.round(height / this.getHeightScale());
			this.applyDynamicStyle(style);
		}
	}

	/**
	 * Scales the offset to current aspect ratio. If the component has static width, it uses the center as anchor point
	 * @param offset: An offset in 1920x1080 resolution
	 * @returns An offset scaled to current aspect ratio
	 */
	getScaledOffsetX(offset: number): number {
		const anchor = this.width ? offset + this.width / 2 : offset;

		if (anchor < DEFAULT_WIDTH / 3) {
			// 1. Left Anchored: Distance from left edge remains constant
			return offset;
		} else if (anchor > (DEFAULT_WIDTH / 3) * 2) {
			// 2. Right Anchored: Distance from right edge remains constant
			const distanceToRight = DEFAULT_WIDTH - offset;
			return VIRTUAL_WIDTH - distanceToRight;
		} else {
			// 3. Center Anchored: Distance from center remains constant
			const distanceToCenter = offset - DEFAULT_WIDTH / 2;
			return VIRTUAL_CENTER_X + distanceToCenter;
		}
	}

	/**
	 * Rescales current offsetX to 1920x1080 for saving
	 */
	getDefaultOffsetX() {
		const anchor = this.width ? this.offsetX + this.width / 2 : this.offsetX;

		if (anchor < DEFAULT_WIDTH / 3) {
			// Left Anchored: Distance from left edge is 1:1
			return this.offsetX;
		} else if (anchor > VIRTUAL_WIDTH - DEFAULT_WIDTH / 3) {
			// Right Anchored: Re-apply distance from the virtual right edge to 1920
			return this.offsetX - VIRTUAL_WIDTH + DEFAULT_WIDTH;
		} else {
			// Center Anchored: Re-apply distance from the virtual center to 960
			return this.offsetX - VIRTUAL_CENTER_X + DEFAULT_WIDTH / 2;
		}
	}

	/** Gets serializable parts of the components for saving */
	getLayout(): ComponentLayout {
		return {
			enabled: this.enabled,
			offsetX: this.getDefaultOffsetX(),
			offsetY: this.offsetY,
			...(this.width !== null && { width: this.width }),
			// a height that comes from a setting is stored as that setting
			...(this.height !== null && !this.properties.heightStyle && { height: this.height }),
			...(this.layer !== undefined && { layer: this.layer }),
			...(this.dynamicStyles && {
				dynamicStyles: Object.fromEntries(
					Object.entries(this.dynamicStyles)
						.filter(([_, dynamicStyle]) => dynamicStyle.value !== null)
						.map(([styleID, dynamicStyle]) => [styleID, dynamicStyle.value])
				)
			})
		};
	}

	/** Reset a component to its original state. */
	reset(options: ResetOptions): void {
		const defaultComponentLayout = HudCustomizerHandler.defaultLayout[this.id];
		if (!defaultComponentLayout)
			throw new Error(`HudCustomizer: Could not load default layout for HUD customizer component ${this.id}`);

		if (options.styles) {
			this.width = defaultComponentLayout.width ?? undefined;
			this.height = defaultComponentLayout.height ?? undefined;

			for (const [styleID, dynamicStyle] of Object.entries(this.dynamicStyles ?? {})) {
				const defaultValue = defaultComponentLayout.dynamicStyles?.[styleID];
				if (defaultValue !== undefined) {
					dynamicStyle.value = defaultValue;
					this.applyDynamicStyle(dynamicStyle);
				}
			}
		}

		if (options.position) {
			this.offsetX = this.getScaledOffsetX(defaultComponentLayout.offsetX);
			this.offsetY = defaultComponentLayout.offsetY;
		}

		this.properties.postInit?.();
	}

	/** Reset a single dynamic style to it's original state */
	resetSingle(styleID: StyleID): void {
		const defaultValue = HudCustomizerHandler.defaultLayout[this.id].dynamicStyles?.[styleID];
		this.setDynamicStyle(styleID, defaultValue);
	}

	/** Applies the value (usually from stored layout/live settings) to a component */
	setDynamicStyle(styleID: StyleID, value: any): void {
		if (!this.dynamicStyles || !this.dynamicStyles[styleID])
			throw new Error(`Component ${this.id} does not have dynamic style ${styleID}`);

		const dynamicStyle = this.dynamicStyles[styleID];
		dynamicStyle.value = value;
		this.applyDynamicStyle(dynamicStyle);
	}

	applyDynamicStyle(style: DynamicStyle, isInit: boolean = false): void {
		const targetPanels: GenericPanel[] = [];
		if (style.properties.targetPanel) {
			const selectors = Array.isArray(style.properties.targetPanel)
				? style.properties.targetPanel
				: [style.properties.targetPanel];
			for (const selector of selectors) {
				const targets = cssPanelLookup(this.panel, selector);
				if (targets) {
					targetPanels.push(...(Array.isArray(targets) ? targets : [targets]));
				}
			}
		} else {
			targetPanels.push(this.panel);
		}

		let styleValue = style.value;
		if (String(styleValue).startsWith('$')) {
			const refKey = styleValue.slice(1);
			styleValue = Component.referencedValues?.[refKey] ?? undefined;
		}

		if (style.properties.styleProperty && styleValue !== undefined) {
			const modifiedValue = style.properties.valueFn?.(styleValue) ?? styleValue;

			if (modifiedValue !== undefined) {
				for (const panel of targetPanels) {
					(panel as any).style[style.properties.styleProperty] = modifiedValue;
					// @ts-expect-error wadsasdasd
					panel.MarkStylesDirty(true);
				}
			}
		}

		if (styleValue !== undefined && style.properties.callbackFunc) {
			for (const panel of targetPanels) {
				style.properties.callbackFunc(panel, styleValue);
			}
		}

		if (!isInit && style.properties.onChanged) {
			style.properties.onChanged(styleValue);
		}

		// any setting can change the height scale, so this follows every setting, after the component has seen it
		this.syncHeightFromStyle();
	}

	/** How many px of height one unit of the height style is */
	getHeightScale(): number {
		const scale = this.properties.heightStyle?.scale ?? 1;
		return typeof scale === 'function' ? scale() : scale;
	}

	/** Takes the height from the height style, for components sized by a setting */
	syncHeightFromStyle(): void {
		const heightStyle = this.properties.heightStyle;
		const value = heightStyle && this.dynamicStyles?.[heightStyle.styleID]?.value;
		if (!Number.isFinite(value)) return;

		this._height = value * this.getHeightScale();
		LayoutUtil.setHeight(this.panel, this._height);
	}

	reloadDynamicStyles(): void {
		if (!this.dynamicStyles) return;
		for (const style of Object.values(this.dynamicStyles)) {
			this.applyDynamicStyle(style);
		}
	}
}

@PanelHandler()
class HudCustomizerHandler implements IHudCustomizerHandler {
	readonly panels = {
		customizer: $.GetContextPanel<HudCustomizer>()!,
		dragPanel: $<Panel>('#DragPanel')!,
		dragResizeKnob: $<Panel>('#DragKnob')!,
		overlay: $<Panel>('#Overlay')!,
		overlayInner: $<Panel>('#OverlayInner')!,
		settings: $<Panel>('#CustomizerSettings')!,
		presetSettings: $<Panel>('#PresetSettings')!,
		presetSettingList: $<Panel>('#PresetSettingsList')!,
		generalComponentContainer: $<Panel>('#GeneralComponentsContainer')!,
		generalComponentList: $<Panel>('#GeneralComponentList')!,
		gamemodeComponentContainer: $<Panel>('#GamemodeComponentsContainer')!,
		gamemodeComponentList: $<Panel>('#GamemodeComponentList')!,
		activeComponentSettings: $<Panel>('#ActiveComponentSettings')!,
		activeComponentName: $<Label>('#ActiveComponentName')!,
		activeComponentSettingsList: $<Panel>('#ActiveComponentSettingsList')!,
		resizeKnobs: $<Panel>('#ResizeKnobs')!,
		grid: $.GetContextPanel().GetParent()!.FindChildTraverse('HudCustomizerGrid')!
	};

	// Makes sure layout isn't saved before hud is initialized
	customizerReady: boolean;

	components: Record<string, Component> = {};
	gridlines: GridlineForAxis = [[], []];
	activeComponent?: Component | undefined;
	activeGridlines: [Gridline | undefined, Gridline | undefined] = [undefined, undefined];
	fonts: string[] = [];

	resizeKnobs: Record<ResizeMode, Button> = undefined!;

	/** Puts each of the active component's settings controls back in step with its value, by style ID */
	settingRefreshers = new Map<StyleID, () => void>();

	/** Where the cursor was from the dragged edges when a resize started, so the edges don't jump to the cursor */
	resizeGrabOffset?: [number, number];

	dragStartHandle?: number;
	dragEndHandle?: number;
	onThinkHandle?: number;

	dragMode?: DragMode;

	gridSize: number = undefined!;
	enableSnapping: boolean = undefined!;
	snapToElements: boolean = undefined!;

	/** Edges and centers of the other visible components and the screen, per axis, gathered when a drag starts */
	elementSnapLines: [number[], number[]] = [[], []];
	/** Lines showing which element edge or center a drag snapped to, per axis */
	elementGuides?: [Panel, Panel];
	/** Where the active component was when the drag started, for locking a move to one axis */
	dragStartOffset: [number, number] = [0, 0];

	/** IDs of every panel the customizer can manage in any gamemode, which don't split layer stacks */
	customizerPanelIDs: Set<string> = new Set();
	/** Each layer stack parent's children in their hud.xml order, from before any were reordered */
	layerParentChildren = new Map<GenericPanel, GenericPanel[]>();

	presetList: Set<string>;
	unsavedPresets: Set<string> = new Set();

	static presetLayout: HudLayout;
	static defaultLayout: HudLayout;

	gamemodeInfo: ActiveGamemodeInfo;

	currentPreset: string;

	//Used because of a font bug
	private os: string;

	constructor() {
		registerHUDCustomizerComponent(this.panels.settings, {
			name: $.Localize('#Customizer_Customizer_Name'),
			dragPanel: $('#CustomizerSettingsHeader')!,
			resizeY: false,
			resizeX: false,
			canDisable: false,
			dynamicStyles: {
				// DISABLED UNTIL INPUT ISSUES ARE SOLVED, REFER TO CONVERSATION HERE:
				// https://discord.com/channels/235111289435717633/1337923493177589790/1540681350309224488
				// selectOnRightClick: {
				// 	name: $.Localize('#Customizer_Customizer_SelectOnRightClick'),
				// 	type: CustomizerPropertyType.CHECKBOX,
				// 	callbackFunc: (_, value) => this.toggleSelectOnRightClick(value)
				// },
				selectedBorder: {
					name: $.Localize('#Customizer_Customizer_SelectedBorder'),
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) =>
						this.panels.dragPanel.SetHasClass('hud-customizer-dragpanel__selected-border', value)
				},
				enableGrid: {
					name: $.Localize('#Customizer_Customizer_EnableGrid'),
					type: CustomizerPropertyType.CHECKBOX,
					children: [{ styleID: 'gridSize', showWhen: true }],
					callbackFunc: (_, value) => this.panels.grid.SetHasClass('hud-customizer-grid--enabled', value),
					onChanged: () => this.createGridLines(this.gridSize)
				},
				gridSize: {
					name: $.Localize('#Customizer_Customizer_GridSize'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => (this.gridSize = value),
					onChanged: () => this.createGridLines(this.gridSize),
					settingProps: { min: 4, max: 12 }
				},
				enableSnapping: {
					name: $.Localize('#Customizer_Customizer_EnableSnapping'),
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => (this.enableSnapping = value)
				},
				snapToElements: {
					name: $.Localize('#Customizer_Customizer_SnapToElements'),
					tooltip: $.Localize('#Customizer_Customizer_SnapToElements_Tooltip'),
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => (this.snapToElements = value)
				},
				defaultStyles: {
					name: $.Localize('#Customizer_Customizer_DefaultStyles'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [{ styleID: 'fontStyles' }, { styleID: 'colors' }]
				},
				fontStyles: {
					name: $.Localize('#Customizer_Customizer_FontStyles'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [{ styleID: 'fontPrimary' }, { styleID: 'fontSecondary' }]
				},
				fontPrimary: {
					name: $.Localize('#Customizer_Customizer_FontPrimary'),
					type: CustomizerPropertyType.FONT_PICKER,
					callbackFunc: (_, value) => (Component.referencedValues['fontPrimary'] = value),
					onChanged: (value) => this.updateReferencedValue('fontPrimary', value)
				},
				fontSecondary: {
					name: $.Localize('#Customizer_Customizer_FontSecondary'),
					type: CustomizerPropertyType.FONT_PICKER,
					callbackFunc: (_, value) => (Component.referencedValues['fontSecondary'] = value),
					onChanged: (value) => this.updateReferencedValue('fontSecondary', value)
				},
				colors: {
					name: $.Localize('#Customizer_Colors'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [
						{ styleID: 'fontColor' },
						{ styleID: 'gainColor' },
						{ styleID: 'lossColor' },
						{ styleID: 'progressBarBackgroundGradient' },
						{ styleID: 'progressBarFillGradient' },
						{ styleID: 'progressBarBlockedGradient' }
					]
				},
				fontColor: {
					name: $.Localize('#Customizer_Customizer_FontColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => (Component.referencedValues['fontColor'] = value),
					onChanged: (value) => this.updateReferencedValue('fontColor', value)
				},
				gainColor: {
					name: $.Localize('#Customizer_Gain'),
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => (Component.referencedValues['gainColor'] = value),
					onChanged: (value) => this.updateReferencedValue('gainColor', value)
				},
				lossColor: {
					name: $.Localize('#Customizer_Loss'),
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => (Component.referencedValues['lossColor'] = value),
					onChanged: (value) => this.updateReferencedValue('lossColor', value)
				},
				progressBarBackgroundGradient: {
					name: $.Localize('#Customizer_Customizer_ProgressBarBackgroundGradient'),
					type: CustomizerPropertyType.GRADIENT_PICKER,
					callbackFunc: (_, value) => (Component.referencedValues['progressBarBackgroundGradient'] = value),
					onChanged: (value) => this.updateReferencedValue('progressBarBackgroundGradient', value)
				},
				progressBarFillGradient: {
					name: $.Localize('#Customizer_Customizer_ProgressBarFillGradient'),
					type: CustomizerPropertyType.GRADIENT_PICKER,
					callbackFunc: (_, value) => (Component.referencedValues['progressBarFillGradient'] = value),
					onChanged: (value) => this.updateReferencedValue('progressBarFillGradient', value)
				},
				progressBarBlockedGradient: {
					name: $.Localize('#Customizer_Customizer_ProgressBarBlockedGradient'),
					type: CustomizerPropertyType.GRADIENT_PICKER,
					callbackFunc: (_, value) => (Component.referencedValues['progressBarBlockedGradient'] = value),
					onChanged: (value) => this.updateReferencedValue('progressBarBlockedGradient', value)
				}
			},
			postInit: () => {
				for (const refKey of Object.keys(Component.referencedValues)) {
					this.updateReferencedValue(refKey, Component.referencedValues[refKey], true);
				}

				this.createGridLines(this.gridSize);
			}
		});

		// Registers the *internal* variant of this event -- HudCustomizer_OpenedInternal is dispatched first and lets
		// components with special handling know to prepare for editing mode.
		$.RegisterForUnhandledEvent('HudCustomizer_OpenedInternal', () => this.enableEditing());
		$.RegisterForUnhandledEvent('HudCustomizer_Closed', () => {
			this.disableEditing();
			if (this.customizerReady) this.save();
		});

		$.RegisterForUnhandledEvent('MapCache_MapLoad' as any, () => {
			this.panels.customizer.toggleUI(false);

			const gamemode = GameModeAPI.GetCurrentGameMode();
			const info = GamemodeInfo.get(gamemode);
			this.gamemodeInfo = {
				gamemode,
				id: info.id,
				name: $.Localize(info.i18n)
			};

			// One-time import of the legacy speedometer files, may create presets and select them
			if (importLegacySpeedometers(this.panels.customizer)) {
				this.presetList = new Set(this.panels.customizer.listLayouts());
			}

			this.updatePresetSettings();
			this.initializeLayouts();

			if (this.currentPreset === 'default') {
				this.defaultPresetStateOn();
			} else {
				this.defaultPresetStateOff();
			}

			const activeComponentID = this.activeComponent?.id;
			// Every component registers again below, so drop the last map's. Otherwise ones from a gamemode this map
			// doesn't have would stay listed, saved and counted in layer stacks.
			this.components = {};

			// Once HUD is fully initialized, let components awaiting registration know to load component
			$.DispatchEvent('HudCustomizer_Ready');
			this.customizerReady = true;

			// Keep the selection if it's still registered, as its new instance
			this.activeComponent = activeComponentID ? this.components[activeComponentID] : undefined;
		});

		// TODO: This was just for case of someone changin layout via file and wanting to update ingame.
		// Not  sure if we should even support, and dont wanna think about rn.
		// $.RegisterEventHandler('HudCustomizer_LayoutReloaded', this.panels.customizer, () => {
		// 	this.load();
		// });

		this.os = GameInterfaceAPI.GetOperatingSystem();

		this.customizerReady = false;
		this.gridlines = [[], []];
		this.activeGridlines = [undefined, undefined];
		this.activeComponent = undefined;

		this.panels.activeComponentSettings.visible = false;

		this.fonts = UiToolkitAPI.GetSortedValidFontNames().toSorted((a, b) => a.localeCompare(b));

		UiToolkitAPI.GetGlobalObject()['HudCustomizerHandler'] = this;
	}

	// CustomizerSettings dynamic styles are used as default global styles
	// They can be referenced in hud_default.kv3 by using a string formatted like this: "$someStyleID"
	// When a dynamic style is modified/loaded it calls this function with the it's styleID and a new value
	// This functions then re-applies ALL styles on a component that uses that referenced value.
	// Hud Customizer Panel in hud.xml MUST be placed after all other panels registered with hud customizer for this to initialize hud properly
	updateReferencedValue(refKey: string, newValue: any, isInit: boolean = false): void {
		Component.referencedValues[refKey] = newValue;

		const listeners = Component.referencedValueListeners[refKey];
		if (!listeners) return;

		listeners.forEach((styleIDs, componentID) => {
			const component = this.components[componentID];
			if (component) {
				for (const styleID of styleIDs) {
					const style = component.dynamicStyles?.[styleID];
					if (style) component.applyDynamicStyle(style, isInit);
				}
			}
		});
	}

	/**
	 * Recreates the preset setting list
	 */
	updatePresetSettings() {
		const panel = this.panels.presetSettingList;
		panel.RemoveAndDeleteChildren();

		const gamemodeID = this.gamemodeInfo.id;

		this.getLayoutNames(); // Fills presetList

		const settingsHeader = $.Localize('#Customizer_PresetSettings_Header').replace(
			'{gamemodeName}',
			this.gamemodeInfo.name
		);

		this.panels.settings.SetDialogVariable('preset_name', settingsHeader);

		const createDropdown = (parent: GenericPanel) => {
			const panel = $.CreatePanel('Panel', parent, '');
			panel.LoadLayoutSnippet('dynamic-dropdown');
			panel.SetDialogVariable('name', $.Localize('#Customizer_PresetSettings_Label'));
			const dropdown = panel.FindChildTraverse<DropDown>('DropDown')!;

			// Filters presetList + this.unsavedPresets to only those that match gamemodeID_<name> pattern, then strips gamemodeID + _
			// Custom defaults (default_<id>) are merged into default, so they aren't listed
			// Sorts by name except for default which is always at the top
			const presets = [...this.presetList, ...this.unsavedPresets]
				.filter((name) => getGamemodeForFile(name) === gamemodeID)
				.map((name) => name.slice(gamemodeID.length + 1))
				.filter((name) => name === 'default' || !isDefaultLayoutName(name))
				.sort((a, b) => {
					if (a === 'default') return -1;
					if (b === 'default') return 1;
					return a.localeCompare(b);
				});

			for (const preset of presets) {
				const optionPanel = $.CreatePanel('Label', dropdown, preset);
				optionPanel.text = preset;
				dropdown.AddOption(optionPanel);
			}

			dropdown.SetSelected(this.currentPreset ?? 'default');

			dropdown.SetPanelEvent('oninputsubmit', () => {
				//Attempt to save when changing presets
				if (this.customizerReady) this.save();

				const value = dropdown.GetSelected().id;
				this.changePreset(value);
			});
		};

		const createButtons = (parent: GenericPanel) => {
			const panel = $.CreatePanel('Panel', parent, '');
			panel.LoadLayoutSnippet('preset-buttons');

			const isDefaultPreset = this.currentPreset === 'default';

			const createPreset = panel.FindChild('PresetCreateNew');
			const createPresetLabel = createPreset.GetFirstChild() as Label;
			createPresetLabel.text = $.Localize('#Customizer_Preset_CreateNew');

			createPreset.SetPanelEvent('onactivate', () => {
				UiToolkitAPI.ShowCustomLayoutPopupParameters(
					'CreateNewPreset',
					'file://{resources}/layout/modals/popups/hud-customizer-layout-name.xml',
					`title=${$.Localize('#Customizer_Preset_CreateNew_Header')}&input_label=${$.Localize('#Customizer_Preset_CreateNew_InputLabel')}&ok_btn_label=${$.Localize('#Customizer_Preset_CreateNew')}&callback=${UiToolkitAPI.RegisterJSCallback(
						(name: string) => {
							this.save();
							this.createNewPreset(name);
						}
					)}`
				);
			});

			const renamePreset = panel.FindChild('PresetRename');
			const renamePresetLabel = renamePreset.GetFirstChild() as Label;
			renamePresetLabel.text = $.Localize('#Customizer_Preset_Rename');

			renamePreset.enabled = !isDefaultPreset;

			const renamePresetInputLabel = $.Localize('#Customizer_Preset_Rename_InputLabel').replace(
				'{currentPreset}',
				this.currentPreset
			);

			renamePreset.SetPanelEvent('onactivate', () => {
				UiToolkitAPI.ShowCustomLayoutPopupParameters(
					'RenamePreset',
					'file://{resources}/layout/modals/popups/hud-customizer-layout-name.xml',
					`title=${$.Localize('#Customizer_Preset_Rename_Header')}&input_label=${renamePresetInputLabel}&ok_btn_label=${$.Localize('#Customizer_Preset_Rename')}&callback=${UiToolkitAPI.RegisterJSCallback(
						(name: string) => this.renamePreset(this.currentPreset, name)
					)}`
				);
			});

			const deletePreset = panel.FindChild('PresetDelete');
			const deletePresetLabel = deletePreset.GetFirstChild() as Label;
			deletePresetLabel.text = $.Localize('#Common_Delete');

			deletePreset.enabled = !isDefaultPreset;

			let deletePresetPopupLabel = $.Localize('#Customizer_Preset_Delete_PopupLabel');
			deletePresetPopupLabel = deletePresetPopupLabel.replace('{currentPreset}', this.currentPreset);

			deletePreset.SetPanelEvent('onactivate', () => {
				UiToolkitAPI.ShowGenericPopupYesNo(
					`${$.Localize('#Customizer_Preset_Delete_Header')}`,
					deletePresetPopupLabel,
					'',
					() => this.deletePreset(this.currentPreset),
					() => UiToolkitAPI.CloseAllVisiblePopups()
				);
			});

			const copyPresetData = () => {
				return {
					title: $.Localize('#Customizer_Preset_Copy_Header'),
					gamemodes: GamemodeInfoList,
					presetList: [...this.presetList, ...this.unsavedPresets],
					onConfirm: (_, presetList: { gamemodeID: string; presetName: string }[]) =>
						this.copyPreset(presetList)
				} as CopyToOtherPresetsData;
			};

			const copyPreset = panel.FindChild('PresetCopy');
			const copyPresetLabel = copyPreset.GetFirstChild() as Label;
			copyPresetLabel.text = $.Localize('#Customizer_Preset_Copy');

			copyPreset.enabled = !isDefaultPreset;
			copyPreset.SetPanelEvent('onactivate', () =>
				UiToolkitAPI.ShowCustomLayoutPopupParameters(
					'CopyToOtherPresets',
					'file://{resources}/layout/modals/popups/hud-customizer-copy-to-other-presets.xml',
					`data=${UiToolkitAPI.RegisterJSCallback(() => copyPresetData())}`
				)
			);
			copyPreset.SetPanelEvent('onmouseover', () =>
				UiToolkitAPI.ShowTextTooltip(copyPreset.id, $.Localize('#Customizer_Preset_Copy_Tooltip'))
			);
			copyPreset.SetPanelEvent('onmouseout', () => UiToolkitAPI.HideTextTooltip());
		};

		const wrapper = $.CreatePanel('Panel', panel, 'ParentWrapper', {
			class: 'hud-customizer-settings__row-wrapper'
		});

		createDropdown(wrapper);
		createButtons(wrapper);
	}

	/**
	 * Whether a preset name can be used in the current gamemode. Shows a toast if not.
	 * Rejects names reserved for default layouts, and names whose filename would belong to another gamemode
	 * (e.g. "hl_x" in bhop would be saved as bhop_hl_x.kv3, a bhop_hl preset).
	 */
	validatePresetName(name: string): boolean {
		if (isDefaultLayoutName(name)) {
			displayToast(
				$.Localize('#Customizer_Toast_ReservedName_Header'),
				$.Localize('#Customizer_Toast_ReservedName_Default')
			);
			return false;
		}

		const gamemodeID = this.gamemodeInfo.id;
		if (getGamemodeForFile(`${gamemodeID}_${name}`) !== gamemodeID) {
			displayToast(
				$.Localize('#Customizer_Toast_ReservedName_Header'),
				$.Localize('#Customizer_Toast_ReservedName_Gamemode').replace('{presetName}', name)
			);
			return false;
		}

		return true;
	}

	createNewPreset(newPreset: string): boolean {
		if (!this.validatePresetName(newPreset)) return false;

		const gamemodeID = this.gamemodeInfo.id;

		const presets = [...this.getLayoutNames(), ...this.unsavedPresets];

		if (presets.includes(`${gamemodeID}_${newPreset}`)) {
			displayToast(
				$.Localize('#Customizer_Toast_CreateFailed_Header'),
				$.Localize('#Customizer_Toast_PresetExists').replace('{presetName}', newPreset)
			);
			return false;
		}

		this.unsavedPresets.add(`${gamemodeID}_${newPreset}`);
		this.changePreset(newPreset);
		this.updatePresetSettings();

		return true;
	}

	/**
	 * Changes the preset based on it's name. Updates the presetLayout, currentPreset and persistentStorage
	 * @param name Name of the preset
	 */
	changePreset(name: string) {
		const gamemodeID = this.gamemodeInfo.id;
		const fullPresetName = `${gamemodeID}_${name}`;

		if (this.presetList.has(fullPresetName)) {
			const layout = this.getPresetLayout(name);
			HudCustomizerHandler.presetLayout = layout ? layout : { ...HudCustomizerHandler.defaultLayout };
		}

		this.currentPreset = name;
		$.persistentStorage.setItem(`hud-customizer.preset.${gamemodeID}`, name);
		this.reloadLayout();

		if (name === 'default') {
			this.defaultPresetStateOn();
		} else {
			this.defaultPresetStateOff();
		}
	}

	/**
	 * Reloads the layout from preset layout.
	 * Assumes the exact same list of components exists
	 */
	reloadLayout() {
		const previous = this.components;
		this.components = {};
		for (const component of Object.values(previous)) {
			this.components[component.id] = component;
			this.loadComponent(component.panel, component.properties);
		}

		//Panorama needs time to layout panels
		this.setActiveComponent(this.activeComponent);
	}

	renamePreset(oldName: string, newName: string) {
		if (oldName === 'default') {
			displayToast(
				$.Localize('#Customizer_Toast_ReservedName_Header'),
				$.Localize('#Customizer_Toast_RenameDefault')
			);
			return;
		}
		if (!this.validatePresetName(newName)) return;

		const gamemodeID = this.gamemodeInfo.id;

		const fullOldName = `${gamemodeID}_${oldName}`;
		const fullNewName = `${gamemodeID}_${newName}`;

		this.panels.customizer.renameLayout(fullOldName, fullNewName);

		this.presetList.delete(fullOldName);
		this.presetList.add(fullNewName);

		this.changePreset(newName);
		this.updatePresetSettings();
	}

	deletePreset(name: string) {
		if (name === 'default') {
			displayToast(
				$.Localize('#Customizer_Toast_DeleteFailed_Header'),
				$.Localize('#Customizer_Toast_DeleteDefault')
			);
			return;
		}

		const gamemodeID = this.gamemodeInfo.id;
		const fullPresetName = `${gamemodeID}_${name}`;

		const deleteSuccessful = this.panels.customizer.deleteLayout(fullPresetName);

		// Delete saved presets when file deletion is successful
		// Always delete unsaved presets
		const deletedSaved = deleteSuccessful ? this.presetList.delete(fullPresetName) : false;
		const deletedUnsaved = this.unsavedPresets.delete(fullPresetName);

		if (deletedSaved || deletedUnsaved) {
			this.changePreset('default');
			this.updatePresetSettings();
		} else {
			$.Warning(`Failed to delete /cfg/hud/${fullPresetName}.kv3`);
		}
	}

	copyPreset(presetList: { gamemodeID: string; presetName: string }[]) {
		const getAvailableGamemodes = (gamemodes: Gamemode | Gamemode[]) => {
			if (gamemodes === undefined || gamemodes === null) {
				return Object.values(Gamemode).filter((v) => typeof v === 'number') as Gamemode[];
			}
			return Array.isArray(gamemodes) ? gamemodes : [gamemodes];
		};

		for (const { gamemodeID, presetName } of presetList) {
			const fullPresetName = `${gamemodeID}_${presetName}`;
			const layout: HudLayout = this.panels.customizer.loadLayout(fullPresetName) ?? {};

			// layers are positions in this gamemode's stack, so other gamemodes, whose stacks have different members,
			// keep their own
			const bSameGamemode = gamemodeID === this.gamemodeInfo.id;

			for (const [componentID, component] of Object.entries(this.components)) {
				const availableGamemodes = getAvailableGamemodes(component.properties.gamemode);

				const componentAvailable = availableGamemodes.some(
					(gamemode) => GamemodeInfo.get(gamemode)?.id === gamemodeID
				);

				if (!componentAvailable) continue;

				if (bSameGamemode) {
					layout[componentID] = component.getLayout();
				} else {
					const { layer: _layer, ...componentData } = component.getLayout();
					const existingLayer = layout[componentID]?.layer;
					layout[componentID] = {
						...componentData,
						...(existingLayer !== undefined && { layer: existingLayer })
					};
				}
			}

			const saveData = this.getLayoutDelta(layout, HudCustomizerHandler.defaultLayout);
			const saveSuccessful = this.panels.customizer.saveLayout(fullPresetName, saveData);

			if (saveSuccessful) {
				$.persistentStorage.setItem(`hud-customizer.preset.${gamemodeID}`, presetName);
				this.presetList.add(fullPresetName);
				this.updatePresetSettings();
			}
		}
	}

	copyPanelToOtherPresets(componentID: string, presetList: { gamemodeID: string; presetName: string }[]) {
		const componentLayout = this.components[componentID].getLayout();
		const { layer: _layer, ...componentData } = componentLayout;

		for (const { gamemodeID, presetName } of presetList) {
			const fullPresetName = `${gamemodeID}_${presetName}`;

			const existingLayout: HudLayout = this.panels.customizer.loadLayout(fullPresetName) ?? {};

			// layers are positions in this gamemode's stack, so other gamemodes, whose stacks have different members,
			// keep their own
			const bSameGamemode = gamemodeID === this.gamemodeInfo.id;
			const existingLayer = existingLayout[componentID]?.layer;
			const updatedLayout: HudLayout = {
				...existingLayout,
				[componentID]: bSameGamemode
					? componentLayout
					: { ...componentData, ...(existingLayer !== undefined && { layer: existingLayer }) }
			};

			const saveSuccessful = this.panels.customizer.saveLayout(fullPresetName, updatedLayout);

			if (saveSuccessful) {
				$.persistentStorage.setItem(`hud-customizer.preset.${gamemodeID}`, presetName);
				this.presetList.add(fullPresetName);
				this.updatePresetSettings();
			}
		}
	}

	/**
	 * Registers a HUD component with the customizer. This *must* be called after `HudCustomizer_Ready` fires, use with
	 * `registerHUDCustomizerComponent`!
	 * @see registerHUDCustomizerComponent
	 */
	loadComponent(panel: GenericPanel, properties: CustomizerComponentProperties): void {
		if (!panel) return;
		//Skip registering if the gamemode doesn't match. If the gamemode property doesn't exist always register
		if (properties.gamemode) {
			const allowed = Array.isArray(properties.gamemode) ? properties.gamemode : [properties.gamemode];
			if (!allowed.includes(this.gamemodeInfo.gamemode)) {
				panel.enabled = false;
				return;
			}
		}
		panel.enabled = true;

		const component = Component.register(panel, properties);

		//Skip registering if the component is missing from the default layout file
		if (!component) {
			$.Warning(`Could not register panel ${panel.id} because it's missing from the default layout file`);
			return;
		}

		this.components[component.id] = component;
		this.applyLayerOrder(component);

		if (properties.events !== undefined) {
			const events = Array.isArray(properties.events) ? properties.events : [properties.events];
			events.forEach((event) => {
				$.RegisterEventHandler(event.event, event.panel as any, event.callbackFn);
			});
		}

		if (properties.unhandledEvents !== undefined) {
			const events = Array.isArray(properties.unhandledEvents)
				? properties.unhandledEvents
				: [properties.unhandledEvents];
			events.forEach((event) => {
				$.RegisterForUnhandledEvent(event.event, event.callbackFn);
			});
		}

		this.generateComponentList();
	}

	/** Serializes all component and saves cfg/hud.json. */
	save(): void {
		if (this.currentPreset === 'default') return;

		const currentLayout = Object.fromEntries(
			Object.entries(this.components).map(([id, component]) => [id, component.getLayout()])
		);

		// TODO: Check we don't potentially lose data if a component fails to register once, which would
		// cause previous data to get wiped.
		const saveData = this.getLayoutDelta(currentLayout, HudCustomizerHandler.defaultLayout);
		const savedPreset = this.getLayoutDelta(HudCustomizerHandler.presetLayout, HudCustomizerHandler.defaultLayout);

		//Check if remaining components are the same as current preset
		//This is done to not save unnecessarily when switching between presets
		if (compareDeepIgnoreNull(saveData, savedPreset)) return;

		const gamemodeID = this.gamemodeInfo.id;
		const fullPresetName = `${gamemodeID}_${this.currentPreset}`;
		// Serialization done in C++.
		//TODO: This is saving with null values even though they are wiped from saveData. No idea why, it doesn't affect anything negatively
		const isSaved = this.panels.customizer.saveLayout(fullPresetName, saveData);

		if (isSaved) {
			this.unsavedPresets.delete(fullPresetName);
			this.presetList.add(fullPresetName);
			HudCustomizerHandler.presetLayout = this.getPresetLayout(this.currentPreset);
			ToastAPI.CreateToast(
				'',
				$.Localize('#Customizer_Toast_Saved_Header'),
				$.Localize('#Customizer_Toast_Saved').replace('{presetName}', this.currentPreset),
				2,
				5,
				'',
				'blue'
			);
		}
	}

	enableEditing(): void {
		if (!this.customizerReady) return;

		if (!this.components || Object.keys(this.components).length === 0) {
			throw new Error("HudCustomizer: Tried to enable editing, but we weren't loaded!");
		}

		this.createResizeKnobs();

		this.activeComponent ??= this.components[Object.keys(this.components)[0]];
		this.panels.overlay.style.visibility = 'visible';

		this.setActiveComponent(this.activeComponent);
		this.updatePresetSettings();
		this.waitForActiveComponentLayouting();

		if (this.currentPreset !== undefined && this.currentPreset !== 'default') {
			this.defaultPresetStateOff();
		}
	}

	disableEditing(): void {
		if (this.dragStartHandle) {
			$.UnregisterEventHandler('DragStart', this.panels.dragPanel, this.dragStartHandle);
		}

		this.panels.overlay.style.visibility = 'collapse';
		// this.toggleSelectOnRightClick(false);
	}

	/**
	 * Toggles HUD customizer mode, taking control of user input.
	 *
	 * This is one of the few places where C++ does all the heavy lifting. Based on `enable`, it toggles the following:
	 * - Game input -- currently *handled* mouse events, and key inputs,
	 * - The `hud--customizer-enabled` class on the `<Hud />` panel,
	 * - `hittestchildren` on `<HudCustomizer />`,
	 * - Dispatches `HudCustomizer_OpenedInternal` or `HudCustomizer_Closed`.
	 */
	toggle(enable: boolean) {
		this.panels.customizer.toggleUI(enable);
	}

	isOpen(): boolean {
		return this.panels.customizer.isOpen();
	}

	isActiveComponent(panel: GenericPanel): boolean {
		return this.activeComponent?.panel === panel;
	}

	defaultPresetStateOn() {
		this.panels.generalComponentContainer.style.visibility = 'collapse';
		this.panels.gamemodeComponentContainer.style.visibility = 'collapse';
		this.panels.activeComponentSettings.style.visibility = 'collapse';
		this.panels.dragPanel.style.visibility = 'collapse';
		this.panels.resizeKnobs.RemoveAndDeleteChildren();

		this.panels.presetSettingList.FindChildTraverse('PresetRename').enabled = false;
		this.panels.presetSettingList.FindChildTraverse('PresetDelete').enabled = false;

		this.disableEditing();
	}

	defaultPresetStateOff() {
		this.panels.generalComponentContainer.style.visibility = 'visible';
		this.panels.gamemodeComponentContainer.style.visibility = 'visible';
		this.panels.dragPanel.style.visibility = 'visible';

		this.panels.overlay.style.visibility = 'visible';

		this.panels.presetSettingList.FindChildTraverse('PresetRename').enabled = true;
		this.panels.presetSettingList.FindChildTraverse('PresetDelete').enabled = true;

		this.createResizeKnobs();

		if (this.customizerReady) {
			const customizerSettings = this.components['CustomizerSettings'];
			Component.register(customizerSettings.panel, customizerSettings.properties);
			this.panels.activeComponentSettings.style.visibility = 'visible';
		}

		$.Schedule(0.1, () => this.updateActiveComponentOverlayPosition());
	}

	generateComponentList() {
		// Infrequent and fast enough to just remake every time this changes.
		this.panels.generalComponentList.RemoveAndDeleteChildren();
		this.panels.gamemodeComponentList.RemoveAndDeleteChildren();

		for (const [id, component] of Object.entries(this.components)) {
			const parent = component.properties.gamemode
				? this.panels.gamemodeComponentList
				: this.panels.generalComponentList;

			const panel = $.CreatePanel('RadioButton', parent, `${id}Settings`);
			panel.LoadLayoutSnippet('component');
			panel.SetDialogVariable('name', component.properties.name);
			panel.SetSelected(this.activeComponent === component);
			panel.SetPanelEvent('onactivate', () => this.setActiveComponentInternal(component));

			// These need unique IDs for tooltips to work so constructing via code instead of snippet. Grr.
			const right = panel.FindChild('Right')!;

			const gamemode = component.properties?.gamemode;
			const availableGamemodes = Array.isArray(gamemode) ? gamemode.length : gamemode ? 1 : 2;

			if (availableGamemodes > 1) {
				const getAvailableGamemodes = (gamemodes: Gamemode | Gamemode[] | undefined) =>
					gamemodes === null || gamemodes === undefined
						? GamemodeInfoList
						: (Array.isArray(gamemodes) ? gamemodes : [gamemodes]).map((mode) => GamemodeInfo.get(mode));

				const copyButton = $.CreatePanel('Button', right, `${id}CopyButton`, {
					class: 'hud-customizer-settings__component__button'
				});

				$.CreatePanel('Image', copyButton, '', { src: 'file://{images}/content-copy.svg' });
				copyButton.SetPanelEvent('onmouseover', () =>
					UiToolkitAPI.ShowTextTooltip(`${id}CopyButton`, $.Localize('#Customizer_Preset_Copy_PanelTooltip'))
				);
				copyButton.SetPanelEvent('onmouseout', () => UiToolkitAPI.HideTextTooltip());

				const header = $.Localize('#Customizer_Preset_Copy_PanelHeader').replace(
					'{panelName}',
					component.properties?.name
				);

				const copyButtonData = () => {
					return {
						title: header,
						gamemodes: getAvailableGamemodes(component.properties.gamemode),
						presetList: [...this.presetList, ...this.unsavedPresets],
						componentID: id,
						onConfirm: (componentID: string, presetList: { gamemodeID: string; presetName: string }[]) =>
							this.copyPanelToOtherPresets(componentID, presetList)
					} as CopyToOtherPresetsData;
				};

				copyButton.SetPanelEvent('onactivate', () =>
					UiToolkitAPI.ShowCustomLayoutPopupParameters(
						'CopyToOtherPresets',
						'file://{resources}/layout/modals/popups/hud-customizer-copy-to-other-presets.xml',
						`data=${UiToolkitAPI.RegisterJSCallback(() => copyButtonData())}`
					)
				);
			}

			const resetButton = $.CreatePanel('Button', right, `${id}ResetButton`, {
				class: 'hud-customizer-settings__component__button'
			});
			$.CreatePanel('Image', resetButton, '', { src: 'file://{images}/backup-restore.svg' });
			resetButton.SetPanelEvent('onmouseover', () => UiToolkitAPI.ShowTextTooltip(`${id}ResetButton`, 'Reset'));
			resetButton.SetPanelEvent('onmouseout', () => UiToolkitAPI.HideTextTooltip());
			resetButton.SetPanelEvent('onactivate', () =>
				UiToolkitAPI.ShowCustomLayoutPopupParameters(
					'ResetComponent',
					'file://{resources}/layout/modals/popups/hud-customizer-reset.xml',
					`resetTitle=Reset ${component.properties.name}&resetMessage=Are you sure you want to reset ${component.properties.name}?&callback=${UiToolkitAPI.RegisterJSCallback((options: ResetOptions) => this.resetComponent(component, options))}`
				)
			);

			const visButton = $.CreatePanel('ToggleButton', right, `${id}VisButton`, {
				class: 'checkbox hud-customizer-settings__checkbox hud-customizer-settings__component__checkbox'
			});
			visButton.checked = component.enabled;
			visButton.SetPanelEvent('onmouseover', () =>
				UiToolkitAPI.ShowTextTooltip(`${id}VisButton`, 'Toggle Visibility')
			);
			visButton.SetPanelEvent('onmouseout', () => UiToolkitAPI.HideTextTooltip());
			visButton.SetPanelEvent('onactivate', () => (component.enabled = visButton.checked));
			visButton.enabled = component.properties.canDisable ?? true;
		}

		this.panels.gamemodeComponentContainer.SetHasClass(
			'hide',
			this.panels.gamemodeComponentList.GetChildCount() === 0
		);
	}

	setActiveComponent(component: Component): void {
		const componentRadioButton =
			this.panels.generalComponentList.FindChildTraverse<RadioButton>(`${component.id}Settings`) ??
			this.panels.gamemodeComponentList.FindChildTraverse<RadioButton>(`${component.id}Settings`);

		if (!componentRadioButton) {
			throw new Error(`HudCustomizer: Could not find component radio button for ${component.id}`);
		}

		// Handler already set up to for this activation to call setActiveComponentInternal
		$.DispatchEvent('Activated', componentRadioButton, PanelEventSource.MOUSE);
	}

	setActiveComponentInternal(component: Component): void {
		this.activeComponent = component;

		this.panels.overlay.SetDialogVariable('name', this.activeComponent.properties.name);
		this.updateActiveComponentOverlayPosition();
		this.updateActiveComponentSettings();
		this.updateActiveComponentDialogVars();

		// CSS handles visibility of appropriate knobs based on this
		this.panels.resizeKnobs.SetHasClass(
			'hud-customizer-overlay__resize-knobs--resize-x',
			component.properties.resizeX
		);
		this.panels.resizeKnobs.SetHasClass(
			'hud-customizer-overlay__resize-knobs--resize-y',
			component.properties.resizeY
		);
		this.panels.resizeKnobs.SetHasClass(
			'hud-customizer-overlay__resize-knobs--corners',
			component.properties.resizeCorners ?? false
		);

		// Set up drag handles
		if (this.dragStartHandle) {
			$.UnregisterEventHandler('DragStart', this.panels.dragPanel, this.dragStartHandle);
		}

		if (this.dragEndHandle) {
			$.UnregisterEventHandler('DragEnd', this.panels.dragPanel, this.dragEndHandle);
		}

		// The settings are dragged by the drag panel over their header while they're the active component, so only
		// raise them over the drag panel while another component is active
		this.panels.settings.SetHasClass(
			'hud-customizer-settings--above-overlay',
			component !== this.components['CustomizerSettings']
		);

		const canMove = component.properties.moveX !== false || component.properties.moveY !== false;

		this.panels.dragPanel.hittest = canMove;
		this.panels.dragPanel.SetDraggable(canMove);

		if (canMove) {
			this.dragStartHandle = $.RegisterEventHandler('DragStart', this.panels.dragPanel, (...args) => {
				this.onStartDrag(DragMode.MOVE, this.panels.dragPanel, ...args);
			});

			this.dragEndHandle = $.RegisterEventHandler('DragEnd', this.panels.dragPanel, () => {
				this.onEndDrag();
			});
		}
	}

	updateActiveComponentOverlayPosition(): void {
		const component = this.activeComponent;

		if (!component) return;

		// If a width is provided in the config, use that. Otherwise, we let the component's size get set by
		// fit-children -- for lots of components this is essential.
		const width = component.width ?? LayoutUtil.getWidth(component.panel);
		const height = component.height ?? LayoutUtil.getHeight(component.panel);

		// Set the virtual panel's position and size to the component we just hovered over
		if (!component.dragPanel) {
			LayoutUtil.setPositionAndSize(
				this.panels.overlay,
				// Extra space around outer overlay so we can fit resize knobs and header
				component.offsetX - OVERLAY_MARGIN,
				component.offsetY - OVERLAY_MARGIN,
				width + OVERLAY_MARGIN * 2,
				height + OVERLAY_MARGIN * 2
			);

			LayoutUtil.setPositionAndSize(this.panels.dragPanel, component.offsetX, component.offsetY, width, height);
		} else {
			// We're using a sub-panel instead of whole component as drag target
			// You can't resize components with a sub-panel drag target so component offsets are fine.
			LayoutUtil.setPositionAndSize(
				this.panels.overlay,
				component.offsetX - OVERLAY_MARGIN,
				component.offsetY - OVERLAY_MARGIN,
				LayoutUtil.getWidth(component.dragPanel) + OVERLAY_MARGIN * 2,
				LayoutUtil.getHeight(component.dragPanel) + OVERLAY_MARGIN * 2
			);
			LayoutUtil.setPositionAndSize(
				this.panels.dragPanel,
				component.offsetX,
				component.offsetY,
				LayoutUtil.getWidth(component.dragPanel),
				LayoutUtil.getHeight(component.dragPanel)
			);
		}

		this.updateResizeKnobInsets();
	}

	/** Moves handles that would sit off screen back over the component */
	updateResizeKnobInsets(): void {
		const component = this.activeComponent;
		if (!component) return;

		const width = component.width ?? LayoutUtil.getWidth(component.panel);
		const height = component.height ?? LayoutUtil.getHeight(component.panel);
		const knobs = this.panels.resizeKnobs;
		knobs.SetHasClass('hud-customizer-overlay__resize-knobs--inset-left', component.offsetX < RESIZE_KNOB_SIZE);
		knobs.SetHasClass(
			'hud-customizer-overlay__resize-knobs--inset-right',
			component.offsetX + width > VIRTUAL_WIDTH - RESIZE_KNOB_SIZE
		);
		knobs.SetHasClass('hud-customizer-overlay__resize-knobs--inset-top', component.offsetY < RESIZE_KNOB_SIZE);
		knobs.SetHasClass(
			'hud-customizer-overlay__resize-knobs--inset-bottom',
			component.offsetY + height > DEFAULT_HEIGHT - RESIZE_KNOB_SIZE
		);
	}

	updateActiveComponentSettings(): void {
		this.panels.activeComponentSettingsList.RemoveAndDeleteChildren();
		this.settingRefreshers = new Map();
		if (this.currentPreset === 'default') return;

		const resolveValue = (val: any) => {
			if (typeof val === 'string' && val.startsWith('$')) {
				const refKey = val.slice(1);
				return Component.referencedValues[refKey];
			}
			return val;
		};

		const component = this.activeComponent;
		const hasStyles = component?.dynamicStyles && Object.keys(component.dynamicStyles).length > 0;
		const hasLayers = component && this.getLayerStack(component).length > 1;

		if (!component || (!hasStyles && !hasLayers)) {
			this.panels.activeComponentSettings.visible = false;
			return;
		}

		this.panels.activeComponentSettings.visible = true;
		this.panels.settings.SetDialogVariable('active_name', component.properties.name);

		// the component's description, if it has one, shows when hovering its name
		const description = component.properties.description;
		const nameLabel = this.panels.activeComponentName;
		if (description) {
			nameLabel.SetPanelEvent('onmouseover', () =>
				UiToolkitAPI.ShowTextTooltipStyled(nameLabel.id, description, 'tooltip--wrap')
			);
			nameLabel.SetPanelEvent('onmouseout', () => UiToolkitAPI.HideTextTooltip());
		} else {
			nameLabel.ClearPanelEvent('onmouseover');
			nameLabel.ClearPanelEvent('onmouseout');
		}

		const childVisibilityMap = new Map<StyleID, Array<{ panel: Panel; showWhen?: any[] }>>();
		const refreshMap = this.settingRefreshers;

		const updateChildVisibility = (styleID: StyleID, newValue: any) => {
			const entries = childVisibilityMap.get(styleID);
			if (!entries) return;
			for (const { panel, showWhen } of entries) {
				if (showWhen !== undefined) {
					const normalized = Array.isArray(showWhen) ? showWhen : [showWhen];
					panel.style.visibility = normalized.includes(newValue) ? 'visible' : 'collapse';
				}
			}
		};

		const createStylePanel = (styleID: StyleID, dynamicStyle: DynamicStyle, parent: Panel) => {
			const tooltip = dynamicStyle.properties.tooltip;
			const panel = $.CreatePanel('Panel', parent, tooltip ? `${styleID}Row` : '');

			if (tooltip) {
				panel.AddClass('hud-customizer-settings__row-wrapper--tooltip');
				panel.SetPanelEvent('onmouseover', () =>
					UiToolkitAPI.ShowTextTooltipStyled(panel.id, tooltip, 'tooltip--wrap')
				);
				panel.SetPanelEvent('onmouseout', () => UiToolkitAPI.HideTextTooltip());
			}

			if (
				dynamicStyle.properties.type !== CustomizerPropertyType.NONE &&
				dynamicStyle.properties.type !== CustomizerPropertyType.CUSTOM
			) {
				panel.AddClass('hud-customizer-settings__row-wrapper--hover');
			}

			if (dynamicStyle.properties.expandable) {
				const button = $.CreatePanel('Button', panel, 'ExpandArrowButton', {
					class: 'hud-customizer-settings__expand-arrow'
				});

				const arrow = $.CreatePanel('Image', button, 'ExpandArrow', {
					textureheight: 10,
					class: 'hud-customizer-settings__expand-arrow--image'
				});
				arrow.SetImage('file://{images}/down-arrow.svg');

				let expanded = false;
				button.SetPanelEvent('onactivate', () => {
					expanded = !expanded;
					arrow.SetHasClass('hud-customizer-settings__expand-arrow--expanded', expanded);

					const childrenWrapper = button.GetParent().GetParent().FindChild(`${styleID}Children`);
					childrenWrapper.SetHasClass('hud-customizer-settings__row-wrapper--children-hidden', !expanded);
				});
			}

			switch (dynamicStyle.properties.type) {
				case CustomizerPropertyType.NONE: {
					panel.LoadLayoutSnippet('dynamic-none');
					panel.SetDialogVariable('name', dynamicStyle.properties.name);
					dynamicStyle.properties.render?.(panel);
					break;
				}

				case CustomizerPropertyType.NUMBER_ENTRY: {
					panel.LoadLayoutSnippet('dynamic-numberentry');
					panel.SetDialogVariable('name', dynamicStyle.properties.name);
					const numberEntry = panel.FindChildTraverse<NumberEntry>('NumberEntry')!;

					if (dynamicStyle.properties.settingProps) {
						Object.assign(numberEntry, dynamicStyle.properties.settingProps);
					}

					const initialValue = resolveValue(component.dynamicStyles[styleID]?.value);
					numberEntry.value = (initialValue as number) ?? 0;

					numberEntry.SetPanelEvent('onvaluechanged', () => {
						component.setDynamicStyle(styleID, numberEntry.value);
						updateChildVisibility(styleID, numberEntry.value);

						// Wait for panorama to layout the panel in case the size changes, disgusting hack
						$.Schedule(0.1, () => this.updateActiveComponentOverlayPosition());
					});

					refreshMap.set(styleID, () => {
						numberEntry.value = (resolveValue(component.dynamicStyles[styleID]?.value) as number) ?? 0;
					});

					break;
				}

				case CustomizerPropertyType.NUMBER_LIST: {
					// A dropdown picks the item to edit (or adds one), an entry per field edits it, and a button
					// deletes it. The stored value is every item's fields one after another.
					const fields = dynamicStyle.properties.listFields ?? [];
					const labels = dynamicStyle.properties.listLabels;
					const stride = Math.max(fields.length, 1);
					const getList = () => {
						const value = resolveValue(component.dynamicStyles[styleID]?.value);
						return Array.isArray(value) ? [...(value as number[])] : [];
					};
					let selected = 0;
					let bRefreshing = false;

					// no snippet gives this panel a size, so it needs one for its rows' 100% widths to resolve
					panel.style.width = '100%';
					panel.style.flowChildren = 'down';
					const addRow = (snippet: string, name: string) => {
						const row = $.CreatePanel('Panel', panel, '');
						row.LoadLayoutSnippet(snippet);
						row.SetDialogVariable('name', name);
						return row;
					};

					const dropdown = addRow(
						'dynamic-dropdown',
						dynamicStyle.properties.name
					).FindChildTraverse<DropDown>('DropDown')!;
					const fieldRows = fields.map((field) => addRow('dynamic-numberentry', field.name));
					const fieldEntries = fieldRows.map((row, f) => {
						const entry = row.FindChildTraverse<NumberEntry>('NumberEntry')!;
						entry.min = fields[f].min;
						entry.max = fields[f].max;
						return entry;
					});
					const deleteRow = addRow('dynamic-list-delete', labels?.delete ?? '');

					const itemID = (i: number) => `${styleID}Item${i}`;
					const addID = `${styleID}Add`;

					const refresh = () => {
						bRefreshing = true;
						const list = getList();
						const count = Math.floor(list.length / stride);
						selected = Math.max(Math.min(selected, count - 1), 0);

						dropdown.RemoveAllOptions();
						const addOption = (id: string, text: string) => {
							const option = $.CreatePanel('Label', dropdown, id);
							option.text = text;
							dropdown.AddOption(option);
						};
						for (let i = 0; i < count; ++i)
							addOption(itemID(i), (labels?.item ?? '%n%').replace('%n%', `${i + 1}`));
						if (count === 0) addOption(`${styleID}None`, labels?.none ?? '');
						addOption(addID, labels?.add ?? '+');
						dropdown.SetSelected(count > 0 ? itemID(selected) : `${styleID}None`);

						for (const [f, entry] of fieldEntries.entries()) {
							fieldRows[f].visible = count > 0;
							entry.value = list[selected * stride + f] ?? 0;
						}
						deleteRow.visible = count > 0;
						bRefreshing = false;

						// Wait for panorama to layout the panel in case the size changes
						$.Schedule(0.1, () => this.updateActiveComponentOverlayPosition());
					};

					dropdown.SetPanelEvent('oninputsubmit', () => {
						if (bRefreshing) return;
						const id = dropdown.GetSelected()?.id ?? '';
						if (id === addID) {
							// a new item starts as a copy of the one being edited, so nearby ones are quick to make
							const list = getList();
							const count = Math.floor(list.length / stride);
							list.push(
								...(count > 0
									? list.slice(selected * stride, (selected + 1) * stride)
									: fields.map((field) => field.default ?? 0))
							);
							selected = count;
							component.setDynamicStyle(styleID, list);
						} else if (id.startsWith(`${styleID}Item`)) {
							const index = Number(id.slice(`${styleID}Item`.length));
							if (index === selected) return;
							selected = index;
						} else {
							return;
						}
						refresh();
					});

					for (const [f, entry] of fieldEntries.entries()) {
						entry.SetPanelEvent('onvaluechanged', () => {
							if (bRefreshing) return;
							const list = getList();
							const index = selected * stride + f;
							if (index >= list.length || list[index] === entry.value) return;
							list[index] = entry.value;
							component.setDynamicStyle(styleID, list);
						});
					}

					deleteRow.FindChildTraverse('DeleteButton')!.SetPanelEvent('onactivate', () => {
						const list = getList();
						list.splice(selected * stride, stride);
						component.setDynamicStyle(styleID, list);
						refresh();
					});

					refresh();
					refreshMap.set(styleID, refresh);

					break;
				}

				case CustomizerPropertyType.CHECKBOX: {
					panel.LoadLayoutSnippet('dynamic-checkbox');
					panel.SetDialogVariable('name', dynamicStyle.properties.name);
					const checkbox = panel.FindChildTraverse<ToggleButton>('Checkbox')!;

					if (dynamicStyle.properties.settingProps) {
						Object.assign(checkbox, dynamicStyle.properties.settingProps);
					}

					const initialValue = resolveValue(component.dynamicStyles[styleID]?.value);
					checkbox.checked = (initialValue as boolean) ?? false;

					checkbox.SetPanelEvent('onactivate', () => {
						component.setDynamicStyle(styleID, checkbox.checked);
						updateChildVisibility(styleID, checkbox.checked);

						// Wait for panorama to layout the panel in case the size changes
						$.Schedule(0.1, () => this.updateActiveComponentOverlayPosition());
					});

					refreshMap.set(styleID, () => {
						checkbox.checked = (resolveValue(component.dynamicStyles[styleID]?.value) as boolean) ?? false;
					});

					break;
				}

				case CustomizerPropertyType.SLIDER: {
					panel.LoadLayoutSnippet('dynamic-slider');
					panel.SetDialogVariable('name', dynamicStyle.properties.name);
					const slider = panel.FindChildTraverse<Slider>('Slider')!;
					const textEntry = panel.FindChildTraverse<TextEntry>('Value')!;

					if (dynamicStyle.properties.settingProps) {
						Object.assign(slider, dynamicStyle.properties.settingProps);
					}

					// As many decimals as the increment has. It's stored as a float, so 0.1 comes back as 0.10000000149
					const scaledIncrement = (decimals: number) => slider.increment * 10 ** decimals;
					let decimals = 0;
					while (
						decimals < 4 &&
						Math.abs(scaledIncrement(decimals) - Math.round(scaledIncrement(decimals))) > 1e-4
					)
						decimals++;
					const round = (value: number) => +value.toFixed(decimals);
					const snapToSlider = (value: number) => {
						const snapped =
							slider.min + Math.round((value - slider.min) / slider.increment) * slider.increment;
						return round(Math.min(Math.max(snapped, slider.min), slider.max));
					};

					const initialValue = (resolveValue(component.dynamicStyles[styleID]?.value) as number) ?? 0;
					slider.value = initialValue;
					textEntry.text = initialValue.toFixed(decimals);
					let typedValue = round(initialValue);

					const applyValue = (value: number) => {
						component.setDynamicStyle(styleID, value);
						updateChildVisibility(styleID, value);

						// Wait for panorama to layout the panel in case the size changes
						$.Schedule(0.1, () => this.updateActiveComponentOverlayPosition());
					};

					slider.SetPanelEvent('onvaluechanged', () => {
						const value = round(slider.value);
						// Leave the text alone when this is the typed value, or a trailing decimal point gets eaten
						if (value !== typedValue) {
							typedValue = value;
							textEntry.text = value.toFixed(decimals);
						}

						applyValue(value);
					});

					textEntry.SetPanelEvent('ontextentrychange', () => {
						const typed = +textEntry.text;
						if (textEntry.text.trim() === '' || Number.isNaN(typed)) return;

						typedValue = snapToSlider(typed);
						slider.value = typedValue;
						applyValue(typedValue);
					});

					// The text keeps what was typed until it's done, then shows the value that was applied
					const commitText = () => {
						const value = round(slider.value);
						typedValue = value;
						textEntry.text = value.toFixed(decimals);
					};
					textEntry.SetPanelEvent('oninputsubmit', commitText);
					textEntry.SetPanelEvent('onblur', commitText);

					refreshMap.set(styleID, () => {
						const newValue = resolveValue(component.dynamicStyles[styleID]?.value) as number;
						slider.value = newValue;
						typedValue = round(newValue);
						textEntry.text = newValue.toFixed(decimals);
					});

					break;
				}

				case CustomizerPropertyType.DROPDOWN: {
					panel.LoadLayoutSnippet('dynamic-dropdown');
					panel.SetDialogVariable('name', dynamicStyle.properties.name);
					const dropdown = panel.FindChildTraverse<DropDown>('DropDown')!;

					const options = dynamicStyle.properties.options?.filter((option) =>
						this.isShownInGamemode(option.gamemode)
					);
					if (!options?.length) {
						$.Warning(
							`HudCustomizer: DROPDOWN style '${styleID}' on component '${component.id}' has no options defined.`
						);
						break;
					}

					for (const option of options) {
						const optionPanel = $.CreatePanel('Label', dropdown, option.value);
						optionPanel.text = option.label;
						dropdown.AddOption(optionPanel);
					}

					const initialValue = resolveValue(component.dynamicStyles[styleID]?.value);
					dropdown.SetSelected(initialValue as string);

					dropdown.SetPanelEvent('oninputsubmit', () => {
						const value = dropdown.GetSelected().id;
						component.setDynamicStyle(styleID, value);
						updateChildVisibility(styleID, value);

						// Wait for panorama to layout the panel in case the size changes
						$.Schedule(0.1, () => this.updateActiveComponentOverlayPosition());
					});

					refreshMap.set(styleID, () => {
						dropdown.SetSelected(resolveValue(component.dynamicStyles[styleID]?.value) as string);
					});

					break;
				}

				case CustomizerPropertyType.COLOR_PICKER: {
					panel.LoadLayoutSnippet('dynamic-colorpicker');

					const colorDisplay = panel.FindChildTraverse<ColorDisplay>('ColorDisplay')!;
					colorDisplay.text = dynamicStyle.properties.name;
					// We use hex for display here since it's more compact, but internally is rgba
					// since that's what PanoramaTypeToV8Param<Color> uses, don't want to change that.
					const initialValue = resolveValue(component.dynamicStyles[styleID]?.value);
					colorDisplay.color = (initialValue as rgbaColor) ?? 'rgba(255, 255, 255, 1)';

					colorDisplay.SetPanelEvent('oncolorchange', () => {
						const value = colorDisplay.color;
						component.setDynamicStyle(styleID, value);
						updateChildVisibility(styleID, value);
					});

					refreshMap.set(styleID, () => {
						colorDisplay.color =
							(resolveValue(component.dynamicStyles[styleID]?.value) as rgbaColor) ??
							'rgba(255, 255, 255, 1)';
					});

					break;
				}

				case CustomizerPropertyType.GRADIENT_PICKER: {
					panel.LoadLayoutSnippet('dynamic-gradientpicker');
					panel.SetDialogVariable('name', dynamicStyle.properties.name);

					const initialValue = resolveValue(component.dynamicStyles[styleID]?.value);

					const startColor = panel.FindChildTraverse<ColorDisplay>('StartColor')!;
					startColor.text = 'From: ';
					startColor.color = (initialValue[0] as rgbaColor) ?? 'rgba(255, 255, 255, 1)';

					startColor.SetPanelEvent('oncolorchange', () => {
						const value = [startColor.color, endColor.color];
						component.setDynamicStyle(styleID, value);
						updateChildVisibility(styleID, value);
					});

					const endColor = panel.FindChildTraverse<ColorDisplay>('EndColor')!;
					endColor.text = 'To: ';
					endColor.color = (initialValue[1] as rgbaColor) ?? 'rgba(255, 255, 255, 1)';

					endColor.SetPanelEvent('oncolorchange', () => {
						const value = [startColor.color, endColor.color];
						component.setDynamicStyle(styleID, value);
						updateChildVisibility(styleID, value);
					});

					refreshMap.set(styleID, () => {
						const newValue = resolveValue(component.dynamicStyles[styleID]?.value);
						startColor.color = (newValue[0] as rgbaColor) ?? 'rgba(255, 255, 255, 1)';
						endColor.color = (newValue[1] as rgbaColor) ?? 'rgba(255, 255, 255, 1)';
					});

					break;
				}

				case CustomizerPropertyType.FONT_PICKER: {
					panel.LoadLayoutSnippet('dynamic-fontpicker');
					panel.SetDialogVariable('name', dynamicStyle.properties.name);
					const dropdown = panel.FindChildTraverse<DropDown>('DropDown')!;

					for (const font of this.fonts) {
						const panel = $.CreatePanel('Label', dropdown, font);
						panel.text = font;

						// Disabled on linux because it causes extreme lag
						if (this.os === 'windows') {
							panel.style.fontFamily = `"${font}"`;
						}

						dropdown.AddOption(panel);
					}

					const initialValue = resolveValue(component.dynamicStyles[styleID]?.value);
					dropdown.SetSelected(initialValue as string);

					let value: string;
					dropdown.SetPanelEvent('oninputsubmit', () => {
						value = dropdown.GetSelected().id;
						component.setDynamicStyle(styleID, value);
						updateChildVisibility(styleID, value);
					});

					this.updateActiveComponentOverlayPosition();

					refreshMap.set(styleID, () => {
						dropdown.SetSelected(resolveValue(component.dynamicStyles[styleID]?.value) as string);
					});

					break;
				}

				case CustomizerPropertyType.CUSTOM: {
					panel.style.width = '100%';
					panel.style.flowChildren = 'down';
					const body = $.CreatePanel('Panel', panel, '', { class: 'hud-customizer-settings__custom' });

					const api: CustomizerRenderApi = {
						getValue: () => {
							// Deep clone so editors can't touch the stored value. It is plain KV3 data, so JSON is enough
							// eslint-disable-next-line unicorn/prefer-structured-clone
							return JSON.parse(
								JSON.stringify(resolveValue(component.dynamicStyles[styleID]?.value) ?? null)
							);
						},
						setValue: (value) => {
							component.setDynamicStyle(styleID, value);
							$.Schedule(0.1, () => this.updateActiveComponentOverlayPosition());
						}
					};

					const build = () => {
						body.RemoveAndDeleteChildren();
						dynamicStyle.properties.render?.(body, api);
					};

					build();
					refreshMap.set(styleID, build);
				}
			}

			if (dynamicStyle.properties.type !== CustomizerPropertyType.NONE) {
				panel.SetPanelEvent('oncontextmenu', () => {
					UiToolkitAPI.ShowSimpleContextMenu('', '', [
						{
							label: 'Reset Style',
							jsCallback: () => {
								component.resetSingle(styleID);
								refreshMap.get(styleID)?.();
								updateChildVisibility(styleID, resolveValue(component.dynamicStyles[styleID]?.value));
							}
						}
					]);
				});
			}

			return panel;
		};

		if (hasLayers) this.createLayerRow(component);

		const childrenStyleIDs = new Set<StyleID>();

		for (const dynamicStyle of Object.values(component.dynamicStyles ?? {})) {
			const child = dynamicStyle.properties.children;
			if (child) {
				const normalized = Array.isArray(child) ? child : [child];
				for (const c of normalized) {
					childrenStyleIDs.add(c.styleID);
				}
			}
		}

		/** Adds a style's children in a wrapper below it, and returns the wrapper */
		const appendChildren = (parentStyleID: StyleID, parentWrapper: Panel): Panel | undefined => {
			const parentStyle = component.dynamicStyles[parentStyleID];
			const children = parentStyle.properties.children;
			if (children) {
				const normalizedChildren = Array.isArray(children) ? children : [children];

				const childrenWrapper = $.CreatePanel('Panel', parentWrapper, `${parentStyleID}Children`, {
					class: 'hud-customizer-settings__row-wrapper--has-children'
				});

				if (parentStyle.properties.expandable)
					childrenWrapper.AddClass('hud-customizer-settings__row-wrapper--children-hidden');

				for (const child of normalizedChildren) {
					const childStyle = component.dynamicStyles[child.styleID];
					if (!childStyle) {
						$.Warning(
							`Couldn't find child "${child.styleID}" on dynamic style "${parentStyleID}" in panel "${this.activeComponent.panel.id}"`
						);
						continue;
					}
					if (!this.isShownInGamemode(childStyle.properties.gamemode)) continue;

					const childPanel = createStylePanel(child.styleID, childStyle, childrenWrapper);

					if (!childVisibilityMap.has(parentStyleID)) {
						childVisibilityMap.set(parentStyleID, []);
					}
					childVisibilityMap.get(parentStyleID)!.push({ panel: childPanel, showWhen: child.showWhen });

					if (child.showWhen !== undefined) {
						const parentValue = component.dynamicStyles[parentStyleID]?.value;
						const normalizedShowWhen = Array.isArray(child.showWhen) ? child.showWhen : [child.showWhen];
						childPanel.visible = normalizedShowWhen.includes(parentValue);
					}

					// the child's own children sit beside it in their wrapper, so they hide along with it
					const grandchildrenWrapper = childStyle.properties.children
						? appendChildren(child.styleID, childrenWrapper)
						: undefined;
					if (grandchildrenWrapper && child.showWhen !== undefined) {
						childVisibilityMap
							.get(parentStyleID)!
							.push({ panel: grandchildrenWrapper, showWhen: child.showWhen });
						grandchildrenWrapper.visible = childPanel.visible;
					}
				}
				return childrenWrapper;
			}
			return undefined;
		};

		// Generate settings based on CustomizerPropertyType
		for (const [styleID, dynamicStyle] of Object.entries(component.dynamicStyles ?? {})) {
			if (childrenStyleIDs.has(styleID) || !this.isShownInGamemode(dynamicStyle.properties.gamemode)) continue;

			const wrapper = $.CreatePanel('Panel', this.panels.activeComponentSettingsList, 'ParentWrapper', {
				class: 'hud-customizer-settings__row-wrapper'
			});

			createStylePanel(styleID, dynamicStyle, wrapper);

			if (dynamicStyle.properties.children) appendChildren(styleID, wrapper);
		}

		// wait for the new rows to be laid out before measuring where the list starts
		$.Schedule(0, () => this.fitActiveComponentSettingsToScreen());
	}

	/** Whether a setting or dropdown option limited to some gamemodes is shown in the current one */
	isShownInGamemode(gamemode?: Gamemode | Gamemode[]): boolean {
		if (gamemode === undefined) return true;
		return (Array.isArray(gamemode) ? gamemode : [gamemode]).includes(this.gamemodeInfo.gamemode);
	}

	/** Adds the row of buttons moving the component through its layer stack to the top of its settings */
	createLayerRow(component: Component): void {
		const wrapper = $.CreatePanel('Panel', this.panels.activeComponentSettingsList, 'LayerWrapper', {
			class: 'hud-customizer-settings__row-wrapper hud-customizer-settings__row-wrapper--hover'
		});
		wrapper.LoadLayoutSnippet('layer');

		const buttons: Array<[id: string, tooltip: string, target: (index: number, count: number) => number]> = [
			['LayerSendToBack', '#Customizer_Layer_SendToBack', () => 0],
			['LayerSendBackward', '#Customizer_Layer_SendBackward', (index) => index - 1],
			['LayerBringForward', '#Customizer_Layer_BringForward', (index) => index + 1],
			['LayerBringToFront', '#Customizer_Layer_BringToFront', (_, count) => count - 1]
		];

		const refresh = () => {
			const stack = this.getLayerOrder(component);
			const index = stack.indexOf(component);
			wrapper.SetDialogVariable('layer_position', `${index + 1} / ${stack.length}`);
			for (const [id, _, target] of buttons) {
				const newIndex = target(index, stack.length);
				wrapper.FindChildTraverse(id).enabled = newIndex !== index && newIndex >= 0 && newIndex < stack.length;
			}
		};

		for (const [id, tooltip, target] of buttons) {
			const button = wrapper.FindChildTraverse(id);
			button.SetPanelEvent('onmouseover', () => UiToolkitAPI.ShowTextTooltip(id, $.Localize(tooltip)));
			button.SetPanelEvent('onmouseout', () => UiToolkitAPI.HideTextTooltip());
			button.SetPanelEvent('onactivate', () => {
				const stack = this.getLayerOrder(component);
				this.moveLayer(component, target(stack.indexOf(component), stack.length));
				refresh();
			});
		}

		refresh();
	}

	/**
	 * Gets the components the given one can be layered against, in hud.xml order: its siblings that the customizer
	 * manages, up to the nearest sibling it doesn't (menus, blur, the grid, the customizer itself, ...), so moving
	 * components through a stack never moves them past panels outside it. The DF components in the in-world container
	 * are a stack of their own, always behind the rest of the HUD.
	 */
	getLayerStack(component: Component): Component[] {
		const parent = component.panel.GetParent();
		if (!parent) return [component];

		let children = this.layerParentChildren.get(parent);
		if (!children) {
			children = parent.Children();
			this.layerParentChildren.set(parent, children);
		}

		const index = children.findIndex((child) => child.id === component.id);
		if (index === -1) return [component];

		const inStack = (panel: GenericPanel) =>
			this.customizerPanelIDs.has(panel.id) || LAYER_TRANSPARENT_PANEL_TYPES.has(panel.paneltype);

		let start = index;
		while (start > 0 && inStack(children[start - 1])) start--;
		let end = index;
		while (end < children.length - 1 && inStack(children[end + 1])) end++;

		return children
			.slice(start, end + 1)
			.map((panel) => this.components[panel.id])
			.filter((member) => member !== undefined);
	}

	/** Gets the component's layer stack from back to front, as it's currently drawn */
	getLayerOrder(component: Component): Component[] {
		const parent = component.panel.GetParent();
		return this.getLayerStack(component).sort(
			(a, b) => parent.GetChildIndex(a.panel) - parent.GetChildIndex(b.panel)
		);
	}

	/** Puts the component's layer stack in the order of its components' saved layers */
	applyLayerOrder(component: Component): void {
		const stack = this.getLayerStack(component);
		if (stack.length < 2) return;

		// components without a saved layer keep their hud.xml position
		const order = stack
			.map((member, rank) => ({ member, rank, layer: member.layer ?? rank }))
			.sort((a, b) => a.layer - b.layer || a.rank - b.rank)
			.map(({ member }) => member);

		this.setLayerOrder(order);
	}

	/** Moves the component to the given position in its layer stack, 0 being the back */
	moveLayer(component: Component, index: number): void {
		const order = this.getLayerOrder(component).filter((member) => member !== component);
		order.splice(Math.max(0, Math.min(index, order.length)), 0, component);
		this.setLayerOrder(order);

		// save layers only for stacks that are out of their hud.xml order
		const isDefaultOrder = this.getLayerStack(component).every((member, i) => member === order[i]);
		order.forEach((member, i) => (member.layer = isDefaultOrder ? undefined : i));
	}

	/**
	 * Reorders a layer stack's panels, from back to front, among the child slots they already take up, so panels
	 * outside the stack keep their place in the draw order.
	 */
	setLayerOrder(order: Component[]): void {
		const parent = order[0].panel.GetParent();
		const slots = order.map((member) => parent.GetChildIndex(member.panel)).sort((a, b) => a - b);

		order.forEach((member, i) => {
			const index = parent.GetChildIndex(member.panel);
			if (index === slots[i]) return;

			// swap with the panel in the slot; the member is always further on, as the slots before are already done
			const occupant = parent.GetChild(slots[i]);
			const beforeMember = parent.GetChild(index - 1);
			parent.MoveChildBefore(member.panel, occupant);
			if (index - 1 !== slots[i]) parent.MoveChildAfter(occupant, beforeMember);
		});
	}

	/**
	 * Caps the active component's settings list so the customizer menu ends above the bottom of the screen, scrolling
	 * whatever doesn't fit, since component settings can be much taller than the space left below the component lists.
	 */
	fitActiveComponentSettingsToScreen(): void {
		const list = this.panels.activeComponentSettingsList;
		const scale = list.actualuiscale_y;
		if (!scale) return;

		const screenHeight = this.panels.customizer.actuallayoutheight / scale;
		const listTop =
			LayoutUtil.getY(this.panels.settings) +
			(this.panels.activeComponentSettings.actualyoffset + list.actualyoffset) / scale;
		list.style.maxHeight = `${Math.max(screenHeight - listTop - SETTINGS_BOTTOM_MARGIN, SETTINGS_MIN_HEIGHT)}px`;
	}

	// Hacky stuff to wait for layouting to finish if needed. Hate doing this, but Panorama doesn't expose any
	// kind of event for layout traversal completion to JS (and I *really* don't want to add that, too low level).
	waitForActiveComponentLayouting(): void {
		const component = this.activeComponent;

		if (!component) return;

		const expectedW = component.properties.expectedMinWidth ?? 0;
		const expectedH = component.properties.expectedMinHeight ?? 0;
		if (component.properties.expectedMinWidth || component.properties.expectedMinHeight) {
			let w = component.panel.actuallayoutwidth ?? 0;
			let h = component.panel.actuallayoutheight ?? 0;
			let iters = 0;
			const handle = $.RegisterForUnhandledEvent('HudThink', () => {
				w = component.panel.actuallayoutwidth ?? 0;
				h = component.panel.actuallayoutheight ?? 0;
				iters++;
				if ((w >= expectedW && h >= expectedH) || iters > 500) {
					if (iters > 500) {
						$.Warning(
							`HudCustomizer: Expected size for component ${component.id} not reached after 500 frames! Killing HudThink handler.`
						);
					}

					this.updateActiveComponentOverlayPosition();
					$.UnregisterForUnhandledEvent('HudThink', handle);
				}
			});
		}
	}

	resetComponent(component: Component, options: ResetOptions): void {
		component.reset(options);

		// Calling this ensures overlay panel and stuff get updated if you have the component selected already.
		// If you don't, you probably want it to be!
		this.setActiveComponent(component);
	}

	toggleSelectOnRightClick(enabled: boolean): void {
		for (const component of Object.values(this.components)) {
			const target = component.dragPanel ?? component.panel;
			if (enabled) target.SetPanelEvent('oncontextmenu', () => this.setActiveComponent(component));
			else target.ClearPanelEvent('oncontextmenu');
		}
	}

	onStartDrag(mode: DragMode, displayPanel: Panel, _panelID: string, callback: DragEventInfo) {
		if (!this.activeComponent) return;

		this.dragMode = mode;
		this.dragStartOffset = [this.activeComponent.offsetX, this.activeComponent.offsetY];
		this.resizeGrabOffset = undefined;
		this.gatherElementSnapLines();

		this.onThinkHandle = $.RegisterEventHandler('HudThink', this.panels.customizer, () => this.onDragThink());

		if (this.dragMode !== DragMode.MOVE) {
			// Ensures cursor and dragged resize knob remaining connected
			callback.offsetX = 0;
			callback.offsetY = 0;
		} else {
			this.panels.overlay.AddClass('hud-customizer-overlay--dragging');
		}

		callback.displayPanel = displayPanel;
		callback.removePositionBeforeDrop = false;
	}

	onDragThink(): void {
		if (!this.activeComponent || this.dragMode === undefined) return;

		if (this.dragMode === DragMode.MOVE) {
			// Update component JS position based on drag panel position, possibly snapping
			this.handleMoveSnapping();

			// Push updates to overlay, which isn't attached to drag panel either
			LayoutUtil.setPosition(
				this.panels.overlay,
				this.activeComponent.offsetX - OVERLAY_MARGIN,
				this.activeComponent.offsetY - OVERLAY_MARGIN
			);

			this.panels.overlay.SetHasClass(
				'hud-customizer-overlay--at-top',
				this.activeComponent.offsetY <= OVERLAY_MARGIN
			);

			if (this.activeComponent === this.components['CustomizerSettings']) {
				this.fitActiveComponentSettingsToScreen();
			}
		} else {
			// Resize component JS size and position knob position, possibly snapping
			this.handleResizeSnapping();

			// Push updates to overlay. Drag panel will get updated on drag end
			LayoutUtil.setPosition(
				this.panels.overlay,
				this.activeComponent.offsetX - OVERLAY_MARGIN,
				this.activeComponent.offsetY - OVERLAY_MARGIN
			);

			if (this.activeComponent.width !== undefined) {
				LayoutUtil.setWidth(this.panels.overlay, this.activeComponent.width + OVERLAY_MARGIN * 2);
			}

			if (this.activeComponent.height !== undefined) {
				LayoutUtil.setHeight(this.panels.overlay, this.activeComponent.height + OVERLAY_MARGIN * 2);
			}
		}

		this.updateActiveComponentDialogVars();
		this.updateResizeKnobInsets();
	}

	onEndDrag() {
		if (!this.activeComponent) return;

		if (this.onThinkHandle == null) {
			throw new Error('onEndDrag called with invalid handler somehow');
		}

		// Call the last think to ensure the final position is set
		this.onDragThink();

		$.UnregisterEventHandler('HudThink', this.panels.customizer, this.onThinkHandle);

		// a resize may have changed the setting the component's height comes from
		const heightStyle = this.activeComponent.properties.heightStyle;
		if (heightStyle) this.settingRefreshers.get(heightStyle.styleID)?.();

		LayoutUtil.setPosition(this.panels.dragPanel, this.activeComponent.offsetX, this.activeComponent.offsetY);

		// TODO: This doesn't work when styles are defined in css, they must be defined in-line
		// Maybe a better idea is to use minExpectedWidth and minExpectedHeight for this?
		// It's not used on any panel right now so it can wait
		const [minWidth, minHeight] = getMinSize(this.activeComponent);
		if (this.activeComponent.width !== undefined) {
			LayoutUtil.setWidth(this.panels.dragPanel, Math.max(this.activeComponent.width, minWidth));
		}
		if (this.activeComponent.height !== undefined) {
			LayoutUtil.setHeight(this.panels.dragPanel, Math.max(this.activeComponent.height, minHeight));
		}

		this.panels.overlay.RemoveClass('hud-customizer-overlay--dragging');

		this.activeGridlines?.forEach((line) => line?.panel.RemoveClass('hud-customizer-grid__line--highlight'));
		this.activeGridlines = [undefined, undefined];

		this.dragMode = undefined;
		this.setElementGuide(Axis.X, undefined);
		this.setElementGuide(Axis.Y, undefined);
	}

	handleMoveSnapping(): void {
		if (!this.activeComponent) return;

		const shouldSnap = this.enableSnapping;
		const bElementSnapping = this.isElementSnapping();

		// holding shift keeps the move on whichever axis the drag has gone further along
		const bCanMoveBoth =
			this.activeComponent.properties.moveX !== false && this.activeComponent.properties.moveY !== false;
		let lockedAxis: Axis | undefined;
		if (bCanMoveBoth && this.panels.customizer.isShiftDown()) {
			const [dragX, dragY] = LayoutUtil.getPosition(this.panels.dragPanel);
			const movedX = Math.abs(dragX - this.dragStartOffset[Axis.X]);
			const movedY = Math.abs(dragY - this.dragStartOffset[Axis.Y]);
			lockedAxis = movedX >= movedY ? Axis.Y : Axis.X;
		}

		for (const axis of Axes) {
			if (axis === Axis.X && this.activeComponent.properties.moveX === false) continue;
			if (axis === Axis.Y && this.activeComponent.properties.moveY === false) continue;

			const panelPos = LayoutUtil.getPosition(this.panels.dragPanel)[axis];
			const panelSize = LayoutUtil.getSize(this.panels.dragPanel)[axis];

			if (axis === lockedAxis) {
				this.activeComponent[axis === Axis.X ? 'offsetX' : 'offsetY'] = this.dragStartOffset[axis];
				this.setActiveGridline(axis, undefined);
				this.setElementGuide(axis, undefined);
				continue;
			}

			// snapping to other elements replaces the grid, so the grid lines aren't highlighted
			if (bElementSnapping) {
				const snap = this.findElementSnap(axis, [panelPos, panelPos + panelSize / 2, panelPos + panelSize]);
				this.activeComponent[axis === Axis.X ? 'offsetX' : 'offsetY'] = snap
					? snap.line - (snap.edge * panelSize) / 2
					: panelPos;
				this.setActiveGridline(axis, undefined);
				this.setElementGuide(axis, snap?.line);
				continue;
			}
			this.setElementGuide(axis, undefined);

			const gridGapLength = this.getGridGapLength(axis);
			const panelRightPos = panelPos + panelSize;

			// Centering takes precendence, if we can center within thresold of SNAPPING_THRESHOLD, do that
			const centerPos = panelPos + panelSize / 2;
			const centerGridline = this.gridlines[axis][Math.floor(this.gridlines[axis].length / 2)];
			const centerDist = Math.abs(centerGridline.offset - centerPos);
			if (shouldSnap && centerDist <= CENTER_SNAPPING_THRESHOLD * gridGapLength) {
				this.activeComponent[axis === Axis.X ? 'offsetX' : 'offsetY'] = centerGridline.offset - panelSize / 2;
				this.setActiveGridline(axis, centerGridline);
				continue;
			}

			// Not centering, do normal left/right edge snapping
			// If left or right are within snapStrength * gridGapLength of a gridline, snap to it
			// If both left and right are within snap range, snap to the closest one
			let leftIndex: number | undefined;
			let rightIndex: number | undefined;

			if (shouldSnap) {
				for (let i = 0; i < this.gridlines[axis].length; i++) {
					const gl = this.gridlines[axis][i];
					if (Math.abs(gl.offset - panelPos) <= SNAPPING_THRESHOLD * gridGapLength) {
						leftIndex = i;
						break;
					}
				}

				for (let i = 0; i < this.gridlines[axis].length; i++) {
					const gl = this.gridlines[axis][i];
					if (Math.abs(gl.offset - panelRightPos) <= SNAPPING_THRESHOLD * gridGapLength) {
						rightIndex = i;
						break;
					}
				}
			}

			// Nothing to snap, set to wherever the drag panel is
			if (leftIndex === undefined && rightIndex === undefined) {
				this.activeComponent[axis === Axis.X ? 'offsetX' : 'offsetY'] = LayoutUtil.getPosition(
					this.panels.dragPanel
				)[axis];
				this.setActiveGridline(axis, undefined);
				continue;
			}

			if (leftIndex !== undefined && rightIndex !== undefined) {
				// Both sides are in range, snap to the closest
				const leftDist = Math.abs(this.gridlines[axis][leftIndex].offset - panelPos);
				const rightDist = Math.abs(this.gridlines[axis][rightIndex].offset - panelRightPos);
				if (leftDist <= rightDist) {
					rightIndex = undefined;
				} else {
					leftIndex = undefined;
				}
			}

			if (leftIndex !== undefined) {
				this.activeComponent[axis === Axis.X ? 'offsetX' : 'offsetY'] = this.gridlines[axis][leftIndex].offset;
				this.setActiveGridline(axis, this.gridlines[axis][leftIndex]);
			} else {
				this.activeComponent[axis === Axis.X ? 'offsetX' : 'offsetY'] =
					this.gridlines[axis][rightIndex!].offset - panelSize;
				this.setActiveGridline(axis, this.gridlines[axis][rightIndex!]);
			}
		}
	}

	/** Whether drags snap to other components instead of the grid: the setting, or holding ctrl */
	isElementSnapping(): boolean {
		return this.snapToElements || this.panels.customizer.isControlDown();
	}

	/** Collects the edges and centers of the screen and every other visible component, as snap lines per axis. */
	gatherElementSnapLines(): void {
		const lines: [number[], number[]] = [
			[0, VIRTUAL_CENTER_X, VIRTUAL_WIDTH],
			[0, DEFAULT_HEIGHT / 2, DEFAULT_HEIGHT]
		];

		for (const component of Object.values(this.components)) {
			if (component === this.activeComponent || component.id === 'CustomizerSettings') continue;
			if (!component.enabled || !component.panel.visible) continue;

			const [width, height] = LayoutUtil.getSize(component.panel);
			if (width <= 0 || height <= 0) continue;

			lines[Axis.X].push(component.offsetX, component.offsetX + width / 2, component.offsetX + width);
			lines[Axis.Y].push(component.offsetY, component.offsetY + height / 2, component.offsetY + height);
		}

		this.elementSnapLines = lines;
	}

	/**
	 * Finds the element snap line nearest any of the given positions (the dragged panel's start edge, center and end
	 * edge, in that order), within the snapping threshold. edge is the index of the position that snapped.
	 */
	findElementSnap(axis: Axis, positions: number[]): { line: number; edge: number } | undefined {
		let best: { line: number; edge: number; dist: number } | undefined;
		for (const line of this.elementSnapLines[axis]) {
			for (const [edge, pos] of positions.entries()) {
				const dist = Math.abs(line - pos);
				if (dist <= ELEMENT_SNAPPING_THRESHOLD && (!best || dist < best.dist)) best = { line, edge, dist };
			}
		}
		return best;
	}

	/** Shows the guide line for an element snap on the given axis, or hides it. */
	setElementGuide(axis: Axis, line: number | undefined): void {
		this.elementGuides ??= [
			$.CreatePanel('Panel', this.panels.customizer, 'ElementGuideX', {
				class: 'hud-customizer-guide hud-customizer-guide--x',
				hittest: false
			}),
			$.CreatePanel('Panel', this.panels.customizer, 'ElementGuideY', {
				class: 'hud-customizer-guide hud-customizer-guide--y',
				hittest: false
			})
		];

		const guide = this.elementGuides[axis];
		guide.visible = line !== undefined;
		if (line !== undefined) LayoutUtil.setPosition(guide, axis === Axis.X ? line : 0, axis === Axis.Y ? line : 0);
	}

	setActiveGridline(axis: Axis, gridline: Gridline | undefined): void {
		const activeGridline = this.activeGridlines[axis];

		if (gridline !== activeGridline) {
			if (activeGridline) {
				activeGridline.panel.RemoveClass('hud-customizer-grid__line--highlight');
			}

			if (gridline) {
				gridline.panel.AddClass('hud-customizer-grid__line--highlight');
			}

			this.activeGridlines[axis] = gridline;
		}
	}

	updateActiveComponentDialogVars(): void {
		if (!this.activeComponent) return;

		this.panels.overlay.SetDialogVariable('x', this.activeComponent.offsetX.toFixed(2));
		this.panels.overlay.SetDialogVariable('y', this.activeComponent.offsetY.toFixed(2));
		this.panels.overlay.SetDialogVariable(
			'width',
			this.activeComponent.width ? this.activeComponent.width.toFixed(2) : 'fit'
		);
		this.panels.overlay.SetDialogVariable(
			'height',
			this.activeComponent.height ? this.activeComponent.height.toFixed(2) : 'fit'
		);
	}

	readonly ResizeVectors = {
		[DragMode.RESIZE_TOP]: [0, -1],
		[DragMode.RESIZE_TOP_RIGHT]: [1, -1],
		[DragMode.RESIZE_RIGHT]: [1, 0],
		[DragMode.RESIZE_BOTTOM_RIGHT]: [1, 1],
		[DragMode.RESIZE_BOTTOM]: [0, 1],
		[DragMode.RESIZE_BOTTOM_LEFT]: [-1, 1],
		[DragMode.RESIZE_LEFT]: [-1, 0],
		[DragMode.RESIZE_TOP_LEFT]: [-1, -1]
	};

	handleResizeSnapping(): void {
		if (!this.activeComponent || this.dragMode === undefined) return;

		const shouldSnap = this.enableSnapping && !this.isElementSnapping();

		const [resizeX, resizeY] = this.ResizeVectors[this.dragMode] ?? [0, 0];
		let [knobX, knobY] = LayoutUtil.getPosition(this.panels.dragResizeKnob);

		// the handles sit outside the component, so the edges keep the distance from the cursor they had when grabbed
		if (!this.resizeGrabOffset) {
			const component = this.activeComponent;
			const width = component.width ?? LayoutUtil.getWidth(component.panel);
			const height = component.height ?? LayoutUtil.getHeight(component.panel);
			this.resizeGrabOffset = [
				knobX - (resizeX === 1 ? component.offsetX + width : component.offsetX),
				knobY - (resizeY === 1 ? component.offsetY + height : component.offsetY)
			];
		}
		knobX -= this.resizeGrabOffset[0];
		knobY -= this.resizeGrabOffset[1];

		// snapping to other elements replaces the grid: the dragged edge snaps to the nearest element edge or center
		if (this.isElementSnapping()) {
			const snapX = resizeX ? this.findElementSnap(Axis.X, [knobX]) : undefined;
			const snapY = resizeY ? this.findElementSnap(Axis.Y, [knobY]) : undefined;
			if (snapX) knobX = snapX.line;
			if (snapY) knobY = snapY.line;
			this.setActiveGridline(Axis.X, undefined);
			this.setActiveGridline(Axis.Y, undefined);
			this.setElementGuide(Axis.X, snapX?.line);
			this.setElementGuide(Axis.Y, snapY?.line);
		} else {
			this.setElementGuide(Axis.X, undefined);
			this.setElementGuide(Axis.Y, undefined);
		}
		const [minWidth, minHeight] = getMinSize(this.activeComponent);
		const maxHeight = getMaxHeight(this.activeComponent);

		// Possible to make this code shorter by indexing into X,Y, W/H tuples but gets confusing, and important
		// that offsetX, offsetY, width and height setters are actually called, not just the underlying arrays modified;
		// otherwise the panel doesn't update.

		// TODO: If panel is below minsize, stop setting gridline
		// Also, do we really want minSize set in CSS, or should we do a customizer property thing? Maybe default
		// to something very small (to disallow making buggy components with 0 width/height, then allow overriding?
		if (this.activeComponent.width) {
			const gridGapWidth = this.getGridGapLength(Axis.X);
			const offsetX = this.activeComponent.offsetX;
			let newX = knobX;

			if (shouldSnap) {
				for (const gl of this.gridlines[Axis.X]) {
					const dist = Math.abs(gl.offset - knobX);
					if (dist <= SNAPPING_THRESHOLD * gridGapWidth) {
						newX = gl.offset;
						this.setActiveGridline(Axis.X, gl);
						break;
					}
				}
			} else {
				this.setActiveGridline(Axis.X, undefined);
			}

			if (resizeX === 1) {
				this.activeComponent.width = Math.max(newX - offsetX, minWidth);
			} else if (resizeX === -1) {
				this.activeComponent.width = this.activeComponent.width + this.activeComponent.offsetX - newX;
				const minWidthOffset = Math.max(this.activeComponent.width, minWidth) - this.activeComponent.width;
				this.activeComponent.width += minWidthOffset;
				this.activeComponent.offsetX = newX - minWidthOffset;
			}
		}

		if (this.activeComponent.height) {
			const gridGapHeight = this.getGridGapLength(Axis.Y);
			const offsetY = this.activeComponent.offsetY;
			let newY = knobY;

			if (shouldSnap) {
				for (const gl of this.gridlines[Axis.Y]) {
					const dist = Math.abs(gl.offset - knobY);
					if (dist <= SNAPPING_THRESHOLD * gridGapHeight) {
						newY = gl.offset;
						this.setActiveGridline(Axis.Y, gl);
						break;
					}
				}
			} else {
				this.setActiveGridline(Axis.Y, undefined);
			}

			// the height is set once, clamped, and read back, since a height setting can round it
			if (resizeY === 1) {
				this.activeComponent.height = Math.min(Math.max(newY - offsetY, minHeight), maxHeight);
			} else if (resizeY === -1) {
				const bottom = offsetY + this.activeComponent.height;
				this.activeComponent.height = Math.min(Math.max(bottom - newY, minHeight), maxHeight);
				this.activeComponent.offsetY = bottom - this.activeComponent.height;
			}
		}
	}

	createGridLines(gridSize: number): void {
		this.panels.grid.RemoveAndDeleteChildren();

		const numXLines = this.snapToEvenMin2(2 ** gridSize);
		const numYLines = this.snapToEvenMin2(numXLines * (9 / 16));

		this.gridlines = [[], []];
		this.activeGridlines = [undefined, undefined];

		for (const axis of Axes) {
			const isX = axis === 0;
			const numLines = isX ? numXLines : numYLines;
			const totalLength = isX ? VIRTUAL_WIDTH : DEFAULT_HEIGHT;

			this.gridlines[axis] = Array.from({ length: numLines + 1 }, (_, i) => {
				const offset = Math.round(totalLength * (i / numLines));

				let cssClass = `hud-customizer-grid__line hud-customizer-grid__line--${isX ? 'x' : 'y'}`;
				if (i === numLines / 2) {
					cssClass += ' hud-customizer-grid__line--center';
				}
				if (i === 0 || i === numLines) {
					cssClass += ' hud-customizer-grid__line--edge';
				}

				const gridline = $.CreatePanel('Panel', this.panels.grid, '', { class: cssClass });

				if (isX) {
					LayoutUtil.setPosition(gridline, offset, 0);
				} else {
					LayoutUtil.setPosition(gridline, 0, offset);
				}

				return {
					panel: gridline,
					offset
				};
			});
		}
	}

	getGridGapLength(axis: Axis): number {
		const lines = this.gridlines[axis];
		return lines[1].offset - lines[0].offset;
	}

	snapToEvenMin2(value: number): number {
		const n = Math.max(2, Math.round(value));
		return n % 2 === 0 ? n : n + 1;
	}

	createResizeKnobs(): void {
		if (this.currentPreset === 'default') return;
		this.resizeKnobs = {} as Record<any, any>;
		this.panels.resizeKnobs.RemoveAndDeleteChildren();

		Enum.fastValuesNumeric(DragMode)
			.filter((dir) => dir !== DragMode.MOVE) // handled in onComponentMouseOver
			.forEach((dir) => {
				const knob = $.CreatePanel('Button', this.panels.resizeKnobs, `Resize_${DragMode[dir]}`, {
					class:
						'hud-customizer-overlay__resize-knobs__knob ' +
						`hud-customizer-overlay__resize-knobs__knob${DragMode[dir].toLowerCase().replaceAll('resize_', '--').replace('_', '-')}`,
					draggable: true,
					hittest: true,
					hittestchildren: false
				});

				// Inner panel with background, slightly smaller than panel
				$.CreatePanel('Panel', knob, '');

				$.RegisterEventHandler('DragStart', knob, (...args) => {
					this.onStartDrag(dir, this.panels.dragResizeKnob, ...args);
				});
				$.RegisterEventHandler('DragEnd', knob, () => {
					this.onEndDrag();
				});

				this.resizeKnobs[dir] = knob;
			});
	}

	getPresetLayout(preset: string) {
		if (preset === 'default') {
			return this.getDefaultLayout();
		}
		const gamemodeID = this.gamemodeInfo.id;
		if (!gamemodeID) {
			throw new Error(`Could not find gamemode id for gamemode: ${this.gamemodeInfo.name}`);
		}

		const defaultLayout = this.getDefaultLayout();
		const presetLayout = $.GetContextPanel<HudCustomizer>().loadLayout(`${gamemodeID}_${preset}`);

		if (!presetLayout) {
			$.persistentStorage.setItem(`hud-customizer.preset.${gamemodeID}`, 'default');
			$.Warning(`Could not load ${gamemodeID}_${preset}.kv3 from /cfg/hud`);
			return null;
		}

		return mergeDeep(defaultLayout, presetLayout) as HudLayout;
	}

	getDefaultLayout() {
		const gamemodeID = this.gamemodeInfo.id;
		if (!gamemodeID) {
			throw new Error(`Could not find gamemode id for gamemode: ${this.gamemodeInfo.name}`);
		}

		// Custom defaults (hud_default_<id>, <gamemode>_default_<id>) let unofficial HUDs override official values
		// without replacing hud_default.kv3, so new official values still apply after updates.
		// They're merged last so they can override anything.
		const layoutNames = this.getLayoutNames();
		const layoutsToMerge = [
			'hud_default',
			`${gamemodeID}_default`,
			...layoutNames.filter((name) => name.startsWith('hud_default_')),
			...layoutNames.filter((name) => name.startsWith(`${gamemodeID}_default_`))
		];

		const layers = layoutsToMerge.map((name) => {
			const layout = $.GetContextPanel<HudCustomizer>().loadLayout(name);
			if (!layout) {
				throw new Error(`Could not load ${name}.kv3 from /cfg/hud`);
			}
			return layout;
		});

		// Layers may store list deltas on the lists below them (e.g. KZ adds the jump speedometer to hud_default's)
		return resolveLayers<HudLayout>(layers);
	}

	/** Names of every layout file in /cfg/hud, without the extension */
	getLayoutNames(): string[] {
		this.presetList ??= new Set(this.panels.customizer.listLayouts());
		return [...this.presetList];
	}

	/** Whether a layout file is an official or custom default layout, rather than a user preset */
	isDefaultLayoutFile(name: string): boolean {
		if (name === 'hud_default' || name.startsWith('hud_default_')) return true;
		const gamemodeID = getGamemodeForFile(name);
		return gamemodeID !== undefined && isDefaultLayoutName(name.slice(gamemodeID.length + 1));
	}

	getLayoutDelta(layoutA: HudLayout, layoutB: HudLayout) {
		const delta: HudLayout = {};
		for (const [id, componentLayout] of Object.entries(layoutA)) {
			// default layouts have no layers, which compareDeepAsymmetric skips over
			if (!compareDeepAsymmetric(componentLayout, layoutB[id]) || componentLayout.layer !== layoutB[id]?.layer) {
				delta[id] = componentLayout;
			}
		}
		return delta;
	}

	initializeLayouts() {
		const gamemodeID = this.gamemodeInfo.id;
		const preset = $.persistentStorage.getItem(`hud-customizer.preset.${gamemodeID}`) as string;

		HudCustomizerHandler.defaultLayout = this.getDefaultLayout();

		// Every default in every gamemode, custom ones included, so components only unofficial HUDs add don't split layer stacks
		this.customizerPanelIDs = new Set(
			this.getLayoutNames()
				.filter((name) => this.isDefaultLayoutFile(name))
				.flatMap((name) => Object.keys(this.panels.customizer.loadLayout(name) ?? {}))
		);

		const savedLayout = preset && this.getPresetLayout(preset);
		this.currentPreset = savedLayout ? preset : 'default';
		HudCustomizerHandler.presetLayout = savedLayout ? savedLayout : { ...HudCustomizerHandler.defaultLayout };

		this.loadCustomComponents();
	}

	/**
	 * Creates panels for components that only custom default layouts (hud_default_<id>, <gamemode>_default_<id>) define
	 */
	loadCustomComponents() {
		const hud = this.panels.customizer.GetParent()!;
		for (const id of Object.keys(HudCustomizerHandler.defaultLayout)) {
			if (hud.FindChildTraverse(id)) continue;

			const panel = $.CreatePanel('MomHudCustomComponent', hud, id);
			hud.MoveChildBefore(panel, this.panels.customizer);

			const layoutPath = `layout/hud/custom/${id.toLowerCase()}.xml`;
			if (!panel.LoadLayout(`file://{resources}/${layoutPath}`, true, false)) {
				$.Warning(`HudCustomizer: Could not load ${layoutPath} for custom component "${id}"`);
				panel.DeleteAsync(0);
			}
		}
	}
}

function parsePx(str: string): number | undefined {
	if (str?.slice(-2) === 'px') {
		return Number.parseFloat(str.slice(0, -2));
	}
	return undefined;
}

function getMinSize(component: Component): [number, number] {
	const panel = component.panel;
	return [
		parsePx(panel.style.minWidth) ?? MINIMUM_PANEL_SIZE,
		getHeightStyleRange(component)?.[0] ?? parsePx(panel.style.minHeight) ?? MINIMUM_PANEL_SIZE
	];
}

function getMaxHeight(component: Component): number {
	return getHeightStyleRange(component)?.[1] ?? Infinity;
}

/** Heights (px) a component sized by a setting can take, from the setting's min and max */
function getHeightStyleRange(component: Component): [number, number] | undefined {
	const heightStyle = component.properties.heightStyle;
	const settingProps = heightStyle && component.dynamicStyles?.[heightStyle.styleID]?.properties.settingProps;
	if (!settingProps) return undefined;

	const scale = component.getHeightScale();
	const { min, max } = settingProps as { min?: number; max?: number };
	return [(min ?? 1) * scale, (max ?? Infinity) * scale];
}

/** CSS-style panel lookup utility */
function cssPanelLookup<T extends Panel>(panel: GenericPanel, selector: QuerySelector): T | T[] | null {
	if (selector.startsWith('#')) {
		return panel.FindChildTraverse(selector.slice(1)) as T | null;
	} else if (selector.startsWith('.')) {
		return panel.FindChildrenWithClassTraverse(selector.slice(1)) as T[] | null;
	} else {
		return traverseChildren(panel)
			.filter((p) => p.paneltype === selector)
			.toArray() as T[];
	}
}

function displayToast(title: string, message: string) {
	ToastAPI.CreateToast('', title, message, 2, 10, '', 'red');
}
