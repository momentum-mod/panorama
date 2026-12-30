import { OnPanelLoad, PanelHandler } from 'util/module-helpers';
import { handleDosaCheckbox } from 'util/dont-show-again';
import type { DosaData } from 'util/dont-show-again';
import { SteamGame } from 'common/web/enums/steam-game.enum';
import { SteamGamesNames } from 'common/web/maps/steam-games.map';

export interface RequiredGamesData extends DosaData {
	mapID: number;
	games: SteamGame[];
	gamemodeOverride: Gamemode | null;
}

@PanelHandler()
class RequiredGamesPopupHandler implements OnPanelLoad {
	readonly cp = $.GetContextPanel<Panel & RequiredGamesData>();

	icons = {
		[SteamGame.CSS]: 'file://{images}/game-logos/css.png',
		[SteamGame.CSGO]: 'file://{images}/game-logos/csgo.png',
		[SteamGame.TF2]: 'file://{images}/game-logos/tf2.png',
		[SteamGame.PORTAL2]: 'file://{images}/game-logos/portal2.png'
	};

	onPanelLoad() {
		const gameList = $('#Games');
		const mounted = GameInterfaceAPI.GetMountedSteamApps();

		this.cp.games.forEach((game) => {
			const gamePanel = $.CreatePanel('Panel', gameList, '');
			gamePanel.LoadLayoutSnippet('game');
			gamePanel.SetDialogVariable('game', SteamGamesNames.get(game));
			gamePanel.FindChildTraverse<Image>('Icon').SetImage(this.icons[game]);

			const isMounted = mounted.includes(game);
			const mountedIcon = gamePanel.FindChildTraverse<Image>('MountedIcon');
			mountedIcon.SetImage(`file://{images}/${isMounted ? 'checkmark' : 'close'}.svg`);
			mountedIcon.SetHasClass('wash-color-green', isMounted);
			mountedIcon.SetHasClass('wash-color-red', !isMounted);
			const mountedStatus = gamePanel.FindChildTraverse<Label>('MountedStatus');
			mountedStatus.text = $.Localize(isMounted ? '#Common_OK' : '#MapSelector_RequiredGames_Missing');
			mountedStatus.SetHasClass('wash-color-green', isMounted);
			mountedStatus.SetHasClass('wash-color-red', !isMounted);
			const storePageButton = gamePanel.FindChildTraverse<Button>('RequiredGameStorePageButton');
			storePageButton.SetPanelEvent('onactivate', () => {
				SteamOverlayAPI.OpenGameOverlayStore(game, 0);
			});
		});
	}

	submit() {
		handleDosaCheckbox();

		const { mapID, gamemodeOverride } = this.cp;
		if (gamemodeOverride !== null) {
			$.DispatchEvent('MapSelector_TryPlayMap_GameModeOverride', mapID, gamemodeOverride);
		} else {
			$.DispatchEvent('MapSelector_TryPlayMap', mapID);
		}
	}

	cancel() {
		UiToolkitAPI.CloseAllVisiblePopups();
	}
}
