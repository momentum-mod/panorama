/**
 * Keyed lists for HUD customizer layers.
 *
 * Field-level layer deltas (see hud-layers.ts) store arrays whole. For lists whose items have a stable key, such as
 * the speedometer list (keyed by label), a layer stores a list delta instead, so a gamemode can add one speedometer
 * without copying the whole list below it:
 *
 *   speedometersDelta = { remove = [ "label" ]  override = [ { custom_label = "label"  color_type = 1 } ]
 *                         append = [ { ...full item... } ]  order = [ "label", ... ] }
 *
 * A layer that stores the plain list (`speedometers = [...]`) replaces the list below.
 *
 * Pure (no Panorama globals).
 */

import { cloneData, equalData, fieldDelta, LayerObject, mergeLayers } from 'common/hud-layers';
import { isObject } from 'util/functions';

/** The speedometer list, keyed by label (the only keyed list in HUD layouts). */
export const SPEEDOMETER_LIST = {
	component: 'Speedometer',
	style: 'speedometers',
	deltaStyle: 'speedometersDelta',
	key: 'custom_label',
	fixed: ['type'] as readonly string[]
} as const;

export interface KeyedListDelta {
	remove: string[];
	override: LayerObject[];
	append: LayerObject[];
	order: string[];
}

type Item = LayerObject;

/** The key of a list item, lowercased (keys are compared case-insensitively). Undefined without a string key. */
export function keyOf(item: unknown, key: string): string | undefined {
	if (!isObject(item)) return undefined;
	const value = item[key];
	return typeof value === 'string' ? value.toLowerCase() : undefined;
}

function itemsOf(list: unknown): Item[] {
	return Array.isArray(list) ? list.filter((item): item is Item => isObject(item)) : [];
}

/** Items with a usable key, the first of each key only. */
function keyedItemsOf(list: unknown, key: string): Item[] {
	const seen = new Set<string>();
	return itemsOf(list).filter((item) => {
		const label = keyOf(item, key);
		if (!label || seen.has(label)) return false;
		seen.add(label);
		return true;
	});
}

function stringsOf(list: unknown): string[] {
	return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}

function emptyKeyedDelta(): KeyedListDelta {
	return { remove: [], override: [], append: [], order: [] };
}

/** Reads a list delta from a layer. Anything malformed becomes empty. */
export function normalizeKeyedDelta(raw: unknown): KeyedListDelta {
	const delta = isObject(raw) ? raw : {};
	return {
		remove: stringsOf(delta.remove),
		override: itemsOf(delta.override).map((item) => cloneData(item)),
		append: itemsOf(delta.append).map((item) => cloneData(item)),
		order: stringsOf(delta.order)
	};
}

export function isEmptyKeyedDelta(delta: KeyedListDelta): boolean {
	return (
		delta.remove.length === 0 &&
		delta.override.length === 0 &&
		delta.append.length === 0 &&
		delta.order.length === 0
	);
}

/**
 * Applies a list delta. Returns new items, the inputs are not modified. Items of `list` without a non-empty key, or
 * with a key used earlier in the list, are dropped (see {@link computeKeyedDelta}).
 */
function applyKeyedDelta(list: unknown, rawDelta: unknown): Item[] {
	const delta = normalizeKeyedDelta(rawDelta);
	const { key, fixed } = SPEEDOMETER_LIST;

	const removed = new Set(delta.remove.map((label) => label.toLowerCase()));
	let items = keyedItemsOf(list, key)
		.filter((item) => !removed.has(keyOf(item, key)))
		.map((item) => cloneData(item));

	const find = (label: string | undefined) => (label ? items.findIndex((item) => keyOf(item, key) === label) : -1);

	for (const override of delta.override) {
		const index = find(keyOf(override, key));
		if (index === -1) continue;
		for (const [field, value] of Object.entries(override)) {
			if (field === key || fixed.includes(field)) continue;
			items[index][field] = cloneData(value);
		}
	}

	for (const item of delta.append) {
		const index = find(keyOf(item, key));
		if (index !== -1) items[index] = cloneData(item);
		else if (keyOf(item, key)) items.push(cloneData(item));
	}

	if (delta.order.length > 0) {
		const ordered: Item[] = [];
		for (const label of delta.order) {
			const index = find(label.toLowerCase());
			if (index !== -1 && !ordered.includes(items[index])) ordered.push(items[index]);
		}
		items = [...ordered, ...items.filter((item) => !ordered.includes(item))];
	}

	return items;
}

/**
 * The list delta that turns `parent` into `edited` with {@link applyKeyedDelta}. Items without a non-empty key, and
 * items whose key (case-insensitively) is already used earlier in the same list, are dropped, so
 * `applyKeyedDelta(parent, computeKeyedDelta(parent, edited))` deep-equals `edited` whenever `edited` has unique,
 * non-empty keys (normalizeSpeedometers makes sure the speedometer list does).
 */
function computeKeyedDelta(parent: unknown, edited: unknown): KeyedListDelta {
	const { key, fixed } = SPEEDOMETER_LIST;
	const parentItems = keyedItemsOf(parent, key);
	const editedItems = keyedItemsOf(edited, key);
	const editedKeys = new Set(editedItems.map((item) => keyOf(item, key)));
	const parentByKey = new Map(parentItems.map((item) => [keyOf(item, key), item]));

	const delta = emptyKeyedDelta();

	for (const item of parentItems) {
		const label = keyOf(item, key);
		if (label !== undefined && !editedKeys.has(label)) delta.remove.push(item[key] as string);
	}

	for (const item of editedItems) {
		const parentItem = parentByKey.get(keyOf(item, key));
		// A changed fixed field, or a label that only differs in case, replaces the whole item
		const replaced =
			parentItem && (parentItem[key] !== item[key] || fixed.some((f) => !equalData(parentItem[f], item[f])));
		if (!parentItem || replaced) {
			delta.append.push(cloneData(item));
			continue;
		}

		const override: Item = {};
		for (const [field, value] of Object.entries(item)) {
			if (field !== key && !equalData(parentItem[field], value)) override[field] = cloneData(value);
		}
		if (Object.keys(override).length > 0) delta.override.push({ [key]: item[key], ...override });
	}

	const unordered = applyKeyedDelta(parentItems, delta).map((item) => keyOf(item, key));
	const wanted = editedItems.map((item) => keyOf(item, key));
	if (!equalData(unordered, wanted)) delta.order = editedItems.map((item) => item[key] as string);

	return delta;
}

/**
 * Updates the base profile's list delta for Apply to Base, item by item. Only the items and fields that changed
 * between `shownList` (the list as the base looked in this gamemode) and `editedList` are written onto `previous`.
 * Everything else stays as stored, even where it matches this gamemode's shipped list, because other gamemodes ship
 * different lists. `shippedList` is this gamemode's shipped list.
 */
export function updateBaseKeyedDelta(
	previous: unknown,
	shownList: unknown,
	editedList: unknown,
	shippedList: unknown
): KeyedListDelta {
	const { key, fixed } = SPEEDOMETER_LIST;
	const delta = normalizeKeyedDelta(previous);
	const shown = new Map(keyedItemsOf(shownList, key).map((item) => [keyOf(item, key), item]));
	const edited = keyedItemsOf(editedList, key);
	const editedKeys = new Set(edited.map((item) => keyOf(item, key)));
	const shipped = new Set(keyedItemsOf(shippedList, key).map((item) => keyOf(item, key)));

	const indexIn = (entries: Item[], label: string) => entries.findIndex((entry) => keyOf(entry, key) === label);
	const without = (entries: Item[], label: string) => entries.filter((entry) => keyOf(entry, key) !== label);

	for (const [label, item] of shown) {
		if (editedKeys.has(label)) continue;
		// Deleted here: drop what the base stores for it, and remove it if a gamemode ships it
		delta.override = without(delta.override, label);
		delta.append = without(delta.append, label);
		if (shipped.has(label) && !delta.remove.some((removed) => removed.toLowerCase() === label)) {
			delta.remove.push(item[key] as string);
		}
	}

	for (const item of edited) {
		const label = keyOf(item, key);
		const before = shown.get(label);
		if (before && equalData(before, item)) continue;

		// New here, a changed fixed field, or a label that only differs in case: the base stores the whole item
		if (!before || before[key] !== item[key] || fixed.some((f) => !equalData(before[f], item[f]))) {
			delta.remove = delta.remove.filter((removed) => removed.toLowerCase() !== label);
			delta.override = without(delta.override, label);
			const index = indexIn(delta.append, label);
			if (index !== -1) delta.append[index] = cloneData(item);
			else delta.append.push(cloneData(item));
			continue;
		}

		const changes: Item = {};
		for (const [field, value] of Object.entries(item)) {
			if (field !== key && !equalData(before[field], value)) changes[field] = cloneData(value);
		}

		const appendIndex = indexIn(delta.append, label);
		const overrideIndex = indexIn(delta.override, label);
		if (appendIndex !== -1) delta.append[appendIndex] = { ...delta.append[appendIndex], ...changes };
		else if (overrideIndex !== -1) delta.override[overrideIndex] = { ...delta.override[overrideIndex], ...changes };
		else delta.override.push({ [key]: item[key], ...changes });
	}

	// Keep the stored order while it still gives this gamemode the edited order
	const labelsOf = (list: unknown) => itemsOf(list).map((item) => keyOf(item, key));
	if (!equalData(labelsOf(applyKeyedDelta(shippedList, delta)), labelsOf(edited))) {
		delta.order = mergeOrder(delta.order, edited, delta.remove, key);
	}

	return delta;
}

/**
 * The edited order, with the labels of `previous` that this gamemode doesn't show kept after the label that came
 * before them, so an order set in another gamemode survives.
 */
function mergeOrder(previous: string[], edited: Item[], removed: string[], key: string): string[] {
	const order = edited.map((item) => item[key] as string);
	const position = (label: string) => order.findIndex((other) => other.toLowerCase() === label);
	const removedKeys = new Set(removed.map((label) => label.toLowerCase()));

	let anchor = -1;
	for (const label of previous) {
		const lower = label.toLowerCase();
		const index = position(lower);
		if (index !== -1) {
			anchor = index;
		} else if (!removedKeys.has(lower)) {
			order.splice(anchor + 1, 0, label);
			anchor++;
		}
	}
	return order;
}

export function dynamicStylesOf(entry: unknown): LayerObject | undefined {
	return isObject(entry) && isObject(entry.dynamicStyles) ? entry.dynamicStyles : undefined;
}

/** Whether a component's dynamic style is the keyed speedometer list. */
export function isSpeedometerListStyle(componentID: string, styleID: string): boolean {
	return componentID === SPEEDOMETER_LIST.component && styleID === SPEEDOMETER_LIST.style;
}

/**
 * Turns the list delta in a component entry of a layer into a plain list, resolved against `below` (the component as
 * merged from the layers under this one). A plain list in the entry wins over a delta next to it.
 */
function materializeEntry(componentID: string, entry: unknown, below: unknown): unknown {
	const { component, style, deltaStyle } = SPEEDOMETER_LIST;
	const styles = dynamicStylesOf(entry);
	if (componentID !== component || !styles || !(deltaStyle in styles)) return entry;

	const out = cloneData(entry as LayerObject);
	const outStyles = out.dynamicStyles as LayerObject;
	if (!Array.isArray(outStyles[style])) {
		outStyles[style] = applyKeyedDelta(dynamicStylesOf(below)?.[style], outStyles[deltaStyle]);
	}
	delete outStyles[deltaStyle];
	return out;
}

/** {@link materializeEntry} for every component of a layer. */
function materializeLayer(layer: unknown, below: unknown): LayerObject {
	if (!isObject(layer)) return {};
	const belowObject = isObject(below) ? below : {};
	const out: LayerObject = {};
	for (const [id, entry] of Object.entries(layer)) out[id] = materializeEntry(id, entry, belowObject[id]);
	return out;
}

/** Merges layers (lowest first) like mergeLayers, resolving list deltas against the layers below. */
export function resolveLayers<T extends LayerObject = LayerObject>(
	layers: ReadonlyArray<LayerObject | null | undefined>
): T {
	let result: LayerObject = {};
	for (const layer of layers) {
		if (isObject(layer)) result = mergeLayers([result, materializeLayer(layer, result)]);
	}
	return result as T;
}

/** One component: `entry` (a layer's entry, may hold list deltas) merged onto `below` (already resolved). */
export function resolveEntry(componentID: string, below: unknown, entry: unknown): LayerObject {
	return mergeLayers([
		isObject(below) ? below : null,
		materializeEntry(componentID, entry, below) as LayerObject | undefined
	]);
}

/** A component entry without its keyed speedometer list (plain and delta). */
export function withoutKeyedLists(componentID: string, entry: unknown): unknown {
	const { component, style, deltaStyle } = SPEEDOMETER_LIST;
	const styles = dynamicStylesOf(entry);
	if (componentID !== component || !styles) return entry;

	const out = { ...(entry as LayerObject), dynamicStyles: { ...styles } };
	delete out.dynamicStyles[style];
	delete out.dynamicStyles[deltaStyle];
	return out;
}

export function setDeltaStyle(entry: LayerObject | undefined, deltaStyle: string, delta: KeyedListDelta): LayerObject {
	const out: LayerObject = entry ? { ...entry } : {};
	out.dynamicStyles = { ...(isObject(out.dynamicStyles) ? out.dynamicStyles : {}), [deltaStyle]: delta };
	return out;
}

/**
 * Field delta of one component (see fieldDelta), with the speedometer list stored as a list delta. `parent` must be
 * resolved (plain list). Returns undefined when there is no difference.
 */
export function componentLayerDelta(componentID: string, parent: unknown, edited: unknown): LayerObject | undefined {
	let delta = fieldDelta(withoutKeyedLists(componentID, parent), withoutKeyedLists(componentID, edited)) as
		| LayerObject
		| undefined;

	const { component, style, deltaStyle } = SPEEDOMETER_LIST;
	if (componentID === component) {
		const editedList = dynamicStylesOf(edited)?.[style];
		if (Array.isArray(editedList)) {
			const listDelta = computeKeyedDelta(dynamicStylesOf(parent)?.[style], editedList);
			if (!isEmptyKeyedDelta(listDelta)) delta = setDeltaStyle(delta, deltaStyle, listDelta);
		}
	}
	return delta;
}
