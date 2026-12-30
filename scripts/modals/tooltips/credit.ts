import { PanelHandler } from 'util/module-helpers';

const SECTIONS = ['project-lead', 'dept-head', 'team', 'emeritus'] as const;

/** All required: the tooltip panel gets reused, so omitting a key would leave the last credit's value on it. */
export interface CreditData {
	username: string;
	name: string;
	section: string;
	roles: string;
	pronouns: string;
	discord: string;
	email: string;
	github: string;
	bio: string;
}

@PanelHandler()
class CreditHandler {
	readonly panels = {
		pronouns: $('#Pronouns'),
		roles: $('#Roles'),
		bio: $<Label>('#Bio'),
		email: $('#Email'),
		discord: $('#Discord'),
		github: $('#Github')
	};

	constructor() {
		$.RegisterEventHandler('TooltipVisible', $.GetContextPanel(), () => this.onShow());
	}

	onShow() {
		const cp = $.GetContextPanel<Panel & CreditData>();
		const { username, name, section, roles, pronouns, discord, email, github, bio } = cp;

		// If the name contains a comma, split around it, so "Blah,von Blah" becomes firstname "Blah",  lastname "von Blah"
		cp.SetDialogVariable(
			'first_names',
			name.includes(',') ? name.split(',')[0] : name.split(' ').slice(0, -1).join(' ')
		);
		cp.SetDialogVariable(
			'last_name',
			name.includes(',') ? name.split(',').slice(1).join(' ') : name.split(' ').at(-1)
		);
		cp.SetDialogVariable('username', username);
		cp.SetDialogVariable('roles', roles);
		cp.SetDialogVariable('pronouns', pronouns);

		this.panels.bio.RemoveAndDeleteChildren();
		bio.split('#newline#').forEach((text) =>
			$.CreatePanel('Label', this.panels.bio, '', { text, class: 'credit__bio__line' })
		);

		cp.SetDialogVariable('email', email.replace('EMMMAAAIIIILLLL', '@'));
		cp.SetDialogVariable('discord', discord);
		cp.SetDialogVariable('github', github);

		SECTIONS.forEach((s) => cp.SetHasClass(`credit--${s.toLowerCase()}`, s === section));

		cp.SetHasClass('credit--no-name', name === '');
		this.panels.pronouns.SetHasClass('hide', pronouns === '');
		this.panels.roles.SetHasClass('hide', roles === '');
		this.panels.bio.SetHasClass('hide', bio === '');
		this.panels.email.SetHasClass('hide', email === '');
		this.panels.discord.SetHasClass('hide', discord === '');
		this.panels.github.SetHasClass('hide', github === '');
	}
}
