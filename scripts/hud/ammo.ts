import { PanelHandler } from 'util/module-helpers';
import { GamemodeCategory, GamemodeCategoryToGamemode } from 'common/web/enums/gamemode.enum';
import { CustomizerPropertyType, registerHUDCustomizerComponent } from 'common/hud-customizer';
import { getTextShadowFast } from 'common/hud-customizer';
import { Gamemode } from 'common/web/enums/gamemode.enum';

/** How two ammo types are laid out, for modes that show two */
enum DualAmmoStyle {
	SEPARATOR = 'separator',
	SUBSCRIPT = 'subscript'
}

/** Size of the second ammo count relative to the first in the subscript style */
const SUBSCRIPT_SCALE = 0.5;

@PanelHandler()
class MomHudAmmoHandler {
	readonly panels = {
		cp: $.GetContextPanel<MomHudAmmo>(),
		container: $<Panel>('#AmmoContainer'),
		primary: $<Label>('#AmmoPrimary'),
		secondary: $<Label>('#AmmoSecondary')
	};

	testAmmoCount = 0;
	fontSize = 0;
	dualStyle = DualAmmoStyle.SUBSCRIPT;
	customizing = false;

	constructor() {
		registerHUDCustomizerComponent($.GetContextPanel(), {
			name: $.Localize('#Customizer_Ammo_Name'),
			resizeX: true,
			resizeY: false,
			gamemode: [
				...GamemodeCategoryToGamemode.get(GamemodeCategory.DEFRAG),
				...GamemodeCategoryToGamemode.get(GamemodeCategory.RJ),
				...GamemodeCategoryToGamemode.get(GamemodeCategory.SJ),
				...GamemodeCategoryToGamemode.get(GamemodeCategory.TFC)
			],
			events: { event: 'HudThink', panel: this.panels.cp, callbackFn: () => this.onUpdate() },
			unhandledEvents: [
				{ event: 'HudCustomizer_Opened', callbackFn: () => (this.customizing = true) },
				{ event: 'HudCustomizer_Closed', callbackFn: () => (this.customizing = false) }
			],
			dynamicStyles: {
				testAmmoCount: {
					name: $.Localize('#Customizer_Ammo_TestAmmoCount'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => (this.testAmmoCount = value)
				},
				dualStyle: {
					name: $.Localize('#Customizer_Ammo_DualStyle'),
					type: CustomizerPropertyType.DROPDOWN,
					gamemode: Gamemode.QUAD,
					options: [
						{ label: $.Localize('#Customizer_Ammo_DualStyle_Separator'), value: DualAmmoStyle.SEPARATOR },
						{ label: $.Localize('#Customizer_Ammo_DualStyle_Subscript'), value: DualAmmoStyle.SUBSCRIPT }
					],
					callbackFunc: (_, value) => (this.dualStyle = value as DualAmmoStyle),
					onChanged: () => this.applyLayout()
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
					targetPanel: '.ammo__label',
					styleProperty: 'fontFamily',
					valueFn: (value) => `"${value}"`
				},
				fontSize: {
					name: $.Localize('#Customizer_FontSize'),
					type: CustomizerPropertyType.NUMBER_ENTRY,
					callbackFunc: (_, value) => (this.fontSize = value),
					onChanged: () => this.applyLayout()
				},
				fontColor: {
					name: $.Localize('#Customizer_FontColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: '.ammo__label',
					styleProperty: 'color',
					callbackFunc: (panel, value) => {
						panel.style.textShadowFast = getTextShadowFast(value as rgbaColor, 1);
					}
				},
				backgroundColor: {
					name: $.Localize('#Customizer_BackgroundColor'),
					type: CustomizerPropertyType.COLOR_PICKER,
					targetPanel: '.ammo',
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
					targetPanel: '.ammo',
					styleProperty: 'horizontalAlign'
				}
			},
			postInit: () => this.applyLayout()
		});
	}

	applyLayout() {
		const subscript = this.dualStyle === DualAmmoStyle.SUBSCRIPT;
		this.panels.container.SetHasClass('ammo--subscript', subscript);

		for (const label of this.panels.container.Children()) {
			const scale = subscript && label === this.panels.secondary ? SUBSCRIPT_SCALE : 1;
			label.style.fontSize = `${Math.round(this.fontSize * scale)}px`;
		}
	}

	onUpdate() {
		const { hasAmmo, ammo, hasSecondaryAmmo, secondaryAmmo } = MomentumWeaponAPI.GetAmmoData();

		// A single infinite ammo type isn't worth showing, but with two types always show both.
		// Hides the container because the engine sets the HUD panel's own visibility after every HudThink
		this.panels.container.visible = this.customizing || hasSecondaryAmmo || (hasAmmo && ammo >= 0);

		this.panels.container.SetHasClass('ammo--single', !hasSecondaryAmmo);
		this.panels.primary.text = this.getAmmoText(ammo);
		this.panels.secondary.text = this.getAmmoText(secondaryAmmo);
	}

	getAmmoText(ammo: number): string {
		if (this.customizing) return String(this.testAmmoCount);

		return ammo < 0 ? '∞' : String(ammo);
	}
}
