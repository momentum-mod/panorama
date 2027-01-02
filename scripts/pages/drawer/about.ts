import { OnPanelLoad, PanelHandler } from 'util/module-helpers';
import type { CreditData } from 'modals/tooltips/credit';

@PanelHandler()
class AboutHandler implements OnPanelLoad {
	credits = $('#Credits');

	onPanelLoad() {
		this.initCreditEvents();

		$.GetContextPanel().SetDialogVariable('version', MomentumAPI.GetVersionInfo());
	}

	initCreditEvents() {
		for (const panel of this.credits.FindChildrenWithClassTraverse('about-credits__name')) {
			const name = panel.GetAttributeString('name', '');
			const roles = panel.GetAttributeString('roles', '');
			const bio = panel.GetAttributeString('bio', '');
			const section = panel.GetAttributeString('section', '');

			// Don't bother with tooltips for contributors that don't have any extra stuff set
			if (!name && !roles && !bio && section === 'contributor') continue;

			panel.SetPanelEvent('onmouseover', () =>
				UiToolkitAPI.ShowTooltip<CreditData>(
					'file://{resources}/layout/modals/tooltips/credit.xml',
					panel,
					'CreditsTooltip',
					{
						username: panel.GetAttributeString('username', ''),
						name,
						section,
						roles,
						pronouns: panel.GetAttributeString('pronouns', ''),
						discord: panel.GetAttributeString('discord', ''),
						email: panel.GetAttributeString('email', ''),
						github: panel.GetAttributeString('github', ''),
						bio
					}
				)
			);
			panel.SetPanelEvent('onmouseout', () => UiToolkitAPI.HideTooltip('CreditsTooltip'));
		}
	}
}
