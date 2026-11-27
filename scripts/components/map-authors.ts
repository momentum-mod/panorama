import { PanelHandler } from 'util/module-helpers';
import { MapCredit } from 'common/web/types/models/models';
import { MapCreditType } from 'common/web/enums/map-credit-type.enum';

@PanelHandler({ exposeToPanel: true })
export class MapAuthorsHandler {
	init(credits: MapCredit[]) {
		const cp = $.GetContextPanel();
		cp.RemoveAndDeleteChildren();

		$.CreatePanel('Label', cp, '', {
			text: '#Common_By',
			class: 'map-authors__author mr-1' // Stupid but don't want to modify existing POEditor strings to add a space
		});

		credits
			.filter(({ type, user }) => type === MapCreditType.AUTHOR && user)
			.forEach((author, index, arr) => {
				const id = `Author${index}`;
				const label = $.CreatePanel('Label', cp, id, { text: author.user.alias, class: 'map-authors__author' });

				if (author.user.steamID) {
					label.AddClass('map-authors__author--real');
					label.SetPanelEvent('onactivate', () =>
						UiToolkitAPI.ShowSimpleContextMenu(id, '', [
							{
								label: $.Localize('#Action_ShowSteamProfile'),
								jsCallback: () => SteamOverlayAPI.OpenToProfileID(author.user.steamID)
							}
						])
					);
				}

				if (index < arr.length - 1) {
					// We could use Intl.ListFormat here but it's a faff to split up names, commas are acceptable
					$.CreatePanel('Label', cp, '', { text: ', ', class: 'map-authors__author' });
				}
			});
	}
}
