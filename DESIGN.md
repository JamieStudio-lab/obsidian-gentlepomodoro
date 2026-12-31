# DESIGN.md

How the plugin's UI is put together, and the rules a change to [styles.css](styles.css) has to obey.
Contributor-facing theme documentation lives in [THEMES.md](THEMES.md); this file is for anyone
editing the stylesheet itself.

Read [Do not break](#do-not-break) before touching styles.css. Every entry there is something a
reasonable tidy-up would do, and each one breaks something quietly.

## The one rule: artwork vs chrome

The plugin draws two kinds of thing, and they get opposite treatment.

|                     | Chrome                                                         | Artwork                                     |
| ------------------- | -------------------------------------------------------------- | ------------------------------------------- |
| What                | Task list, in-view settings panel, buttons, status bar, modals | `.gp-timer-visual` and everything inside it |
| Sits on             | The user's own theme background                                | A live gradient the timer drives            |
| Colour from         | Obsidian's variables (`--text-normal`, `--interactive-accent`) | Our own tokens                              |
| Follows user theme? | Always                                                         | No — that is what the theme picker is for   |

**Chrome inherits, artwork declares.** There are 67 `var()` references to 20 Obsidian variables in
the file today; do not re-mint them as `--gp-*`. The ground the timer square stands on goes one step
further: outside a mobile drawer it names no variable at all and inherits the leaf's own colour
(entry 13). Read Obsidian's variables where Obsidian declares them, though:
see the next section, and the body block that closed a hole the focus ring had from 0.6.1 to 0.6.8. Conversely, nothing inside
`.gp-timer-visual` may read `--text-*` or `--background-*` — with one scoped exception, made in
0.6.5 and pinned by a test: the **Frosted Glass 2** rim's **shade** reads `--background-primary`,
once per mode, into `--gp-lg-env`. A glass edge reflects the room it sits in, so its dark side is
the ground darkened, not a fixed near-black — which read as ink on every pale user theme and fought
every coloured one. The palette, the face, the pools' hues and the text still declare their own
colours; `tests/designTokens.test.ts` asserts exactly two reads, both in that theme's rim token
blocks, and that the read is registered as a `<color>` so a non-colour ground falls back instead of
deleting the rim. The original Frosted Glass block makes no such read.

The proof that the boundary is real: `.gp-total-time` is the one
on-artwork element coloured with a chrome token, and it pays for it with five colour overrides
(`.gp-theme-classic .gp-state-overtime.gp-mode-break .gp-total-time`, plus a `.theme-dark` and a
`.theme-light` rule on `.gp-total-time` for each of the two frosted themes) plus six orb and lobe
desaturations (`.gp-state-overtime.gp-mode-break .gp-orb` per frosted theme per Obsidian theme, and
the fourth lobe's `.gp-glass-orbs::before` for Frosted Glass 2) — and still leaves
classic + light Obsidian + focus overtime uncovered, where the grey lands on the night gradient at
about 2.34:1. Every one of those rules exists once per theme id: that is what one chrome token on
the artwork costs, multiplied by the number of themes.

Also delete rules that merely restate an Obsidian default rather than adding one: two
`line-height: 1.3` declarations re-state the inherited `--line-height-tight`. The status bar item
(0.6.8) sets no `display`, `cursor` or font size of its own for the same reason — Obsidian's
`.status-bar-item.mod-clickable` already gives it all three, plus the hover background.

## Token layers

Declared on `:root`, **never on `.gp-root`** — except a token that READS something declared lower
down, which goes where that thing resolves. A custom property resolves its `var()`s where it is
DECLARED, so a `:root` token that reads Obsidian's palette (declared on `<body>`), a theme's slot
(declared on `.gp-theme-<id>`) or the status bar's accents (declared on `.gp-status`) resolves to
nothing, or to its fallback, and every rule using it is silently dropped. Three holes of exactly this
shape were found in 0.6.8: `--gp-rule` (0.6.0) dropped the borders of the task button, the Reset
button and the task-group headers; `--gp-focus-ring-color` (0.6.1) dropped every focus ring the panel
draws — the shared ring and the dropdown's never rendered once, and buttons showed Obsidian's grey
halo instead; and `--gp-elev-rest` / `--gp-elev-lift` froze a theme's `--gp-shadow-rgb` to black.
All invisible, because nothing errors and every tidy-up that "verified" the tokens resolved them as
text. The ring colour now sits in a `body` block and the elevations on `.gp-timer-shape`.
**The borders were deliberately NOT brought back:** every look since 0.6.0 — 0.6.6's task-button
padding included — was tuned and approved without them, and a border adds 2px to each button, so
`.gp-btn` and `.gp-reset-button` say `border: none` and `--gp-rule` is gone. Bringing them back is a
design decision, not a fix. `tests/designTokens.test.ts` forbids a `:root` token that reads anything
not itself declared on `:root`. Six plugin surfaces render outside the view
container and a `.gp-root`-scoped block misses all six — invisibly, because the timer panel, where
anyone would look to check, is fine:

- `.gp-status*` — built from `addStatusBarItem()` in [main.ts](main.ts)
- `.gp-confirm-modal` — [confirmModal.ts](confirmModal.ts), and `.gp-copy-fallback` —
  [clipboard.ts](clipboard.ts) (0.7.0)
- `.gp-setting-with-error` / `.gp-setting-error`, and since 0.7.0 the Log tables group's
  `.gp-setting-wide`, `.gp-column-*` (the list, its ✕, the "Add a column" buttons and the status
  line), `.gp-setting-code` and `.gp-query-code*` —
  [GentlePomoSettingTab.ts](GentlePomoSettingTab.ts)
- `.workspace-leaf-content[data-type="gentle-pomo-view"]` — the resize-divider floor, the first rule in styles.css
- `.gp-note-modal` and the card in it, `.gp-note.gp-note-in-modal` — the focus note's dialog,
  [focusNoteCard.ts](focusNoteCard.ts) (0.7.1), and `.gp-fix-note`, the same parts in the Fix a
  logged session dialog, [sessionModals.ts](sessionModals.ts) (0.7.2). The card's own rules are scoped `.gp-note`, never
  `.gp-root`, so they reach it; its hidden parts take `.gp-note .gp-hidden`, since the dialog has
  no `.gp-root` for `.gp-root .gp-hidden`
- `.gp-review-modal` and everything under `.gp-review` — the Review sessions dialog,
  [reviewModal.ts](reviewModal.ts) (0.7.3) — and `.gp-session-modal` with its `.gp-session-*` rows,
  [sessionModals.ts](sessionModals.ts). Each hides its own parts (`.gp-review .gp-hidden`,
  `.modal.gp-session-modal .gp-hidden`), for the same reason

**Layer 0 — Obsidian's own variables.** Not ours. Listed above.

**Layer 1 — primitives.** Raw scale values with no meaning attached: `--gp-space-*`, `--gp-text-*`,
`--gp-radius-*`, `--gp-dur-*`, `--gp-ease-*`, `--gp-weight-*`, `--gp-opacity-*`.

**Layer 2 — semantic.** What components consume: the ink set, the focus ring, the elevations, the
mode gradients.

**Layer 3 — component constants.** Values that must **not** be rounded onto a scale, because each
is a solved equation with a failure mode. `--gp-control-column` (260px) is a _budget_: five music
buttons come to 258px, `.gp-controls-row` is `justify-content: center` with non-shrinking children,
so an over-wide row loses content off **both** ends with no way to scroll back. Likewise
`--gp-row-slack`, the segmented-control insets, the clock's four sizes, and the `em`-based reveal
caps.

**Ink is a theme's business.** The four pieces of text on the artwork read `--gp-ink*` slots that each
theme declares for itself. Classic, Frosted Glass and Pixel City declare identical values — they are
not sharing a default, they independently chose the same one, which is what independence costs and
is the point. Frosted Glass 2 is the first theme to use the slots as intended: in LIGHT mode its
label and end time are full white and its two shadows are a tight plum edge plus a soft plum halo,
because white over its pinks and lavenders measured about 2.3:1 at worst while the clock is hidden
and those two lines are the only text on the square. Its dark block restates the shared values.
`--gp-scrim-alpha` drives `.gp-timer-shape::after`, a veil between artwork and text; it is the only
lever that makes an arbitrary supplied picture safe for white text, and it is a pseudo-element so
it needs no DOM node and no place in the artwork switch. Every shipped theme sets it to 0 but
Pixel City, at 0.10: a bitmap cannot be retuned per Obsidian theme the way a gradient can. Pixel
City 2 was drawn so that white text reads at every moment without it (a test measures that). Its
inks are opaque white, and its overtime ink is white after a break, where overtime stands on a pink dawn and red measured too low. Moon
phases (0.7.6) sets every ink to opaque white and both ink shadows to `none`, because its text is
blended with the art.

**The frosted themes are the ones whose legibility is not fully token-driven.** Their
orb-and-lobe-desaturation rules fix a _text_ problem by mutating _artwork_ — dropping `saturate()` on
`.gp-orb` so overtime text stays readable (two rules in Frosted Glass, four in Frosted Glass 2,
which also desaturates its fourth lobe). They were kept deliberately in 0.6.1 rather than retired,
to leave the shipped themes looking exactly as they look. A raster theme cannot copy that trick; it
has the scrim instead.

**Theme-contract tokens are the exception: they live only inside `.gp-theme-<id>` blocks, never on
`:root`.** Putting them on `:root` makes them shared defaults that themes override, which is exactly
the structure that made Classic the implicit default in the first place, moved down one layer.

### Units

- **Spacing is px.** The three interlocking constants — the 260px column, the 42/56px buttons, the
  44/50px tap floors — are all px. In `rem` the gaps grow with Obsidian's UI scale while the column
  does not, and the row-fits-in-260px arithmetic only holds in the axis that stopped scaling.
- **Type is rem**, because type genuinely should scale. Two sizes stay `clamp(… cqi …)`: they
  resolve against the timer square's container, which is 200–220px on desktop, `min(280px, 38vh)` on
  touch, and a hard 150px in compact mode. A fixed size re-breaks the exact layout compact mode
  exists to fix, and there is no media-query substitute — `@media (max-height)` and `(orientation)`
  were both tried and neither engages in Obsidian's mobile webview.
- **Reveal caps stay `em`** (`2.5em` on `.gp-end-time.gp-visible` and `.gp-state-overtime .gp-total-time`,
  `7em` on the two caption words). `var()`
  substitutes token _text_, so an `em` cap still resolves against each element's own font-size —
  which is the point, since a type-scale change then cannot make the cap too small. In px it
  silently could.

## Components

One entry per kind of element: what it looks like, which class to reuse, and its states. Build new
UI from these before writing a new rule. Where the plugin builds the control itself, it follows
this section; **where Obsidian builds it (a `Setting` row, `addButton`, a `Modal`'s own ✕), it is
left as Obsidian draws it** — chrome inherits. The review that wrote this section, with every
measured size, is `.claude/note-review-0.7.3/UI-CONSISTENCY.md`.

Sizes read "desktop / touch". Touch is `body.is-mobile` and `body.is-tablet`.

### Buttons

| Kind                  | Reuse                                                                                                                                                                | Size                                                                                                          | Look                                                                       | States                                                                                                                                                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Panel button**      | `.gp-btn`; `.gp-icon-btn` for one glyph, `.gp-btn-primary` for Start, `.gp-btn-full` for the task button                                                             | 42px / 56px square (`--gp-icon-btn-size`), never under 44px (`--gp-tap-floor`); full: 60px, 12px 16px padding | `--gp-radius-lg`, `--interactive-normal`, no border                        | hover `--interactive-hover`; pressed `scale(0.95)`; primary is the accent                                                                                                                                                   |
| **Card button**       | `.gp-note-btn` with `.gp-note-save` or `.gp-note-clear`                                                                                                              | `--gp-control-h` (32px / 50px; 44px in the Review dialog's editor on touch)                                   | `--gp-radius-md`, `--gp-text-label`, medium                                | Save is plain until there is something to save (`can-save` on the card), then the accent. Clear and Cancel are words only; Clear's hover ink is `--text-error`. Inactive: `aria-disabled="true"`, `--text-faint`, no shadow |
| **Dialog button**     | Obsidian's own: `Setting.addButton`, `setCta()`, `markDestructive()` ([confirmModal.ts](confirmModal.ts)); a plain `<button>` in a dialog's footer ("Add a session") | Obsidian's (`--input-height`)                                                                                 | Obsidian's                                                                 | One call to action a dialog, at the right. A destructive button stands alone at the left (`.gp-session-has-delete`). Two answers of equal weight get no call to action (the long-session and recovery questions)            |
| **Ghost icon button** | `.gp-last-note-btn`, `.gp-note-close`; in the Review dialog Obsidian's `.clickable-icon` (styled by `.gp-review button.clickable-icon`)                              | `--gp-ghost-btn-size`: 28px / 36px, round; a session row's ⋯ and pencil are 44px on touch                     | no fill, `--text-muted`, a 16px glyph with a `min-width` floor (entry 6.1) | hover: `--background-modifier-hover` and `--text-normal`. Inactive (`aria-disabled`): Obsidian's 0.4 opacity. The small ⓘ (`.gp-review-hint-btn`, 14px glyph) is the one smaller size                                       |
| **Text button**       | `.gp-review-latest`, `.gp-review-open-log`                                                                                                                           | `--gp-control-h` high, 8px side padding                                                                       | `--text-accent` words, `--gp-text-label`, `--gp-radius-sm`, no fill        | hover: `--background-modifier-hover`. Muted variant, for a low-key action: `.gp-reset-button` (`--text-muted`, micro)                                                                                                       |
| **Inline link**       | `.gp-review-fix`                                                                                                                                                     | the line's own height                                                                                         | `--text-accent`, medium, inside a sentence                                 | hover: underline. The underline is only for a link inside a sentence                                                                                                                                                        |

Every plugin-built `<button>` is named `ancestor … button.class`, (0,3,1) or more, so it out-ranks
app.css's `button:not(.clickable-icon)` and `.is-tablet button:not(.clickable-icon)` on
specificity (entries 14 and 15). Inactive is always `aria-disabled="true"`, never `disabled`
(entry 15). Hover text on a control that already has a name is `title`, never `setTooltip()`
(entry 9).

### Choices

| Kind                  | Reuse                                                                     | Size                                                           | Look                                                          | States                                                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Toggle**            | `.gp-toggle`                                                              | 44×24px                                                        | pill track, 18px knob                                         | on: the accent                                                                                                                                                                              |
| **Segmented control** | `.gp-segmented` and `.gp-segmented-btn`                                   | `--gp-control-h` track, `--gp-segmented-inset`                 | `--gp-radius-sm` track, `--gp-radius-xs` segments, micro      | chosen: the accent                                                                                                                                                                          |
| **Filter chip**       | `.gp-review-chip`                                                         | pill, 4px 12px padding; 36px high on touch                     | `--gp-text-caption`, `--background-secondary`, 1px inset line | on (`aria-pressed`): accent tint, accent ink, a check                                                                                                                                       |
| **Small pill**        | `.gp-review-cal-today`, `.gp-review-cal-year`                             | pill, micro or caption                                         | 1px inset line, no fill                                       | hover wash; the year shown takes the neutral fill                                                                                                                                           |
| **Add chip**          | `.gp-column-chip` (settings tab)                                          | pill, 26px / 36px                                              | dashed line, `--font-ui-smaller`                              | hover: solid line and wash                                                                                                                                                                  |
| **Face picker**       | `.gp-note-faces` and `.gp-note-face`, inside any `.gp-note`               | 32px / 36px round, 20px glyph                                  | `--background-modifier-hover` fill, `--text-muted`            | chosen (`aria-pressed`): the accent. One picker for the card, the note dialog, the session form's note box and the Review dialog's editor (three wide slabs in the first three until 0.7.3) |
| **Face shown**        | `.gp-last-note-face` (the panel); `.gp-review-face` (a row of the dialog) | 32px / 36px with a 20px glyph; 28px with a 16px glyph in a row | round, `--background-modifier-hover`, `--text-muted`          | never a colour for a mood                                                                                                                                                                   |
| **Tag**               | `.gp-review-tag`                                                          | micro, 0 4px padding                                           | `--gp-radius-xs`, `--background-modifier-hover`               | none                                                                                                                                                                                        |

What "chosen" looks like says what kind of choice it is. **The accent, solid:** the one option
picked from a set (task, station, face, segment, toggle). **The accent, tinted:** a filter that is
on. **A neutral fill** (`--background-modifier-border`): where you are (the day shown, the month
shown, the year shown).

### Text boxes and pickers

| Kind                 | Reuse                                                                                    | Look                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **Note box**         | `textarea.gp-note-text`                                                                  | `--gp-radius-md`, `--gp-text-body`, two lines growing to five, no grip; focus is the plugin's ring, inset 1px  |
| **Panel number box** | `.gp-settings-row input[type="number"]`                                                  | 80px wide, `--gp-control-h`, `--gp-radius-sm`, tabular digits                                                  |
| **Panel dropdown**   | `.gp-settings-select.dropdown` (both classes, entry "the panel's dropdown" in the tests) | `--gp-control-h`, `--gp-radius-sm`, Obsidian's chevron, the plugin's ring                                      |
| **Date button**      | `.gp-review-date`; the calendar's month button `.gp-review-cal-month`                    | `--gp-control-h`, `--gp-radius-sm`, `--gp-text-body`, strong, tabular digits                                   |
| **Dialog field**     | `.gp-session-field` with `.gp-session-input`                                             | Obsidian's input: `--input-height`, `--input-radius`, `--font-ui-small`; the label above it, `--font-ui-small` |

### Lists and rows

| Kind              | Reuse                                                                  | Look                                                          | States                                                                                                                                   |
| ----------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Picker row**    | `.gp-task-item` (a `div` with `tabindex`, entry 9); `.gp-station-item` | `--gp-radius-md`, `--gp-text-label`, 6px 12px / 14px padding  | hover `--background-modifier-hover`; chosen: the accent, with a tick                                                                     |
| **Session row**   | `.gp-review-row`                                                       | `--gp-radius-md`, 8px padding, three columns (two on a phone) | hover: 4% of `--text-normal`, lighter than a control's wash on purpose; none while its editor is open. Its controls are quiet (entry 17) |
| **Calendar cell** | `.gp-review-cal-day`, `.gp-review-cal-month-cell`                      | `--gp-review-cell` 36px / 40px, `--gp-radius-md`              | hover wash; shown: neutral fill; no log: `--text-faint`, not a button                                                                    |
| **Empty state**   | `.gp-task-empty`; one line: `.gp-review-empty`                         | centred, muted                                                | none                                                                                                                                     |

### Words

| Kind                               | Reuse                                                                                                | Look                                                                                                                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Section label**                  | `.gp-task-btn-label`, `.gp-task-group-header`, `.gp-note-title`, `.gp-settings-section-label`        | `--gp-text-micro`, strong, upper case, `--gp-tracking-eyebrow`, `--text-muted`                                                                                               |
| **Hint line**                      | `.gp-note-hint`, `.gp-review-hint`, `.gp-task-empty-hint`; `.gp-settings-hint` in the settings panel | `--gp-text-caption`, `--text-muted`, line height 1.35 (the settings panel's stays micro: its lines are written to fit the 260px column at that size)                         |
| **Status line**                    | `.gp-review-status`, `.gp-review-editor-message`, `.gp-note-status`                                  | `role="status"`, `--gp-text-caption` (micro in the card's title row), `--text-muted`. It says what happened in two or three words: "Saved", "Not saved", "Note saved"        |
| **Warning**                        | `.gp-review-warning`                                                                                 | a 14px triangle in `--text-warning`, the words muted, a Fix link after them. Words alone turn `--text-warning` only when the control beside them stops working (`.is-stale`) |
| **Error in an Obsidian-built row** | `.gp-setting-note`, `.gp-setting-error`; `.gp-setting-note-info` for a plain note                    | `--font-ui-smaller`, `--text-error` (info: muted), under the row, never a Notice for a field's own problem                                                                   |
| **Numbers**                        | any time, length or count                                                                            | `font-variant-numeric: tabular-nums`                                                                                                                                         |

Plugin-built words use the `--gp-text-*` steps; words inside an Obsidian-built row use
Obsidian's `--font-ui-*`, so they match the row they sit in.

### Meters

| Kind          | Reuse                                                          | Look                                                                                    |
| ------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| **Goal ring** | the status bar glyph; `.gp-review-ring` in a calendar cell     | a faint track and an arc from 12 o'clock                                                |
| **Bar**       | `progress.gp-review-meter` (72×5px), `.gp-review-cal-mini-bar` | pill ends, no inline style: the fraction arrives as `--gp-review-progress` on a wrapper |

The Review dialog's rings, bars and meter share one ink, `--gp-review-ring-ink`, mixed from the
fraction where that number is set. Progress is never the only signal: the words beside it say it.

### Dialogs

- **Width.** `.gp-confirm-modal` and `.gp-note-modal`: `min(24em, 90vw)`. `.gp-review-modal`: 560px.
  All scoped `body:not(.is-mobile)`; a phone keeps Obsidian's bottom sheet.
- **Title and ✕.** Obsidian's, with one shared rule that sets the ✕ on the title's line. A new
  dialog adds its class to that rule's list.
- **Separators.** 1px `--background-modifier-border`: under a sticky top block, over a footer,
  between a form's groups. Never a heavier line or a filled band.
- **Footer.** Actions at the right, a destructive one alone at the left, a status line between them
  when the dialog stays open after an action.
- **Frames.** A card in the panel has a 1px line and `--gp-radius-lg`; the same parts inside a
  dialog have none (`.gp-note-in-modal`). A popover: `--gp-radius-lg`, `--background-secondary`,
  `--shadow-s`.

### Focus, radii and touch sizes

- **One focus ring**: `outline: var(--gp-focus-ring-width) solid var(--gp-focus-ring-color)`,
  offset `--gp-focus-ring-offset`; inset (`--gp-focus-ring-offset-inset`) inside any box that clips.
  Each focus rule also puts the button's resting `box-shadow` back, or Obsidian's grey halo shows
  as well (entries 15 and 20). Obsidian-built controls keep Obsidian's own focus look.
- **Radii by role.** Pill: round buttons, chips, meters. `--gp-radius-lg`: panel buttons, cards,
  lists, popovers. `--gp-radius-md`: rows, cells, card buttons, the note box. `--gp-radius-sm`:
  controls of `--gp-control-h` (date button, dropdown, number box, text buttons). `--gp-radius-xs`:
  parts inside a control (segments, tags).
- **Sizes.** See the next section.

### Button sizes: which one, when

Five sizes, chosen by what the button is for. Sizes read desktop / touch.

| Tier        | Size                                                               | Use it when                                                                                           | Examples                                                                      |
| ----------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **Main**    | 42px / 56px (`--gp-icon-btn-size`)                                 | It is what the panel was opened for, pressed many times a day without looking                         | Start, Pause, Stop, Skip, ±5, the music controls                              |
| **Control** | 32px / 50px (`--gp-control-h`, `--gp-tap-min`)                     | It changes a setting or commits a small form in the plugin's own UI; pressed now and then, on purpose | the card's Save and Clear, the date button, Low / Mid / High, "Latest", Reset |
| **Host**    | Obsidian's, 30px / 44px                                            | Obsidian builds the row or the dialog's footer. Match the host; never restyle                         | Cancel, Save, Delete, "Add a session"                                         |
| **Quiet**   | 28px / 36px round (`--gp-ghost-btn-size`); a face chip 32px / 36px | It sits inside a line of content and must not compete with it                                         | the pencil, the list, ✕, ⋯, ‹ ›, the faces                                    |
| **Inline**  | the line's own height / 36px                                       | It is a word or a mark inside a sentence or a row                                                     | "Fix", "Add a note", ⓘ                                                        |

To pick a tier, ask in this order:

1. **Did Obsidian build the surface** (a `Setting` row, a dialog's button row)? Host.
2. **Is it the reason the surface exists?** Main in the timer panel, Control anywhere else.
3. **Does it sit inside content?** Quiet for a glyph, Inline for words.

**The touch floor.** On a phone or tablet a button that is the **only way** to do something is at
least 44px (`--gp-tap-floor`). 36px is allowed only when a larger button, a menu or a key does the
same job. Nothing is under 36px. That is why three Quiet and Control buttons in the Review dialog
are 44px on touch and their neighbours are not: the editor's Cancel and Save (the only way to keep
or drop the words), a row's ⋯ (the only way to Edit times or Delete) and its pencil (the only way
to edit a note there). The others have another route: ‹ › have the calendar, ✕ has the pencil that
brings the card back, "With notes" is a filter nobody needs. A button raised to the floor inside a
row pulls the extra height back with a negative `margin-block`, so the row does not grow. A test
holds the three to the token.

On the desktop there is no floor: a pointer hits 28px, and the tiers differ only in weight.

## Do not break

### 1. Never move a rule. Substitute values in place.

Two behaviours are decided by source order alone, both between rules of equal specificity:

- `.gp-controls-row > *:not(:last-child)` must stay **before**
  `.gp-animated-wrapper.gp-hidden-animated` — `:not()` contributes class-level specificity,
  so only order decides. Reversed, a collapsed wrapper keeps its 12px margin and the row shows a gap
  where the buttons were.
- `.gp-task-list` must stay **before** `.gp-station-list`. If the task list wins,
  the station picker gets the filled background and the faster open animation, and its two
  deliberate differences vanish in a way that reads as a theme quirk.

Regrouping rules by component is the most natural design-system move available and is the most
dangerous one here.

An artwork change that replaces a theme substitutes values where they stand, and the 0.6.5 redesign
was first built that way. What shipped does not: Frosted Glass's rules are back where 0.6.4 left
them and Frosted Glass 2's block sits **after** them, with its own copies of the drift keyframes.
Two of the restored rules differ from 0.6.4, both bug fixes and neither a look — the reduced-motion
orb selector (entry 4) and `:not(.gp-state-overtime)` on the mobile pulse swap (entry 11); both sit
in shared sections rather than in the theme block. Adding a block beside an existing one is the safe
shape — nothing moves, so every remaining difference is a rule somebody meant to change, and a diff
that shows only those is the check.

### 2. Variant classes stay double-class.

`.gp-task-item.gp-task-selected .gp-task-check-icon` (specificity 0,3,0) is the only thing
beating `.gp-station-item .gp-task-check-icon { display: none }` (0,2,0). Flattened to a
single BEM-style class it drops to 0,2,0, ties, and the later rule wins — so **the tick on the
station you are listening to disappears**, which is the only indicator of which station is playing.
No test can see it.

`.gp-root .gp-hidden` is a descendant selector, not a compound one — do not "simplify" it
to `.gp-root.gp-hidden`, which would never match. It must out-specify `.gp-station-current`,
`.gp-station-list` and `.gp-task-item`, all `display: flex` at 0,1,0.

### 3. Anything hidden by animation must also be `inert`, seeded at construction.

`max-height: 0`, `max-width: 0` and `opacity: 0` remove nothing from the tab order, and
`pointer-events: none` does not gate Enter on a focused control. This shipped as a bug and was closed region by region:
`.gp-music-video-row` in 0.5.7, then in 0.6.1 the settings panel (populated unconditionally with
~12 controls including "Reset to defaults"), both `.gp-animated-wrapper` groups holding
Stop / Reset / −5 / +5, and the task list. Each pairs its class with `inert` through one setter —
`setSecondaryControlsHidden`, `setSettingsPanelVisible`, `closeTaskList` — so the two cannot drift.

Closing a list also has to **hand focus back**. The row that was just activated is inside the newly
inert container, so focus falls to the document and a keyboard user lands at the top of the panel.

Seeding matters: the station list sets `inert` at construction precisely because the visibility
setter early-returns when unchanged, so delegating it would arm the attribute only after the first
open.

`display: none` is the only hiding mechanism that skips `inert` — and it may never be applied to
anything that animates, because `display` is not animatable.

### 4. Reduced motion is a specificity problem, not a coverage problem.

Media queries add no specificity, so any rule more specific than the `transition: none` block
silently re-enables motion for exactly the users who opted out — with no error and nothing visible
on the developer's machine. The file already records two incidents: the caption labels must keep
**exactly one** `transition` shorthand at 0,1,0 with the delay cascaded through
`--gp-caption-delay`, and the mobile frosted pulse
(`body.is-mobile .gp-theme-frosted-glass .gp-state-running:not(.gp-state-overtime) .gp-timer-shape`,
and its `-2` twin) needs its
`@media (prefers-reduced-motion: no-preference)` wrapper because its selector is 0,5,1 against a
0,2,0 `animation: none` — `:not()` contributes its argument's specificity, so the overtime exclusion
entry 11 added makes it one class heavier, not lighter. The third incident hid from 0.2.0 to 0.6.4: the reduce block stopped the
orb drift with a bare `.gp-orb` (0,1,0) while the three drift rules are `.gp-theme-frosted-glass
.gp-orb-N` (0,2,0), so the orbs kept drifting for exactly the users who had opted out, on every
platform, and no test looked. Each frosted theme carries its own (0,3,0) reduce rule since 0.6.5 —
`.gp-theme-frosted-glass .gp-glass-orbs .gp-orb` and
`.gp-theme-frosted-glass-2 .gp-glass-orbs .gp-orb` — and the `designTokens` guard has to be written
**per theme id**, because neither rule covers the other: a class selector matches a whole token, so
`.gp-theme-frosted-glass` does not select an element carrying `gp-theme-frosted-glass-2`. A guard
that finds one reduce rule and stops is exactly the shape that let this hide for four releases.

Zeroing a duration token is **not** a substitute for the explicit `transform: none` resets in the
reduced-motion blocks. A collapsed element's resting state _is_ a transform, so a zero duration makes
it jump there instantly rather than not move.

### 5. Every reveal cap is a magic number that must stay bigger than its content.

All have `overflow: hidden`, so raising a font-size, adding a settings row or localising a string
clips content with no error and no scrollbar: `.gp-end-time.gp-visible` 2.5em,
`.gp-state-overtime .gp-total-time` 2.5em, `.gp-task-list.gp-visible` 250px,
`.gp-settings-panel.gp-visible` 320px, the caption words 7em. (The status bar's time had a 64px cap
until 0.6.8; the time now shows or hides by a class, with no reveal to cap.)

Related: `.gp-settings-panel`'s collapsed `border-top/bottom: 1px solid transparent` must
stay. Border _colour_ is animatable while _adding_ a border is not, and those 2px of reserved border
box are what stop the panel jumping at the end of the reveal.

### 6. Five platform workarounds read as dead code and are load-bearing.

Each fails only on a device the maintainer does not develop on.

1. The WebKit SVG floor (`body.is-mobile .gp-icon-btn svg.svg-icon` and its tablet twin) must stay `min-width`/`min-height` + `flex-shrink: 0` on the
   two-class `svg.svg-icon` selector. WebKit collapses an SVG flex item's main axis to ~8px on iPad
   and a plain `width`, even `!important`, does not fix it. Any hand-built SVG inside a
   `.gp-icon-btn` must carry the `svg-icon` class.
2. `.gp-icon-btn svg` sizing stays absolute px. `em` resolves against a font-size Obsidian
   overrides per device; `%` collapses in iPad WebKit.
3. `body.is-mobile .gp-timer-time { transform: translateZ(0) }` is a GPU-layer workaround
   whose safety argument is literally "it has no other transform". Adding one invalidates it.
4. `.gp-music-player` stays **rendered** at 1×1 with `opacity: 0` — never `display: none`,
   never `visibility: hidden`, never `clip-path` (Obsidian review flags it as only partially
   supported). Removal is what stops playback.
5. `.gp-compact` uses `position: relative`, not `static`. `.gp-timer-shape` is
   `position: absolute; inset: 0`, and `static` would let it escape the 150px box.

### 7. Never set a static style value from TypeScript.

`eslint-plugin-obsidianmd`'s `no-static-styles-assignment` fires when the value passed to
`style.setProperty` is a **literal**, and forbids disabling the rule — so it fails `npm run lint`
and therefore CI. The three existing calls in [GentlePomoView.ts](GentlePomoView.ts) are legal only
because their values are `.toString()` results. This is also why the iPad SVG floor has to be CSS.

Custom properties are the sanctioned bridge: the rule exempts keys starting with `--`, and a
non-literal value passes.

### 8. Six values are duplicated across the CSS/TS boundary.

Five of the six are test-held (the fade and the leaf selector by `designTokens`, the plate
selectors by `pixelCityArt` and `pixelCity2Art`, the status bar by `statusBar`); the mode classes are held by comments
only. Change them together:

| CSS                                           | TypeScript                                                                                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--gp-name-fade: 0.28s`                       | `CAPTION_NAME_FADE_MS = 280` (constants.ts)                                                                                                                  |
| `[data-type="gentle-pomo-view"]`              | `VIEW_TYPE_GENTLE_POMO` (constants.ts)                                                                                                                       |
| the status bar block's state and part classes | `statusBarClasses` in statusBar.ts and `buildStatusGlyph` in icons.ts (held by `tests/statusBar.test.ts`: the parts both ways, the state classes CSS → code) |
| `gp-mode-focus` / `gp-mode-break`             | applied in two unrelated DOM trees — view **and** status bar                                                                                                 |
| `.gp-pixel-city-*` selectors                  | `PIXEL_CITY_LAYERS` in pixelCityArt.ts (held by `tests/pixelCityArt.test.ts`)                                                                                |
| `.gp-pixel-city-2-*` selectors                | `PIXEL_CITY_2_LAYERS` in pixelCity2Art.ts (held by `tests/pixelCity2Art.test.ts`)                                                                            |

The status bar is created by `addStatusBarItem()` and can never be reached by a `.gp-root`- or
`.gp-theme-*`-scoped rule. Its two base accents live on `:root`; the three tokens that read
Obsidian's palette (`--gp-status-met`, `--gp-status-bar-ink`, `--gp-status-mode`) are declared on
`.gp-status` itself. That is not a style choice: Obsidian resolves its palette on `<body>`, and a
custom property resolves its `var()`s where it is DECLARED, so on `:root` they read nothing and fall
back — the 0.6.8 design round hit exactly this, and the goal ring vanished. Until 0.6.8 the status
dot also repeated the Classic theme's two mode gradients; it has its own accents now, because the
break gradient's navy disappeared on a dark status bar.

### 9. Product decisions that look like accessibility defects and are not.

- **The running countdown is hidden by design** (`.gp-state-running .gp-timer-time { opacity: 0 }`) — that is the "gentle" premise. Fix the
  white-on-gradient contrast with the scrim, never by revealing it.
- **Station rows use `title`, not `aria-label`.** `aria-label` _replaces_ the accessible name, so
  the obvious upgrade would have a screen reader announce a 60-character URL instead of the station
  name.
- **List rows are `<div>`, not `<button>`.** This was tried and reverted: Obsidian's own button
  styling out-specifies a plain class reset, so they kept a filled background in dark mode and the
  hover never showed. Fixing the task list means **copying** the div + `tabindex` + Enter/Space
  pattern, not improving on it.
- **`@media (hover: hover)` gates only the two timer reveals**, because iOS sticky-hover
  pins the countdown open and defeats the auto-hide. It is deliberately not applied to the six
  ordinary hover-feedback rules.

### 10. No test can see any of this render.

Suites such as `designTokens` (tokens, theme independence, focus rings, the CSS/TS pairs),
`pixelCityArt`, `pixelCity2Art` and `moonPhasesArt` (the plates, their selectors, the build config) read
`styles.css` as text, and they can
tell you a name is wrong, a token is dead, or a rule is missing. None can tell you a colour is
unreadable or a layout is broken as painted (`pixelCity2Art` measures white text against the plates it
puts together itself, which is still not the screen). That verification is a computed-style diff plus a human opening
Obsidian — and about half the rules here engage on only one platform or in one theme, so a desktop
check proves very little. `styles.css` is not in `.prettierignore` and CI runs `format:check`, so a
hand-formatted token block fails the build on whitespace alone.

### 11. Bitmap plates move on `--gp-progress` alone, and the pulse opt-out excludes overtime.

Pixel City's 16 plates and Pixel City 2's 114 are `<img>` nodes whose opacity (and, in the second,
place) are `clamp()`s of
`--gp-progress` and **nothing else**: no `transition` on any plate, because the view
already eases the scalar over 0.8s (entry 27) and a second ease doubles every skip and reset. A "switch" (the
cat, the washing, the birds, a covered plate going out) is a ramp steep enough to be one
(`* 10000000`, entry 22), since a computed value has no step function; the windows and the string
lights fade over about 1% of the session on purpose. Both themes replace the 1.03× size pulse — which resamples a bitmap every frame
and shimmers on a pixel grid — with the shadow-only breath by `animation-name` alone, scoped
`.gp-state-running:not(.gp-state-overtime)` inside `prefers-reduced-motion: no-preference`.
Both guards are for bugs that shipped in-branch: overtime is still "running", and a theme-scoped
selector out-ranks both the shared overtime glow and the reduced-motion `animation: none`. The
plates themselves reach users only because they are **inside `main.js`** — Obsidian installs
three files, and a loose image is missing for everyone but the machine that put it there.
`tests/designTokens.test.ts` holds the first three; `tests/pixelCityArt.test.ts` and
`tests/pixelCity2Art.test.ts` the delivery.

The overtime exclusion has a second incident, and it is the older one. The frosted themes' mobile
pulse swap (`body.is-mobile .gp-theme-frosted-glass .gp-state-running .gp-timer-shape`, 0,4,1) had
no `:not(.gp-state-overtime)` from 0.3.2 to 0.6.4 — eighteen releases — so on a phone or tablet
Frosted Glass kept its ordinary breath through overtime and showed the blue / orange glow only
while PAUSED. Then 0.6.5 wrote the new theme's swap by copying that rule, and copied the hole with
it. **A copied rule inherits the original's bugs: review the original before duplicating it**, and
treat a rule that has never been read as unreviewed however long it has shipped. Both glass ids
carry the exclusion now, verified in headless Chrome on a mobile body class — `gp-breathing-glow`
when running in overtime, `gp-gentle-pulse-glow` when merely running.

### 12. The Frosted Glass 2 rim reads `--gp-progress` through tokens on `.gp-timer-shape`, and its masks are order-sensitive.

Everything in this entry belongs to **`.gp-theme-frosted-glass-2`**, the theme 0.6.5 added. The
original `.gp-theme-frosted-glass` block has none of it — no `--gp-lg-*` tokens, no masked rings, no
ground read — and looks exactly as 0.6.4 shipped it: two of its rules changed that release, both
bug fixes carried into the restored block (entries 4 and 11), and neither touches how it renders
when it is behaving. Eight things here look like tidy-up targets and are not:

- **`gp-theme-frosted-glass` is a PREFIX of `gp-theme-frosted-glass-2`.** CSS class selectors match
  whole tokens, so no rule of one theme can leak into the other and the stylesheet needs no guard.
  Anything that looks a class up as **text** does: `includes`, `indexOf` or a bare regex finds every
  new-theme rule while claiming to have found the old theme. Use a **token** boundary —
  `/gp-theme-frosted-glass(?![\w-])/`. `\b` is not one: a hyphen is a word boundary, so `\b` matches
  between `glass` and `-2` and the search still finds the new theme. This applies to the two suites
  that read `styles.css` as text, to any splice or rename script, and to a grep you are about to
  trust.
- **Scattered rules exist once per frosted id, written out twice.** The two blocks are not the whole
  story: the mobile pulse swap and the overtime `.gp-total-time` / `.gp-overtime` colours and orb
  desaturations live in shared sections, the reduced-motion rule beside its own block, and each is
  duplicated, one selector per theme. Merging a pair into one selector list reads as tidier and re-couples the
  blocks — after which deleting or retuning either theme edits the other. The same reasoning is why
  Frosted Glass 2 carries its own `gp-glass2-drift-1..3` keyframes rather than reusing
  `gp-orb-drift-1..3`: keyframe names are global, and a shared name is a shared fate.
- **The original Frosted Glass is frozen by a fixture, and Frosted Glass 2's shape by another.**
  `tests/fixtures/frosted-glass.rules.txt` holds every rule that names the old theme class —
  selector, declarations and at-rule context, comments stripped, plus every `@keyframes` block those
  rules name (its three drift sets and the shared `gp-gentle-pulse-glow`) — so an edit aimed at the new theme
  that lands on the old one through the prefix trap fails with a line diff instead of repainting a
  theme nobody was looking at. `frosted-glass-2.selectors.txt` pins the new theme's selector list
  only; its numbers stay free to tune. To move the old theme on purpose, run
  `GP_UPDATE_FIXTURES=1 npx vitest run tests/designTokens.test.ts`, review the fixture's diff, and
  say in the commit why a frozen theme moved. The fixture never refreshes itself.
- **The sixteen `--gp-lg-*` tokens are declared on `.gp-theme-frosted-glass-2 .gp-timer-shape`, not on the
  theme root.** Three of them are `color-mix(...)` expressions that read `--gp-progress`, which is set
  inline on `.gp-timer-visual`; a custom property resolves its `var()`s where it is declared, so hoisting
  the block to the root freezes every mix at progress 0 with no error. The scoped-exception list in
  `tests/designTokens.test.ts` only permits the names; the guard is the test beside it that asserts
  every `--gp-lg-*` is declared inside the `.gp-timer-shape` block and none inside the theme root.
- **The three session mixes repeat that theme's own `.gp-orb-N` endpoint hexes.** The orbs declare
  `--gp-orb-warm`
  on themselves, descendants the rim cannot read, so the literals are duplicated on purpose and both
  sites say so. Retune an orb without its mix and the rim stops matching what is behind it. Several
  of the light-mode endpoints are the same literals the older Frosted Glass block uses; they are
  **independent declarations that happen to agree**, not a shared value, and the dark-mode cool ends
  already differ (Frosted Glass 2's night is deeper). Retuning one theme does not retune the other,
  and it must not.
- **Each `mask` shorthand comes before its own `mask-composite` longhand, and the `-webkit-` pair
  before the standard pair, in every ring.** `-webkit-mask` and `mask` are both shorthands and each
  resets `mask-composite`; in an engine where the prefixed name aliases the standard one, a shorthand
  written after a composite longhand silently resets it and the ring paints as a filled rounded
  rectangle over the clock. Prefixed-first is convention rather than a known failure; the
  shorthand-before-longhand order is the load-bearing part, and the test holds both. The rings sit
  inside `@supports (mask-composite: exclude) or (-webkit-mask-composite: xor)`, and the
  `@supports not` branch restores the plain border.
- **The four overtime desaturation rules (orbs and the fourth lobe, light and dark) read
  `--gp-lg-orb-blur`.** They restate the whole `filter`, so a base blur changed above and not there used
  to revert silently the moment a break ran into overtime. The pane's radial tint in dark (0.22)
  is the smallest value at which the clock measures at least as readable as the original Frosted
  Glass over these sharper orbs — a flat 0.10 measured about seven luminance units lighter under the
  digits. Light started at that rule's 0.17 and went to 0.25 before release, because "as readable as
  the original" still meant about 2.3:1 at worst; 0.25 takes it to about 2.6:1.
- **The rim's shade is the ground, darkened.** `--gp-lg-env` is the theme's one read of
  `--background-primary` (see the exception under "The one rule"), registered with `@property` as a
  `<color>` inside the Frosted Glass 2 block — `var()` only covers a missing variable, and a theme that sets
  `--background-primary: none` or a gradient would otherwise substitute that text into the
  `color-mix()` and invalidate the whole rim. `--gp-lg-deep` is that ground mixed toward black
  (`--gp-lg-shade`, 40% light / 65% dark) and feeds the five deep stops; the two dark lips, the
  bottom-right pool and the pane's inner lip take the LOCAL colour deepened instead
  (`--gp-lg-deep-2/3` = palette mixed with the deep), because a neutral shade over saturated orange
  reads muddy. Dark and Nord grounds stay within 8/255 of the fixed-black version; white, cream and
  grey lose the ink.

### 13. The sticky square's backdrop is the leaf's own colour, inherited.

`.gp-timer-visual` is `position: sticky` and paints a backdrop so the list scrolling under it does
not show through the square's rounded corners. That backdrop has to be the colour _around_ the
square, and Obsidian decides that per place: `--background-primary` for a main-area leaf (popout
windows included), `--background-secondary` for a sidebar leaf, transparent in a translucent window,
and in a mobile drawer a transparent leaf over `.workspace-drawer-active-tab-container`, which paints
`--mobile-sidebar-background` (primary in light mode, secondary in dark). Until 0.6.9 the square named
`--background-primary`, which is right only in the main area and in a light-mode mobile drawer, so
the panel's usual home showed a square box behind the timer: darker in dark mode, white on light grey
in light mode, opaque in a translucent window. Rendered in headless Chrome under Obsidian 1.13.7's own
app.css, the box showed in a sidebar in both modes, in the mobile drawer in dark mode, and in the drag
preview of a drop into a sidebar; under five community themes it showed in six of their ten right
sidebar renders and was faint, a few levels off, in two more. A theme that sets
`--background-secondary` to the primary colour on a sidebar hid it there — Minimal does so by default
on the right sidebar, which is why its left sidebar still showed the box.

So outside a mobile drawer nothing names a colour. `.gp-root` (the leaf-content element) takes
`background-color: inherit` from its leaf, and the square inherits from `.gp-root`. Three things here
look like tidy-up targets and are not:

- **`.gp-root { background-color: inherit }` is the middle link, not a stray paint.** `inherit`
  reads the parent only, so without it the square inherits transparent. Where the leaf is
  transparent, so is the panel. Painting the leaf's own colour over the leaf changes nothing on
  desktop. In a phone or tablet main-area leaf, where `.gp-root` has no scrollbar gutter, the
  now-opaque scroller background is rastered together with its content: in headless Chrome,
  anti-aliased edges and text in the panel moved by up to 2/255 (4/255 under Things), and by nothing
  in the drawer, where `.gp-root` is transparent. Not visible, not measured in WebKit, and not worth
  undoing the touch re-centring that `scrollbar-gutter: auto` is there for.
- **The square is built straight onto `.gp-root`, in `onOpen`, and never moved.** `inherit` reads
  the parent and `position: sticky` sticks within it, so a wrapper breaks this either way: around the
  square alone, the square can only stick inside the wrapper's box and scrolls away with the list;
  around the square and what follows, the square inherits the wrapper's transparent background and
  the list shows through its corners.
- **`.workspace-drawer .gp-timer-visual` reads `--mobile-sidebar-background`**, because the drawer
  is the one place Obsidian paints an _opaque_ ground above a transparent leaf
  (`.workspace-drawer .workspace-leaf { background-color: transparent }`), so inheriting there gives
  transparent. It is the same variable the drawer container paints with. A translucent window also
  clears the leaf, under a 60% tint nothing could match; that case is left see-through on purpose
  (below).

Accepted, and the reason it is not a JavaScript lookup of the painted colour: where a leaf is
transparent and something above it paints — a translucent window, or a theme that clears its
main-area leaves, as Blue Topaz does in dark mode — the square's backdrop is transparent too. There is
no box, but what scrolls under the square shows in its four corners while it passes. Nothing could
match a see-through window, and a colour measured in JavaScript would need re-measuring on every
theme, mode and layout change, and a missed trigger leaves a wrong-coloured box. A theme that paints
its leaves with a _translucent_ colour gets it twice around the square (`.gp-root` over the leaf) and
three times under it, so a tinted box shows behind the timer again, as an opaque one did before;
none of the five themes checked (Minimal, Blue Topaz, Things, Notation 2, Obsidianotion) does that.
The frosted panes' `backdrop-filter` samples the backdrop near their edges, so where the ground
changed both glass themes moved near the edge — by up to 4/255 in a desktop sidebar and 7/255 (one
colour channel) in a dark mobile drawer, mostly within ~30px of the edge and faintly as far as ~55px
in — and now reflect the ground they sit on, as they always did in the main area, where on desktop
every theme is pixel-identical to 0.6.8. Frosted Glass 2's rim still takes its shade from
`--background-primary` (entry 12), the main area's colour, wherever it sits.

Held by `tests/designTokens.test.ts`, "the sticky square's backdrop", which fails closed — two review
rounds found it weaker than its name each time it matched the shapes of code it expected:

- the exact set of background declarations, in the whole file, on every rule whose subject names a
  class either element carries or the panel's data-type, or is classless (`*`, a tag, a structural
  pseudo-class) beneath the panel — including the steps of any `@keyframes` such a rule animates;
  selector lists and compounds are split outside parentheses, so `:not(…, …)` and `:has(> …)` are
  read whole;
- the classes, read out of the view from every member access on every name either element goes by
  (`.`, `?.`, `!.`; addClass, toggleClass, addClasses, classList add / toggle / replace), with any
  write it cannot read — a non-literal class, className, a class attribute, the element bound to
  another name — failing the test. Not seen: an element handed to a helper function as an argument;
- `onOpen` building the square straight onto `.gp-root`, once, and nothing inserting it anywhere
  after.

Thirty-six mutants, all killed, and two harmless edits (inserting a node before the square, renaming
its local) left green.

### 14. The "Add a column" buttons out-rank app.css's button rules, and hide nothing they need.

The Log tables page's add buttons (0.7.0) are real `<button>`s — Tab reaches them and Enter and
Space press them on every Obsidian, with no code of ours — so app.css's button rules all reach them:
`button` (a fixed `height: var(--input-height)`, 44px on 1.13's phones), `button:not(.clickable-icon)`
(a fill and a shadow), `button:focus-visible` (a 3px grey halo) and, on a tablet,
`.is-tablet button:not(.clickable-icon)` at (0,2,1) (padding). Every rule naming the chip is
therefore `.gp-column-add .gp-column-chips button.gp-column-chip`, (0,3,1) or more, so it wins on
specificity rather than on where the stylesheets load (rule 2's reasoning). A test works out the
specificity of every selector naming `.gp-column-chip` and fails one at or under (0,2,1). Three
things in that rule look like tidy-up targets and are not:

- **`--no-tooltip: true`.** The button's `aria-label` ("Add End") is what a screen reader reads, and
  Obsidian shows a tooltip for any `[aria-label]` unless this is set — here, the visible name again.
- **`box-shadow: none` with the focus ring rule beside it.** Taking the fill's shadow off takes
  1.13's halo off too; the plugin's ring rule names the chip, or a focused one shows nothing.
- **`.gp-column-status` is out of sight, not hidden.** 1px, `opacity: 0`, absolute: never
  `display: none` or `visibility: hidden`, which take it from screen readers too, and no
  `clip-path`, which Obsidian's review flags.

The second case is the panel's Low / Mid / High buttons (fixed in 0.7.1). `.gp-segmented-btn`
alone is (0,1,0), so app.css's unconditional `button:not(.clickable-icon)` (0,1,1) gave every
button that was not the active one Obsidian's fill and shadow, on every platform (white on a
phone), and `.is-tablet button:not(.clickable-icon)` its padding on an iPad. Every rule naming it
is now `.gp-settings-row .gp-segmented button.gp-segmented-btn` — base (0,3,1), hover (0,5,1),
active and focus (0,4,1), reduced motion (0,3,1) after the base, touch (0,4,2) — substituted in
place (rule 1). The base takes the shadow off (`box-shadow: none`), so the focus rule puts back
`none` too: left at `var(--input-shadow)`, a shadow appeared on keyboard focus only.

### 15. The focus note's buttons out-rank app.css, and go inactive without losing focus.

The focus note's card (0.7.1, [focusNoteCard.ts](focusNoteCard.ts)) has five real `<button>`s —
three faces, Clear, Save — so entry 14's reasoning holds for every one: each selector naming
`.gp-note-face`, `.gp-note-btn`, `.gp-note-save` or `.gp-note-clear` names an ancestor class, the
element and its class, (0,3,1) or more. A test works out the specificity of each and fails one at or
under (0,2,1). The rest of the card's rules look like tidy-up targets and are not:

- **Inactive is `aria-disabled="true"`, never `disabled`.** A `disabled` button that has focus drops
  it to the document in Chromium (0.7.0's settings-row finding), and Save turns inactive the moment
  it is pressed, so focus would vanish on every save. The inactive look is
  `button.gp-note-btn[aria-disabled="true"]`; no card rule may say `:disabled`.
- **Save's accent reads `can-save`, which the card sets from `saveActive`, not from `dirty`.** A note
  being saved and a saved note emptied are dirty and inactive at once (states G and H). Both accent
  rules also carry `:not([aria-disabled="true"])`, (0,5,1) and (0,6,1), so the accent can never meet
  the inactive look on a tie decided by source order — the design's first cut had both at (0,4,1),
  and the inactive rule left an accent fill under faint text.
- **`--no-tooltip: true` on the faces' group and the box, `false` on each face.** Obsidian draws a
  tooltip for any `[aria-label]` unless the element itself computes `--no-tooltip` as true; a custom
  property inherits, so the group's `true` reaches the faces and must be reset there, or "Rough",
  "Okay" and "Good" vanish on hover.
- **One focus rule per resting look.** Obsidian's `button:focus-visible` draws a grey halo; each
  focus rule puts its own button's resting `box-shadow` back — `var(--input-shadow)` for Save,
  `none` for a face (a round chip with no shadow since 0.7.3), Clear and any inactive button — each at least as
  specific as the look it mirrors, and after it.
- **The status icon's 12px floor is on every platform.** The check is a flex item of an inline-flex
  span: entry 6.1's WebKit sliver case.
- **The card's top margin reads the task list's two states.** The base pulls the card up a row gap
  for the CLOSED list; `.gp-task-list.gp-visible + .gp-note` (an open list's frame would touch it)
  and `.gp-task-list.gp-hidden + .gp-note` (task picker off, nothing to pull up from) set it back to
  0, at (0,3,0).
- **`.gp-note.gp-hidden, .gp-note .gp-hidden`, last in the section.** The form, the hint and the
  status icon are `display: flex` / `inline-flex`, and in the dialog there is no `.gp-root` for
  `.gp-root .gp-hidden`. It follows every card rule that sets a `display`.
- **`.gp-note.gp-note-in-modal` is double-class** (rule 2), so it takes the frame, padding and
  pull-up margin off by specificity. The dialog's width cap is `.gp-note-modal`'s, beside the
  confirmation dialog's; a phone keeps its bottom sheet.
- **The faces' reduced-motion rule has the faces' base selector**, (0,3,1), and follows it (rule 4).

### 16. The Review dialog's top block and footer stick to the scroller's very edge.

`.gp-review-top` (date bar, calendar, summary) and `.gp-review-footer` are `position: sticky`
against whichever box of the dialog scrolls: `.modal` on the desktop, `.modal-content` on a phone.
Chromium sticks a box **inside** the scroller's padding (16px, `--size-4-4`), so with `top: 0` the
rows showed through a 16px strip above the bar and below the footer. Four things hold it:

- **`top` and `bottom` are `calc(-1 * var(--size-4-4, var(--gp-space-7)))`**, the modal's padding,
  negative. "Tidying" either to 0 brings the strip back, and only while scrolled.
- **The footer's `margin-bottom` is the same negative length and its `padding-bottom` the positive
  one.** The padding fills the strip; the margin gives that room back at the end of the list.
- **Both paint `--modal-background`.** They are the dialog's own ground passing over the rows;
  transparent, the rows show through the whole block.
- **The top block's `z-index` is above the footer's.** The calendar popover hangs from the top
  block (a sticky box is its containing block), so it has to cover the rows and the footer.

The whole dialog still scrolls as one box; nothing inside `.gp-review` has `overflow: auto`.

### 17. A row's quiet controls fade by opacity, and only where something can hover.

⋯, the pencil and "Add a note" carry `gp-review-quiet`: `opacity: 0` until the row is hovered,
holds the focus, has its editor open (`is-editing`) or its menu open (`is-menu-open`).

- **Opacity only.** Never `display`, `visibility` or `pointer-events`: the controls stay in the tab
  order, and a focused one shows its whole row's through `:focus-within`. Hidden any other way, a
  keyboard user tabs through invisible stops, or past the controls altogether.
- **Three rules show them where nothing hovers**, each out-ranking the base: `@media (hover: none)`
  (one class heavier than the base, on purpose), and `body.is-mobile` / `body.is-tablet`. Remove
  one and a touch screen that reports hover, or a phone with a mouse, loses the only way to a note.
- **`is-menu-open` is set by the dialog** while the row's ⋯ menu shows, since the pointer has left
  the row for the menu.
- **The reduced-motion rule has the base selector exactly**, and follows it (entry 4).

### 18. The open calendar's room is a class the dialog sets and a measured number.

The calendar popover is `position: absolute` over the rows. On a short day it reached past the
dialog, whose scroll box cut it off, so while it is open the rows' frame keeps
`min-height: 280px`: `.gp-review.is-calendar-open .gp-review-frame`.

- **The class, not `:has()`.** `:has(.gp-review-popover:not(.gp-hidden))` is the obvious selector
  and the community plugin review's lint rejects it (0.7.1). `reviewModal.ts` toggles
  `is-calendar-open` beside the popover's `gp-hidden`.
- **280px is measured**: a six-week month of rings with the calendar's footer, under the pinned top
  block. A taller cell (`--gp-review-cell`), another footer row or a larger type step needs it
  measured again; too small, and the calendar hangs over "Add a session".
- **The popover's width is arithmetic on the same cell**: seven cells, six gaps, its padding and
  border. Change the grid's gap or the cell and the two stay in step only through that `calc()`.

### 19. The session form lets one button shrink, and hides rows by its own rule.

The form ([sessionModals.ts](sessionModals.ts)) is Obsidian `Setting` rows with a line of the
plugin's own fields. Three rules look like leftovers and are not:

- **The Task row's chain of `min-width: 0`.** app.css gives every button `white-space: nowrap` and
  lets a row's control column grow to its content, so a long task name made the button, the row and
  the dialog wider than the dialog. `.gp-session-task-row > .setting-item-control` is
  `flex: 1 1 0; min-width: 0`, the button `min-width: 0; max-width: 100%`, and the name sits in
  `.gp-session-task-name`, a box of its own, because a button is a flex box and only a box inside
  it can cut its text with an ellipsis. Take out any link and the sideways scrollbar is back. The
  whole name is the button's `title` (entry 9).
- **`.gp-session-buttons.gp-session-has-delete > .setting-item-control > button:first-child`** has
  `margin-inline-end: auto`. It puts Delete alone at the left only when the row has a Delete; on
  "Add a session" the first button is Cancel, and it stays at the right.
- **`.modal.gp-session-modal .gp-hidden`.** The Task and Status rows hide for a break without a
  re-render, and the dialog has no `.gp-root` for `.gp-root .gp-hidden`. (0,3,0), over
  `.setting-item`'s `display: flex`.

The date and time boxes have no `step`: the form never holds seconds (HISTORY.md, 0.7.3).

### 20. One ghost icon button, one size token, one focus ring in the Review dialog.

Until the 0.7.3 consistency pass the same button was built two ways: a 28px circle in the panel
(`.gp-last-note-btn`, `.gp-note-close`) and Obsidian's 28×24 rounded square in the Review dialog
(`.clickable-icon`); and half that dialog's buttons took the plugin's accent ring on focus while
the icon buttons and "Add a session" took Obsidian's grey halo.

- **`--gp-ghost-btn-size`** (28px, 36px in the touch tier) sizes all of them. No rule gives one a
  width or height by hand; a test fails a raw length on any of the three selectors.
- **`.gp-review button.clickable-icon`** keeps Obsidian's class for what it gives (the hover wash,
  the 0.4 opacity when `aria-disabled`) and sets only the shape. It is (0,2,1); the small ⓘ keeps
  its own size by a (0,3,1) rule, and gets the touch size back by name in the touch section.
- **Every button `reviewModal.ts` builds is in a `:focus-visible` rule with the ring.** A test
  reads the classes out of the file, so a new button without one fails. The icon buttons' rule
  says `box-shadow: none` and "Add a session"'s `var(--input-shadow)`: each puts its resting shadow
  back over app.css's halo (entry 15).
- **⋯ is lifted 2px** (`margin-top`), and pulled in further on a break's thin row: at 28px it is
  taller than a line of the task's name.

### 21. Moon phases blends `.gp-timer-content`, not the text.

`.gp-theme-moon-phases .gp-timer-content { mix-blend-mode: difference }` is what turns the white
text dark on the lit side of the moon. It looks like a rule that belongs on the text, and there it
does **nothing**: `.gp-timer-content` is a stacking context (`position` + `z-index`), so it isolates
its children, and they have only the empty container to mix with. On the container, its sibling the
shape is what it blends against. Everything added inside that container is blended too, which is why
this theme hides the day/night badge. Overtime sets `normal` again and uses plain inks. The theme's
inks are opaque white with no shadow: a "softer" alpha or a shadow is blended as well.
`tests/moonPhasesArt.test.ts` holds which rules carry the blend; no test can see it render.

### 22. A shadow slice's slope is 10000000, and that is not a typo for 100.

Moon phases' 48 slices are `clamp(0, (k / 48 - var(--gp-progress)) * 10000000, 1)`. Softening it to
the ×100 this theme's own stars use makes each slice fade over
1% of a session, about 15 s of every 31 s of a 25-minute focus, so for half the session a mid-tone
band lies under the text, where `difference` has no contrast to give. The rules are generated
(`art/moon-phases/plates/rules.css`, pasted whole), and the slope is pinned as a number. Do not
round it down to 10000 either: progress moves once a second and rests, and at 10000 one step in
seven rested part-switched for a second (a test ticks whole sessions second by second).

### 23. `art/moon-phases/factory.js` is never tidied.

It is the drawing the maintainer approved, written in a dense style of its own that prettier and
ESLint are told to leave alone; `.gitattributes` marks it `-text`. A test pins its SHA-256, so a reformat
fails. The only sanctioned edit is the text zone (the `zx` / `zy` line): the zone is tied to
`plates/manifest.json` by a test, and `ZONE` in `render.mjs` only repeats it. Changing it means a
new hash, a re-render and a before/after for the maintainer.

### 24. The font call stands before the early return in `panelChangedWindows`.

`registerMoonFont(this.containerEl.doc)` in `GentlePomoView.ts` sits above
`if (this.containerEl.win === this.frameWindow.win) return;`, which reads as a guard the call
should be behind. That guard is about the music frame's window: with music off it stays the main
window, so a panel opened in a pop-out and moved to the main window returns there, and the main
document would never get the face. `tests/moonPhasesFont.test.ts` and `tests/frameWindow.test.ts`
hold the order.

### 25. The Moon phases plates are shifted 1/256px, and that is not a rounding leftover.

`.gp-theme-moon-phases .gp-moon-phases` carries `transform: translate(calc(1px / 256), calc(1px / 256))`,
and two rules after it make that `1px / 512` from `1.5dppx` and `1px / 768` from `2.5dppx`.
It reads as a stray sub-pixel value to delete. Without it, 128 art pixels on a 220px square put the
centres of four screen columns and four rows exactly on the edge between two art pixels, where
`image-rendering: pixelated` picks a side by the last bit of the browser's arithmetic: in Obsidian
whole columns of the moon flipped from one repaint to the next (15 frames in 60, none with the
shift). 1/256 of a DEVICE pixel is off every edge at every whole-pixel size; a "rounder" 0.25px or
1/64px lands back on edges at other sizes, and so does 1/256 of a CSS pixel at 2x on odd device
sizes, which is what the two density rules are for: they are not duplicates to merge. Any future
pixel-art theme at a non-integer scale needs the same. The value and the arithmetic are pinned in
`tests/moonPhasesArt.test.ts`. Pixel City 2 adds the same shift to every plate's move, as
`--gp-city-nudge` (`tests/pixelCity2Art.test.ts`). Pixel City has none: it measured steady without
it in the same run that caught Moon phases without its own, and it was left as people chose it.

### 26. Pixel City 2's moves are registered integers on full plates.

Five things in that block read as waste or as slips. **The six `@property --gp-city-*` rules** make each move a
whole number of art pixels; unregistered, the same `calc()` is a fraction and the sun slides between
pixels. **A 128×128 plate for a bird of a few pixels**: a small image placed by percentages is
snapped to whole screen pixels and leaves the grid. **The two clear pixels** before a moving picture
(`MARGIN` in `render.mjs`): the browser softens the outer row of what it moves by part of a pixel, so
without them the moon's rim turned grey. **The `, 0` in `var(--gp-city-x, 0)`**: iOS before 16.4 has
no `@property`, and there a plate that sets only one axis would lose its whole transform. **A series
rule's second factor** switches a plate off only once the next one is fully opaque: two half-faded
plates let the background through. (Birds and smoke are hidden on a break because they are what
reads wrong backwards; see THEMES.md, Moving pictures.) The generated rules (`plates/rules.css`) are pasted whole.

### 27. `--gp-progress` has no transition. The view eases it.

`transition: --gp-progress 0.8s` on `.gp-timer-visual` is one line and does what `ProgressEase`
(`progressPace.ts`) does in sixty, and it shipped from 0.2.0 to 0.7.6. **Do not bring it back, in any
theme, for any property registered with `@property`, inherited or not.** On Electron 32, which an old Obsidian
installer keeps however often the app updates itself, a zoom or a change of the screen's density
while such a property is in transition crashes the whole window. A tick restarted the ease every
second, so a running session was nearly always in it. It also made every frame of the ease recompute
every rule that reads the value, about twice the processor time for Pixel City 2. A tick is written once
now, and a jump (Skip, Reset, ±5) over 0.8s. `tests/progressPace.test.ts` refuses the transition,
`transition: all`, and keyframes that set such a property. The Moon phases clock is revealed by a
stepped `mask-size` for the same reason: its first form stepped a registered number, and crashed too.

## Build

`rollup.config.mjs` is a function of the CLI args so `npm run dev` (`-w`) keeps an inline sourcemap
and `npm run build` does not. Before 0.6.0 both shared one config and the released `main.js` carried
it: 1,217,205 of 1,938,425 bytes, 63% of every download.

`@rollup/plugin-url` inlines `**/*.mp3`, since 0.6.2 `**/*.png` and since 0.7.6 `**/*.woff2` as
data URLs with no size limit: the audio cues, the three pixel themes' plates and their font ship
inside `main.js` because nothing else does. Keep raster art indexed and at source resolution; the
plate tests budget it.

`main.js` is gitignored but Obsidian loads it directly — `npm run build` before reloading the
plugin. Verifying a mixed CSS/TS change without rebuilding produces new-CSS/old-TS state that looks
like a CSS bug.
