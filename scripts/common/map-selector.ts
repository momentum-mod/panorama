import type { MapSelectorHandler } from 'pages/map-selector/map-selector';

export enum NStateButtonState {
	OFF = 0,
	INCLUDE = 1,
	EXCLUDE = 2
}

/** Gets the map selector handler instance, for layouts outside of the map selector (e.g. its context menus). */
export function getMapSelectorHandler(): MapSelectorHandler | undefined {
	return UiToolkitAPI.GetGlobalObject()['MapSelectorHandler'] as MapSelectorHandler | undefined;
}
