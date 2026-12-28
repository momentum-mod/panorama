/**
 * Common place to register new panel type with Panorama. Do NOT use it for panels declared in C++ already!!!
 *
 * When registering, add an entry to PanelTagNameMap and define the interface for the panel.
 * If the panel attaches its JS class to its context panel, be sure to add a handler property to the interface.
 *
 * NOTE: This file is "ambient", which means types declared here are available globally without imports, same as in the
 * `types` directory. Top-level imports must NOT be used, you'll break types all over the place if you do.
 * For imports, use import('<foo>'). It's ugly, sorry!
 */

declare interface PanelTagNameMap {
	LineGraph: LineGraph;
	LevelIndicator: LevelIndicator;
	PlayerCard: PlayerCard;
	TrackSelector: TrackSelector;
	StyleSelector: StyleSelector;
	MapInfo: MapInfo;
	MomHudAmmo: MomHudAmmo;
	MomHudTimer: MomHudTimer;
	MomHudStatus: MomHudStatus;
	MomHudMapInfo: MomHudMapInfo;
	MomHudWeaponSelection: MomHudWeaponSelection;
	MomHudGroundboost: MomHudGroundboost;
	MomHudDFJump: MomHudDFJump;
	MomHudJumpStats: MomHudJumpStats;
	MomHudJumpTiming: MomHudJumpTiming;
	MomHudSpecInfo: MomHudSpecInfo;
	MomHudStrafeTrainer: MomHudStrafeTrainer;
	MomHudPowerupTimer: MomHudPowerupTimer;
	MomHudSafeguardIndicator: MomHudSafeguardIndicator;
	MomHudKeypress: MomHudKeypress;
	MomHudAhopSprint: MomHudAhopSprint;
	MomHudCustomComponent: MomHudCustomComponent;
	MomHudQuadReload: MomHudQuadReload;
	MomHudGrenadeCookTime: MomHudGrenadeCookTime;
	EndOfRun: EndOfRun;
	ToastContainer: ToastContainer;
	ToastGeneric: ToastGeneric;
	Gallery: Gallery;
	GroupPill: GroupPill;
}

/**
 * COMPONENTS
 */

declare interface PlayerCard extends AbstractPanel<'PlayerCard'> {
	handler: import('components/player-card').PlayerCardHandler;
}
UiToolkitAPI.RegisterPanel2d('PlayerCard', 'file://{resources}/layout/components/player-card.xml');

declare interface LevelIndicator extends AbstractPanel<'LevelIndicator'> {
	handler: import('components/level-indicator').LevelIndicatorHandler;
}
UiToolkitAPI.RegisterPanel2d('LevelIndicator', 'file://{resources}/layout/components/level-indicator.xml');

declare interface LineGraph extends AbstractPanel<'LineGraph'> {
	handler: import('components/graphs/line-graph').LineGraphHandler;
}
UiToolkitAPI.RegisterPanel2d('LineGraph', 'file://{resources}/layout/components/graphs/line-graph.xml');

// Loaded using ShowCustomLayoutPopup
declare interface Gallery extends AbstractPanel<'Gallery'> {
	handler: import('components/gallery').GalleryHandler;
}

declare interface GroupPill extends AbstractPanel<'GroupPill'> {
	handler: import('components/group-pill').GroupPillHandler;
}
UiToolkitAPI.RegisterPanel2d('GroupPill', 'file://{resources}/layout/components/group-pill.xml');

declare interface TrackSelector extends AbstractPanel<'TrackSelector'> {
	handler: import('components/track-selector').TrackSelectorHandler;
}
UiToolkitAPI.RegisterPanel2d('TrackSelector', 'file://{resources}/layout/components/track-selector.xml');

declare interface EndOfRun extends AbstractPanel<'EndOfRun'> {
	handler: import('pages/end-of-run/end-of-run').EndOfRunHandler;
}
UiToolkitAPI.RegisterPanel2d('EndOfRun', 'file://{resources}/layout/pages/end-of-run/end-of-run.xml');

declare interface StyleSelector extends AbstractPanel<'StyleSelector'> {
	handler: import('components/style-selector').StyleSelectorHandler;
}
UiToolkitAPI.RegisterPanel2d('StyleSelector', 'file://{resources}/layout/components/style-selector.xml');

declare interface MapInfo extends AbstractPanel<'MapInfo'> {
	handler: import('components/map-info').MapInfoHandler;
}
UiToolkitAPI.RegisterPanel2d('MapInfo', 'file://{resources}/layout/components/map-info.xml');

/**
 * MODALS
 */

declare interface ToastContainer extends AbstractPanel<'ToastContainer'> {}
UiToolkitAPI.RegisterPanel2d('ToastManager', 'file://{resources}/layout/util/toast-manager.xml');

declare interface ToastGeneric extends AbstractPanel<'ToastGeneric'> {}
UiToolkitAPI.RegisterPanel2d('ToastGeneric', 'file://{resources}/layout/modals/toasts/generic.xml');

/**
 * HUD PANELS
 */

declare interface HudShowPos extends AbstractPanel<'HudShowPos'> {}
UiToolkitAPI.RegisterPanel2d('HudShowPos', 'file://{resources}/layout/hud/show-pos.xml');

declare interface MomHudAmmo extends AbstractHudPanel<'MomHudAmmo'> {}
UiToolkitAPI.RegisterHUDPanel2d('MomHudAmmo', 'file://{resources}/layout/hud/ammo.xml');

declare interface MomHudTimer extends AbstractHudPanel<'MomHudTimer'> {}
UiToolkitAPI.RegisterHUDPanel2d('MomHudTimer', 'file://{resources}/layout/hud/timer.xml');

declare interface MomHudStatus extends AbstractHudPanel<'MomHudStatus'> {}
UiToolkitAPI.RegisterHUDPanel2d('MomHudStatus', 'file://{resources}/layout/hud/status.xml');

declare interface MomHudMapInfo extends AbstractHudPanel<'MomHudMapInfo'> {}
UiToolkitAPI.RegisterHUDPanel2d('MomHudMapInfo', 'file://{resources}/layout/hud/map-info.xml');

declare interface MomHudWeaponSelection extends AbstractHudPanel<'MomHudWeaponSelection'> {}
UiToolkitAPI.RegisterHUDPanel2d('MomHudWeaponSelection', 'file://{resources}/layout/hud/weapon-selection.xml');

declare interface MomHudGroundboost extends AbstractHudPanel<'MomHudGroundboost'> {}
UiToolkitAPI.RegisterHUDPanel2d('MomHudGroundboost', 'file://{resources}/layout/hud/ground-boost.xml');

declare interface MomHudSpecInfo extends AbstractHudPanel<'MomHudSpecInfo'> {}
UiToolkitAPI.RegisterHUDPanel2d('MomHudSpecInfo', 'file://{resources}/layout/hud/spec-info.xml');

declare interface MomHudPowerupTimer extends AbstractHudPanel<'MomHudPowerupTimer'> {}
UiToolkitAPI.RegisterHUDPanel2d('MomHudPowerupTimer', 'file://{resources}/layout/hud/powerup-timer.xml');

declare interface MomHudSafeguardIndicator extends AbstractHudPanel<'MomHudSafeguardIndicator'> {}
UiToolkitAPI.RegisterHUDPanel2d('MomHudSafeguardIndicator', 'file://{resources}/layout/hud/safeguard-indicator.xml');

declare interface MomHudKeypress extends AbstractHudPanel<'MomHudKeypress'> {}
UiToolkitAPI.RegisterHUDPanel2d('MomHudKeypress', 'file://{resources}/layout/hud/key-press.xml');

declare interface MomHudAhopSprint extends AbstractHudPanel<'MomHudAhopSprint'> {}
UiToolkitAPI.RegisterHUDPanel2d('MomHudAhopSprint', 'file://{resources}/layout/hud/ahop-sprint.xml');

// Hosts a custom HUD component's layout (layout/hud/custom/<id>.xml), loaded into it by the HUD customizer.
declare interface MomHudCustomComponent extends AbstractHudPanel<'MomHudCustomComponent'> {}
UiToolkitAPI.RegisterHUDPanel2d('MomHudCustomComponent', 'file://{resources}/layout/hud/custom-component.xml');

declare interface MomHudQuadReload extends AbstractHudPanel<'MomHudQuadReload'> {}
UiToolkitAPI.RegisterHUDPanel2d('MomHudQuadReload', 'file://{resources}/layout/hud/quad-reload.xml');

declare interface MomHudGrenadeCookTime extends AbstractHudPanel<'MomHudGrenadeCookTime'> {}
UiToolkitAPI.RegisterHUDPanel2d('MomHudGrenadeCookTime', 'file://{resources}/layout/hud/grenade-cook-time.xml');
