import { PanelHandler } from 'util/module-helpers';
import type { ReportPlayerData } from 'modals/popups/report-player';

@PanelHandler()
class PlayerListPlayerHandler {
	showContextMenu() {
		const player = $.GetContextPanel<PlayerListPlayer>();

		const items = [];

		if (player.connected && !player.isSelf) {
			if (player.spectating) {
				// 0 means they are spectating something we can't spectate ourselves
				if (player.spectateWithTarget !== '0') {
					items.push({
						label: $.Localize('#Lobby_SpectateWithPlayer'),
						icon: 'file://{images}/eye-arrow-right.svg',
						style: 'icon-color-white',
						jsCallback: () => GameInterfaceAPI.ConsoleCommand('mom_spectate ' + player.spectateWithTarget)
					});
				}
			} else {
				items.push(
					{
						label: $.Localize('#Lobby_Spectate'),
						icon: 'file://{images}/eye.svg',
						style: 'icon-color-white',
						jsCallback: () => GameInterfaceAPI.ConsoleCommand('mom_spectate ' + player.steamId)
					},
					{
						label: $.Localize('#Lobby_TeleportTo'),
						icon: 'file://{images}/goto.svg',
						style: 'icon-color-white',
						jsCallback: () => GameInterfaceAPI.ConsoleCommand('mom_goto ' + player.steamId)
					}
				);
			}
		}

		items.push({
			label: $.Localize('#Action_ShowSteamProfile'),
			icon: 'file://{images}/social/steam.svg',
			style: 'icon-color-steam-online',
			jsCallback: () => SteamOverlayAPI.OpenToProfileID(player.steamId.toString())
		});

		if (!player.isSelf) {
			const muted = ChatAPI.BIsUserMuted(player.steamId);
			items.push(
				{
					label: $.Localize(muted ? '#Lobby_UnmutePlayer' : '#Lobby_MutePlayer'),
					icon: 'file://{images}/volume-' + (muted ? 'high' : 'mute') + '.svg',
					style: 'icon-color-' + (muted ? 'green' : 'red'),
					jsCallback: () => ChatAPI.ChangeMuteState(player.steamId, !muted)
				},
				{
					label: $.Localize('#Report_Player'),
					icon: 'file://{images}/alert-octagon.svg',
					style: 'icon-color-red',
					jsCallback: () =>
						UiToolkitAPI.ShowPopup<ReportPlayerData>(
							'file://{resources}/layout/modals/popups/report-player.xml',
							{ steamID: player.steamId.toString() }
						)
				}
			);
		}

		UiToolkitAPI.ShowSimpleContextMenu('', 'ControlsLibSimpleContextMenu', items);
	}
}
