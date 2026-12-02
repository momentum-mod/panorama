import { OnPanelLoad, PanelHandler } from 'util/module-helpers';
import { getMapSelectorHandler, NStateButtonState } from 'common/map-selector';
import { MapTag } from 'common/web/enums/map-tag.enum';
import { mapTagEnglishName, mapTagToken } from 'common/web/maps/map-tags.map';

const NUM_COLUMNS = 3;

@PanelHandler()
class MapSelectorTagsHandler implements OnPanelLoad {
	readonly panels = {
		container: $<Panel>('#TagsContainer')
	};

	onPanelLoad() {
		const mapSelector = getMapSelectorHandler();
		if (!mapSelector) {
			$.Warning('MapSelectorTags: Map selector handler not found');
			return;
		}

		const tags = mapSelector
			.getAvailableTags()
			.map((tag) => ({ tag, name: this.localizeTag(tag) }))
			.sort((a, b) => a.name.localeCompare(b.name));

		// Explicit columns rather than a right-wrap flow, since buttons are vertically centred and would overlap.
		// Filled column-major so the alphabetical order reads top-to-bottom.
		const numColumns = Math.min(NUM_COLUMNS, tags.length);
		const perColumn = Math.ceil(tags.length / numColumns);
		const columns = Array.from({ length: numColumns }, () =>
			$.CreatePanel('Panel', this.panels.container, '', { class: 'mapselector-tags-menu__column' })
		);

		for (const [i, { tag, name }] of tags.entries()) {
			const button = $.CreatePanel('NStateButton', columns[Math.floor(i / perColumn)], `Tag${tag}`, {
				class: 'button nstatebutton mapselector-filters__nstatebutton mapselector-tags-menu__tag'
			});
			button.numstates = 3;
			button.currentstate = mapSelector.getTagFilterState(tag);
			mapSelector.setNStateButtonClasses(button, button.currentstate);

			$.CreatePanel('Label', button, '', { class: 'button__text mapselector-tags-menu__text', text: name });

			$.RegisterEventHandler('NStateButtonStateChanged', button, (_, state: NStateButtonState) => {
				mapSelector.setNStateButtonClasses(button, state);
				mapSelector.setTagFilterState(tag, state);
			});
		}
	}

	/** Tag tokens aren't guaranteed to be in the localization files yet, fall back to English if missing. */
	private localizeTag(tag: MapTag): string {
		const token = '#' + mapTagToken(tag);
		const localized = $.Localize(token);
		return !localized || localized === token || localized === token.slice(1) ? mapTagEnglishName(tag) : localized;
	}
}
