import { PanelHandler } from 'util/module-helpers';
import { GamemodeCategory, GamemodeCategoryToGamemode } from 'common/web/enums/gamemode.enum';
import { CustomizerPropertyType, getTextShadowFast, registerHUDCustomizerComponent } from 'common/hud-customizer';
import { setHeight, setPosition, setSize, setWidth } from 'common/layout';

export enum StickyState {
	NOSTICKY = 0,
	ARMING = 1,
	ARMED = 2,
	BLOCKED = 3
}

enum DisplayMode {
	CIRCLES = 'circles',
	COUNTER = 'counter'
}

enum MinorPosition {
	TOP = 'top',
	LEFT = 'left',
	RIGHT = 'right',
	BOTTOM = 'bottom'
}

// Technically mom_sj_set_sticky_limit can set this, but that's so
// uncommon it's not worth complicating the code to support it.
const TOTAL_COUNT = 8;

enum PanelType {
	MAJOR,
	MINOR
}

// Values get overridden on load, assign defaults in /cfg/hud_default.kv3
const StateColors: Record<StickyState, color> = {
	[StickyState.NOSTICKY]: 'rgba(35, 50, 57, 1)',
	[StickyState.ARMING]: 'rgba(35, 50, 57, 1)',
	[StickyState.ARMED]: 'gradient(linear, 0% 0%, 100% 0%, from (rgba(24, 150, 211, 1), to(rgba(113, 240, 255, 1)))',
	[StickyState.BLOCKED]: 'gradient(linear, 0% 0%, 100% 0%, from (rgba(134, 65, 65, 1), to(rgba(170, 65, 65, 1)))'
};

@PanelHandler()
class StickyCountHandler {
	cp = $.GetContextPanel();
	majorContainer = $('#Major');
	minorContainer = $('#Minor');
	counterLabel = $<Label>('#Counter');

	states: StickyState[] = [];
	stickies: Array<{ panel: Panel; type: PanelType }> = [];

	// Needs random values for initialization, set defaults in /config/hud_default.kv3
	config = {
		displayMode: DisplayMode.CIRCLES,
		borderRadius: '50%',
		borderWidth: '0px',
		borderColor: 'rgba(0, 0, 0, 1)' as rgbaColor,
		majorCount: 3,
		majorSize: 24,
		minorSize: 24,
		majorGap: 0,
		minorGap: 0,
		majorMinorGap: 0,
		showMinor: true,
		minorPosition: MinorPosition.RIGHT,
		previewNextMinor: true,
		fontColor: 'rgba(255, 255, 255, 1)' as rgbaColor,
		armingFontColor: 'rgba(160, 160, 160, 1)' as rgbaColor
	};

	constructor() {
		$.RegisterEventHandler('OnStickyStatesChanged', $.GetContextPanel(), (states) => this.update(states));

		registerHUDCustomizerComponent($.GetContextPanel(), {
			name: $.Localize('#Customizer_Sticky_Count_Name'),
			resizeX: false,
			resizeY: false,
			gamemode: GamemodeCategoryToGamemode.get(GamemodeCategory.SJ),
			dynamicStyles: {
				displayMode: {
					name: $.Localize('#Customizer_Sticky_Count_DisplayMode'),
					type: CustomizerPropertyType.DROPDOWN,
					options: [
						{
							label: $.Localize('#Customizer_Sticky_Count_DisplayMode_Circles'),
							value: DisplayMode.CIRCLES
						},
						{
							label: $.Localize('#Customizer_Sticky_Count_DisplayMode_Counter'),
							value: DisplayMode.COUNTER
						}
					],
					children: [
						{ styleID: 'colors', showWhen: DisplayMode.CIRCLES },
						{ styleID: 'borderStyling', showWhen: DisplayMode.CIRCLES },
						{ styleID: 'majorCount', showWhen: DisplayMode.CIRCLES },
						{ styleID: 'majorSize', showWhen: DisplayMode.CIRCLES },
						{ styleID: 'minorSize', showWhen: DisplayMode.CIRCLES },
						{ styleID: 'majorGap', showWhen: DisplayMode.CIRCLES },
						{ styleID: 'minorGap', showWhen: DisplayMode.CIRCLES },
						{ styleID: 'showMinor', showWhen: DisplayMode.CIRCLES },
						{ styleID: 'font', showWhen: DisplayMode.COUNTER },
						{ styleID: 'fontSize', showWhen: DisplayMode.COUNTER },
						{ styleID: 'fontColor', showWhen: DisplayMode.COUNTER },
						{ styleID: 'armingFontColor', showWhen: DisplayMode.COUNTER }
					],
					callbackFunc: (_, value) => (this.config.displayMode = value as DisplayMode),
					onChanged: () => this.updateDisplayMode()
				},
				colors: {
					name: $.Localize('#Customizer_Colors'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [
						{ styleID: 'backgroundGradient' },
						{ styleID: 'armingGradient' },
						{ styleID: 'armedGradient' },
						{ styleID: 'blockedGradient' }
					]
				},
				backgroundGradient: {
					name: $.Localize('#Customizer_Background'),
					type: CustomizerPropertyType.GRADIENT_PICKER,
					callbackFunc: (_, value) =>
						(StateColors[StickyState.NOSTICKY] =
							`gradient(linear, 0% 0%, 100% 0%, from (${value[0]}, to(${value[1]}))`),
					onChanged: () => this.updateStickies()
				},
				armingGradient: {
					name: $.Localize('#Customizer_Sticky_Count_ArmingGradient'),
					type: CustomizerPropertyType.GRADIENT_PICKER,
					callbackFunc: (_, value) =>
						(StateColors[StickyState.ARMING] =
							`gradient(linear, 0% 0%, 100% 0%, from (${value[0]}, to(${value[1]}))`),
					onChanged: () => this.updateStickies()
				},
				armedGradient: {
					name: $.Localize('#Customizer_Sticky_Count_ArmedGradient'),
					type: CustomizerPropertyType.GRADIENT_PICKER,
					callbackFunc: (_, value) =>
						(StateColors[StickyState.ARMED] =
							`gradient(linear, 0% 0%, 100% 0%, from (${value[0]}, to(${value[1]}))`),
					onChanged: () => this.updateStickies()
				},
				blockedGradient: {
					name: $.Localize('#Customizer_Blocked'),
					type: CustomizerPropertyType.GRADIENT_PICKER,
					callbackFunc: (_, value) =>
						(StateColors[StickyState.BLOCKED] =
							`gradient(linear, 0% 0%, 100% 0%, from (${value[0]}, to(${value[1]}))`),
					onChanged: () => this.updateStickies()
				},
				borderStyling: {
					name: $.Localize('#Customizer_BorderStyling'),
					type: CustomizerPropertyType.NONE,
					expandable: true,
					children: [{ styleID: 'borderWidth' }, { styleID: 'borderColor' }, { styleID: 'borderRadius' }]
				},
				borderWidth: {
					name: $.Localize('#Customizer_BorderWidth'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => (this.config.borderWidth = `${value}px`),
					onChanged: () => this.updatePanelStyles()
				},
				borderColor: {
					name: $.Localize('#Customizer_BorderColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => (this.config.borderColor = value as rgbaColor),
					onChanged: () => this.updatePanelStyles()
				},
				borderRadius: {
					name: $.Localize('#Customizer_BorderRadius'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => (this.config.borderRadius = `${value}%`),
					onChanged: () => this.updatePanelStyles(),
					settingProps: { min: 0, max: 50 }
				},
				majorCount: {
					name: $.Localize('#Customizer_Sticky_Count_MajorCount'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => (this.config.majorCount = value),
					onChanged: () => {
						// Circles belong to different containers now, so force them to be recreated
						this.stickies = [];
						this.updatePanelStyles();
						this.updateStickies();
					},
					settingProps: { min: 1, max: TOTAL_COUNT }
				},
				majorSize: {
					name: $.Localize('#Customizer_Sticky_Count_MajorSize'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => (this.config.majorSize = value),
					onChanged: () => this.updatePanelStyles()
				},
				majorGap: {
					name: $.Localize('#Customizer_Sticky_Count_MajorGap'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => (this.config.majorGap = value),
					onChanged: () => this.updatePanelStyles()
				},
				minorSize: {
					name: $.Localize('#Customizer_Sticky_Count_MinorSize'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => (this.config.minorSize = value),
					onChanged: () => this.updatePanelStyles()
				},
				minorGap: {
					name: $.Localize('#Customizer_Sticky_Count_MinorGap'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => (this.config.minorGap = value),
					onChanged: () => this.updatePanelStyles()
				},
				showMinor: {
					name: $.Localize('#Customizer_Sticky_Count_ShowMinor'),
					type: CustomizerPropertyType.CHECKBOX,
					children: [
						{ styleID: 'minorPosition', showWhen: true },
						{ styleID: 'majorMinorGap', showWhen: true },
						{ styleID: 'previewNextMinor', showWhen: true }
					],
					callbackFunc: (_, value) => (this.config.showMinor = value),
					onChanged: () => this.updateStickies()
				},
				minorPosition: {
					name: $.Localize('#Customizer_Sticky_Count_MinorPosition'),
					type: CustomizerPropertyType.DROPDOWN,
					options: [
						{ label: $.Localize('#Customizer_Top'), value: MinorPosition.TOP },
						{ label: $.Localize('#Customizer_Left'), value: MinorPosition.LEFT },
						{ label: $.Localize('#Customizer_Right'), value: MinorPosition.RIGHT },
						{ label: $.Localize('#Customizer_Bottom'), value: MinorPosition.BOTTOM }
					],
					callbackFunc: (_, value) => (this.config.minorPosition = value as MinorPosition),
					onChanged: () => this.updatePanelStyles()
				},
				majorMinorGap: {
					name: $.Localize('#Customizer_Sticky_Count_MajorMinorGap'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => (this.config.majorMinorGap = value),
					onChanged: () => this.updatePanelStyles()
				},
				previewNextMinor: {
					name: $.Localize('#Customizer_Sticky_Count_PreviewNextMinor'),
					type: CustomizerPropertyType.CHECKBOX,
					callbackFunc: (_, value) => (this.config.previewNextMinor = value),
					onChanged: () => this.updateStickies()
				},
				font: {
					name: $.Localize('#Customizer_Font'),
					type: CustomizerPropertyType.FONT_PICKER,
					targetPanel: '#Counter',
					styleProperty: 'fontFamily'
				},
				fontSize: {
					name: $.Localize('#Customizer_FontSize'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					targetPanel: '#Counter',
					styleProperty: 'fontSize',
					valueFn: (value) => `${value}px`
				},
				fontColor: {
					name: $.Localize('#Customizer_FontColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => (this.config.fontColor = value as rgbaColor),
					onChanged: () => this.updateStickies()
				},
				armingFontColor: {
					name: $.Localize('#Customizer_Sticky_Count_ArmingFontColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					callbackFunc: (_, value) => (this.config.armingFontColor = value as rgbaColor),
					onChanged: () => this.updateStickies()
				}
			},
			postInit: () => this.updateDisplayMode()
		});
	}

	update(states: StickyState[]) {
		this.states = states;
		this.updateStickies();
	}

	updateDisplayMode() {
		const isCircles = this.config.displayMode === DisplayMode.CIRCLES;

		this.majorContainer.visible = isCircles;
		this.minorContainer.visible = isCircles;
		this.counterLabel.visible = !isCircles;

		this.updatePanelStyles();
		this.updateStickies();
	}

	updateStickies() {
		if (this.config.displayMode === DisplayMode.CIRCLES) {
			this.updateCircles();
		} else {
			this.updateCounter();
		}
	}

	updateCircles() {
		if (this.stickies.length !== this.states.length) {
			this.createCircles();
		}

		const { showMinor, previewNextMinor } = this.config;

		this.minorContainer.visible = showMinor;

		this.stickies.forEach(({ panel, type }, i) => {
			const state = this.states[i];

			if (type === PanelType.MINOR) {
				if (!showMinor) return;

				panel.visible =
					state !== StickyState.NOSTICKY || (previewNextMinor && this.states[i - 1] !== StickyState.NOSTICKY);
			}

			panel.style.backgroundColor = StateColors[state];
		});
	}

	createCircles() {
		const { majorCount } = this.config;

		this.majorContainer.RemoveAndDeleteChildren();
		this.minorContainer.RemoveAndDeleteChildren();

		this.stickies = this.states.map((_, i) => ({
			panel: $.CreatePanel('Panel', i < majorCount ? this.majorContainer : this.minorContainer, '', {
				class: 'sticky-panel'
			}),
			type: i < majorCount ? PanelType.MAJOR : PanelType.MINOR
		}));

		this.updatePanelStyles();
	}

	updateCounter() {
		const active = this.states.filter((state) => state !== StickyState.NOSTICKY);
		const isArming = active.at(-1) === StickyState.ARMING;
		const color = isArming ? this.config.armingFontColor : this.config.fontColor;

		this.counterLabel.text = active.length.toString();
		this.counterLabel.style.color = color;
		this.counterLabel.style.textShadowFast = getTextShadowFast(color, 0.675);
	}

	updatePanelStyles() {
		const { displayMode } = this.config;
		if (displayMode === DisplayMode.COUNTER) {
			// Clear up crazy circle mode stuff
			this.cp.style.height = 'fit-children';
			this.cp.style.width = 'fit-children';
			return;
		}

		// Easier to do layout entirely in TS given the complexity
		const {
			majorCount,
			majorSize,
			minorSize,
			majorGap,
			minorGap,
			majorMinorGap,
			minorPosition,
			borderRadius,
			borderWidth,
			borderColor
		} = this.config;

		const majorWidth = majorSize * majorCount + majorGap * (majorCount - 1);
		const minorCount = TOTAL_COUNT - majorCount;
		const minorWidth = minorSize * minorCount + minorGap * Math.max(minorCount - 1, 0);
		const sideWidth = majorMinorGap + minorWidth;
		const width = majorWidth + sideWidth * 2;

		// Width is the same for every minor position so that switching between them doesn't shift the center
		setWidth(this.cp, width);

		const isVertical = minorPosition === MinorPosition.TOP || minorPosition === MinorPosition.BOTTOM;
		const height = isVertical ? majorSize + majorMinorGap + minorSize : Math.max(majorSize, minorSize);
		setHeight(this.cp, height);

		setSize(this.majorContainer, [majorWidth, majorSize]);
		const majorOffsetsY: Record<MinorPosition, number> = {
			[MinorPosition.TOP]: height - majorSize,
			[MinorPosition.LEFT]: (height - majorSize) / 2,
			[MinorPosition.RIGHT]: (height - majorSize) / 2,
			[MinorPosition.BOTTOM]: 0
		};
		setPosition(this.majorContainer, sideWidth, majorOffsetsY[minorPosition]);

		setSize(this.minorContainer, [minorWidth, minorSize]);
		const minorOffsets: Record<MinorPosition, [x: number, y: number]> = {
			[MinorPosition.TOP]: [(width - minorWidth) / 2, 0],
			[MinorPosition.LEFT]: [0, (height - minorSize) / 2],
			[MinorPosition.RIGHT]: [width - minorWidth, (height - minorSize) / 2],
			[MinorPosition.BOTTOM]: [(width - minorWidth) / 2, height - minorSize]
		};

		setPosition(this.minorContainer, ...minorOffsets[minorPosition]);

		this.stickies.forEach(({ panel, type }, i) => {
			const isMajor = type === PanelType.MAJOR;
			const size = isMajor ? majorSize : minorSize;
			const gap = isMajor ? majorGap : minorGap;
			let index = isMajor ? i : i - majorCount;

			// Fill outwards from the major stickies
			if (!isMajor && minorPosition === MinorPosition.LEFT) {
				index = minorCount - 1 - index;
			}

			setSize(panel, [size, size]);
			setPosition(panel, index * (size + gap), 0);

			panel.style.borderRadius = borderRadius;
			panel.style.borderWidth = borderWidth;
			panel.style.borderColor = borderColor;
		});
	}
}
