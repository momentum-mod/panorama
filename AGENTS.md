# Agent Guide

Momentum Mod's UI, built on Panorama: XML layouts, SCSS and TypeScript, run by the game itself. This is **not a web
page**: there is no `document`, `window` or HTML, and Panorama's CSS differs from the standard (`flow-children`,
`fill-parent-flow()`, `wash-color`, `align`...). Look up similar code in this repo rather than relying on web knowledge.

`README.md` covers setup. This file covers conventions.

## Layout

| Path                             | Contents                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------- |
| `layout/`, `scripts/`, `styles/` | XML, TS and SCSS. Mirror each other: `hud/`, `pages/`, `components/`, `modals/`    |
| `scripts/common/`                | Shared domain code and enums                                                       |
| `scripts/common/web/`            | **Generated** from the website repo. Never edit by hand, CI rejects it             |
| `scripts/util/`                  | Generic helpers. `util/enum.ts` is also copied from the website repo               |
| `scripts/types-mom/`             | Types for Momentum's C++ APIs, events and panels                                   |
| `scripts/types/`                 | Submodule ([pano-typed](https://github.com/StrataSource/pano-typed)), engine types |

This repo is a submodule of the closed-source game repo, so `../` paths below (`../tools`, `../cfg`, `../resource`) are
**not part of this repo**. Changes there need a separate commit and PR; say so when a task needs one. C++ also refers to
some layout paths, panel IDs and classes by name, so ask or check before renaming or moving those.

## Checks

```bash
npm run ts:check
npm run lint:check
npm run format:check
```

The game transpiles TypeScript natively **without type checking**, so code with type errors still loads. Always run
`ts:check`. There are no automated UI tests: say plainly if you haven't seen a change working in-game. `panorama_reload`
(F7 by default) reloads the UI.

## XML

- **Only give a panel an `id` if code uses it**: a lookup in TS such as `$('#Title')`, a lookup in C++, or a HUD
  customizer key. Don't add IDs to label or document panels, and don't style by ID; use a class. The same goes for
  `$.CreatePanel`: pass `''` as the ID unless something looks it up.
- An ID that looks unused in this repo may still be used by C++, so check before removing an existing one.

## TypeScript

- Scripts are ES modules, loaded with `<include type="module" src="file://{scripts}/hud/foo.ts" />`. Import from the
  `scripts/` root (`'util/math'`, `'common/timer'`). Dynamic imports and top-level await are unsupported.
- `strictNullChecks` is off, so the compiler won't warn about nulls. `$('#Foo')` returns null if nothing matches.
- `*.d.ts`, `util/event-definition.ts` and `util/panel-registration.ts` are ambient: a top-level import breaks types
  globally. Use `import('common/foo').Bar` inline.
- Never work around a missing event, panel or API type with `any`. Add the type.

### Panel handlers

Each layout's logic lives in a class decorated with `@PanelHandler()` (`scripts/util/module-helpers.ts`, which has full
docs). It instantiates the class once per panel context and exposes it to the XML under its class name.

```ts
import { OnPanelLoad, PanelHandler } from 'util/module-helpers';

@PanelHandler()
class ExampleHandler implements OnPanelLoad {
	readonly panels = {
		cp: $.GetContextPanel<Example>(),
		title: $<Label>('#Title')
	};

	constructor() {
		$.RegisterForUnhandledEvent('MapCache_MapLoad', (mapName) => this.setMap(mapName));
	}

	onPanelLoad() {
		// Child panels are fully initialized here
	}

	setMap(mapName: string) {
		this.panels.cp.SetDialogVariable('map', mapName);
	}
}
```

```xml
<Button onactivate="ExampleHandler.onPressed()" />
```

- Don't call `new` on a handler. In the same panel context, use `getHandlerInstance(ExampleHandler)`.
- Keep panel lookups in a typed `readonly panels` object rather than repeating `$('#Foo')`.
- The constructor runs early in panel init. Register events there, and put work that depends on initialized child panels
  in `onPanelLoad`. Implementing `OnPanelLoad` registers it for you.
- XML can only see the handler. Expose anything else it needs, such as enums, with `exposeToPanelContext({ MyEnum })`.
- `{ static: true }` is the older style. Don't use it for new code.

**Reusable components** use `@PanelHandler({ exposeToPanel: true })`, which puts the instance on the panel as `handler`:

```ts
this.panels.levelIndicator.handler.setLevel(level);
```

Export the class, then in `scripts/util/panel-registration.ts` add the panel to `PanelTagNameMap`, declare its interface
with a `handler` property, and call `UiToolkitAPI.RegisterPanel2d` (`RegisterHUDPanel2d` for HUD panels). **Don't
register panels that C++ already declares**; those are typed in `scripts/types-mom/panels.d.ts`. See `player-card.ts`
and `level-indicator.ts`.

### Events

Prefer the most direct option that works:

1. A method call, through `handler` if it's on another component's panel.
2. `$.RegisterEventHandler(event, panel, callback)` for events on a specific panel.
3. `$.RegisterForUnhandledEvent(event, callback)` for global events, usually from C++ or a distant part of the UI.

For simple panel events use `panel.SetPanelEvent('onactivate', () => ...)`, or the attribute in XML.

- Pass arrow functions. A bare `this.method` loses `this`.
- Event names and arguments are typed, so let callback parameters be inferred. If a name doesn't type check, it's
  misspelled or undeclared: don't cast it away.
- Declare events where they're defined:
    - **In TS:** `scripts/util/event-definition.ts`. Add it to `GlobalEventNameMap` _and_ call `$.DefineEvent` with the
      matching argument count.
    - **In Momentum C++:** `scripts/types-mom/events.d.ts`, types only. Don't call `$.DefineEvent`.
    - **In the engine:** the `scripts/types` submodule, which needs a pano-typed PR.
- Don't invent C++ events or APIs. If it isn't in the types, it may need C++ work: tell the user.
- To stop listening, keep the returned handle and pass it to `$.UnregisterEventHandler` or
  `$.UnregisterForUnhandledEvent`. For `$.Schedule`, use `$.CancelScheduled`.

### Performance

The most expensive thing TypeScript usually does is allocate, and **creating panels is the worst case**. Reuse panels
instead of destroying and recreating them.

`scripts/hud/comparisons.ts` is the model to follow. It creates a fixed set of `MAX_SPLITS` rows once. From then on it
only changes their dialog variables, classes and styles, and hides unused rows with a `--hidden` class. That makes a
full refresh cheap enough to run constantly while seeking through a replay.

- **Known maximum size:** create every panel up front, then update and hide. `leaderboards.ts` does this for its
  entries.
- **Unknown size:** keep a pool, create panels only when it runs out, and hide the extras.
- `RemoveAndDeleteChildren()` followed by a `$.CreatePanel` loop is only OK for things that rarely change. Avoid it in
  anything driven by gameplay, scrolling or repeated updates.
- Reused panels keep their old state. Reset every class, style, dialog variable and panel event you set conditionally.
- `HudThink` and `HudProcessInput` fire constantly. In their handlers don't create panels, avoid building temporary
  arrays, objects and closures, and return early when nothing changed.

### HUD customizer

Players can move, resize and restyle HUD components registered with `registerHUDCustomizerComponent`
(`scripts/common/hud-customizer.ts`). **Read the doc comments on `CustomizerComponentProperties` and
`DynamicStyleProperties` before using it.** Call it from the handler's constructor; it waits for the customizer to be
ready.

```ts
registerHUDCustomizerComponent($.GetContextPanel(), {
	name: $.Localize('#Customizer_Example_Name'),
	resizeX: true,
	resizeY: false,
	gamemode: GamemodeCategoryToGamemode.get(GamemodeCategory.DEFRAG), // Omit for all gamemodes
	events: { event: 'HudProcessInput', panel: $.GetContextPanel(), callbackFn: () => this.update() },
	unhandledEvents: [{ event: 'HudCustomizer_Opened', callbackFn: () => this.showDummyData() }],
	dynamicStyles: {
		// A group: has no value, just holds other settings
		fontStyling: {
			name: $.Localize('#Customizer_FontStyling'),
			type: CustomizerPropertyType.NONE,
			expandable: true,
			children: [{ styleID: 'fontSize' }]
		},
		// Sets a CSS property on every matching panel
		fontSize: {
			name: $.Localize('#Customizer_FontSize'),
			type: CustomizerPropertyType.NUMBER_ENTRY,
			targetPanel: '.example__label',
			styleProperty: 'fontSize',
			valueFn: (value) => `${value}px`,
			settingProps: { min: 8, max: 64 }
		},
		// Runs code instead
		showUnits: {
			name: $.Localize('#Customizer_Example_ShowUnits'),
			type: CustomizerPropertyType.CHECKBOX,
			callbackFunc: (_, value) => (this.showUnits = value),
			onChanged: () => this.update()
		}
	}
});
```

`type` determines everything else: the type of `value`, and which `settingProps`, `options` and `listFields` are
allowed. Write the object inline so that inference works, and don't annotate `value` or cast the object. An error
listing a huge union usually means one property doesn't fit the `type`.

- **`styleProperty` + `valueFn`** suits anything that maps straight to CSS. **`callbackFunc`** is for the rest; it runs
  once per matching panel, on init and on every change.
- **`onChanged`** runs once per change, after `callbackFunc`, and not on init. It requires a `callbackFunc`.
- `children` with `showWhen` shows a setting only for certain values of its parent.
- `targetPanel` defaults to the component's root. If nothing matches, nothing runs, including `callbackFunc`. For panels
  created later, use the style's `events`/`unhandledEvents`.
- Put events a component only needs while active in the component's `events`/`unhandledEvents`, as they're skipped in
  gamemodes it doesn't support. Switching preset registers them again, so callbacks must be safe to run more than once.
- Show dummy data on `HudCustomizer_Opened` and restore the real state on `HudCustomizer_Closed`, so there's something
  to edit outside a run.

**The compiler won't catch these:**

- **Missing defaults.** Every component needs an entry in `../cfg/hud/hud_default.kv3`, keyed by its panel `id` in
  `layout/hud/hud.xml`. Without one it isn't registered. Every dynamic style except `NONE` needs a value there too, or
  loading **throws**. `<gamemode>_default.kv3` files hold only per-gamemode overrides. These files are in the game repo,
  so give the user the KV3 to add.
- **Missing units.** `valueFn` defaults to passing the value through, so numbers need one, e.g. `${value}px`.
- **Wrong `styleID` in `children`.** It's just a string.

Style IDs are saved in players' layouts, so renaming one loses their setting. In the KV3, prefer references to shared
values such as `"$fontPrimary"`, `"$fontColor"`, `"$gainColor"` and `"$lossColor"` over repeating them.

Good examples: `ammo.ts` (simple), `ground-boost.ts` (callbacks, nested groups, dummy data), `comparisons.ts`.

## SCSS

### Only ever include `main.scss`

`styles/main.scss` is the **only** stylesheet a layout may include:

```xml
<styles>
	<include src="file://{resources}/styles/main.scss" />
</styles>
```

To add a stylesheet, `@use` it in its directory's `_index.scss`. For a new directory, add an `_index.scss` and `@use`
the directory from its parent index or `main.scss`.

**Always point it out if you see a layout including any other stylesheet**, whether in existing code, a diff you're
reviewing or something you've been asked to write. To fix one, add the sheet to its index _before_ removing the include:
often it was never in the index, and removing the include alone leaves the panel unstyled. To find offenders:

```bash
grep -rnE "<include[^>]*\.s?css" layout | grep -v "styles/main.scss"
```

Within SCSS, `@use` the shared modules a sheet needs: `config` for variables, `abstract/mixin` and `abstract/function`
for helpers. These must not output any CSS themselves. Never use `@import`.

### BEM

Classes are `block__element--modifier` in kebab-case. Use one block per component, normally one per file, nested with
`&`:

```scss
@use '../config' as *;

.map-entry {
	$root: &;

	&__name {
		color: $mid-blue;

		// Element styling that depends on the block's state
		#{$root}--selected & {
			color: $light-blue;
		}
	}

	&--selected {
		background-color: rgba(0, 0, 0, 0.5);
	}
}
```

- Don't chain elements: `map-entry__name`, not `map-entry__header__name`.
- A modifier goes alongside its base class, never on its own: `class="map-entry map-entry--selected"`.
- All styles share one global stylesheet, so block names must be unique. Don't style bare panel types or IDs from a
  component's sheet.
- Toggle state from TS with modifiers, `panel.SetHasClass('map-entry--selected', isSelected)`. Set `panel.style` only
  for values that are truly dynamic.
- UpperCamelCase classes are referenced from C++. Don't rename them to BEM.
- Use existing variables from `styles/config.scss` before adding colors or sizes. For simple one-off spacing and
  alignment, use the utility classes in `styles/core/` (`mr-1`, `w-full`, `h-align-center`).

## Localization

**Never hardcode user-facing English**, in XML or TS. That includes tooltips, popups, toasts and dropdown options. Some
existing code does; don't copy it.

- XML: `text="#Leaderboards_NoRunsFound"`. TS: `$.Localize('#Leaderboards_NoRunsFound')`. An unknown token displays as
  its own name.
- Name tokens `Area_Description`, following the feature's existing ones (`Settings_`, `Customizer_`, `MapSelector_`...).
- **Search `../resource/momentum_english.txt` for an existing token first**, especially `Common_`, `Action_` and generic
  `Customizer_` ones. If that file doesn't exist, say you couldn't check.
- Don't build sentences by joining strings, as word order varies by language. Use one token with dialog variables,
  `"Tier {d:tier}"`: set them with `SetDialogVariable`/`SetDialogVariableInt`, and pass the panel as
  `$.Localize(token, panel)` if localizing in TS. Some tokens use `%name%` with `.replace()` instead.

### POEditor

Strings live in [POEditor](https://docs.momentum-mod.org/guide/localization/), **not in git**.
`../resource/momentum_<language>.txt` files are generated and gitignored. Editing one is fine for a quick local test,
but it's never the deliverable and the next export overwrites it.

When you add tokens, **give the user the JSON to import**, ready for the "POEditor JSON Strings" section of
`.github/pull_request_template.md`:

```json
[
	{
		"term": "Leaderboards_NoRunsFound",
		"definition": "No runs found",
		"context": "Heading shown in place of the leaderboard when it has no runs"
	}
]
```

- `term` has **no `#`**, though layouts and scripts use one.
- Write a useful `context`: translators don't see the UI. Say where it appears, and explain variables and length limits.
- List changes to existing English text separately. They're edited in POEditor, with translations marked as fuzzy,
  rather than imported as new terms.
- Check that every new `#Token` in your diff has an entry, and mention tokens that are no longer used.

`../tools/get_poeditor_strings.py [language code]` downloads the latest strings (`en` for English, all if omitted). Run
it from `../tools`. It needs Python with `requests` and `vdf`, plus `POEDITOR_PROJECT_ID` and `POEDITOR_API_KEY`. It
overwrites local files, so don't run it unless asked, and never print or commit the key.
`../tools/convert_poeditor_strings.py` is for converting manually exported files; you shouldn't normally need it.

## Other tooling

- `npm run get-mdi -- <icon name or URL>` adds a [Material Design icon](https://pictogrammers.com/library/mdi/) to
  `images/`. Use it instead of writing SVGs by hand.
- `tools/fetch-web.sh` updates `scripts/common/web/` and `util/enum.ts` from the website repo. Commit the result alone,
  with a message starting `chore: update website dependencies`, which CI checks for.
- `npm run get-learn` and `npm run get-credits` regenerate data from external sources. Run only when asked.

## Commits and pull requests

- Use [semantic commit messages](https://gist.github.com/joshbuchea/6f47e86d2510bce28f8e7f42ae84c716), with an optional
  scope: `fix(leaderboards): Clear rows when changing track`.
- **Make review easy.** Reviewers read one commit at a time, and each should give them a clear picture of exactly what
  it changes, in its final form.
- **Never add a commit that changes work from an earlier commit on the same branch.** Reviewers would read code that's
  about to be replaced, then work out what replaced it. Fix the change up into the original commit, and update its
  message to match. The same goes for changes made during review.
- Separate changes to existing code from entirely new code, usually with the changes first. Related changes to the same
  existing thing can share a commit: reworking a page's layout and fixing the styles of a slider in it, for example.
- Fill in `.github/pull_request_template.md`. Don't tick "thoroughly tested" on the user's behalf.
