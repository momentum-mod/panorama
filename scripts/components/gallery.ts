import { OnPanelLoad, PanelHandler } from 'util/module-helpers';
import { parseMapImageUrl } from 'util/functions';
import { formatDate } from 'util/dates';
import { MapCreditType } from 'common/web/enums/map-credit-type.enum';
import { waitForLayoutHack } from 'common/layout';
import * as Maps from 'common/maps';

export interface GalleryData {
	mapSelector: MomentumMapSelector;
	staticData: MapCacheAPI.StaticData;
}

/**
 * Fullscreen gallery component.
 * Currently dependent on Map Selector functionality to work, could be generalized in future if needed.
 */
@PanelHandler()
class GalleryHandler implements OnPanelLoad {
	readonly panels = {
		top: $<Panel>('#Top'),
		mainImage: $<Image>('#MainImage'),
		thumbnails: $('#Thumbnails'),
		credits: $<Panel>('#Credits'),
		descLabel: $<Label>('#Description'),
		bottom: $<Panel>('#Bottom'),
		imageContainer: $<Panel>('#ImageContainer'),
		dates: {
			creationDateLabel: $<Label>('#CreationDateLabel'),
			creationDate: $<Label>('#CreationDate'),
			approvalDateLabel: $<Label>('#ApprovalDateLabel'),
			approvalDate: $<Label>('#ApprovalDate')
		}
	};

	readonly strings = {
		credits: new Map([
			[MapCreditType.AUTHOR, '#MapSelector_Info_Authors'],
			[MapCreditType.CONTRIBUTOR, '#MapSelector_Info_Contributors'],
			[MapCreditType.SPECIAL_THANKS, '#MapSelector_Info_SpecialThanks'],
			[MapCreditType.TESTER, '#MapSelector_Info_Testers']
		]),
		placeholder: $.Localize('#MapSelector_Info_Placeholder')
	};

	onPanelLoad() {
		const { mapSelector, staticData } = $.GetContextPanel<Panel & GalleryData>();
		const imageIDs = staticData.images?.map(({ id }) => id) ?? [];

		if (imageIDs.length === 0) {
			$.Warning('GalleryHandler: No images provided, cannot initialize gallery.');
			return;
		}

		this.panels.top.SetDialogVariable('name', staticData.name);

		const baseUrl = parseMapImageUrl(staticData) ?? '';

		const thumbs = imageIDs.map((id, i) => {
			const thumbnail = $.CreatePanel('Image', this.panels.thumbnails, '', {
				src: `file://{images}/gallery/${id}.jpg`,
				class: 'gallery__thumbnail'
			});

			if (i === 0) {
				thumbnail.AddClass('gallery__thumbnail--first');
			}

			mapSelector.applyMapImageToImagePanel(thumbnail, id, true, baseUrl);

			thumbnail.SetPanelEvent('onactivate', () =>
				mapSelector.applyMapImageToImagePanel(this.panels.mainImage, id, false, baseUrl)
			);

			return thumbnail;
		});

		this.updateCredits(staticData);
		this.updateDescription(staticData);
		this.updateDates(staticData);

		// TODO: Waiting for panorama layouting, figure out if onlayout event for panels is possible
		waitForLayoutHack(this.panels.bottom, () => this.scaleImageContainer());

		$.DispatchEvent('Activated', thumbs[0], PanelEventSource.MOUSE);
	}

	scaleImageContainer() {
		const parent = this.panels.bottom;
		const container = this.panels.imageContainer;

		// Layout size - padding ( currently 8px everywhere )
		const availableWidth = parent.actuallayoutwidth - 16;
		const availableHeight = parent.actuallayoutheight - 16;

		const targetRatio = 16 / 9;

		const finalWidth = availableWidth;
		const finalHeight = availableWidth / targetRatio;

		// If the calculated height overflows, clamp it by height instead
		if (finalHeight > availableHeight) {
			container.style.height = '100%';
			container.style.width = `${availableHeight * targetRatio}px`;
			return;
		}

		container.style.width = `${finalWidth}px`;
		container.style.height = `${finalHeight}px`;
	}

	updateCredits(staticData: MapCacheAPI.StaticData) {
		this.panels.credits.RemoveAndDeleteChildren();

		this.strings.credits
			.entries()
			// Map to collections of both regular and placeholder suggestions, filter out empty credit types
			.map(([type, heading]) => [heading, Maps.getAllCredits(staticData, type)] as const)
			.filter(([_heading, credits]) => credits.length > 0)
			.forEach(([heading, credits]) => {
				// One row container per credit type
				const typeRow = $.CreatePanel('Panel', this.panels.credits, '', {
					class: 'gallery__credits-type-row'
				});

				$.CreatePanel('Label', typeRow, '', {
					text: $.Localize(heading),
					class: 'gallery__h2'
				});

				// Grid container for this type's entries, 2 per row
				const grid = $.CreatePanel('Panel', typeRow, '', {
					class: 'gallery__credits-grid'
				});

				credits.forEach(({ alias, steamID }, i) => {
					const entryRow =
						i % 2 === 0
							? $.CreatePanel('Panel', grid, '', { class: 'gallery__credits-row' })
							: grid.Children().at(-1);

					const panel = $.CreatePanel('Panel', entryRow, '', { class: 'gallery__credits-credit' });

					if (steamID) {
						$.CreatePanel('AvatarImage', panel, '', {
							class: 'gallery__credits-avatar',
							steamid: steamID
						});
					} else {
						const placeholder = $.CreatePanel('Image', panel, `Placeholder${i}`, {
							class: 'gallery__credits-placeholder',
							src: 'file://{images}/help.svg',
							textureheight: '32px'
						});
						placeholder.SetPanelEvent('onmouseover', () =>
							UiToolkitAPI.ShowTextTooltipOnPanel(placeholder, this.strings.placeholder)
						);
						placeholder.SetPanelEvent('onmouseout', () => UiToolkitAPI.HideTextTooltip());
					}

					const namePanel = $.CreatePanel('Label', panel, '', {
						text: alias,
						class: 'gallery__credits-text gallery__credits-name'
					});

					if (steamID) {
						namePanel.AddClass('gallery__credits-name--steam');
						// This will become a player profile panel in the future
						panel.SetPanelEvent('onactivate', () => {
							UiToolkitAPI.ShowSimpleContextMenu(namePanel.id, '', [
								{
									label: $.Localize('#Action_ShowSteamProfile'),
									jsCallback: () => SteamOverlayAPI.OpenToProfileID(steamID)
								}
							]);
						});
					}
				});
			});

		// Wait for panorama layouting
		waitForLayoutHack(this.panels.credits, () => {
			const maxHeight = this.panels.credits.GetParent()!.actuallayoutheight * 0.43;
			if (this.panels.credits.actuallayoutheight > maxHeight) {
				this.panels.credits.style.height = `${maxHeight}px`;
				this.panels.credits.style.overflow = 'scroll';
			} else {
				this.panels.credits.style.overflow = 'clip';
			}
		});
	}

	updateDescription(staticData: MapCacheAPI.StaticData) {
		const description = staticData.info?.description;
		this.panels.descLabel.text = description;
	}

	updateDates(staticData: MapCacheAPI.StaticData) {
		const { approvedDate, creationDate } = staticData.info;
		const format = (date: string | number | undefined) => (date ? formatDate(date) : '-');

		this.panels.dates.creationDateLabel.text = `${$.Localize('#MapSelector_Info_DateCreated')}:`;
		this.panels.dates.approvalDateLabel.text = `${$.Localize('#MapSelector_Info_DateApproved')}:`;
		this.panels.dates.creationDate.text = format(creationDate);
		this.panels.dates.approvalDate.text = format(approvedDate);
	}
}
