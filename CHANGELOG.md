# Changelog

All notable changes to **Gentle Pomodoro** are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.7.7] — 2026-12-31

**A sixth theme, Pixel city 2: one whole day over the rooftops as you focus.
Pixel city stays, with a livelier afternoon sky.**

### Added

- **A new theme, Pixel city 2.** A focus runs from dawn to midnight: a pink
  dawn, a blue noon, an orange sunset, a violet dusk, a navy night.
  - The sun crosses the sky and sets behind the city, clouds drift, and the
    moon rises. Windows and string lights come on as it gets dark. Birds pass,
    a chimney smokes, the washing comes in, and a cat moves about the roof.
  - A break runs the same day backwards, from night to dawn, without the birds
    and the smoke.
  - The timer text is in the pixel font that Moon phases uses, in plain white.
  - The day/night badge is hidden in this theme: the sun and the moon show the
    same thing.
  - Choose it under **Theme** in the settings. If you use Pixel city, you stay
    on Pixel city.

### Changed

- **Pixel city: the sky changes sooner, and no longer turns grey.** It used to
  stay one flat blue for the first third of a focus and pass through grey on the
  way to sunset. Now the blue deepens from the start and turns violet, then
  pink. The city, the cat, the windows, the evening and the night are as they
  were.
- **Pixel city: the "Ends 15:30" line is easier to read** over the rooftops and
  the lit windows.
- **The timer uses less processor time while it runs.** For Pixel city that is
  about a fifth to a third less in a 25-minute focus, measured on one Mac.
- With reduced motion on, Skip and Reset now change the colours at once in every
  theme but Classic. Until now only Moon phases did.

### Fixed

- **Zooming Obsidian while a session ran could crash its whole window**, if
  Obsidian was first installed a while ago. It could happen in any theme, and in
  earlier versions of the plugin too. The cause is a bug in the older browser
  engine that comes with an old installer, and the plugin no longer sets it off.
  Obsidian's own updates do not replace that engine. Downloading Obsidian again
  from its website does.
- Skipping between a focus and a break of the same length, with the timer
  stopped, left the picture at the wrong end of the day until you pressed
  Start. Adding five minutes and then pressing Reset could do the same. This
  could happen in every theme.
- **Turning the plugin off and on, or reloading it, could open one more timer
  panel each time**, with **Auto-open on startup** on. It did not happen from
  Obsidian's Settings window, only when something else reloaded the plugin.
  Extra panels that are already open stay until you close them.

## [0.7.6] — 2026-12-22

**A fifth theme, Moon phases: a silver pixel-art moon that fills as you focus.**

### Added

- **Moon phases**, a new timer theme. Choose it under Settings → Timer → Theme.
  The picker now reads Classic, Frosted glass, Frosted glass 2, Pixel city, Moon
  phases. Your theme does not change on update.
  - A silver moon in a night sky waxes from a thin crescent to full over a
    focus, and wanes back over a break. The stars come out as it fills.
  - The timer text sits on the moon and takes the opposite of what is behind
    it, so it reads on both sides of the shadow: light on the dark side, dark
    on the lit side.
  - It is night from start to end, and the day/night badge is hidden in this
    theme: the moon shows the same thing.
  - In overtime the text turns plain, with a red clock that is a little smaller
    than in other themes.
  - While a session runs, the hidden clock appears in scan lines, row by row,
    when you hover over the timer or tap it. With reduced motion on, it appears
    without the effect.
  - In the small 150px timer, or with a clock of 100 minutes or more, some text
    may be harder to read.
- **A pixel font for this theme only**:
  [Pixelify Sans](https://github.com/eifetx/Pixelify-Sans), SIL Open Font
  License 1.1. It is built into the plugin, so nothing is downloaded. Our copy
  is cut to basic Latin, with digits of equal width so the clock does not shift
  as it ticks.

## [0.7.5] — 2026-12-12

**Write the focus note while you focus.**
This reverses 0.7.1, which said nothing changes while a focus is running.

### Added

- **Open the note box during a focus.** While a focus runs or is paused, the
  pencil in the timer panel, the command **Add a focus note**
  and the status bar menu entry open the note box for _that focus_. The box
  never opens by itself: no card, no Notice, nothing at the moment time is up.
  It is the same card as before, faces included. Needs **Offer a focus note**
  on and a log folder. With no log folder it shows the hint, as after a focus.
  - Words are kept as typed, on this device, through a restart.
  - **Save** during a focus only marks the words as kept (the card says "Kept
    for the end"). It is not needed: **whatever is in the box when the focus
    ends is saved to that session's line, Saved or not.** An empty box writes
    nothing. The card then opens as it does today, showing the note as saved.
  - If the line is still waiting in the retry queue, the card says "Waiting
    for its line" and the note is written when the line lands.
  - A focus that logs nothing (under a minute, or Reset) carries its words
    into the next focus, so nothing is lost.
  - After a restart in the middle of a focus, **Log it** (and **Log up to
    planned end**) in the recovery dialog also writes the kept note onto the
    recovered line.

### Changed

- **Unsaved words for the last session are now saved to its line when the next
  focus starts.** Before, they stayed as a draft, the card said "isn't saved
  yet", and the next end dropped them. Now they are written quietly, whether
  the card is open or closed with ✕, and the "isn't saved yet" notice is gone.
  If the write can't land yet, it is tried again later.
- **The note box can be written during a focus.** 0.7.1 promised the opposite.
  The panel still shows nothing new on its own, but the pencil, the command
  and the menu now reach the running focus.
- The card's status line is cut with an ellipsis in a narrow card, so the ✕
  stays in reach.
- **The command is now called Add a focus note.** It was **Add a note to the
  last session**, which is no longer true during a focus. The status bar menu
  entry has the same new name. Hotkeys set on the command keep working.

### Fixed

- A focus whose line was written just as Obsidian closed is no longer offered
  by the recovery dialog after the restart, so **Log it** can't log it twice.

## [0.7.4] — 2026-11-30

**The time you have focused on a task, written on the task.**

### Added

- **Add the focus time on the task** (Settings → Tasks, off by default). Each
  focus session you finish adds its active time to the task's line, to the
  nearest minute, as a stopwatch field. Requested in
  [#9](https://github.com/JamieStudio-lab/obsidian-gentlepomodoro/issues/9).
  - It is a setting of its own, separate from **Count pomodoros on the task**.
    With both on: `- [ ] Write docs 🍅 3 ⏱️ 1h 15m ⏳ 2026-12-01`. With the time
    alone: `- [ ] Write docs ⏱️ 1h 15m ⏳ 2026-12-01`.
  - The time starts from when you turn it on. Sessions from before are not
    added, so a task counted earlier shows more 🍅 than its time covers.
  - Turn it off and the time stops growing. It stays on the task. To clear the
    times, use **Remove all** while the setting is still on: once it is off, a
    time that stands alone is your own text, and no tool touches it.
  - With "Split at the switch", a task gets every part of the session that was
    logged for it.
  - While the setting is on, a `⏱️` time you wrote yourself at the end of a
    task, such as an estimate `⏱️ 2h`, counts as its focus time and is added
    to. While it is off, no count, Repair or Remove moves it or deletes it.
    A `⏱️` inside the task's own words is always left alone. Only the exact
    forms the plugin writes are read: `⏱️ 45m`, `⏱️ 2h`, `⏱️ 1h 15m`.
  - Check, Repair and the Remove tools treat the time as they treat the count.
    They reach a time that stands alone only while the setting is on.
  - As with the count, the time is part of the task's name in the daily log. A
    query that groups sessions by task name and strips `🍅 N` needs to strip
    the `⏱️` field too.

## [0.7.3] — 2026-11-29

**Close the focus note card, and review every logged day in one place.**
**Fix a logged session** is now **Review sessions**.

### Added

- **A ✕ on the focus note card** in the timer panel. It closes the card and
  keeps everything: the words you typed, the face and the saved note stay, and
  nothing is said about it. The next focus you start closes the card as before,
  and the next session that ends opens it again. The card in the window has no
  ✕, because that window already closes.
- **A note row** takes the card's place when it is closed, while **Offer a focus
  note** is on. It holds the linked task's **Last time** note as before, or just
  the words **Focus notes** when there is none. Two small buttons sit at its
  right: a pencil that opens the card again for the last session, and a list
  that opens **Review sessions** (on the day of the note shown, when there is
  one). Closing the card moves keyboard focus to the pencil.
- **Review sessions** shows one logged day at a time:
  - A date bar with ‹ and › to step between logged days, a **Latest** button,
    and the date, which opens a calendar.
  - The calendar lets you press only days that have a log. Each logged day
    wears a thin ring that fills with its focus against that day's goal (two
    hours when it has none), orange for a short day, turning blue as the goal
    is met; a met goal is a full, slightly bolder ring. Hover a day for its
    time and goal. A **Today** button jumps to today. Press the month's name
    to choose a month and year: the years are pills, and each month shows a
    tiny chart of its days and its total focus time. Months and years without
    logs can't be pressed.
  - A line for the day ("5h focused · goal 3h met"), the sessions, breaks and
    notes, with a thin meter in the rings' colours. **With notes** shows only the sessions that
    have one.
  - One row per session: times, length, task, a **skipped** tag, and its note.
    Each row shows a warning when **Check log** would flag that line (a total
    that doesn't add up, an overlap, a session of over 12 hours of active time,
    and so on).
  - **Add a note** or the pencil edits a note right in the row: three faces, a
    box, **Cancel** and **Save** (**Update** when there is a note).
    **Ctrl+Enter** (**⌘ Enter** on a Mac) saves. Empty both and Save takes the
    note off. A note over 500 characters is refused, not cut, and your words
    stay. If the editor holds unsaved words, you can't switch day, use the
    other buttons or press Escape until you save or cancel; the dialog says
    "Not saved".
  - **⋯** on a row has **Edit times or task** (the form you had in Fix) and
    **Delete** (asks first).
  - **Add a session** at the bottom adds one to the day shown. **Open this
    day's log** opens its file; if the day has no file, the dialog stays open.
  - Keys: ← and → step between days when no box has focus. In the calendar,
    arrows move between logged days, Page Up and Page Down change month, and
    Enter picks. Escape closes the calendar, then the editor, then the dialog.
  - The date bar and the bottom buttons stay in place while a long day's
    sessions scroll. A row's buttons (**⋯**, the pencil, **Add a note**) show
    when you point at the row or tab into it, and always on a touch screen. A
    break is one short, muted line. A session that can't hold a note has a
    small info button that says why.
  - A total that doesn't add up is said in plain words ("Logged 2h 30m, but
    the times add up to 25m.") with a **Fix** button that opens the form.
    **Check log** keeps its own wording.
  - The day updates by itself when its log file changes while the dialog is
    open. Opening, switching day, the calendar, the editor and deleting all
    move softly, and none of it moves when your system asks to reduce motion.
- **A Review sessions row** on the settings' Daily log page, after **Open
  today's log**, with a **Review** button.

### Changed

- **Fix a logged session is now Review sessions.** It is the same command, so a
  hotkey you set for it keeps working. It opens on the newest logged day, or on
  today when there are no logs. The old list of one day's sessions is gone. A
  note changed here is saved quietly, with a short line in the dialog instead of
  a notice.
- **The session form** (Add a session, and Edit from a row) is shorter. Date,
  start and active minutes share one line, with a date picker and a time
  picker. A line under them shows when the session ends, worked out the way the
  log line is written. Task and Status are hidden for a break. **Delete** sits
  at the left, apart from **Cancel** and **Save**.
- **The Task button in the session form** cuts a long task name with "…", so
  the dialog no longer scrolls sideways. Hover shows the full name.
- **One look for the same control.** The three faces in the focus note card
  and in the session form's note box are round chips, as in Review sessions
  (they were wide buttons). On a phone the card is a little shorter. The small
  icon buttons (pencil, list, ✕, ⋯, ‹ ›) share one round shape and one focus
  ring. The section labels and hint lines in the timer panel's settings are a
  step darker, for contrast.
- **Touch sizes.** In Review sessions on a phone or tablet, the note editor's
  **Cancel** and **Save** and a row's **⋯** and pencil are 44px tall, and
  **Fix**, the calendar's **Today** and its year pills are at least 36px.
- **The task list in the session form** fits an old session better. It also
  offers tasks finished up to 30 days after the session's date, marked as
  done. The session's own task is always first, marked **Current**. Each row
  shows the task's note and date, and typing matches the note's name too. When
  a tasks folder is set, this list reads from it whatever the task source
  setting is. The timer panel's own list is unchanged.
- A session logged in a file named in another script's digits can be read, but
  changes to it are refused ("line changed") until **Convert old log lines**
  renames the file.

### Fixed

- **Tasks in notes saved with Windows line endings (CRLF)** were hidden from
  the task list, all but the note's last line. They are listed now, in the
  timer panel and in the session form. The per-task 🍅 counter and its Repair
  and Remove commands reach those tasks too, and keep the note's line endings.

## [0.7.2] — 2026-11-14

**Change a focus note on any session from Fix a logged session, and play music
with the timer panel in its own window.**

### Added

- **A focus note box in Fix a logged session.** Under **Status**, the dialog now
  has the card's three faces and box, so you can add, change or remove the note
  of the session you opened, not only the last one. Empty both and **Save** to
  take the note off. **Ctrl+Enter** (**⌘ Enter** on a Mac) saves from the box.
  A note over 500 characters is refused with a message, and your words stay in
  the box. A box you don't touch leaves the note exactly as written.
- The box shows while **Offer a focus note** is on, or when the session already
  has a note, so a note can be changed with the setting off.
- **Which sessions can hold a note** hasn't changed. A session logged before
  0.7.0 has no `Session` field, and the plugin never adds one, so Fix says it
  can't hold a note. A session split at a task switch keeps its note on its last
  part, and Fix says so on the earlier parts.
- Deleting a session that has a note says the note goes with it.

### Fixed

- **Music didn't work with the timer panel in a pop-out window.** ▶️ only ever
  said the player hadn't loaded, because the plugin listened for the player on
  the main window. It now listens on the window holding the player, and runs its
  fades on that window's timers, so a fade doesn't crawl while the main window is
  covered.
- **Moving the panel** reloads the player, to another window or within one (say,
  from the main area to a sidebar). That used to leave it showing ⏸ with no sound,
  and the next ▶️ played from the top and overwrote your place. The music now stops
  cleanly, ▶️ comes back, and pressing it resumes where you were. A ▶️ pressed in
  the moment the player is reloading gets a notice asking you to press it again.
- **Timer sounds could start late or crackle** after coming back to Obsidian from
  another desktop or a covering window. The sounds now use a larger audio buffer,
  and the plugin wakes its sound output when the window comes back into view, so
  the Start drum and the end sound play on an output that is already running.
  When an end sound is going to play, the output is also started, silently, two
  seconds before the session ends.
  Bluetooth headphones that have gone to sleep can still clip the first moment
  of a sound; that part is the headphones'.

## [0.7.1] — 2026-11-05

**An optional focus note after each focus session, and the Low / Mid / High
buttons no longer take Obsidian's button fill.**
The note is off until you turn it on, and nothing changes while a focus is
running.

### Added

- **A focus note** (**Offer a focus note**, on its own **Focus note** page in
  the settings, and under **When focus ends** in the timer panel's gear panel;
  off by default). After a focus
  session ends and its line is in the log (Stop, Skip, or time up), a small
  card under the task button asks how it went: three faces (**Rough**,
  **Okay**, **Good**) and a box for a few words. The box's hint changes with
  the face (_What got in the way?_, _What would make the next one easier?_,
  _What went well?_). Your keyboard's dictation works in it. **Save** puts the
  note on that session's line (the button reads **Update** once there is
  one); **Clear** takes it off, and asks first. The card shows nothing while a
  focus runs, doesn't ring or take focus when it appears, and stays until the
  next **focus** session starts. A focus that ends in under a minute writes no
  line and so gets no card, but it still closes the one before. Words you
  haven't saved stay on the device, and a notice tells you when the card goes
  away with them. With no log folder the card only says to set one.
- **The note is stored as one more field, `Note`, last on the line**, after
  `Device`. It is `smile`, `meh · stuck on the second paragraph` or just
  `stuck on refs`: one of `frown`, `meh` or `smile`, then `·`, then your
  words. It is written after the session, on a focus line that has a
  `Session`, and on the **last** line of a session split at a task switch.
  Never on a break. Words alone that read like a face (`meh`, `smile · fine`)
  are saved as that face. Saving cleans the words so they can't break the
  line: a `[[link]]` keeps only the text it shows, other `[` and `]` become
  `(` and `)`, `::` becomes `:`, line breaks become
  `/`, `#` becomes a look-alike `＃` (so it isn't a tag), `%%` becomes `%`,
  🍅 and ☕ are dropped, and it is cut to 500 characters, in the box too, so
  you see what was kept. A note is in your log in plain text.
- **Ctrl+Enter (⌘ Enter on a Mac or iPad) saves the note** from the box, the
  same as pressing **Save** (and, like it, only when there is something to
  save). Enter and Shift+Enter still make a new line. It is ignored while an
  input method is composing, so a candidate can be confirmed with Enter, and on
  key repeat. The Save button's hover text names the shortcut. In the timer
  panel the shortcut takes over Obsidian's own Ctrl/⌘+Enter hotkey ("Open link
  under cursor in new tab") while you type in the box; your own hotkey on that
  chord does not run there.
- **A "Last time" line under the task button**: the linked task's newest focus
  note from the last 30 days, with its face and words (two lines; the whole
  note on hover), labelled _Last time · today_, _yesterday_ or a date. It shows
  only with **Offer a focus note** on, the task picker shown, a task linked and
  a note found, and not while the note card is showing in that panel. A task
  with a 🆔 is matched by it; one without, by its note and name, so editing
  the task's text loses its earlier notes. It reads the log only when the task,
  the day, a saved note or a daily log file changes, never on the timer's tick.
  The face sits in a small round chip, the same colour for every face, with the
  label and the words beside it.
  **Show “Last time” under the task**, on the Focus note page (on by default),
  turns it off while keeping the card.
- **A Focus note page in the settings**, after Daily log: the note's switch,
  the Last time switch, and an **Open** button for the last session's card
  (the command's own rule: only while the note is on). Its row warns when the
  note is on and no log folder is set.
- **The note card and the Last time line take turns gently.** When a focus
  starts, the card fades and folds away, and then the line opens and fades in
  where it was; when a session ends, the other way round. They never overlap,
  and what sits below them glides rather than jumps. A note that changes while
  the line is showing dips out and back. With your system's reduced-motion
  setting on, and as the panel opens, they change at once.
- **Add a note to the last session** — a command, and an entry in the status
  bar's menu, for when the card is gone or the panel is closed (a phone). It
  opens the same card in a window, for the session you just logged on this
  device (today's or yesterday's), or the newest focus line in those two days'
  files. Both are hidden while the setting is off.
- **A Note column** under **Log tables** → **Columns**, off by default: add it
  from **Add a column**. It shows the whole value, face word included.
  Dataview reads a note as the type it looks like, so one that is exactly a
  number, a date, a duration (`45 min`), `true` or `false`, or a comma list
  shows that way, and `"quoted"` loses its quotes. A note of just `null` shows
  as the word. No row is dropped for it.
- **`face` and `note` in the read API**, after `device`: `face` is `frown`,
  `meh`, `smile` or `null`, and `note` is the words without the face, or
  `null`. `null` too on a line without `Session`, and on a break. The API stays
  version 1.
- **Two columns at the end of Export sessions**, `face` and `note`, after
  `logFile` (the JSON Lines objects gain the same two members). They are
  empty on a break and on a line without `Session`.

### Changed

- **`Note` is now the last field a focus line can carry**, after `Device`. A
  pattern of yours anchored on `Device` being last stops matching a line that
  has a note. One that reads a field by name (`Device::\s*…`) still works.
- **Fix a logged session** keeps a line's note as written, whatever else it
  changes (the task, the times, the length, skipped), and takes it off when
  you make a focus a break.
- The settings page **Sounds and notifications** describes the note in its
  line.

### Fixed

- **The Low / Mid / High buttons in the timer panel took Obsidian's button
  fill and shadow** on the ones not selected, on every device (white on a
  phone), and an iPad's button padding. They are transparent again, with the
  selected one filled, as drawn. A keyboard focus ring no longer adds a
  shadow.

## [0.7.0] — 2026-10-30

**Each log line now says how its session began and ended, the settings can
copy a ready-made Dataview table or export your sessions to a file, and on
Obsidian 1.13 the settings open on a short list of pages.**
Update every device that logs. Lines are longer and `Overtime` is no longer
the last field on a focus line, which matters only to your own queries or
scripts that anchor on the end of a line — see the second entry under
**Changed**.

### Added

- **Ten new fields at the end of the lines the timer, a recovery or Add a
  session writes**, after `Overtime` (focus) or `Type` (rest), in this order.
  Five are on every such line (`Session`, `StartedBy`, `EndedBy`, `Planned`
  and `Offset`); the rest only when they apply. The ten fields before them
  are written exactly as in 0.6.9.
  - `Session` — an ID like `s7k2m9qx4w`: `s` and nine characters. The lines
    of a session split at a task switch share it.
  - `StartedBy` — `start`, `auto` (the one before ended and this one began by
    itself), `reset` (you pressed Reset while the timer ran, which threw that
    session away and began this one) or `added`.
  - `EndedBy` — `time-up` (the time ran out and the next session began by
    itself), `stop`, `planned-end` (Stop's **End at planned end**), `skip`,
    `recovered`, `recovered-planned-end` (the startup's **Log it** and **Log
    up to planned end**) or `added`.
  - `Planned` — the timer's plan when it ended, in seconds, any +5 or −5
    included: what `Overtime` is counted past. `Scheduled` is unchanged, the
    length in your settings when the session began.
  - `Cycle` — a focus's place in the long-break cycle, 1 up to **Focus
    sessions before a long break**; the long break follows the focus whose
    `Cycle` is that number. Only on a focus that counted (time up or Stop):
    none on a break, a skipped, recovered or added session.
  - `Offset` — minutes east of UTC when it began, like `-300`.
  - `OffsetChange` — minutes the clocks moved while it ran. Only when it
    isn't 0, which is only across a clock change.
  - `Slept` — seconds, about how long the computer slept while the timer
    was running: the sleep that made it pause (a sleep while you had paused
    it yourself isn't counted). An estimate: it can hold up to about a
    minute awake at either end, and a sleep of under about 10 minutes isn't
    recorded. Not
    on a session that ended at its planned time while the computer slept
    (the next one starting on its own): that sleep counts as focus. Only
    when above 0.
  - `Dropped` — seconds of active time a planned end left out, so the
    session's `Total` plus `Dropped` is what the timer measured (a split
    session's `Total` added up over its lines). Only after Stop's **End at
    planned end** or the startup's **Log up to planned end**, which now write
    the same numbers, and then on the last line of a split session.
  - `Device` — this device's name, when you have typed one.
- **Old lines are never filled in.** A line from before 0.7.0, one a device
  still on 0.6.9 wrote, and one **Convert old log lines** rewrote have none
  of these, and nothing adds them afterwards — not Convert, not **Fix a
  logged session**, not this update. On a line that has `Session`, a missing
  `Dropped` or `OffsetChange` means 0, a missing `Slept` means the timer
  paused for no sleep (a session that ended at its planned time while the
  computer slept, with the next one starting on its own, has none: that
  sleep counts as focus), and a missing `Cycle` means
  the session moved no long-break count; on a line without it every one of
  them is unknown. A session 0.6.9 left unfinished and 0.7.0 then logs from
  the question at startup has none.
- **A Log tables page in the settings** (a group, right after Daily log,
  before Obsidian 1.13). The
  plugin draws nothing in your notes: four **Copy** buttons give you code for
  the Dataview plugin, with your log folder filled in, to paste into any note
  and change as you like — **Copy sessions table**, **Copy sessions table for
  DataviewJS** (which reads the log files itself, so it runs with the plugin
  off), **Copy daily totals** and **Copy time by task**. You choose the
  sessions table's **Columns** (the columns in the table, in order, each
  with ↑ / ↓ and ✕, and under them **Add a column**, a button for each of
  the others, 18 columns in all — one added goes at the end, and at least
  one stays; with
  **Simple** and **Detailed** buttons to start from), **Days** (this note's
  day, today, the last 7 or 30 days, or all), **Sessions** (focus only, or
  with breaks), **Include skipped focus** and **Order**, and **Show the
  code** previews it. A line from before 0.7.0 shows `-` for what it doesn't
  have (`Planned` never falls back to `Scheduled`). The code keeps your **Day
  starts at** hour, leaves out any note in the log folder that isn't a daily
  log or a note of your own in a log file, counts every line the daily goal
  counts once it is in the new format (a line **Convert old log lines**
  rewrote from a log older than the `Type` field has none, and is counted;
  a line not yet converted Dataview can't read at all), counts a split
  session once in the totals and in time by task (on 0.7.0
  lines, which carry a `Session`), and, if the system refuses clipboard
  access, shows the code in a window to copy by hand. The ↑ / ↓ / ✕ buttons,
  the **Add a column** buttons and **Show the code** work from the keyboard on
  every Obsidian the plugin runs on, a screen reader is told what each change
  did, and a double click on ✕ or on an add button counts once.
- **This device's name** (Daily log): optional, written as `Device` on what
  this device's timer logs, to tell your devices apart. It is kept on that
  device only, never in the settings file, so a name typed on the laptop
  doesn't reach the phone. 🍅, ☕ and `#` are taken out and it is cut to 40
  characters when a line is written, and a note under the row shows the
  written form when it differs. **Add a session** writes no `Device`.
- **Export sessions** — a command and a button under Daily log. A dialog asks
  for the days (last 7 or 30 days, this or last month, this year,
  everything, or dates you type), focus only or with breaks, CSV or JSON
  Lines, and a folder you type (`Pomodoro exports` until you use another).
  It saves a new file named like
  `gentle-pomodoro-sessions-2026-09-23-to-2026-10-22-091500.csv`, with a
  number added if that name is taken, reading the log the way a template
  does and never changing it. It never overwrites a file it can see; a file a
  sync drops there between Obsidian's own check and its write can be replaced,
  so the file is read back once and a notice warns you if it isn't what was
  written. The CSV has a byte order mark (Excel reads accents), CRLF line
  ends and a header; its columns are fixed, with new ones added at the end.
  Text cells that start like a formula (`=`, `+`, `-`, `@`, a tab or a
  carriage return) get a `'` in front. The vault's top level and hidden folders are refused, and so is
  a folder Obsidian can't save the file in on every device — a name with
  `:`, `*`, `?`, `"`, `<`, `>` or `|`, or a new one that ends with a dot or a
  space or is a name Windows keeps (`CON`, `AUX`, `NUL`, …) — in the dialog,
  before anything is written.
- **The read API gains ten session members**, `sessionId`, `startedBy`,
  `endedBy`, `planned`, `cycle`, `offset`, `endOffset`, `slept`, `dropped` and
  `device`, read from the fields above. They are `null` on a line without
  `Session`, none worked out afterwards. The API stays version 1; nothing it
  gave before has changed.
- **Check log looks at the new fields**, on lines that have them: a `Slept`
  longer than the line's pauses (on a break, which lists none, its time less
  its `Total`), and a `Cycle` on a break or a skipped focus.
  These are what a device still on 0.6.9 leaves stale when it fixes a 0.7.0
  line. It changes nothing.
- **Add a session** writes `Session`, `StartedBy` and `EndedBy` (both
  `added`), `Planned` (the length you gave) and `Offset`, and no `Cycle`,
  `Slept`, `Dropped` or `Device`. **Fix a logged session** keeps the new
  fields as written, except what the fix makes untrue: a new length counts
  `Overtime` past `Planned`, a new start or length takes out `Slept` and
  `Dropped`, and making a focus a break or skipped takes out `Cycle`.
  `Offset` and `OffsetChange` stay as written, so a fix that moves a start,
  or changes a length, across a clock change leaves them an hour out. A line
  without them gets none.

### Changed

- **On Obsidian 1.13 and later the settings open on a short list of pages**
  — Timer, Status bar (computers only), Sounds and notifications (Sounds on
  phones and tablets), Music, Daily log, Log tables and Tasks — each showing
  its current value (the theme, the two end-of-session sounds, how many music
  links, the log folder, the table's columns and days, where the task picker
  looks), with a warning sign on Music for a link that isn't a YouTube link
  the player can use and on Daily log for a folder the log's commands can't
  list. Obsidian's settings
  search still finds every setting, and opens its page. The settings are the
  same ones; only where they sit is new. Before 1.13 they stay on one page, in
  the pages' order, so **Long break** and **Daily focus goal** now come right
  after **Timer appearance**, and **Status bar** after them. Leaving the
  Sounds page stops a sound you are previewing, as closing the settings does.
- **For your own log queries and scripts: lines are longer, and `Overtime`
  is no longer last.** A focus line is about 108 characters longer (a break
  about 92; more with a device name). The ten earlier fields, their order
  and their values are as in 0.6.9, so a pattern that reads a field by name
  (`Overtime::\s*(\d+)`, `Total::\s*(\d+)`) works on every line. One
  anchored on `Overtime` being the last field (`\[Overtime:: \d+\]$`) no
  longer matches new lines. None of the new names ends with an older
  field's name (`OffsetChange`, not `EndOffset`), so a greedy `.*Total::`
  can't read a new field by mistake, and none is `Day` or `Date`, which would
  replace Dataview's own `file.day` for the whole file.
- **Update every device that logs.** A device still on 0.6.9 writes lines
  without the new fields, and when it fixes a 0.7.0 line it keeps them as they
  were, even if the fix made one untrue. Check log points those out.
- **`Offset` shows roughly where you were, and `Device` names a machine.** If
  you publish your log folder or push it to a public repository, they go
  with it. There is no switch for `Offset` — it is on every new line — but
  `Device` is written only when you type a name.
- The README's two example queries are replaced. They counted any note in the
  log folder that quoted a log line, and had never been run in Dataview. The
  new ones take your folder, filter on the daily log's file name and date,
  count a focus line Convert rewrote without a `Type`, read each list item
  as `s`, and run in Dataview 0.5.68 in the plugin's tests.

### Internal

- **Dataview's own engine runs the copied code in the tests.** A copy of
  Dataview 0.5.68's `main.js` (MIT, with its licence, 1.3 MB) sits under
  `tests/fixtures/dataview`; it isn't part of the plugin you install. A suite
  parses made-up day files with Dataview's own worker and runs every table
  the settings can make through its real query parser and evaluator, and the
  DataviewJS tables through its inline API, holding each to the row count and
  order worked out apart from Dataview. Dataview drops a row whose cell fails
  without a word, so a table that quietly shows fewer lines is the failure it
  looks for. The copy is excluded from prettier, eslint and `tsc`, kept
  byte for byte (`.gitattributes`), and `.gitignore` lets it through.
- **A log line is still formatted and parsed only in `logLine.ts`**, which
  also reads the new fields once (`readLogTail`) for the API, Check log and
  Export, so the three can't read one line three ways. The tests fail any
  other source that names a new field followed by `::`, and any new field
  whose name ends in an older one or is `Day` or `Date`.
- The long break is decided from the same number the line's `Cycle` is,
  with the setting read once, so the two agree even when the settings file
  was edited by hand or the setting changed while the session was being
  logged.
- 2188 → 2616 tests, 36 → 40 files. Every rule added was broken on purpose
  to see a test fail: over 600 breakages, all caught except a few that
  change nothing a user can see.

## [0.6.9] — 2026-10-08

**The daily log has a new line format, which Dataview can read.** It is
breaking only for your own queries or scripts that find the log's fields by
the `|` between them — see the first entry under **Changed**.

### Added

- **A Daily log group in the settings**, with everything about the log in one
  place: the log folder (moved here from **Display & behavior**), the three
  new choices below, and buttons for **Open today's log**, **Check log**,
  **Convert old log lines** and **Refresh task names**.
- **Open today's log** — a command, a settings button, an entry in the status
  bar's menu, and on phones and tablets a tap on today's total in the timer
  panel. It never makes an empty file: with nothing logged yet today, a notice
  says so.
- **Check log** — counts the lines still in the old format and points out
  anything that looks wrong: a Total that doesn't match its own times,
  sessions that overlap, a session over 12 hours, an end before its start, one
  🆔 logged under different names, and a 🆔 on more than one task line when
  none of those lines, or more than one, is open. It changes nothing; the
  details are in the developer console.
- **Convert old log lines** — rewrites lines from before 0.6.9 in the new
  format, every start, end and total kept. It shows exact counts and asks
  first, writes only the files that change, and a second run changes
  nothing. On the way it tidies
  what early versions left in task names (a broken character, a priority
  emoji, a 🆔, which moves to its own ID field, brackets or `::` in a name),
  takes a checkbox off the front of a session line, writes dates in other digits
  with 0-9, and renames a log file whose name used other digits. When that
  day already has a 0-9 file, it merges the old file's lines into it instead,
  each session where its start time belongs, and then moves the old file to
  the trash (your own trash setting) — only once the merged file is written,
  so a merge that fails leaves both files as they were. Check log and the
  dialog list each merge with its number of lines. Lines it can't read stay
  as they are and are listed in the developer console.
- **Add a session** — log a session you did away from the timer: focus or
  break, task, date, start, length and status. It goes into that day's file in
  time order, and adds no 🍅.
- **Fix a logged session** — pick a day and one of its lines, then change it or
  delete it. If the line changed meanwhile, nothing is written; a change that
  would move it to another day asks you to delete it here and add it there.
  On the night the clocks go back, a session in the repeated hour is read in
  the passes its own total fits — a pause across the moment the clocks go back
  included — and a new start in the pass the line's start was in, so moving its
  start moves its end and its pauses by the same amount.
- **Day starts at** (midnight to 6:00), for night owls: a session that starts
  before this hour counts for the day before — in its log file, today's total,
  the goal notice and the long-break count alike. Midnight by default, so
  nothing moves unless you choose.
- **Task switch** — what the log does when you pick another task during a
  focus. By default the whole session still goes to the last task. **Split at
  the switch** writes a line for each task instead. A part under a minute
  joins the next part, or the one before it if it is the last, and the 🍅
  goes to the task linked at the end, even when its part was too short for a
  line.
- **Ask about long sessions** — when you stop a focus that ran 6 hours or more
  _and_ past its planned end (a timer left running overnight), you choose
  **Keep it all** or **End at planned end**. Closing the dialog cancels the
  Stop. Off, 2, 4, 6 (the default) or 8 hours.
- **An unfinished session is offered back.** If Obsidian quits, crashes or
  updates mid-session, the next start asks: **Log it** (up to where the timer
  was last seen running) or **Discard**. A focus that ran past its planned end
  for as long as **Ask about long sessions** asks about also offers **Log up
  to planned end**, which logs it as Stop's **End at planned end** would.
  Close the dialog to be asked again next time. The session is kept on that device only, never in the synced
  settings file. A quit or a crash on a computer loses at most a minute; a
  phone that closes Obsidian in the background ends the session at about when
  it was locked or left, however long it stayed away.
- **Focus lines record `Overtime`**: the active time past the planned end, in
  seconds.
- **Each day's log keeps that day's goal.** Today's log file gets the daily
  goal as a property at its top, `goal_minutes: 120`: written when the timer
  logs a session, and again a moment after you stop changing the setting, so
  a goal changed after the day's last session is recorded too — in the file
  of the day you changed it on, even when Obsidian is closed or your phone
  locks a moment later (the change is kept on that device, and the next start
  writes it if that is still the same day; once the day is over it is let go
  and that day keeps the goal it has, since a late write could reach the file
  before Obsidian Sync brings in another device's change, and Sync's merge of
  two numbers can garble the goal). That update goes to the day's file only if it exists;
  none is made for a goal, and a day whose file is first written after it
  ended — its only session ran past midnight — gets the goal as it is set
  then. With the goal off, the property is taken out of today's
  file (and its block of properties with it, when nothing else is in it), so
  that day reads as one with no goal, never the number it had before. An
  earlier day's file is never otherwise changed, so a review of an old day
  still shows the goal it had. Properties
  you keep there are read as Obsidian reads them, so the goal goes in among
  them, never as a second block. The property doesn't change any line, so
  queries and scripts that read the lines read them as before.
- **A one-time notice after you update**, only when your log still holds
  lines in the old format: it says where **Convert old log lines** is, and
  that **Check log** counts them first and changes nothing. The plugin looks
  once, at the first start after updating, through the daily log files in
  your log folder (counting the lines Convert would rewrite, as Check log
  does); a new install or a reinstall, which keeps your logs, looks once too.
  With no log folder set, one Check log can't list, or no log file in it yet
  — the logs still syncing to that device, say — it waits until there is one.
  An older version still open on another device can make it look once more.
  Nothing is written to the log.
- **A read-only API for your own templates**, so a `dataviewjs` review no
  longer needs its own copy of the log's format:
  `app.plugins.plugins["gentle-pomo"]?.api` (version 1: `dailyGoalMinutes()`,
  `dayStartHour()`, `logPath(date)`, `getDay(date)` and `getDays(from, to)`,
  at most 400 days). `getDay("2026-10-04")` and
  `getDays(from, to)` give each day's sessions as the plugin reads them (both
  line formats), its focus total as the daily goal counts it, and its goal —
  the setting for today, the goal its file recorded for an earlier day, or
  nothing for a day logged before 0.6.9, so a template can fall back to its
  own. It never writes anything, and it is versioned. See "Reading your log
  from templates" in the README.

### Changed

- **BREAKING for your own log queries and scripts: the log's line format.**
  Lines are now
  `- 🍅 Focus [Task:: …] [Start:: …] … [Total:: 1500] [Status:: finished] [Type:: focus] [Overtime:: 0]`
  instead of `- 🍅 Focus | Task:: … | Start:: … | Total:: 1500 | …`, from which
  Dataview read nothing although the README said it could. The field names,
  their order and the values are unchanged; `Overtime` is new at the end of
  focus lines. A pattern for a number or a fixed word (`Total::\s*(\d+)`,
  `Status::\s*cancelled`) still works. A pattern that ends a text value at a
  `|` or at the end of the line (`[^|]+`, `.*`) must also stop at `]` —
  `Task::\s*(?:…|([^|]+))`, on a task with no note, takes the rest of a new
  line — and one that splits a line on `|`, or looks for `| Key::`, reads
  only the old lines. Your existing logs are not touched: the plugin reads
  both kinds, and **Convert old log lines** brings the old ones over when
  you're ready — a notice after you update says where it is, if your log has
  old lines.
- **A session shorter than a minute is no longer a session.** Stop, Skip or
  the time running out after less than a minute of active time — almost always
  a mis-click — writes no line, adds no 🍅 and doesn't move the long-break
  count. The timer still moves on to the next session.
- **Reset throws the session away**: no line, no 🍅, no step of the long-break
  count. Running, a fresh session starts at that moment; paused, the timer
  goes back to full and stops. Before, the log kept the old session and the
  next Start carried on with it, old start time and hours-long pause included.
  A task you ticked off during the session, or whose note you deleted, is
  unlinked then, as when a session ends — so the fresh session isn't logged
  to it. To end a session and keep the time, use Stop or Skip.
- **On a computer, sleep is no longer counted as focus.** When the computer
  sleeps for more than 10 minutes with the timer running, the timer pauses
  where it stood when it went to sleep, the log records the pause, and a
  notice says how long was not counted. Two exceptions: if the session's
  planned end passed during the sleep and the next session starts on its own,
  the session ends at its planned time and the next one starts when the
  computer wakes; and a session the computer slept on before it had really
  begun (an auto-started one, the lid closed at once) is thrown away and the
  timer waits at full length. Phones and tablets keep timing through a lock or
  the app in the background, as before.
- **A session that ends by itself ends at its planned time.** With auto-start
  on, a session whose end the app noticed late — a covered window, a computer
  that slept through it, a phone holding the app — was logged up to that late
  moment, sometimes a whole night; it now ends at its planned end, and the
  next session starts when the app notices.
- **Task names in the log are tidied so the line stays readable**: a link
  inside a name becomes its text, square brackets become round ones, and `::`
  becomes `:`. Tags are kept, so a session can still be sorted by area.
- **Dates and log file names are always written with the digits 0-9**,
  whatever language Obsidian is in. In Arabic, Persian, Bengali or Nepali they
  used that language's digits, which queries could not read, and changing the
  language mid-day started a second file for the day. On the day you update,
  today's total still counts the file named the old way.
- **Renaming a linked task waits until you stop typing** (about 3 seconds)
  before it rewrites past lines, instead of rewriting them at every save while
  you type. It now changes only lines whose link leads to that task's note,
  keeps each line's own tags, and is not set off by a change to a Tasks field
  or to spacing alone.
- **Refresh log task names by ID asks first**, with the number of lines and a
  few examples, and leaves alone a session from before its task was created (a
  reused 🆔). When a 🆔 is on more than one line, a session keeps the name of
  the copy it is logged under, and one under no copy's name takes the name of
  the one copy still open; with none open, or two, it is left alone. It says
  what it left alone.
- **Changing the focus or break length during a session** now applies to the
  next session; the one under way keeps its length. Before, the meter and the
  sky jumped while the session still ended at its old time.
- The log folder setting now says that leaving it empty keeps no log, and with
  no folder set today's total says so — in the timer panel, and on the desktop
  in the status bar's hover text. It drops spaces
  around the name, refuses the vault's top level (`/`), uses an existing
  folder's own capitals when you type them differently, and reminds you that
  logs already in the old folder stay there.
- If you add words after the counter's `🍅 N` (Edit Task puts them there), the
  counter now reads that marker as your text and starts a new count beside it
  on the next session — it can't tell those words from a `🍅 N` you typed
  yourself. Nothing is deleted; remove the old marker by hand if you like.

### Fixed

- **The opt-in 🍅 counter now counts every session on a task without a 🆔.**
  It found such a task by its text, and its own `🍅 N` changed that text, so
  it counted the first session and then silently stopped. Tasks with a 🆔
  were not affected. The same fix brings back two things for those tasks:
  ticking the task off unlinks it again, and the task picker keeps its tick
  and its **Linked task** entry after a count.
- When a recurring task leaves done copies **above** the open one (the Tasks
  setting "Next recurrence appears on the line below"), the counter now counts
  the open task, not a done copy with the same text.
- Your daily log is unchanged: a task keeps the name it was linked by, so the
  count never renames it there or on the **Current task** button.
- **A task with a 🆔 is no longer renamed by its own count.** With the counter
  on, every finished session took the new `🍅 N` into the task's logged name
  and rewrote every past log line for that task, in every daily log, to the
  new number. A change that is only the count — the counter's, one synced from
  another device, or the count removed — now keeps the name. A real rename
  still updates your logs, and so does **Refresh log task names by ID**, which
  now leaves the count alone too. A `🍅 N` you typed inside a task's text is
  still part of its name. Log lines already rewritten keep the name they have.
- **The 🍅 counter no longer rewrites a `🍅 N` you typed into a task.** It took
  the first `🍅 N` on the line as its count, so the first counted session
  turned `Buy 🍅 2 kg ⏳ 2026-10-01` into `Buy kg 🍅 3 ⏳ 2026-10-01`: your text
  lost its `🍅 2` and the count started from your number. Now your text stays
  as it is and the count starts at 1 beside it:
  `Buy 🍅 2 kg 🍅 1 ⏳ 2026-10-01`. Tasks with and without a 🆔 alike.
- The 🍅 recovery actions had the same blind spot: a `🍅 N` you typed in front
  of the counter's marker hid that marker from **Check**, **Repair**,
  **Remove** and **Remove all**. They now find it.
- **Repair**, **Remove** and **Remove all** no longer move or delete a `🍅 N`
  you typed in the task's own text: after an emoji the Tasks plugin also uses
  (`Fix ❌ login, then 🍅 2 ✅ tests`), glued to a word (`复习🍅2`), or followed
  by a closing bracket or `**`.
- **Remove all** now also removes a counter marker with a tag right behind it,
  which is where the Tasks plugin moves your tags when it rewrites a line —
  for example when you tick the task off.
- **The 🍅 counter no longer deletes a note in brackets after a `🍅 N` you
  typed** (`Call mum 🍅 2 (Sunday)`). It read any `(…)` there as part of an
  old marker format; now only a date in brackets is, which is all that format
  ever held.
- **Tasks' other date emoji — ⌛ for scheduled, 📆 and 🗓 for due — now count as
  Tasks fields.** The counter wrote its marker after them, which hid the date
  from the Tasks plugin (the same breakage as GitHub issue #2); it now writes
  it in front, and **Repair** moves a marker that sits after such a date. A
  count written by an earlier version after one of these emoji is still found.
- **The counter no longer splits a tag with an emoji in it** (`#✅done`,
  `#📅meeting`) when it writes its count; it used to write it inside the tag.
- **Check, Repair, Remove** and **Remove all** now also reach tasks the Tasks
  plugin has cancelled (`[-]`) or marked in progress (`[/]`).
- A line with two counter markers (after a sync merge, or an edit) is settled
  in one run: the count is the first one's, the counter and **Repair** leave
  one marker, **Remove** deletes the misplaced ones (a correctly placed one
  stays), and **Remove all** deletes them all. The
  confirmation dialogs now count markers rather than lines, so their numbers
  are exact, and a second run finds nothing.
- **A task without a 🆔 is still recognised after the Tasks plugin rewrites its
  line** — when you tick it, edit it, or the next recurrence starts — even
  when that moves its tags, ⛔ or 🏁 fields, or writes 🗓 back as 📅. Before,
  the timer lost track of it: no count, no unlink, no tick in the picker. And
  in the picker, a task with a 🆔 is ticked and pinned by its ID, never
  together with another task that differs only in its fields.
- Picking or clearing a task while a session is ending no longer gives that
  session's 🍅 to the new task, or loses it; a session counts the task it was
  for. Picking the already linked task again — from a list opened before a
  count, or after you removed its count — no longer stops the counting.
- **No more square box behind the timer in the sidebar.** The colour behind the
  timer square — there to hide the list as it scrolls under the rounded
  corners — was always the main editor's background, so in a sidebar, which
  Obsidian paints a slightly different shade, a square box showed behind the
  rounded timer: darker in dark mode, white on light grey in light mode. The
  same happened in a phone or tablet sidebar in dark mode and in a translucent
  window. It now takes the colour of whatever the panel sits in — sidebar, main
  area, pop-out window, phone or tablet sidebar — and follows themes that
  restyle panels. (Minimal hid it on the right sidebar, which it paints in the
  main colour.)
- **Pausing, then ticking the task off, no longer logs the session as "No
  Task".** A task ticked while its session was paused was unlinked at once, so
  the session lost its task and its 🍅. The task now stays linked until the
  session is logged.
- **A session running past midnight no longer makes today's total jump, then
  drop.** It counted toward the new day while it ran, then went into the
  previous day's file at Stop. It now counts toward the day it started, where
  it is filed.
- **A task renamed to a name with `$` in it** (`$1`, `$&`) is written into the
  log as typed.
- **A task whose note you move or rename stays linked**, and its sessions link
  to the note where it is now; deleting the note leaves the session under way
  linked as it was, to the note now gone — as Obsidian leaves the log's older
  lines of that task, and so that reviews still count it and file it under its
  area — and the timer lets go of the task when that session ends (at once if
  none is under way). Past lines are renamed even when Obsidian has shortened
  their link after a move.
- **Two task lines sharing a 🆔** — a copied line, a done copy of a recurring
  task — no longer rename each other's sessions, and the 🍅 goes to the copy
  you linked. When the text no longer says which copy that is — you copied a
  task forward, ticked the old copy and renamed the new one — the one copy
  still open is the task: the rename is followed and the 🍅 goes to it, while
  the ticked copy's sessions keep their name. The same when the copy you
  linked is the one you ticked: with exactly one copy still open, the timer
  stays with it, and renaming it later never renames the ticked copy's
  sessions. With **Split at the switch**, the part of a session worked on the
  old copy before you picked the new one keeps the old copy's name. With no
  copy open, or two, the ticked copy you linked is the task: it gets its 🍅
  and the timer unlinks it. When the text names no copy and two are open,
  nothing is renamed or counted.
- **A 🆔 added to a task after you linked it is picked up** (the Tasks plugin
  adds one when a task becomes a dependency), so the session is logged with
  its ID.
- **A note with Windows line endings no longer hides a task's 🆔** from the
  rename.
- **Pressing Start while a session was being logged** could log the following
  break as a focus session that counted toward the goal. Start, Pause, Reset
  and +5/−5 are now ignored while the end is being written, a fraction of a
  second; press again once the next session shows. A new focus or break
  length is kept, and the next session uses it.
- **A session is no longer lost when its task's note can't be read at that
  moment** (an iCloud file not downloaded yet); it is logged under the linked
  name.
- **No doubled line** after a write that timed out but landed anyway, **no
  blank line** when an editor or a sync tool ended the file with a line break,
  and a file with Windows line endings keeps them. Adding a line and renaming
  each write the file in one step, so a session logged during a rename is
  never lost.
- **A line that can't be written is no longer lost.** It is kept on that
  device, written before the next session's line and when Obsidian starts,
  and the notice says it will try again.
- **A rename that can't reach one log file** (deleted, or not downloaded yet)
  no longer stops there; the other files are renamed, and you're told to run
  **Refresh log task names by ID**.
- **A task literally named "No Task"** is now logged and linked like any other
  task.
- **Each line's Total matches its own times exactly**, and is never negative
  after the computer's clock steps back.
- **Today's total no longer stops updating** after a read of the log hangs (a
  placeholder file on iCloud, a stuck read on a phone): a read gives up after
  10 seconds and is tried again later.
- **The daily-goal notice no longer shows twice** when you work on two
  devices: before it shows, it checks whether the other device already did
  today.

## [0.6.8] — 2026-09-29

### Added

- **A redesigned status bar you can use without opening the panel.**
  - **Click it for a menu** (right-click works too): Start, Pause or Resume,
    Finish & next, Skip to next, Open timer, and which time to show. Before,
    the dot opened the panel and the word toggled the clock, and nothing said
    so. If the session ends while the menu is open, the menu closes by itself,
    so a late click can't act on the next session.
  - **Idle, running, paused and time's up now look different** at a glance,
    by shape rather than colour: a hollow circle when idle, a dot while
    running, two bars when paused, and a small badge on the dot once time is
    up, when the words also brighten. Time's up matters most: the end of a
    session is silent by design, so a glance at the corner is how you learn
    it — softly, with no blinking.
  - **Break is readable on a dark status bar.** The old navy dot nearly
    vanished there; breaks now use a light steel blue.
  - **Today's goal is a thin ring** around the mark, filling as you focus and
    closing in soft green when the goal is met. The `Today 1h 24m / 4h 0m` text is now off by
    default; turn it back on under **Settings → Status bar → Show today's
    total as text**, or hover to see it.
  - **Choose the time it shows:** hidden (the default, like the timer
    panel's countdown), minutes left (`12m`), a clock (`12:34`) or the end
    time (`Ends 15:30`). If you had the clock showing, it stays on.
  - **Hover for the details:** time left and the end time, the linked task,
    and today's focus against your goal.
  - It says **Long break** during a long break.
  - The digits no longer shift the status bar sideways every second in clock
    mode, and it gets Obsidian's own hover highlight.
- The status bar settings have their own **Status bar** group (computers
  only — Obsidian has no status bar on phones and tablets).

### Fixed

- **Keyboard focus rings now show in the timer panel.** From 0.6.1 the
  panel's own focus ring never appeared — its colour was looked up where
  Obsidian's theme colours are not defined — so tabbing through the panel
  showed Obsidian's grey halo at best. Now each control gets a thin
  accent-coloured ring when you reach it with the keyboard, drawn inside the
  control wherever the panel would otherwise cut its edge off. Clicking the
  **Where to find tasks** dropdown with the mouse leaves no ring behind.
- **Stop and Skip can no longer end the same session twice.** Pressing Stop
  or Skip (from the panel, a command or the status bar) while a session was
  already ending — including in the moment right after a session ends by
  itself and the next one is about to start — could log it twice, add two 🍅
  to the task and throw away the session that had just started. A second
  press now does nothing.
- **A long break keeps its own length.** Resetting a long break put the
  short break's length on the clock while it still said "Long break"; a long
  break that came up paused logged the short break's minutes as `Scheduled::`
  once you started it; and changing **Break (m)** in the timer panel, or its
  **Reset to defaults**, resized a long break too. A long break now always
  uses **Long break duration** — changing it in the settings now also
  updates a long break that is already on the clock — and **Break (m)**
  changes only the regular break.

### Changed

- **The task picker no longer looks at every file in your vault to find your
  tasks.** Prompted by an Obsidian plugin-review recommendation about vault
  access, not a bug — nothing you see changes: the same tasks, in the same
  order, and the same log edits. Opening the picker now walks only the tasks
  folder (and its subfolders); with **Current note** or **Open notes** it
  looks those notes up directly, and so does your linked task's own note. An
  empty tasks folder path still means "the whole vault", same as before.
  Renaming a linked task, and the `Refresh log task names by ID` command, now
  rewrite task names by walking only the log folder instead of the whole
  vault.
- Two things still list the whole vault, on purpose: the **sound picker**
  (so it can offer every mp3, m4a and wav file to choose from — it still
  reads only the file you pick) and the **🍅 Check / Repair / Remove /
  Remove all** actions (the counter can write into any note, so they scan
  every note, only when you press one of them).
- The README has a new **Files the plugin reads** section spelling all of
  this out, right before Network use.
- The README now opens with a banner in place of the plain title.

## [0.6.7] — 2026-09-27

### Added

- **Choose the sound for the end of focus and the end of a break.** Each
  has a row at the top of its own group in the settings tab. Pick one of the
  three built-in sounds (singing bell, ding, war drum) or your own **mp3, m4a
  or wav** file from the vault, up to 30 seconds long. Picking a sound plays it
  once, and **▶** plays it again. The chosen sound is used wherever that
  session ends with a sound: when its time is up (if the switch below it is
  on), and when you stop or skip it. Nothing changes unless you
  choose: the defaults are the sounds you hear today. Asked for in
  [issue #5](https://github.com/JamieStudio-lab/obsidian-gentlepomodoro/issues/5).
  - To use your own sound, put the file anywhere in your vault first — drag
    it into Obsidian's file list, or on a phone attach it to a note — and it
    appears in the list.
  - A file that can't be used is refused when you pick it, with the reason
    (too long, too large, or a format this device can't play), and nothing is
    saved. A file that could not be read — for example one iCloud has not
    downloaded yet — is tried again next time rather than remembered as
    broken.
  - If a chosen file is later missing on a device — still syncing, deleted,
    renamed or moved — the built-in sound plays instead, and the row in the
    settings tab says why. Nothing pops up when the session ends.
  - While a sound plays, ▶ turns into ■ to stop it. Only one plays at a
    time: picking another sound, pressing the other row's ▶, switching
    **Timer sounds** off or closing the settings stops it straight away, and lofi music turned down for it comes
    back up.
  - ▶ stays silent while **Timer sounds** is off, and says so.
  - The file is read ahead of time, so the sound plays on time even from a
    slow or syncing vault.
- Credits in the README for the war drum sound (freesound_community via
  Pixabay).

### Changed

- **The settings tab groups the end of a session by moment**, with the same
  headings as the timer panel: **Audio** now holds just the two sound
  switches, and **When focus ends** and **When a break ends** each hold that
  moment's sound, its switch, its auto-start and the line saying what will
  happen. The switches are renamed **Play it when focus time is up** and
  **Play it when break time is up**, since the sound they play now sits right
  above them. Nothing about how they work changes.
- **Clearer setting names.** In the settings tab: **Show in status bar**
  (was "Show status bar", which sounded like it hid Obsidian's whole status
  bar — the two commands follow, as **Show in status bar** and **Hide from
  status bar**; hotkeys you set keep working), **Show day/night indicator**,
  **Focus sessions before a long break** (was "Long break frequency"),
  **Show a notice when you reach the goal** (was "Goal-hit notice"), **Count
  pomodoros on the task** (was "Increment task pomodoro count on finish"),
  and **Task picker** / **Show task picker**, so the settings no longer call
  one thing both a selector and a picker. **Auto-start the focus** is now
  **Auto-start focus**, in the timer panel too.
- **Clearer setting descriptions.** The music link name no longer mentions a
  button that has not existed since 0.5.7, the status bar and daily goal rows
  say what they show and where, and the lookahead options read "3 days"
  rather than "3 Days".
- **Lofi music stays turned down until every sound has finished.** Before, it
  could come back up while a sound was still playing: when a second, shorter
  sound ended first, or when you pressed ▶, switched station, or paused and
  resumed the music during a sound. With the built-in sounds this was a moment
  at most; with a chosen sound of up to 30 seconds it would have been most of
  one.

## [0.6.6] — 2026-09-25

### Added

- **Notify when time is up** (computers only, off by default). A silent system
  notification when focus or break time is up, so you notice even when other
  windows cover Obsidian — and, because it makes no sound, it works with the
  timer's sounds turned off. It says what happens next: that your break or
  next focus session has started, or that the timer keeps counting until you
  stop it. Turn it on in the settings tab (new **Notifications** group) or in
  the timer panel under the gear; turning it on shows a sample straight away,
  which is also when your computer may ask to allow notifications from
  Obsidian. Each new notice replaces the last one, so they don't pile up.
  Stop and Skip never post one — you are already there. Asked for in
  [issue #4](https://github.com/JamieStudio-lab/obsidian-gentlepomodoro/issues/4).

### Changed

- The outcome line under each end-of-session pair now reads **"No sound — the
  timer counts up."** instead of "Nothing — …", since a notification can now
  appear at that moment.

### Fixed

- **The end of a session is noticed on time while Obsidian is covered.** With
  Obsidian hidden behind other windows for more than a few minutes, the moment
  a session ran out — its sound, the auto-start of the next session, and now
  the notification — could come up to about a minute late, because the system
  slows a hidden window's timers. The timer now also wakes at the exact end
  time.
- **The "Current task" button showed the task's tag and cut the name short.**
  It printed the name with its `#tags` (for example
  `… Transcript 5 #task/research/aiprobe`) on a single line ending in "…",
  while the picker list showed the same task cleanly. The button now shows the
  name as the list does, on up to two lines, with more room around the text,
  and on a computer hovering it shows the whole name whenever two lines are not
  enough. Nothing else changes:
  the daily log still records the name with its tags, so Dataview queries that
  read a tag off a log line keep working, and a linked task stays linked.
- **Task names in the picker and on the button hide three more Tasks fields.**
  A task's "depends on" (`⛔ abc123`) and "on completion" (`🏁 delete`) values
  and a cancelled date (`❌ 2026-01-06`) no longer show as part of its name, and
  a tag typed with no space before a date (`#paper📅 2026-09-30`) no longer
  leaves the bare date behind. Display only — what the log records is
  unchanged.
- **Turning the plugin off can no longer leave a hidden timer running.** If the
  plugin was switched off or updated in the moment just after a session ran
  out with auto-start on (or just after pressing Skip with it on), the next
  session could start anyway, with nothing on screen, and keep writing
  sessions to your log and playing sounds until Obsidian was restarted.
  Present since 0.2.1.

## [0.6.5] — 2026-09-24

A fourth theme, **Frosted glass 2**: the frosted pane drawn as real glass. It
has a thin lit rim that carries the session's own colour, two highlights on its
edge, and sharper colour balls behind it — three drifting and a still fourth
instead of one wash. The original **Frosted glass** looks exactly as it did — it
gains two bug fixes and nothing else — so if you like it as it is, nothing
happens to you: your theme does not change on update, and the new one is simply
there in the picker when you want it.

### Added

- **Frosted glass 2**, a fourth theme. The picker now reads Classic, Frosted
  glass, Frosted glass 2, Pixel city; this one is the Frosted glass idea taken
  the rest of the way to glass (the timer square's artwork only — the chrome
  around it is the same):
  - A 3px rim mixed from the same colours as the balls behind it, so it turns
    from sunrise gold to twilight lavender with the session — deep on the faces
    turned away from the light, lit under two white highlights (a long one at
    the top-left corner, a short one at the bottom-right).
  - Colour pools inward from the edges for about 14px and stops long before the
    clock. The bottom-right corner is left in shadow on purpose; that dark run
    is what makes the two highlights read as lights rather than trim.
  - The colour balls are smaller and more saturated (92% of the square, a
    tighter falloff) and a fourth indigo lobe sits bottom-right; the face blur
    is 17px rather than 22px, so they show through as balls.
  - The text is a little easier to read than on Frosted glass. A soft tint
    under the digits pays for the sharper balls (they would otherwise have
    cost about seven luminance units under the clock), and in light mode the
    tint is a shade deeper and the "Focus" label and end time are full white
    with a soft plum shadow — they are the only text you see while a session
    runs.
  - There is no flat top sheen across the digits; the catch-light is the rim,
    the two highlights and two corner blooms.
  - Dark mode keeps the fireplace palette and has its own deeper night end: the
    lavender, rose and periwinkle a session settles into (and a break starts
    from) are Frosted glass's pastels deepened, because the pale ones read
    washed-out against a dark ground — so a break is no brighter than a focus
    session. The colours also calm down as a focus session nears its end, so
    the start of a break is the quietest moment rather than the most vivid.
  - Dark mode's rim whites — the two
    highlights, the edge line, the corner blooms and the lit stops of the
    coloured ring — run at 35% there, so the edge catches light without reading
    as a white stripe on the plum. The drop shadow outside the square is the
    shared one. One token, `--gp-lg-rim-light`, scales them (1 in light mode).
  - **The rim's shaded side takes its colour from your theme.** A fixed
    near-black reads as a drawn-on outline on white and cream themes and fights
    blue-grey ones, so the shade is Obsidian's own background colour darkened —
    grey on white, warm grey on cream, slate on a blue-grey theme, near-black
    on the default dark theme — and the two dark lips past the highlights, the
    bottom-right shadow pool and the pane's inner lip are the local ball colour
    deepened rather than grey. The read is registered so a theme that sets a
    non-colour background falls back instead of losing the rim.
- **Frosted glass keeps its look, and nobody's theme switches.** There is no
  migration: the new look is opt-in, in **Timer appearance → Theme**. The two
  fixes below are the only changes it takes, and neither of them is a change to
  how it looks when it is behaving. (If you later run an older version of the
  plugin, a stored `frosted-glass-2` falls back to Classic rather than leaving
  the square empty.)

### Fixed

- **Frosted glass ignored "reduce motion" for its colour balls.** The rule that
  was meant to stop the drift under `prefers-reduced-motion` lost on
  specificity to the three drift rules, on every platform since the theme
  shipped in 0.2.0, so the balls kept moving for exactly the people who had
  asked them not to. The reduce rule now out-ranks the drift, and a test holds
  it there. Frosted glass 2 was built with the fix and never had the bug.
- **On iPhone and iPad, Frosted glass showed the overtime glow only while
  paused.** Once a session ran past its time the square was supposed to switch
  to the slow blue or orange glow; on a phone or tablet it kept its ordinary
  breath instead, and the glow appeared only if you paused. That had been true
  since 0.3.2. It now glows while the timer runs on, as it always has on
  desktop. Frosted glass 2 ships with the fix.
- **The Theme dropdown could show no selection at all.** If the stored theme was
  one this version does not know — a newer theme synced over from another
  device, or one left behind by going back to an older plugin — the square fell
  back to Classic but the dropdown sat blank, so the setting looked broken. It
  now shows the theme actually in use.

### Internal

- **No TypeScript for the theme itself beyond one registry entry.** Both frosted themes paint the
  view's existing glass nodes (`.gp-glass-orbs`, `.gp-orb-1..3`,
  `.gp-glass-pane`, `.gp-glass-highlight`), so the theme registry's "an entry
  plus a CSS block" promise held with no change to the view. The new theme does
  carry its own copies of the drift keyframes (`gp-glass2-drift-1..3`):
  keyframe names are global, and either block has to survive the other's
  deletion.
- The rim is three masked pseudo-element rings on those nodes: no new DOM,
  still exactly one `backdrop-filter`, no SVG filter, no animation. An engine
  without `mask-composite` falls back to a plain 1px border.
- Sixteen `--gp-lg-*` tokens are declared on `.gp-theme-frosted-glass-2 .gp-timer-shape`
  and must stay there (`--gp-progress` only resolves inside the square); the
  design-token test lists them as scoped exceptions and asserts they stay in
  that block, that every masked ring writes its `-webkit-mask` lines before the
  standard ones, that the no-mask fallback border survives, and that the rim
  reads `--background-primary` exactly twice — the one sanctioned read of a
  chrome colour inside the square (DESIGN.md's artwork-vs-chrome rule now
  records the exception). THEMES.md
  documents the rule and the masked-ring recipe; DESIGN.md's register gains
  entry 12.
- The overtime desaturation rules for the balls and the lobe read the blur from
  a token, so a future retune cannot silently revert it.
- **`gp-theme-frosted-glass` is a prefix of `gp-theme-frosted-glass-2`.** CSS
  class selectors match whole tokens, so the stylesheet itself is safe — but
  anything that looks a theme class up as _text_ (a test, a script, a grep)
  needs a boundary, e.g. `/gp-theme-frosted-glass(?![\w-])/`, or it matches
  every rule of the new theme too. The scattered rules that exist once per
  frosted id — the mobile pulse swap, the overtime colour and desaturation
  rules, the reduced-motion block — are written twice on purpose rather than
  shared under one selector list.
- The split was done by script, not by hand. The redesign was first built as an
  in-place replacement of Frosted glass (commit `68cd9e3`); the rebuild restores
  the original block and puts the redesign beside it. What the script asserted
  is that `main` and `68cd9e3` are byte-identical outside the two frosted
  islands — the rest of the stylesheet was never in play. On top of `main`, the
  split adds the new theme's block, its overtime group, its sibling mobile
  pulse-swap rule and their comments, plus the two fixes above. In the render
  harness all eight static frames of Frosted glass match 0.6.4 pixel for pixel,
  and all eight of Frosted glass 2 match the pre-split build.

## [0.6.4] — 2026-09-06

The task picker can now read the note you are in, or every note you have open,
instead of one folder. If you keep tasks scattered through your notes rather
than filed in one place, this is for you — and in those two modes tasks with no
date show up too, so an ordinary `- [ ] something` in today's note is pickable.

### Added

- **"Where to find tasks"** ([#4](https://github.com/JamieStudio-lab/obsidian-gentlepomodoro/issues/4)),
  a dropdown in the plugin settings **and** under the timer's gear icon, with
  three choices:
  - **Tasks folder** — the folder path below it, exactly as before. Still the
    default, so nothing changes unless you change it.
  - **Current note** — the note you are looking at.
  - **Open notes** — every note open in a tab, including tabs you have not
    clicked on this session.
- **Undated tasks in the two note modes.** A task with no ⏳ scheduled or 📅 due
  date appears under a **No date** heading at the bottom of the list. Inside one
  note there is not much to filter, and requiring a date there would have shown
  most people an empty picker. The folder mode still asks for a date, so a
  whole-vault scan stays readable.

### Changed

- **The gear panel only shows settings for what is switched on.** With "Show
  music player" off, the music mute and music volume rows go away; with "Show
  task selector" off, the whole Tasks section does. Both switches are in the
  plugin settings, so nothing hides its own way back. (Music volume is the one
  control with no second home — it has always lived only in the panel — but
  with the player off there is nothing playing to set a level for.)
- **Fewer explanatory lines in the gear panel.** The captions under the timer
  mute, the music mute and the task source are gone — the Audio section now
  shows two obvious pairs (mute and level, twice), which says the same thing
  without the prose. The plugin settings still describe each one in words, and
  the two lines under "When focus ends" / "When a break ends" stay, because
  those answer a question the labels genuinely cannot.
- **Your linked task stays put when you change where tasks come from.** If the
  new scope would not have shown it, it appears at the top of the picker under
  **Linked task** instead of vanishing. It is only dropped when you tick it off,
  which is unchanged.
- The picker follows you: switch notes while it is open in "Current note" mode
  and it reloads against the note you moved to.
- The empty picker now says something useful in each situation — "no note open"
  reads differently from "this note has no tasks" — and the first-run nudge
  mentions reading from the current note, not just setting a folder.

### Fixed

- The four **pomodoro count marker** actions (Check / Repair / Remove / Remove
  all) only ever looked inside your tasks folder. That was right while the
  picker could only offer tasks from there — but you can now link a task in any
  note, and the counter writes its marker into that note, where none of the
  four could see it. They now cover every note, so "Remove all" means all
  again. What they touch is unchanged: Check still writes nothing and the other
  three still confirm with exact counts first; Repair and Remove only act on a
  marker sitting _after_ a task's date fields, which is the placement that
  breaks those fields; and Remove all leaves alone any 🍅 you typed inside a
  task's own text.
- Changing the **tasks folder path** or the **task lookahead window** in the
  plugin settings did not refresh a task picker that was already open, unless
  the timer happened to be running. Changing "Where to find tasks" did. All
  three now behave the same.
- With **Where to find tasks** set to "Current note", opening a PDF, canvas or
  image made the picker say "All clear" — as though it had read the file and
  found nothing — instead of telling you no note was open.
- **Reset to defaults** in the timer panel restored every control except "Where
  to find tasks".
- The "Where to find tasks" dropdown in the gear panel had no arrow on it, and
  kept a light grey band around it after you picked an option — Obsidian's own
  focus highlight, which is unobtrusive on a small right-aligned dropdown but
  spans the whole column on a full-width one. It now uses Obsidian's dropdown
  styling and the plugin's own focus outline.
- The two number boxes in the timer's gear panel (Focus and Break minutes) never
  picked up a change made from a second timer panel — "Reset to defaults" over
  there left them showing the old numbers until the panel was closed and
  reopened.
- Opening the task picker registered a fresh click handler for every row it
  drew, and never released them until the panel was closed. Long sessions with a
  lot of picker use accumulated them.

## [0.6.3] — 2026-09-05

You can now ask the timer to chime when a session runs out, without giving up
the quiet. Gentle Pomodoro has always stayed silent at the end of a session
unless the next one starts on its own — that is deliberate, so a chime never
interrupts focus you want to keep. This release turns that into a choice you
make per edge, and adds a state that was never possible before: starting the
next session **without** a sound.

### Added

- **Two sounds you can turn on separately** ([#5](https://github.com/JamieStudio-lab/obsidian-gentlepomodoro/issues/5)).
  "Play a sound when a break ends" tells you break time is up, so a five-minute
  break does not quietly become twenty. "Play a sound when focus ends" is there
  if you want it, and stays **off** by default — that is the one that would interrupt a
  session you are still in the middle of. Both live in the timer panel (under
  the gear) and in Settings → Gentle Pomodoro → **Audio**.
- **A quiet hand-over.** Each sound setting now applies whether the timer runs into
  overtime _or_ starts the next session automatically, so you can auto-advance
  with no sound at all. Previously auto-start always chimed and there was no way
  to turn that off.

- **A mute for the music**, next to its volume in the timer panel. Unlike pause
  or stop it silences without stopping, so a 24/7 lofi stream stays live instead
  of dropping off the edge with nothing to come back to. The timer panel's Audio
  section now reads as two matched pairs — **Timer sounds** with **Timer volume**,
  **Music sound** with **Music volume**.
- **The music's mute is in the plugin settings too**, next to the timer's, so
  every on/off switch for sound is on both screens. The two **volumes** stay in
  the timer panel, where you can move them while you listen — both switches now
  say so, so you know where to look.

### Changed

- The panel's volume row is now **Timer volume**, so it pairs with the switch
  above it instead of sitting unlabelled next to **Music volume**.
- **The auto-start toggles now also appear in the plugin settings**, in the new
  Audio group alongside the chimes.
- **The timer panel follows settings changed elsewhere.** Flip a shared setting
  in the plugin settings and an open panel updates instead of waiting to be
  closed and reopened — the Low / Mid / High rows included, which previously
  kept their old highlight until the panel was closed and reopened.
- The timer panel's Auto-start section is now two sections, **When focus ends**
  and **When a break ends**, each holding the chime and the start toggle for
  that moment — and a line underneath saying, in words, what will actually
  happen with the settings you have. "Play a chime" cannot say for itself
  whether it still applies when the next session starts on its own; the summary
  answers that on screen instead of leaving you to test it. The same line
  appears under each pair in the plugin settings.
- The auto-start toggles are now called **Auto-start the break** and
  **Auto-start the focus**, in both the timer panel and the plugin settings —
  "Start the break" read as though it might begin one right now.
- **Nothing you hear changes when you upgrade.** Each chime starts out matching
  your current auto-start setting, which is exactly what your timer does today —
  so the sounds stay the same and the switch is simply yours now. New installs
  start with the break-end sound on. One thing to know afterwards: because
  the chime is now a setting of its own, turning an auto-start _on_ no longer
  brings a sound with it, and turning one _off_ no longer takes the sound away.
  Whatever the chime says is what you get.
- **The plugin settings now carry the master sound switch too**, at the top of
  the Audio group. It was previously only in the timer panel, so the settings
  page could promise a sound with no way to see — or change — what was silencing
  it. It is called **Timer sounds**, and it now says what it covers: the drum
  when focus starts and the sound when you stop, neither of which has a switch
  of its own. Your music is separate and always was.

### Fixed

- **Changing the timer volume in one panel now reaches the others.** With two
  timer panels open, setting the volume in one left the other showing the old
  Low / Mid / High choice — and because the highlight is also the button, tapping
  the one that looked selected wrote the old value back over the change.
- Stop and Skip no longer play the end sound a second time when it has already
  played for that session, or when pressed in the last moments before the timer
  runs out.
- With Timer sounds off, the line under the toggles now says so instead of
  promising a sound that cannot play.
- The end-of-session sound is no longer lost on iPhone and iPad after a phone call, Siri, or a
  locked screen — the situation it is most needed in.
- A backward jump in the system clock (an automatic time correction, or waking a
  sleeping laptop) no longer swallows the next Stop sound.
- Changing any audio setting in the plugin settings now moves the matching
  control in an open timer panel, instead of leaving it stale until the panel is
  reopened. That includes the volumes, and **Reset to defaults** in one panel
  now reaches a second one — a number you are actively typing in is left alone.

### Internal

- CI now runs `tsc --noEmit`. Rollup reports a type error as a warning and still
  emits `main.js`, so the build alone was passing with type errors in the tree.

## [0.6.2] — 2026-09-04

A third timer theme, **Pixel City** (planned under the working name Rooftop Skyline), in pixel art: a city along the bottom
of the square, a dithered sky above it, and windows that light up as the
session runs toward night. The first theme built from pictures rather than
CSS, and the first to use the scrim 0.6.1 put in place for exactly that.

### Added

- **Pixel City theme.** Pick it under Settings → Gentle Pomodoro → Theme.
  Eight sky plates cross-fade from day through golden hour and dusk to night
  over a focus session; the city's windows come on in six waves between 40%
  and 80% of it; stars come out over the last third. A break runs the whole
  arc backwards, the windows going dark as dawn comes up. Two planes of
  buildings — a slate city in the distance behind the ink one in front — the
  plugin's shared rounded corners, and a cat on a roof right of centre.
- The artwork is drawn by a script in `art/pixel-city/` on the Endesga 32
  palette and shipped as sixteen 128×128 indexed PNGs, under 7 KB in all, bundled
  into `main.js`. The files open in Aseprite with their palette intact and can
  be hand-edited; the script's `--layout` flag tries alternative arrangements.

### Internal

- Bitmap plates ride the same bundling route as the audio cues. Obsidian
  installs three files, so a loose image beside them works on the machine that
  put it there and is silently missing for everyone else.
- Every plate moves on the eased `--gp-progress` alone — sky plates and stars
  by `clamp()`, window waves by a ramp steep enough to be a switch — with no
  second transition anywhere, so a skip or reset eases once, not twice.
- The theme swaps the running-state size pulse for the shadow-only breath
  (scaling a bitmap 1.03× shimmers on a pixel grid). That swap has to exclude
  overtime: it out-ranked the shared overtime rule and the breathing glow
  vanished on this theme alone, until the user noticed.
- 488 → 504 tests. The plate list, the files on disk, the stylesheet's rules
  and thresholds, the view's node-building line and the build config must all
  agree; every plate is 128×128, indexed, and inside a size budget; the theme's
  block reads `--gp-progress` and declares no transition; the pulse opt-out
  stays gated on reduced motion and stays out of overtime.

## [0.6.1] — 2026-09-02

The visible half of the design-system work 0.6.0 laid the groundwork for. The
timer square finally sets in one typeface, the day/night badge stops
contradicting the artwork it sits on, and every control the panel builds has a
focus ring. The two shipped themes are otherwise left looking exactly as they
looked.

### Fixed

- **The day/night badge was a whole phase behind the timer.** It showed a sun
  for the entire first half of a focus session and only reached the moon once
  you ran into overtime — while the square behind it faded all the way to night.
  Badge and artwork now come from the same value, so they cannot disagree again.
- **Three typefaces inside the timer square.** The clock, the mode label, the
  end time and the overtime total each named a different font — or, in one case,
  none at all. Invisible on a Mac, where the first font in every list is
  installed; on Windows and Linux the clock was rounded and the label beneath it
  was not. All four now use the same face.
- **The overtime total jittered sideways once a second.** It is the visible
  clock once a session runs over, and it was the one ticking number in the
  plugin without fixed-width figures.
- **The keyboard could reach controls you could not see.** The settings panel,
  the Stop / Reset / −5 / +5 groups and the task list are hidden by collapsing
  them, which does not remove them from the tab order — so Tab could land on
  "Reset to defaults" inside a closed panel and Enter would fire it. All three
  are now properly inert while closed.

### Added

- **A focus ring on every control.** Five had none at all, including the panel's
  most-used button, and three others had three different treatments. Rows inside
  the scrolling lists get an inset ring so it is not clipped at the top and
  bottom of the list.
- **The task picker is keyboard-operable.** Arrow to a row and press Enter or
  Space, the way the music-link picker already worked. Closing it puts focus
  back on the task button instead of dropping you at the top of the panel.

### Changed

- **The day/night badge is bigger and clearer** — a larger pill and a larger
  glyph. Sunrise and sunset used to differ only in whether two small ticks were
  diagonal or horizontal, which at that size nobody could see; each now carries
  an arrow pointing the way the sun is going.
- Eleven text sizes become six. Seven of them shift by less than a pixel.

### Internal

- On-artwork text colours become per-theme slots, defaulting to exactly today's
  values, plus a scrim that both shipped themes set to zero. This is what lets a
  future theme use artwork the plugin did not draw — white text hardcoded for a
  dark square cannot survive an arbitrary picture. One deliberate sub-perceptual
  change: the mode label's text shadow moves from 0.2 to 0.22 alpha so it can
  share one token.
- The four badge glyphs become data rather than a branch, so a theme can supply
  its own set.
- 475 → 488 tests. The new day/night suite is mutation-checked against five
  breakages, including a verbatim restoration of the phase bug above.

## [0.6.0] — 2026-09-01

A structural release. The plugin gets a design system — named values for
spacing, type, corners, motion and depth — and the two themes become genuinely
independent of each other. **Nothing in the timer panel looks any different**,
which was the requirement: the visible polish this unlocks lands in 0.6.1.

### Changed

- **The download is a third of the size.** `main.js` went from 1.94 MB to 721 KB.
  Almost two thirds of every release was a debugging sourcemap that only the
  developer could use, shipped because the development and release builds shared
  one configuration. They are separate now.
- **Themes no longer depend on each other.** "Classic" was never really a theme —
  it was whatever was left after Frosted Glass hid the parts it did not want, by
  name. Each theme now owns its own artwork and declares its own colours, and
  neither mentions the other. Adding a theme is two steps instead of five, and
  the plugin's theme contract is written down in THEMES.md for anyone who wants
  to contribute one.
- **An unreadable theme name in `data.json` now lands on Classic** instead of on
  whatever happened to be left over. Hand-editing or a sync merge can put a value
  there that no theme matches, and it is a string like any other, so nothing
  earlier in the load could catch it.

### Fixed

- **A shadow setting that never existed.** The timer's drop shadow was written to
  read a colour the plugin never defined, so for the whole life of the theme
  feature every theme quietly fell back to plain black. It now has an owner in
  each theme — still black today, and available to a theme that wants to tint it.

### Internal

- `styles.css` gains a token layer: 11 font sizes, ~70 spacing values across two
  unit systems, 7 corner radii and 12 durations written 14 different ways
  collapse onto named scales, across 169 substitutions. Verified by resolving
  every token back and diffing against the previous file — the only value that
  moved is a border radius that renders identically.
- New `DESIGN.md` records the rules a stylesheet change has to obey, including
  the ones that look like tidy-ups and break things silently.
- New `themes.ts` is the single place a theme is registered; a missing entry is
  now a compile error rather than a theme that silently stores the wrong value.
- New test suite over `styles.css` itself — undeclared tokens, dead tokens,
  cross-theme references, and the two values that must agree with TypeScript.
  Mutation-checked: nine deliberate breakages, nine caught. 452 → 475 tests.

## [0.5.8] — 2026-08-30

### Fixed

- **Settings that could not be saved failed silently.** If the vault could not be written — a read-only folder, a sync client holding the file, storage pressure on a phone — a setting you changed appeared to take, and then came back the way it was after a restart, with nothing to explain it. The plugin now tells you when a save fails. It says so at most once a minute, so a jammed disk cannot bury you in messages while you type.
- **A damaged settings file was quietly replaced.** `data.json` lives in your vault, so it can be edited by hand or merged by sync into something the plugin cannot read. When that happened the plugin started on the defaults without a word — and then saved them over the unreadable file, so whatever had been in it was gone. It now tells you instead, and leaves the file alone, so a fixable `data.json` is still there to fix.
- **One bad value in that file could stop the plugin loading.** A setting edited to the wrong kind of value — a number where text belongs — is still perfectly valid JSON, so nothing above catches it, and the plugin failed to start at all. A setting whose value is the wrong shape now falls back to its default instead. Settings the plugin doesn't recognise are left untouched, so moving back and forth between versions doesn't lose anything.

### Notes

- **Most of this release is internal.** The music player, the settings page and the daily-goal bookkeeping were reorganised so their rules can be tested; nothing about them should look or behave differently. Tests went from 291 to 452, and the parts of the plugin where every past music bug actually lived are now covered.
- On Obsidian versions before 1.13, the settings page is now generated from the same description the newer settings page uses, rather than written out a second time by hand. The two could previously drift apart, and only the newer one was visible to anyone testing. One consequence: a number field there now refuses entries like `5abc` instead of quietly storing `5`, matching what Obsidian 1.13 already did.

## [0.5.7] — 2026-08-27

### Added

- **Up to three music links, switchable from the timer panel.** Settings now has three link slots instead of one, each with an optional short name ("Lofi", "Rain"). The music controls now name the chosen link on one quiet line — reading "Music" until you press ▶️, then "Now playing", and adding the track name when the link is a playlist. Names fade rather than snap when they change, whether you switch links or a playlist moves on — with a list button beside the transport to pick a different link. Leave the extra slots empty and there is simply nothing to pick from. Your existing link becomes the first slot automatically — nothing to set up, and nothing is lost.
  - **Each link remembers its own place.** Play one for a while, switch to another, come back, and the first picks up where you left it. Previously there was a single remembered spot shared by whatever link was configured. (Live streams have no "place" to return to, so those still always start live.)
  - **Renaming a link doesn't interrupt anything**, and neither does editing a link you are not currently listening to.
  - Clearing a slot's text removes that link, and forgets the place it had remembered.
- **A next-link button, which keeps the music going.** Press ⏭ while something is playing and the next link starts on its own once it has loaded. Press it while paused or stopped and nothing makes a sound. Picking a link from the list still never starts playback by itself — ⏭ is the one control that says "and keep playing", because a next button that answers with silence isn't much of a next button. It appears only when you have more than one link.
- **Previous and next video buttons for playlists.** Press ⏪ or ⏩ to move through the playlist you're listening to — they fade out and back in like the other controls rather than cutting, and pressing ⏸ or ⏹ while one fades cancels the skip. They sit on their own row, which eases in and out the way the session controls do, and appears only when the link you're on is actually a playlist. They stay out of the way for ordinary videos — including looped ones, which YouTube internally treats as a one-item playlist.
- **Bad links now say so, in the settings, under the box.** Paste something that isn't a YouTube link, or one YouTube has no record of, and a short message appears under that box. It is honest about its limits: it can tell you a link is malformed, deleted, private, or blocked from embedding, but it cannot promise a link will play — that depends on things it has no way to test from here. Anything it isn't sure about, it stays quiet about.
- **Links name themselves.** Paste a link and the name box beside it fills in on its own, from the video or playlist title, tidied up: a SHOUTING title is brought back to sentence case, a lowercase one gets its first letter capitalised, and an over-long one is cut at a word. You can still type over it, and it never touches a name you have already written, or one you are in the middle of writing. If a title turns out to be unusable — one link tested here has a title that is a single invisible character — the channel name is used instead.

### Notes

- **Audited, no change: the hidden music player and YouTube playback quality.** The plugin never asks YouTube for a playback quality, and that is deliberate — the embed API's quality setters have been no-ops for years (YouTube picks automatically from player size and bandwidth, so the invisible 1×1 player gets the lowest video rendition), and it makes no audible difference: YouTube serves the same audio stream whether the video is 144p or 1080p. Forcing the hidden player to 1080p would only spend bandwidth and CPU on pixels nobody sees.
- **Checking a link is one small request to YouTube**, sent shortly after you stop typing in a link box, carrying only the video or playlist ID you pasted. Unlike the music player itself, it happens even with the timer panel closed and "Show music player" off — those settings control playback, and this is the settings page. The README's "Network use" section has been rewritten to describe both. Nothing is sent for an empty slot.
- On Obsidian 1.13 and later, a link that isn't recognised is now saved as you typed it rather than being refused — so nothing you type is lost, and the message under the box explains what is wrong. Earlier Obsidian versions already behaved this way.
- An older bug surfaced while building this and is fixed here: pressing ⏹ and then switching links straight away made the new link start from the top and forget where it had been.
- The "Music" / "Now playing" wording follows the ▶️/⏸ button exactly, including when no Pomodoro session is running. It briefly did not: it was recomputed on the timer's tick, and the timer does not tick while idle, so it changed late and then stuck.
- A place remembered by 0.5.6 or earlier is carried over to whichever slot holds that link. If it had no record of which link it belonged to (from before 0.5.6), it is forgotten once, as it was already.
- The music player remains unavailable on iPhone and iPad — see 0.5.6. Adding more links does not change that; no link works there.

## [0.5.6] — 2026-08-16

### Added

- **Older `#t=` timestamp links are recognized.** A music URL that carries its start time in the fragment (`https://youtu.be/…#t=1m30s`) now opens at that point, like the modern `?t=90` form. Previously the link worked but the timestamp was silently ignored. An explicit `?t=` still wins if a link somehow has both.

### Fixed

- **A YouTube link with its own timestamp no longer breaks play-after-pause.** Pasting a music URL copied at a specific time (`…?t=90`, YouTube's "copy link at current time") put a `start=` parameter on the embed, and an embed loaded that way stops responding to play once it has been paused — press ▶️, ⏸, then ▶️ again and the music was simply gone until you pressed ⏹. The timestamp is now applied the same way the remembered position has been since 0.5.3: as a jump made once playback starts, with nothing added to the embed itself.
- **Editing the music URL now takes effect exactly as pasted.** A remembered position belonged only to a video, not to the URL it came from, so two edits were quietly overridden by it: switching to a different video of the **same playlist** reopened the old item instead of the one you named, and changing only the `?t=` on the same video kept resuming at the old spot. Both were sticky — every later reopen re-applied the stored position. Changing the URL now forgets the position recorded under the previous one.
- **Live streams ignore a pasted timestamp again** rather than seeking far outside the available window.
- **Turning "Resume where you left off" off now sticks.** With no position stored — a fresh install, or any time after ⏹ Stop — switching it off was never written to disk, so it came back on at the next restart. Present since 0.5.3.
- **Music that loads but never plays.** For some videos the player moves itself from `youtube-nocookie.com` to `youtube.com`, and every command sent after that — play, pause, volume, seek — was quietly discarded, with no error and the panel still looking ready. Commands now follow the player wherever it goes.
- **On iPhone and iPad, the music player now says what's actually wrong.** It reported a link problem and invited you to try another URL. The real cause is that YouTube won't load its player inside Obsidian on iOS at all — it requires the embedding page to identify itself with an HTTP `Referer`, and iOS doesn't send one for an app served from a custom scheme. No URL works, so the message no longer sends you hunting for one, and the README now lists the music player as desktop-only. Every other feature is unaffected on mobile.
- **"The music video can't be played" now says which problem it is.** One message covered three unrelated YouTube errors — the video being private or removed, the link being malformed, and this device's player refusing a video that plays fine elsewhere — which made a link that works on a desktop but not on an iPad impossible to tell apart from a dead link. Each now has its own wording and quotes YouTube's error number, and the code is written to the developer console alongside the URL.
- **A player that never finishes starting up.** The one message that asks the player to start reporting back was sent once, a tenth of a second after the frame loaded, and was simply lost if the player wasn't listening yet — after which ▶️ only ever answered "the music player hasn't loaded". It is now repeated until the player acknowledges it, which should mostly help slower devices and connections.

### Notes

- A position remembered before this version is forgotten once, on the first update: it carries no record of which URL it belonged to. The music simply starts from the top the first time you open it after updating.

## [0.5.5] — 2026-08-14

### Fixed

- **Tasks on `*`, `+`, or numbered bullets are no longer invisible to the plugin.** Obsidian and the Tasks plugin treat any list bullet as a task line (`- [ ]`, `* [ ]`, `+ [ ]`, `1. [ ]`, `1) [ ]`), but Gentle Pomodoro only recognized the dash form — an asterisk-bulleted task never appeared in the side-panel task picker, its name couldn't be looked up by 🆔 for the daily log, completing it never unlinked it from the timer, the opt-in 🍅 per-task counter skipped it, and the marker Check/Repair/Remove maintenance actions walked right past it. All task-line parsing now goes through one shared pattern that accepts every bullet form.
- **The completion check is line-ending-safe.** The check that auto-unlinks a completed linked task now reads files with Windows-style CRLF line endings correctly, so a completed task in such a file can't silently stay linked under the stricter full-line matcher above.

## [0.5.4] — 2026-08-13

### Changed

- **The music now fades in and out instead of snapping.** Press ▶️ and the lofi track eases up from silence over about eight-tenths of a second rather than arriving at full volume mid-bar; press ⏸ or ⏹ and it eases down to silence before the player actually pauses or stops. The curve is weighted toward the quiet end, so the change sounds even all the way through rather than rushing in and then hanging — the same "gentle" idea as the timer's own animations, applied to the one part of the panel that was still abrupt. The buttons still respond the instant you press them.
  - **Changing your mind mid-fade works.** Press ▶️ while a pause is still fading out and the music simply carries on, easing back up from wherever it had got to — it never pauses a moment later.
  - **Everything the fades touch keeps its old behaviour.** ⏸ still remembers your place and ⏹ still forgets it — and if you press ▶️ before a ⏹ has finished fading, the stop is called off completely, position and all. The session sounds still duck the music under them, changing the music volume still wins immediately (even mid-fade), looping and playlists are unchanged, and closing the panel still stops playback at once.
  - A fade-in waits for the audio to actually start, so it isn't spent on a buffering gap — and if a track needs to rebuffer part-way in (resuming where you left off does exactly that), the fade waits with it instead of finishing over the silence.
  - Resuming from outside the panel — hardware media keys, Bluetooth controls — fades in too, instead of coming back silent or at a jump.

## [0.5.3] — 2026-08-12

### Added

- **The music picks up where you left it.** Pause the lofi player — or just close the timer panel, or quit Obsidian entirely — and the next time the panel opens, the track is queued at the moment you stopped instead of back at the beginning. Press ▶️ and it carries on. Nothing plays by itself: the position is restored, not the playback, so opening Obsidian is never a surprise burst of music (and on iPhone/iPad, where autoplay is blocked outright, the behaviour is identical).
  - **⏹ Stop is how you forget it.** Pause remembers, Stop clears — press it whenever you'd rather start the mix from the top next time.
  - **Playlists resume on the right track**, not back at track 1: the position is remembered against the video that was actually playing, so it stays correct even if you reorder the playlist later.
  - Pasting a different URL never inherits the old position, a finished track opens at the top again, and **live streams always start live** (a saved offset would be meaningless on a stream).
  - New **Resume where you left off** toggle in the Music section of the plugin settings, on by default. Turning it off forgets the stored position immediately.

## [0.5.2] — 2026-07-31

### Fixed

- **No more phantom "goal hit" notice on the first session of a new day.** If Obsidian stayed open (or your laptop just slept) across midnight, the timer still held _yesterday's_ focus total in its cached "today" number when the new day's first session started. One short pomodoro was enough to trigger the **Daily focus goal hit** notice — and because the notice only fires once per day, it then stayed silent when you genuinely reached your goal later that day. The cached total is now stamped with the day it was read for and counts as zero the moment the date rolls over, so the notice only ever fires from the new day's real minutes. (The timezone handling was audited along the way and is consistent: every "today" in the plugin — the goal notice, the daily log file name, the long-break counter — uses your local date; UTC is never involved.)
- **The goal notice and "Today X / Y" meter no longer need the status bar.** Both were driven from inside the status-bar update, so with **Show in status bar** switched off the notice could never fire and the in-view meter never picked up the day's logged total (it only counted the session in progress). The goal bookkeeping now subscribes to the timer directly and works exactly the same with the bar hidden — on desktop and mobile.
- **The status bar no longer shows yesterday's focus total on a new day.** The "Today X / Y" text only refreshed while the timer was doing something, so an app left open (or a laptop asleep) across midnight kept yesterday's number — and its goal-met highlight — on screen until the day's first interaction. The plugin now re-checks the total about once a minute while idle, and immediately when the window regains focus, so the meter resets shortly after midnight (and also picks up manual edits to today's log note within a couple of minutes, even while idle).

### Changed

- **The goal notice now arrives with the end-of-session bell, not mid-focus.** It used to fire the instant the running session's live minutes crossed the daily goal — a popup in the middle of deep work, and if that session never made it into the log (Obsidian quit mid-session), the once-per-day notice had already been spent on time the log never recorded, so the real crossing later that day stayed silent. The notice now counts logged sessions only and fires right after the crossing session's line is written — landing together with the bell, at the natural break point. The goal threshold is your **Daily focus goal (minutes)** setting, as always. The status bar and in-view meter still tick up live during a session.
- **Skipped sessions no longer count toward the daily goal.** In the classic pomodoro spirit, **Skip** now forfeits the session's minutes: they count toward neither the "Today X / Y" meter nor the goal notice (so skipping the session that would have crossed your goal fires nothing). The line is still written to the daily log — marked `Status:: cancelled` — so your records and Dataview queries keep the full history; the meter simply drops back when the forfeited minutes leave it. **Stop is different: stopping early keeps the time.** Stop logs the session as `finished` and it counts in full — Stop is "end early, keep the time," Skip is "discard, move on." Hand-added log lines without a `Status::` field still count.

## [0.5.1] — 2026-07-28

### Added

- **A recovery toolkit for already-affected tasks.** If you used the counter before 0.5.1, some of your task lines may still have the marker in the old, harmful position. Three actions — each a button in the plugin settings (Task integration section) and a command in the command palette — cover the whole recovery flow, scanning your tasks folder (or the whole vault if no folder is set):
  - **Check** counts the misplaced markers _without changing anything_ and lists the affected files in the developer console — run it first, and if the number is larger than you expect, inspect those files before going further.
  - **Repair** moves misplaced markers back in front of the Tasks fields, keeping their counts.
  - **Remove** deletes the misplaced markers instead — because the old bug only ever _appended_ the marker, this restores affected lines to exactly how they looked before the counter wrote to them (the lifetime counts on those lines are lost). The escape hatch for anyone who'd rather not have the markers at all.
  - **Remove all** is the counter's full uninstall: it deletes every `🍅 N` marker the plugin has written — correctly placed or misplaced — losing all lifetime counts. It only touches markers in positions the plugin itself writes (followed by nothing but Tasks fields, a block reference, or the end of the line); a `🍅 N` you typed yourself in the middle of a task description is never removed. Its setting and confirmation both warn that the deletion cannot be undone and that backing up the vault first is a good idea.

  All three are deliberately conservative: only task lines whose marker actually sits in a harmful position (after the date fields, or after a `^block-id` reference) are considered — everything else, including a correctly placed marker or a `🍅 N` that happens to appear mid-description on a line without dates, is left byte-for-byte untouched. Repair and Remove first run the same read-only scan as Check and show a **confirmation dialog with the exact counts** ("This will move 12 misplaced 🍅 marker(s) in 3 file(s)…") before writing anything — Cancel, Esc, or clicking outside backs out without a single change, and when nothing is misplaced no dialog appears at all. Files that need no change are never written, a notice reports exactly what was done (or that nothing needed fixing), and running any of them again is always safe.

- **The counter toggle now says what it does to your files.** The **Increment task pomodoro count on finish** setting is marked as beta and its description states plainly that it edits your task files — so opting in is an informed choice.

### Changed

- **Task-line writes are now atomic.** The per-task counter previously read the task file and wrote it back as two separate steps, leaving a small window where a concurrent write (sync, another plugin) could be lost. The increment — and the new repair action — now rewrite the file through Obsidian's atomic `Vault.process`, closing that window.

### Fixed

- **The `🍅 N` counter no longer breaks the Tasks plugin's dates.** With the opt-in **Increment task pomodoro count on finish** setting enabled, the counter was appended to the very end of the task line — _after_ the Tasks plugin's emoji fields (`⏳` scheduled, `📅` due, `🆔` id, …). The Tasks plugin only recognizes those fields when nothing but other fields follows them, so the appended marker silently turned them into plain description text: the line still _looked_ right, but the dates vanished from Edit Task and from date-based queries ([#2](https://github.com/JamieStudio-lab/obsidian-gentlepomodoro/issues/2) — thanks for the detailed report). The counter is now written at the end of the task _description_, before the first Tasks field — e.g. `- [ ] Write docs 🍅 3 ⏳ 2026-07-27 📅 2026-07-28` — which Tasks parses correctly. Tasks that were already affected heal automatically: the next finished focus session relocates the misplaced marker as it increments (or you can move the `🍅 N` in front of the date fields by hand to fix a line immediately). Block references (`^id`) stay at the very end of the line, and nested-task indentation is preserved.

## [0.5.0] — 2026-07-27

### Added

- **Lofi study music, right in the timer panel.** Paste a YouTube link — a video, a 24/7 live stream like Lofi Girl, or a playlist — into the new **YouTube music URL** setting (Settings → Gentle Pomodoro → Music), and a small ▶️ play/pause/stop row appears in the timer panel. It's audio-only by design: no video ever appears, keeping the panel as calm as the rest of the timer. A **Music volume** control (Low/Mid/High) sits next to the existing sound volume in the in-view settings panel. Playback is fully manual — it doesn't start or stop with your sessions — and stops when you close the timer panel. A **Show music player** toggle hides the controls (and stops playback) if you'd rather not see them; if a pasted video turns out not to allow embedding, a notice tells you instead of leaving a silent play button.
- **The music ducks under the session sounds.** When a cue plays while music is streaming — the war drum on a focus start, the bell at a focus end, the ding at a break end — the music smoothly dips to about a third of your set volume for exactly the length of the cue, then eases back up over a second or so. The cues stay clearly audible without the timer ever jolting your mix; changing the music volume mid-dip always wins immediately.
- **Loop music, and a heads-up when it truly stops.** A new **Loop music** toggle (Settings → Gentle Pomodoro → Music, on by default) replays a video or playlist from the start when it ends, so background music keeps going through long sessions; live streams play continuously either way. And because the player is invisible, silence used to be the only sign that playback had stopped — now, when the music genuinely ends (a finished video with loop off, or a live stream going offline), a notice tells you so you can press ▶️ play again or paste a new link. Playlist track changes and loop restarts don't trigger it.
- **Notices for network trouble.** If the music buffers for more than ~10 seconds — a slow or dropped connection — a notice says so and explains that playback resumes by itself once the network is back (with a manual reload tip if it doesn't). Brief rebuffers and normal track starts never trigger it, and it won't repeat more than once every five minutes on a flaky connection. And pressing ▶️ play before the player has loaded (for example, offline) now tells you why nothing is happening instead of silently doing nothing.
- **Privacy note:** the plugin makes no network requests on its own. Only when you paste a URL (and the music player is shown) does the panel embed YouTube's privacy-enhanced player (`youtube-nocookie.com`) to stream the audio — see the README's **Network use** section.

### Changed

- **Smoother focus-session sounds.** The war drum that marks a fresh focus start and the singing bell that marks the end of a focus session (whether it completes naturally or you press Stop or Skip) have been replaced with higher-quality recordings that fade out naturally — the old clips cut off abruptly, which felt at odds with a gentle timer (thanks to the GitHub feedback that pointed this out). Break sessions keep their existing ding.

## [0.4.4] — 2026-07-20

### Added

- **Estimated end time on the timer.** While a session is running, the timer now shows the wall-clock time you'll finish — for example "Ends 15:30" — right under the Focus/Rest label. It's the calm counterpart to the countdown the timer deliberately hides: a static "you're free at 15:30" you can glance at, rather than a ticking clock. If a session would finish after midnight (a late start plus a long focus block), the line reads "Ends 00:15 (+1 day)". The time follows your locale's format (24-hour or AM/PM). It appears only while running and disappears when you pause, stop, or run into overtime. A new **Show estimated end time** toggle in the plugin settings (Settings → Gentle Pomodoro → Timer appearance, on by default) turns it off if you'd rather not see it. It fades and gently slides into place when a session starts, and eases back out when you pause, stop, or finish — instantly, with no motion, if you use the "reduce motion" accessibility setting.

### Changed

- **Timer-visual settings have their own group.** The plugin settings tab now has a **Timer appearance** section — theme, day/night indicator, and the estimated-end-time toggle — split out of the former catch-all **Display & behavior** group (which keeps the logs folder, auto-open, and status-bar options). Same settings, easier to find.

## [0.4.3] — 2026-07-18

### Changed

- **The task picker's empty state has a proper design.** When no tasks fall inside the lookahead window, the dropdown used to show a bare, unpadded line of plain text. It's now a centred empty state that matches the rest of the panel: a soft calendar icon, an "All clear" title, and a muted hint naming the window — "No tasks scheduled or due in the next N days." (The hint says _scheduled or due_ because that's exactly what the picker filters on; overdue tasks always show, so an empty list really does mean nothing is pending.) And when no **Tasks folder path** is configured at all, the empty state becomes a gentle setup nudge instead — a folder icon, "Nothing here yet", and a hint pointing at the plugin settings.

## [0.4.2] — 2026-07-18

### Added

- **Settings now appear in Obsidian's settings search (Obsidian 1.13+).** The plugin settings tab adopts Obsidian's declarative settings API (`getSettingDefinitions()`), so every Gentle Pomodoro setting is indexed by the global settings search introduced in Obsidian 1.13. All groups, names, and behaviors are unchanged; on Obsidian 1.13+ the numeric fields (long break duration/frequency, daily focus goal) additionally render as proper number inputs with minimum-value enforcement. Older Obsidian versions keep the previous settings page as-is — the minimum app version stays 1.7.2.
- **Configurable task lookahead window.** A new **Task lookahead window** dropdown in the plugin settings (Settings → Gentle Pomodoro) lets you choose how many days ahead the task selector reaches — **3, 5, 7, 14, or 30 days** — instead of the previous fixed 3-day view. Overdue tasks always appear regardless of the window, and tasks stay grouped by date (Overdue / Today / Tomorrow / weekday). Defaults to 3 days, so existing setups are unchanged until you widen it.

### Changed

- **Settings tab is now grouped.** The plugin settings page organizes its previously-ungrouped top settings under **Task selector** (tasks folder, show selector, lookahead window) and **Display & behavior** (logs folder, auto-open, status bar, day/night, theme) headings, so related options are easier to find.

## [0.4.1] — 2026-07-14

### Added

- **Show/hide the task selector.** A new **Show task selector** toggle in the plugin settings (Settings → Gentle Pomodoro) lets you remove the "Current task" picker and its dropdown from the timer panel if you don't link sessions to tasks. It's smart about the default: hidden when you haven't set a **Tasks folder path**, shown when you have — so a fresh install stays uncluttered while existing users keep their picker. After that, your explicit choice is always respected. Turning the selector off also unlinks the current task (there'd be no UI to change it otherwise).

## [0.3.2] — 2026-07-01

### Fixed

- **The tapped-to-peek countdown now hides itself on iOS.** On touch, tapping the timer reveals the hidden countdown — but it stayed up until you tapped elsewhere. Two things were at play: there was no auto-hide, and iOS "sticks" the hover state on a tapped element, which pinned the number open. The number now fades away about 2 seconds after your last tap (tapping again keeps it visible and restarts the countdown), and the hover-reveal is limited to devices that actually hover, so the stuck-hover no longer overrides it. Desktop hover-to-peek is unchanged.
- **The frosted-glass timer background no longer flickers on mobile during a session.** Two things made it shimmer (badly on iPhone, occasionally on iPad): the timer redrew its gradient ~20×/second, and the shape's gentle size-pulse continuously rescaled the frosted blur — both forcing the expensive blur to recompute far too often, including a blink right at the rounded inner edge. The gradient now updates about once per second (visually identical, since the colour transition already spans a full second), and on phone and tablet the shape breathes via its soft shadow instead of changing size, so the blurred edge stays still. Desktop keeps the full size-pulse.
- **The peeked countdown now fades smoothly on iPad and iPhone.** Tapping to reveal/hide the number sometimes snapped instead of fading, occasionally with a small glitch at the bottom of the digits. The number is now drawn on its own layer, so its fade is independent of the animated background and stays consistently smooth.

### Changed

- **Larger mobile touch targets.** Icon buttons (48→56px) and their glyphs, the task-picker button and dropdown rows, and the settings controls are all bigger and easier to hit, with a little more space between adjacent buttons so a stray finger is less likely to trigger the wrong one. iPhone and iPad only; desktop is unchanged.
- **The control buttons now shrink to fit a narrow panel instead of wrapping.** In a narrow iPad sidebar the first button row used to wrap onto two lines. The buttons now scale down to fit the width in a single row (staying square, down to a comfortable minimum), and grow back to full size on a wider panel or on iPhone.

## [0.3.1] — 2026-06-26

### Changed

- **Mobile side panel now scrolls as a single surface.** Previously the view nested three independent scroll regions (the panel itself plus the capped task list and settings panel). With a mouse that's fine, but on touch a drag that landed inside an inner box scrolled that box and not the page — so you had to "find" a working place to scroll. On mobile/tablet the task list and settings panel no longer cap their height or scroll internally; the whole view grows and scrolls as one. (Open/close on these two becomes instant on mobile, since an uncapped height can't be animated.)
- **The sticky timer shrinks on short viewports.** It was a fixed 280px on mobile, which dominated a phone screen (and any landscape view) and crowded out the task list. It's now capped against viewport height (`min(280px, 38vh)`), so it stays full-size on a tall iPad but gives the list room elsewhere.

### Fixed

- **The collapsed panel now vertically centres on mobile.** On first load with the settings and task list collapsed, the timer + controls sat packed at the top of the panel with empty space below, instead of centred. The view's root element is the leaf-content itself, and its `height: 100%` doesn't resolve on mobile (no definite ancestor height), so it shrank to its content height. The root now fills the leaf via flex and centres its content with `justify-content: safe center` — the desktop centring spacers are dropped on mobile because Obsidian's mobile styles touch the leaf-content's own `::after` and break them. `safe` keeps the standard fallback: top-aligned + scroll when content is taller than the leaf.
- **The in-view focus-goal meter now shows on iPhone.** The "Today 2h / 4h" focus-time + goal line below the task selector was blank on iPhone (it worked on iPad and desktop). It was only ever filled from the status-bar update path, which on mobile races against the view opening — on iPhone the value landed before the view existed and nothing re-pushed it. The meter is now driven by the view's own timer subscription plus a push when the view opens, so it appears immediately (even idle), ticks up live during a session, and no longer depends on the status bar existing (so it also shows when "Show in status bar" is off).
- **The timer no longer covers the controls in iPhone landscape.** When an iPhone is rotated to landscape the panel is short, and the pinned, opaque timer covered the buttons and task list as they scrolled underneath it. On a short panel the timer now shrinks to a small fixed square and un-pins, so it scrolls away with the page and the controls stay visible. The short panel is detected by measuring the panel directly (a `ResizeObserver` toggles a `gp-compact` class), because Obsidian's mobile webview doesn't expose reliable viewport media queries (`max-height`/`orientation`) for this view. iPad and portrait phones keep the larger pinned clock.
- **Mobile layout no longer reads as off-centre.** The panel reserved a permanent scrollbar gutter even on touch (where there's no persistent scrollbar), nudging content sideways; the gutter is dropped on mobile so the column re-centres. With the smaller timer, content fits more often and the vertical-centring spacers engage.
- Reaching the end of a list on mobile no longer bounces/scrolls the Obsidian app behind the panel (`overscroll-behavior` containment), and the bottom row now clears the iPhone home indicator / mobile nav (safe-area padding). Stray sideways drift from horizontal overscroll is suppressed.

## [0.3.0] — 2026-06-25

### Added

- **Systematic mobile (iPad / phone) support.** All mobile/touch styling now lives in one consolidated section in `styles.css`, driven by sizing tokens (`--gp-tap-min`, `--gp-icon-*-size`) so future tweaks live in one place. Two query strategies are used deliberately: `body.is-mobile` / `body.is-tablet` for layout/sizing, and `@media (hover: none) and (pointer: coarse)` for input-capability fixes.
- **Tap-to-peek countdown on touch.** The running countdown is hidden by design ("gentle, don't fixate on the clock"); on desktop you hover the shape to peek. Touch devices have no hover, so tapping the timer shape now toggles the countdown visible/hidden.
- **Daily-goal progress in the view on mobile.** Obsidian hides the status bar on mobile, which is where the `Today 2h / 4h` goal meter lived — it's now mirrored into the timer view and shown on mobile/tablet (hidden on desktop, where the status bar still carries it).

### Changed

- Bigger touch targets on mobile (≥44px): icon buttons, volume segments, the reset button, task-list rows, and number inputs.
- Mobile control layout reflows (full-width column, wrapping button rows) instead of forcing the whole leaf to scroll sideways, and the timer visual is allowed a little more width.
- **Minimum Obsidian version raised to 1.7.2** (the plugin uses `Workspace.revealLeaf` and `Vault.createFolder`).

### Fixed

- Icon-button glyphs were thin slivers on iPad. Root cause (found via Web Inspector): a WebKit/Safari flexbox bug collapses an SVG flex item's main-axis width to ~min-content (8px) while honoring its height, so the control glyphs rendered ~8px wide × 32px tall. Fixed with a `min-width`/`min-height` floor (plus `flex-shrink: 0`) in CSS, which the flex algorithm can't cross. Glyphs are now a full 32px in a 48px button on mobile; iPhone and desktop unchanged.
- **Daily-log writes are now robust on mobile.** A session could be silently dropped when the Vault file index lagged the filesystem (common on mobile right after the log file is created, or when Obsidian Sync brings it in): the old write path checked the raw filesystem but then looked the file up in the index, and when the two disagreed it appended nowhere. The write path now resolves the file through the Vault index and falls back to an adapter-level append, so a session is never lost to an index lag. Write failures (sync conflicts, locked files) are caught — the user gets a notice and the timer still advances, instead of an unhandled error — and the folder-create step tolerates a sync race.
- Task-rename log rewrites now match the log folder by path boundary, so a log folder named e.g. `Log` no longer also scans/rewrites files under a sibling folder like `Logs`.

### Internal

- Task-picker click handlers converted from direct `.onclick` to `registerDomEvent` so listeners are cleaned up on view close.

### Known limitations

- On iOS, the hardware silent/ring switch mutes WebAudio, so completion sounds won't play with the switch on. Completion sounds otherwise rely on a prior tap (Start) to unlock audio. These are platform constraints, not plugin bugs.

## [0.2.1] — 2026-05-31

### Fixed

- Auto-start break / focus now actually starts the next session when the timer reaches zero — previously the timer slid into overtime and never advanced even with the toggles on.
- The end-of-session sound (bell on focus, ding on break) now plays at natural completion when auto-start is on.
- Audio reliability: a single shared `AudioContext` is created once and resumed when suspended (a fresh per-call context could start suspended or be garbage-collected before playback), decoded clips are cached, and the context + timer tick-loop are released on plugin unload so they don't leak across disable/enable cycles.

### Changed

- **Stop** (Finish & next) now always switches to the next mode **paused**, even when auto-start is on. **Skip** respects the auto-start toggle — it starts the next session when auto-start is on, otherwise switches paused. The auto-start toggles now govern only automatic (timer-reaches-zero) transitions.

## [0.2.0] — 2026-05-26

### Added

- New **Frosted Glass** theme: a 3D backdrop-blurred pane in front of three drifting, hue-shifting color orbs. Warm sunrise (light mode) / fireplace (dark mode) at the start of focus, easing to cool twilight by the end, driven by the `--gp-progress` CSS variable.
- Theme picker — `Classic` (default) or `Frosted glass` — in the main Obsidian Settings tab.
- Pastel-twilight palette in Obsidian light mode; fireplace-orange warmth in Obsidian dark mode (mode-specific overrides scoped via `body.theme-dark` / `body.theme-light`).
- Smooth color interpolation on skip / reset via `@property --gp-progress` registration — color transitions feel cadenced like the Classic theme's opacity transitions.
- `THEMES.md` — documents the two shipped themes plus four future theme ideas (Moon Phases, Tide, Zen Ripple, Lantern) and the wiring pattern for adding a new theme.

### Changed

- Original theme renamed internally from `"sunset"` to `"classic"`. One-time auto-migration runs in `loadSettings()` so existing users carry over silently.
- Overtime text contrast improved across both light and dark Obsidian, both focus and break modes (overtime timer + "Total: M:SS" line both readable on the new pastel/orange backdrops).

## [0.1.3] — 2026-05-20

### Changed

- Docs-only release for the Obsidian Community Plugins catalog launch.
- README install path moved from BRAT to Community Plugins.
- Feature list refreshed to reflect 0.1.1 and 0.1.2 changes that hadn't been written up yet.

## [0.1.2] — 2026-05-20

### Changed

- In-view settings panel redesigned: iOS-style toggle switches, Low / Mid / High segmented volume control, section headers (Timing / Audio / Auto-start), full-width Reset to defaults button.
- Apply-on-Enter for number inputs in the settings panel.
- Responsive pass: sticky timer visual at the top of the view, leaf-level horizontal scrolling on narrow sidebars (controls + settings + tasks lock at 260px), day/night indicator auto-fades when the side panel drops below 200px, clock floors at 200×200, leaf min-height held at 320px.

## [0.1.1] — 2026-05-19

### Added

- Audio cues bundled into `main.js` — no extra mp3 files needed on disk; catalog/BRAT installs get sound out of the box.
- `prefers-reduced-motion` respect on the timer-shape animations.
- Sigstore artifact attestations on release assets.

### Changed

- `package-lock.json` committed; CI uses `npm ci` for reproducible builds.

## [0.1.0] — 2026-05-18

### Added

- Long break after every Nth focus session (classic Pomodoro Technique).
- Daily focus goal with status-bar progress + once-per-day "goal hit" notice.
- Opt-in `🍅 N` counter written back to task lines (lifetime total per task; never resets).
- Volume slider and auto-start toggles in the in-view settings panel.

## [0.0.5] — 2026-02-03

Initial public-facing release. See git log for details.

## [0.0.4-Beta] — 2025-12-29

Pre-release beta. See git log for details.

## [0.0.3] — 2025-12-23

First tagged build. See git log for details.
