import {
  App,
  Notice,
  Platform,
  PluginSettingTab,
  Setting,
  ExtraButtonComponent,
  debounce,
  requestUrl,
  setIcon,
  type ButtonComponent,
  type SettingDefinitionGroup,
  type SettingDefinitionItem,
  type SettingDefinitionPage,
  type SettingControl,
  type SettingGroupItem,
  type TextComponent,
} from "obsidian";
import { THEMES, resolveTheme } from "./themes";
import {
  LOG_PAGE,
  FOCUS_NOTE_PAGE,
  FOCUS_NOTE_PAGE_DESC,
  focusNotePageValue,
  focusNotePageWarning,
  LOG_PAGE_DESC,
  LOG_TABLES_PAGE,
  LOG_TABLES_PAGE_DESC,
  MUSIC_PAGE,
  MUSIC_PAGE_DESC,
  SOUNDS_PAGE,
  SOUNDS_PAGE_DESC,
  SOUNDS_PAGE_MOBILE,
  STATUS_BAR_PAGE,
  STATUS_BAR_PAGE_DESC,
  TASKS_PAGE,
  TASKS_PAGE_DESC,
  TIMER_PAGE,
  TIMER_PAGE_DESC,
  logPageValue,
  logTablesPageValue,
  musicPageValue,
  musicPageWarning,
  safePageStatus,
  safePageValue,
  soundsPageValue,
  statusBarPageValue,
  tasksPageValue,
  timerPageValue,
} from "./settingPages";
import { STATUS_BAR_TIMES, resolveStatusBarTime } from "./statusBar";
import { DAY_START_HOURS, resolveDayStartHour, sanitizeDevice } from "./logLine";
import { deviceStorage, readDeviceName, saveDeviceName } from "./deviceStorage";
import { copyText } from "./clipboard";
import { NO_LOG_FOLDER_NOTICE } from "./logTools";
import {
  QUERY_COLUMNS,
  QUERY_KINDS,
  QUERY_RANGES,
  QUERY_SORTS,
  formatQueryColumns,
  moveShownColumn,
  presetColumns,
  queryCode,
  queryFolder,
  queryOptions,
  resolveQueryColumns,
  resolveQueryKinds,
  resolveQueryRange,
  resolveQuerySort,
  addQueryColumn,
  arrangeQueryColumns,
  removeQueryColumn,
  type QueryColumnId,
  type QueryCopyKind,
  type QueryPreset,
} from "./logQueries";
import { TASK_SWITCH_OPTIONS, resolveTaskSwitchLogging } from "./logSegments";
import { LONG_SESSION_PROMPT_HOURS, resolveLongSessionPromptHours } from "./sessionGaps";
import {
  AUTO_START_BREAK_LABEL,
  AUTO_START_FOCUS_LABEL,
  MASTER_SOUND_LABEL,
  MUSIC_SOUND_LABEL,
  sessionEndSummary,
  type SessionEndEdge,
} from "./sessionEndSummary";
import {
  TASK_SOURCE_LABELS,
  TASK_SOURCE_ORDER,
  TASK_SOURCE_SETTING_NAME,
  TASK_SOURCE_SETTING_DESC,
  resolveTaskSource,
} from "./taskScope";
import { SESSION_END_NOTIFICATION_DESC, SESSION_END_NOTIFICATION_LABEL } from "./sessionEndNotice";
import {
  FOCUS_NOTE_ACTION_DESC,
  FOCUS_NOTE_COMMAND_NAME,
  FOCUS_NOTE_DESC,
  FOCUS_NOTE_LABEL,
  FOCUS_NOTE_OFF_NOTICE,
  LAST_NOTE_SETTING_DESC,
  LAST_NOTE_SETTING_LABEL,
} from "./focusNote";
import { markDestructive } from "./confirmModal";
import { CuePickerModal } from "./cuePicker";
import {
  CUE_MAX_SECONDS,
  CUE_SETTING_KEY,
  cueChoiceValue,
  cueLabel,
  describeCueFallback,
  describeCueRefusal,
  resolveCue,
  type CueChoice,
  type CueEdge,
} from "./timerCues";
import type GentlePomoPlugin from "./main";
import { NO_TASK_LABEL, VIEW_TYPE_GENTLE_POMO } from "./constants";
import {
  LOG_FOLDER_DESC,
  LOG_FOLDER_NAME,
  holdsLogs,
  logFolderAdoptedMessage,
  logFolderLeftMessage,
  logFolderProblem,
  logFolderProblemNote,
  logFolderProblemNotice,
  logFolderRootMessage,
  resolveLogFolderInput,
  sameLogFolder,
} from "./logFolder";
import type { GentlePomoSettings } from "./types";
import { REVIEW_SETTING_DESC, REVIEW_TITLE } from "./reviewSessions";
import {
  validateMusicUrl,
  parseYouTubeUrl,
  buildOEmbedProbeUrl,
  parseOEmbedResponse,
  pickStationName,
  describeLinkCheck,
  MUSIC_STATION_LIMIT,
  type MusicTarget,
} from "./youtubeMusic";

type SettingsKey = keyof GentlePomoSettings;

// Shared between the declarative (1.13+) and imperative (pre-1.13) paths so
// the two can't drift.
const POMO_COUNT_TOGGLE_DESC =
  "Beta — edits your task files. Adds a lifetime '🍅 N' marker to the task line each time a linked focus session ends.";
export const POMO_TIME_TOGGLE_NAME = "Add the focus time on the task";
export const POMO_TIME_TOGGLE_DESC =
  "Beta — edits your task files. Adds each linked focus session's time to the task line, like '⏱️ 1h 15m'. Works with or without the count above. While this is on, a ⏱️ time you wrote yourself at the end of a task counts as its focus time. Turn it off and the time stops growing; it stays on the task.";
const MUSIC_RESUME_DESC =
  "Reopen each link where you paused or left it, including after quitting Obsidian. Press ⏹ — or change the link — to start that one from the top next time. Live streams always start live.";
const MUSIC_URL_DESC =
  "Paste a YouTube video, live stream, or playlist link. Audio plays in the timer panel — the video is never shown. A playlist is the easiest way to line up several tracks under one link.";
const MUSIC_URL_EXTRA_DESC =
  "Optional. Fill this in to switch between links from the timer panel; leave it empty and the slot is unused.";
const MUSIC_NAME_DESC =
  "Optional short name shown in the timer panel, e.g. Lofi or Rain. Filled in from the video's title when you paste a link into an empty slot; leave it empty to show the link's number.";
const CHECK_MARKERS_NAME = "Check for misplaced pomodoro count markers";
const CHECK_MARKERS_DESC =
  "Counts markers misplaced by versions before 0.5.1, changing nothing. Affected files are listed in the developer console.";
const REPAIR_MARKERS_NAME = "Repair misplaced pomodoro count markers";
const REPAIR_MARKERS_DESC =
  "Moves misplaced markers back in front of the Tasks fields, keeping their counts. Asks for confirmation first.";
const REMOVE_MARKERS_NAME = "Remove misplaced pomodoro count markers";
const REMOVE_MARKERS_DESC =
  "Deletes misplaced markers instead, losing their counts. Asks for confirmation first.";
const REMOVE_ALL_MARKERS_NAME = "Remove all pomodoro count markers";
const REMOVE_ALL_MARKERS_DESC =
  "Risky — deletes every 🍅 marker the counter has written, losing all counts and the ⏱️ times beside them, and cannot be undone. While the focus time is on, ⏱️ times that stand alone go too. Back up your vault first. Asks for confirmation.";
// The two sound rows (0.6.7). Each says when its sound plays, because the
// time-is-up half depends on the switch below it while Stop and Skip always
// use it — so the row is never moot, even with that switch off.
export const FOCUS_END_CUE_NAME = "Focus-end sound";
export const BREAK_END_CUE_NAME = "Break-end sound";
const FOCUS_END_CUE_DESC = `Plays when you stop or skip focus, and when focus time is up if the switch below is on. Choose a built-in sound, or an mp3, m4a or wav file of up to ${String(CUE_MAX_SECONDS)} seconds from your vault.`;
const BREAK_END_CUE_DESC =
  "Plays when you stop or skip a break, and when break time is up if the switch below is on.";
export const CUE_MUTED_NOTICE = "Timer sounds are off.";
// The Daily log group (0.6.9).
export const DAY_START_NAME = "Day starts at";
const DAY_START_DESC =
  "For night owls: a session that starts before this hour counts for the day before — in its log file, today's total and the goal.";
export const TASK_SWITCH_NAME = "Task switch";
const TASK_SWITCH_DESC =
  "When you pick another task during a focus: give the whole session to the last task, or end a line at each switch.";
export const LONG_SESSION_NAME = "Ask about long sessions";
const LONG_SESSION_DESC =
  "When you stop a focus this long that ran past its planned end, ask whether to log all of it or end it at the planned end.";
export const OPEN_LOG_NAME = "Open today's log";
const OPEN_LOG_DESC =
  "Opens today's log file. Also in the status bar's menu, and on phones and tablets behind today's total in the timer panel.";
// 0.7.3: the day-by-day list that replaced "Fix a logged session".
export const REVIEW_SESSIONS_NAME = REVIEW_TITLE;
const REVIEW_SESSIONS_DESC = REVIEW_SETTING_DESC;
export const CHECK_LOG_NAME = "Check log";
const CHECK_LOG_DESC =
  "Counts lines in the old format and anything that looks wrong, changing nothing. Details are in the developer console.";
export const CONVERT_LOG_NAME = "Convert old log lines";
const CONVERT_LOG_DESC =
  "Rewrites lines from before 0.6.9 in the format Dataview reads, keeping every start, end and total. Asks first, and lists what else it tidies.";
export const REFRESH_NAMES_NAME = "Refresh task names";
const REFRESH_NAMES_DESC =
  "Gives logged sessions their task's current name, found by its 🆔. Asks first.";
export const EXPORT_SESSIONS_NAME = "Export sessions";
const EXPORT_SESSIONS_DESC =
  "Saves your sessions as a CSV or JSON Lines file, for a spreadsheet or your own scripts. Writes a new file and never changes your log.";
// This device's name (0.7.0): in device storage, never data.json.
export const DEVICE_NAME_NAME = "This device's name";
const DEVICE_NAME_DESC =
  "Optional. Each session this device's timer logs carries it as Device, to tell your devices apart; kept on this device only, never synced.";
// The Log tables group (0.7.0), on a page of its own name.
export const QUERY_GROUP_HEADING = LOG_TABLES_PAGE;
export const QUERY_COLUMNS_NAME = "Columns";
// Short, so Simple and Detailed sit beside it rather than below: the Copy
// rows say what the code is, and the page's own row what Dataview has to do
// with it.
const QUERY_COLUMNS_DESC = "The sessions table shows these, in this order.";
/** Over the columns not in the table, each a button that adds it. */
export const COLUMN_ADD_LABEL = "Add a column";
export const QUERY_RANGE_NAME = "Days";
const QUERY_RANGE_DESC =
  "Which days the copied tables show. This note's day is the date in the name of the note you paste into.";
export const QUERY_KINDS_NAME = "Sessions";
const QUERY_KINDS_DESC = "Focus only, or breaks too, in the sessions table.";
export const QUERY_SKIPPED_NAME = "Include skipped focus";
const QUERY_SKIPPED_DESC =
  "Shows skipped focus in the sessions table. Daily totals and time by task leave it out, as the daily goal does.";
export const QUERY_SORT_NAME = "Order";
const QUERY_SORT_DESC = "Newest or oldest first, in the sessions table and the daily totals.";
export const QUERY_CODE_SUMMARY = "Show the code";
export const QUERY_NO_FOLDER_PREVIEW =
  "Choose a log folder inside the vault under Daily log, and the code shows here.";
export const COLUMN_LAST_SHOWN_TOOLTIP = "At least one column stays in the table.";
// Searched for as well as the names: "copy dataview" finds all four.
const QUERY_COPY_ALIASES = ["dataview", "query", "copy"];

/** The four Copy buttons, in the order the group shows them. */
export const QUERY_COPIES: readonly {
  kind: QueryCopyKind;
  name: string;
  desc: string;
  copied: string;
}[] = [
  {
    kind: "sessions",
    name: "Copy sessions table",
    desc: "A Dataview table with the columns above. Your log folder is filled in.",
    copied: "Gentle pomodoro: sessions table copied. Paste it into any note.",
  },
  {
    kind: "sessions-js",
    name: "Copy sessions table for DataviewJS",
    desc: "The same table as DataviewJS code, to change as you like. Needs JavaScript queries on in Dataview's settings.",
    copied: "Gentle pomodoro: DataviewJS sessions table copied. Paste it into any note.",
  },
  {
    kind: "totals",
    name: "Copy daily totals",
    desc: "Focus minutes, sessions and the goal for each day.",
    copied: "Gentle pomodoro: daily totals copied. Paste them into any note.",
  },
  {
    kind: "by-task",
    name: "Copy time by task",
    desc: "Focus minutes and sessions for each task, most first.",
    copied: "Gentle pomodoro: time by task copied. Paste it into any note.",
  },
];

/**
 * What the note under the device name says: the name as a line will write
 * it, when cleaning changes it (sanitizeDevice: no 🍅, ☕ or #, at most 40
 * characters, no brackets). Typing is never rewritten under the caret — the
 * name is cleaned when each line is written — so this is where the change
 * shows.
 */
export function deviceNameNote(typed: string): string {
  const text = typed.trim();
  if (text === "") return "";
  const written = sanitizeDevice(text);
  if (written === "")
    return "Nothing is left once 🍅, ☕ and # are taken out, so no Device is written.";
  return written === text ? "" : `Written as "${written}".`;
}

// How long to wait after the last keystroke before asking YouTube about a link.
// Both settings paths commit on every keystroke, so an un-debounced check would
// be one request per character.
const MUSIC_LINK_CHECK_DEBOUNCE_MS = 800;
// A "YouTube has it" answer is stable; a negative one may be a link that was
// only just published, or a blip, so it is re-asked after a while.
const MUSIC_LINK_CACHE_TTL_MS = 60_000;

const MUSIC_URL_KEYS = ["musicUrl", "musicUrl2", "musicUrl3"] as const;
const MUSIC_NAME_KEYS = ["musicName1", "musicName2", "musicName3"] as const;
const MUSIC_NAME_PLACEHOLDERS = ["Lofi", "Rain", "Piano"] as const;

/**
 * A number field's committed value, or null when it should not be written.
 *
 * A blank box means "mid-edit", not zero. Both settings paths commit on every
 * keystroke, so clearing a field to retype it must not persist an intermediate
 * value — and `Number("")` is `0`, which for the daily focus goal is the value
 * that DISABLES it. The pre-0.5.8 imperative path used `parseInt`, which
 * returns NaN for a blank box and rejected it; routing both paths through
 * `Number()` quietly lost that. Obsidian 1.13 hands this a number, so a real
 * `0` still arrives as `0` and is unaffected.
 */
function numericSetting(value: unknown): number | null {
  if (typeof value === "string" && value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Render one stored value into a text/dropdown box. getControlValue is typed
 * `unknown` (that is the 1.13 contract), and every control this tab renders
 * holds a string, a number or a boolean — anything else is a bug, and an empty
 * box says so more usefully than "[object Object]".
 */
function controlText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

/**
 * One settings row, in the plugin's own vocabulary — the single list both
 * settings paths render from.
 *
 * Deliberately not Obsidian's own SettingDefinition: an action row needs a
 * button label (and, for the two destructive ones, red styling) that the 1.13
 * shape has no room for, because there the whole row is the control. Keeping
 * our own type means the imperative path is a projection rather than a
 * re-statement.
 */
type SettingRowSpec = (
  | { name: string; desc: string; control: SettingControl<SettingsKey> }
  | { name: string; desc: string; render: (setting: Setting) => void | (() => void) }
  | {
      name: string;
      desc: string;
      action: (el: HTMLElement, index: number) => void;
      buttonText: string;
      destructive?: boolean;
    }
) & {
  /** More words 1.13's settings search finds the row by. */
  aliases?: string[];
};

/** A `.setHeading()` row and the settings under it. */
interface SettingGroupSpec {
  heading: string;
  rows: SettingRowSpec[];
}

/**
 * A page of groups (0.7.0, settingPages.ts). On 1.13+ the tab's top level is
 * one row per page, with `value` on its right and a warning sign while
 * `warning` holds; the page opens with its groups. Before 1.13 there are no
 * pages, and display() shows every page's groups one after another.
 *
 * `value` and `warning` are functions on purpose: Obsidian reads the
 * definitions once, when the plugin loads, and calls these each time it draws
 * the list — on the way back from a page included.
 */
interface SettingPageSpec {
  name: string;
  desc: string;
  value?: () => string;
  warning?: () => boolean;
  groups: SettingGroupSpec[];
}

/** What one oEmbed probe learned. `name` is "" when nothing usable came back. */
interface LinkProbeResult {
  status: number;
  name: string;
}

/**
 * Ask YouTube whether it has this link, and what it is called. Returns null
 * when the question could not be put at all (offline, blocked, a body that is
 * not JSON) — callers must then say nothing rather than accuse the link.
 */
async function probeMusicLink(target: MusicTarget): Promise<LinkProbeResult | null> {
  const url = buildOEmbedProbeUrl(target);
  if (url === null) return null;
  try {
    // throw:false — a 400/401/404 IS the answer here, not an error.
    const response = await requestUrl({ url, method: "GET", throw: false });
    let name = "";
    if (response.status === 200) {
      // .json is a getter that parses on access, and the non-200 bodies are
      // plain text under a JSON content type — so it is only ever touched here,
      // and even then defensively.
      try {
        const fields = parseOEmbedResponse(response.json);
        if (fields !== null) name = pickStationName(fields);
      } catch {
        name = "";
      }
    }
    return { status: response.status, name };
  } catch {
    return null;
  }
}

/** Per-edge view state for the two sound rows. Rebuilt whenever the tab renders. */
interface CueRowUi {
  /** ▶ — or ■ while this row's preview plays. */
  playButton: ExtraButtonComponent | null;
  button: ButtonComponent | null;
  statusEl: HTMLElement | null;
  /**
   * Bumped by every pick, by the row's teardown (1.13 calls it before a
   * re-render) and by hide(); a pick whose token moved is stale.
   */
  token: number;
  /**
   * The same for the status line alone. Separate so that pressing ▶ — which
   * re-checks the status — cannot drop a pick still reading its file; a pick
   * bumps this one too, since it supersedes whatever the line was about to say.
   */
  statusToken: number;
}

/** Per-slot view state for the link rows. Rebuilt whenever the tab renders. */
interface MusicSlotUi {
  urlInput: TextComponent | null;
  nameInput: TextComponent | null;
  errorEl: HTMLElement | null;
  /** Bumped on every keystroke and on hide(); a probe whose token moved is stale. */
  token: number;
  probe: ((url: string, target: MusicTarget, token: number) => void) | null;
}

/**
 * Marks a column button the plugin made keyboard-usable itself, on an Obsidian
 * whose ExtraButton is not (see columnControl): its tabindex is then the
 * plugin's to take off and put back as the button is disabled and enabled.
 */
const KEYBOARD_CONTROL_ATTR = "data-gp-keyboard";

/** One row of the column list, a column in the table: its node and its three buttons. */
interface ColumnItemUi {
  id: QueryColumnId;
  el: HTMLElement;
  up: ExtraButtonComponent;
  down: ExtraButtonComponent;
  remove: ExtraButtonComponent;
}

/** One "Add a column" button, a column not in the table. */
interface ColumnChipUi {
  id: QueryColumnId;
  el: HTMLElement;
}

/**
 * Makes each render's "Add a column" label id its own: on 1.13 a render and
 * the late teardown of the one before it can both be in the page.
 */
let columnAddLabelSeq = 0;

/** A column's name in the settings list. */
function columnLabel(id: QueryColumnId): string {
  return QUERY_COLUMNS.find((column) => column.id === id)?.label ?? id;
}

/** Where a column is in the catalog: the order the "Add a column" buttons keep. */
function catalogIndex(id: QueryColumnId): number {
  return QUERY_COLUMNS.findIndex((column) => column.id === id);
}

/**
 * A column's ↑, ↓ or ✕, usable from the keyboard on every Obsidian the plugin
 * runs on. 1.13's ExtraButton is a div with tabindex 0 that Enter and Space
 * press; 1.7's (minAppVersion is 1.7.2) is a bare div with a click listener
 * only (app.js, 1.7.7), which Tab never reaches, so a keyboard could neither
 * move a column nor take one out. There the button is given what 1.13 gives
 * it. Its tooltip is also its accessible name, the buttons being icons only,
 * and neither version gives one a role, so it is given that too.
 */
function columnControl(
  el: HTMLElement,
  icon: string,
  name: string,
  press: () => void
): ExtraButtonComponent {
  const control = new ExtraButtonComponent(el).setIcon(icon).setTooltip(name).onClick(press);
  const button = control.extraSettingsEl;
  button.setAttr("role", "button");
  if (button.getAttribute("tabindex") !== null) return control;
  button.setAttr(KEYBOARD_CONTROL_ATTR, "true");
  button.setAttr("tabindex", "0");
  button.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (!control.disabled) press();
  });
  return control;
}

/**
 * Disable or enable a column button: its tabindex with it where the plugin
 * set one, and `aria-disabled`. That attribute is what both versions' app.css
 * dims a clickable icon by (`.clickable-icon[aria-disabled='true']`, opacity
 * 0.4); setDisabled only adds `is-disabled`, which neither styles, so until
 * 0.7.0's review the first ↑ and the last ↓ looked as pressable as the rest.
 * It also tells a screen reader. Taken off when enabled, never "false".
 */
function setControlDisabled(control: ExtraButtonComponent, disabled: boolean): void {
  control.setDisabled(disabled);
  const button = control.extraSettingsEl;
  if (disabled) button.setAttr("aria-disabled", "true");
  else button.removeAttribute("aria-disabled");
  if (button.getAttribute(KEYBOARD_CONTROL_ATTR) === null) return;
  if (disabled) button.removeAttribute("tabindex");
  else button.setAttr("tabindex", "0");
}

/** What the Columns row's status line says after each change, for a screen reader. */
export function columnMovedMessage(label: string, at: number, count: number): string {
  return `${label} moved: column ${String(at)} of ${String(count)}.`;
}
export function columnAddedMessage(label: string, count: number): string {
  return `${label} added: column ${String(count)} of ${String(count)}.`;
}
export function columnRemovedMessage(label: string): string {
  return `${label} removed.`;
}
export function columnPresetMessage(preset: QueryPreset, count: number): string {
  const name = preset === "simple" ? "Simple" : "Detailed";
  return `${name}: ${String(count)} ${count === 1 ? "column" : "columns"}.`;
}

export class GentlePomoSettingTab extends PluginSettingTab {
  plugin: GentlePomoPlugin;

  /**
   * The two moment groups' outcome lines, kept so they can be rewritten in place when
   * one of the four settings they describe is written. Set by each render and
   * taken out by its teardown (on 1.13, when their page closes); a stale
   * detached node would only be written to, never shown.
   */
  private readonly endSummaryEls = new Map<SessionEndEdge, HTMLElement>();

  /**
   * The Log tables group's live parts: the code preview, rewritten in place
   * after every change the code depends on (1.13 re-renders nothing after
   * setControlValue, as for the outcome lines above), and the column list with
   * its rows in their current order. Set by each render, cleared by its
   * teardown (on 1.13, when the page closes).
   */
  private queryCodeEl: HTMLElement | null = null;
  private columnListEl: HTMLElement | null = null;
  private columnAddEl: HTMLElement | null = null;
  private columnChipsEl: HTMLElement | null = null;
  private columnStatusEl: HTMLElement | null = null;
  private columnItems: ColumnItemUi[] = [];
  private columnChips: ColumnChipUi[] = [];

  constructor(app: App, plugin: GentlePomoPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  /**
   * The six link/name rows. A link and its name stay in one group, on one
   * page: a link check's answer is painted into the link row that is up and
   * its name offered only into a name box that is up, and both go when the
   * page closes (the answer is kept, and painted when it opens again).
   */
  private musicLinkDefinitions(): SettingRowSpec[] {
    const rows: SettingRowSpec[] = [];
    for (let slot = 0; slot < MUSIC_STATION_LIMIT; slot++) {
      rows.push({
        name: `Music link ${String(slot + 1)}`,
        desc: slot === 0 ? MUSIC_URL_DESC : MUSIC_URL_EXTRA_DESC,
        render: (setting) => this.buildMusicUrlRow(setting, slot),
      });
      rows.push({
        name: `Name for link ${String(slot + 1)}`,
        desc: MUSIC_NAME_DESC,
        render: (setting) => this.buildMusicNameRow(setting, slot),
      });
    }
    return rows;
  }

  private musicSlotUi: MusicSlotUi[] = [];
  private linkProbeCache = new Map<string, { result: LinkProbeResult; at: number }>();

  private musicSlot(slot: number): MusicSlotUi {
    let ui = this.musicSlotUi[slot];
    if (!ui) {
      ui = { urlInput: null, nameInput: null, errorEl: null, token: 0, probe: null };
      this.musicSlotUi[slot] = ui;
    }
    return ui;
  }

  /**
   * Leaving the tab. A link check still in the air is not dropped: it was
   * asked about the link the slot still holds, so its answer is kept for the
   * next render — painted then, its name offered to no one — and one whose
   * link has changed since does nothing (runMusicLinkProbe). The tokens keep a
   * request not yet sent for a link since changed unsent.
   */
  override hide(): void {
    for (const ui of this.musicSlotUi) {
      if (ui) ui.token++;
    }
    for (const ui of Object.values(this.cueRowUi)) {
      ui.token++;
      ui.statusToken++;
    }
    // A preview belongs to this screen: closing it must not leave a 30-second
    // sound playing with no ■ left to press.
    this.plugin.timer.stopPreview();
    this.plugin.timer.setPreviewListener(null);
    super.hide();
  }

  /**
   * One music-link row, shared by both settings paths so they cannot drift.
   * Returns the teardown the 1.13 render hook wants; harmless to ignore.
   *
   * Deliberately NOT the declarative `validate` hook, even though it accepts a
   * promise: that hook is awaited inside the control's own per-keystroke
   * handler, with no debouncing and no sequencing of its own, so a slow answer
   * to an old keystroke can land after a newer one. The debounce and the token
   * below are the whole point, and they have to live outside it.
   */
  private buildMusicUrlRow(setting: Setting, slot: number): () => void {
    const ui = this.musicSlot(slot);
    const urlKey = MUSIC_URL_KEYS[slot];
    setting.addText((text) => {
      ui.urlInput = text;
      text
        .setPlaceholder("Paste a YouTube link")
        .setValue(this.plugin.settings[urlKey])
        .onChange((value) => {
          void this.handleMusicUrlInput(slot, value);
        });
    });
    setting.settingEl.addClass("gp-setting-with-error");
    ui.errorEl = setting.controlEl.createDiv("gp-setting-error");
    // Paint what the STORED value already says. The sync validate hook used to
    // do this for free on mount, and a link that is broken in data.json must not
    // become invisible here just because nobody has typed in the box yet.
    const stored = this.plugin.settings[urlKey];
    this.paintMusicLinkError(slot, validateMusicUrl(stored) ?? this.cachedLinkVerdict(stored));
    return () => {
      ui.token++;
      ui.urlInput = null;
      ui.errorEl = null;
    };
  }

  /** The name row beside a link. Held onto so a probe can offer a name into it. */
  private buildMusicNameRow(setting: Setting, slot: number): () => void {
    const ui = this.musicSlot(slot);
    const nameKey = MUSIC_NAME_KEYS[slot];
    setting.addText((text) => {
      ui.nameInput = text;
      text
        .setPlaceholder(MUSIC_NAME_PLACEHOLDERS[slot] ?? "")
        .setValue(this.plugin.settings[nameKey])
        .onChange((value) => {
          void this.commitMusicName(slot, value);
        });
    });
    return () => {
      ui.nameInput = null;
    };
  }

  private async commitMusicName(slot: number, value: string): Promise<void> {
    const nameKey = MUSIC_NAME_KEYS[slot];
    this.plugin.settings[nameKey] = value.trim();
    await this.plugin.saveSettings();
    this.applySettingsToOpenViews();
  }

  /**
   * What YouTube said about this link a moment ago, if it is still fresh
   * enough to stand in for asking — never a request, as this runs at render.
   * On 1.13 the row is built again each time its page opens, and without this
   * a verdict painted before Back was gone after it.
   */
  private cachedLinkVerdict(stored: string): string | null {
    const url = stored.trim();
    const target = url === "" ? null : parseYouTubeUrl(url);
    const cached = this.linkProbeCache.get(url);
    if (target === null || cached === undefined) return null;
    if (cached.result.status !== 200 && Date.now() - cached.at >= MUSIC_LINK_CACHE_TTL_MS) {
      return null;
    }
    return describeLinkCheck(cached.result.status, target);
  }

  private paintMusicLinkError(slot: number, message: string | null): void {
    const el = this.musicSlot(slot).errorEl;
    if (!el) return;
    el.setText(message ?? "");
  }

  private async handleMusicUrlInput(slot: number, raw: string): Promise<void> {
    const ui = this.musicSlot(slot);
    // Every keystroke invalidates whatever is in flight for this slot.
    const token = ++ui.token;
    const value = raw.trim();
    const urlKey = MUSIC_URL_KEYS[slot];
    this.plugin.settings[urlKey] = value;
    await this.plugin.saveSettings();
    this.applySettingsToOpenViews();

    // Tier 1: is this a YouTube link at all. Local, instant, and the only check
    // that can be certain.
    const syntax = validateMusicUrl(value);
    if (syntax !== undefined) {
      this.paintMusicLinkError(slot, syntax);
      return;
    }
    this.paintMusicLinkError(slot, null);
    if (value === "") return;
    const target = parseYouTubeUrl(value);
    if (target === null) return;
    // Tier 2: does YouTube have it, and what is it called. One request answers
    // both. (There is no tier 3 — whether it will actually PLAY depends on the
    // Referer the iframe sends, which this request cannot reproduce.)
    ui.probe ??= debounce(
      (url: string, probeTarget: MusicTarget, issuedToken: number) => {
        void this.runMusicLinkProbe(slot, url, probeTarget, issuedToken);
      },
      MUSIC_LINK_CHECK_DEBOUNCE_MS,
      true
    );
    ui.probe(value, target, token);
  }

  private async runMusicLinkProbe(
    slot: number,
    frozenUrl: string,
    target: MusicTarget,
    token: number
  ): Promise<void> {
    const ui = this.musicSlot(slot);
    // The slot must still hold the link we ask about. Compared against the
    // string frozen when the request was issued, never against the live
    // setting — that is 0.5.6's provenance rule, and the reason a position
    // could once be stamped with the wrong URL. Each keystroke stores the box,
    // so this is also "no keystroke has moved on from it".
    const stillThisLink = () => this.plugin.settings[MUSIC_URL_KEYS[slot]].trim() === frozenUrl;
    // A request whose row has gone (on 1.13 Back closes the page and its
    // teardown bumps the token) is still made while the slot holds the link:
    // the answer is kept for when the page opens again, which paints it
    // (cachedLinkVerdict). Pasting and pressing Back within a moment used to
    // drop it for good.
    if (token !== ui.token && !stillThisLink()) return;

    const cached = this.linkProbeCache.get(frozenUrl);
    const fresh =
      cached !== undefined &&
      (cached.result.status === 200 || Date.now() - cached.at < MUSIC_LINK_CACHE_TTL_MS);
    const result = fresh && cached !== undefined ? cached.result : await probeMusicLink(target);
    // Could not ask. Saying nothing beats accusing a link that may be fine.
    if (result === null) return;
    // About frozenUrl whatever the box holds now.
    if (!fresh) this.linkProbeCache.set(frozenUrl, { result, at: Date.now() });
    // The user has moved on from this link while the request was out.
    if (!stillThisLink()) return;
    // Into the row that is up now, if any (none while its page is closed);
    // the name as ever only as an offer, into a box that is up
    // (maybePrefillMusicName).
    this.paintMusicLinkError(slot, describeLinkCheck(result.status, target));
    this.maybePrefillMusicName(slot, result.name);
  }

  /**
   * Offer the name YouTube reports, and only ever as an offer: a name the user
   * has typed is never overwritten, and neither is one they are in the middle
   * of typing.
   *
   * The stored setting is trimmed, so "the setting is empty" is not enough on
   * its own — someone who typed a letter and deleted it, or only whitespace,
   * has an empty setting with their cursor still in the box, and writing there
   * would rewrite the field under the caret. That window grows with latency,
   * and it is the one moment "still allow edits" is most visibly broken.
   */
  private maybePrefillMusicName(slot: number, name: string): void {
    if (name === "") return;
    const nameKey = MUSIC_NAME_KEYS[slot];
    if (this.plugin.settings[nameKey].trim() !== "") return;
    // Only into a name box that is up: an answer that lands after its page
    // closed (or the settings did) offers nothing to nobody, and a name
    // written then would appear without anyone having seen it offered.
    const input = this.musicSlot(slot).nameInput;
    if (input === null) return;
    if (!input.inputEl.isConnected) return;
    if (input.getValue().trim() !== "") return;
    if (activeDocument.activeElement === input.inputEl) return;
    input.setValue(name);
    void this.commitMusicName(slot, name);
  }

  private readonly cueRowUi: Record<CueEdge, CueRowUi> = {
    focus: { playButton: null, button: null, statusEl: null, token: 0, statusToken: 0 },
    break: { playButton: null, button: null, statusEl: null, token: 0, statusToken: 0 },
  };

  /**
   * One sound row (0.6.7): ▶ to listen, and a button naming the sound that
   * opens the picker. A render row on both settings paths, like the music
   * links: 1.13's `file` control does not exist below 1.13 (the pre-1.13 path
   * would draw an empty row), and it could not offer the built-ins anyway.
   *
   * Nothing here fans out to open panels: no panel shows the choice, and the
   * engine reads it when a cue plays. Picking a sound is set once — not a
   * level and not a mute — so it lives on this surface alone.
   */
  private cueRow(edge: CueEdge): SettingRowSpec {
    return {
      name: edge === "focus" ? FOCUS_END_CUE_NAME : BREAK_END_CUE_NAME,
      desc: edge === "focus" ? FOCUS_END_CUE_DESC : BREAK_END_CUE_DESC,
      render: (setting) => this.buildCueRow(setting, edge),
    };
  }

  private buildCueRow(setting: Setting, edge: CueEdge): () => void {
    const ui = this.cueRowUi[edge];
    // ▶ plays this row's sound; while it plays the same button is ■ and
    // stops it. setTooltip is the right call here, unlike on the timer's
    // controls: it sets aria-label, and an icon-only button has no other name.
    setting.addExtraButton((btn) => {
      ui.playButton = btn;
      btn.onClick(() => {
        if (this.plugin.timer.previewingEdge() === edge) this.plugin.timer.stopPreview();
        else void this.previewCue(edge);
      });
    });
    this.plugin.timer.setPreviewListener(() => {
      this.paintPreviewButton("focus");
      this.paintPreviewButton("break");
    });
    this.paintPreviewButton(edge);
    setting.addButton((btn) => {
      ui.button = btn;
      btn.onClick(() => {
        new CuePickerModal(this.app, (choice) => {
          void this.pickCue(edge, choice);
        }).open();
      });
    });
    this.paintCueButton(edge);
    // Under the description, not in the control column as the music links do
    // it. That column wraps to give its message a line of its own, and on a
    // phone — where Obsidian makes a settings button full width — the wrap
    // also pushed the chooser onto a line below ▶.
    const statusEl = setting.infoEl.createDiv("gp-setting-note");
    ui.statusEl = statusEl;
    void this.refreshCueStatus(edge);
    return () => {
      ui.token++;
      ui.statusToken++;
      ui.playButton = null;
      ui.button = null;
      ui.statusEl = null;
      statusEl.remove();
      // A preview belongs to these rows. On 1.13 Back closes their page and
      // runs this, and hide() is not called (only closing the settings,
      // leaving the tab or clicking its own entry in the sidebar does): without this, a 30-second preview played on
      // with no ■ left to press, and one still loading its file started after
      // the page had gone. Unconditional — previewingEdge() is null while a
      // file loads — and harmless twice; the next render sets the listener
      // again.
      this.plugin.timer.stopPreview();
      this.plugin.timer.setPreviewListener(null);
    };
  }

  private paintCueStatus(edge: CueEdge, message: string): void {
    this.cueRowUi[edge].statusEl?.setText(message);
  }

  /** ■ while this row's preview plays, ▶ otherwise — asked of the engine, which owns it. */
  private paintPreviewButton(edge: CueEdge): void {
    const playing = this.plugin.timer.previewingEdge() === edge;
    this.cueRowUi[edge].playButton
      ?.setIcon(playing ? "square" : "play")
      .setTooltip(playing ? "Stop" : "Play");
  }

  /** Name the stored sound on the row's button — from the setting, never from a pick. */
  private paintCueButton(edge: CueEdge): void {
    this.cueRowUi[edge].button?.setButtonText(
      cueLabel(this.plugin.settings[CUE_SETTING_KEY[edge]], edge)
    );
  }

  /**
   * Say why a saved file plays the built-in instead — missing on this device,
   * unplayable here, grown past the limits since it was picked — or nothing.
   * The tab is where this is said, never a Notice when the cue plays: the end
   * of a session is the one moment the plugin keeps quiet on purpose.
   */
  private async refreshCueStatus(edge: CueEdge): Promise<void> {
    const ui = this.cueRowUi[edge];
    const token = ++ui.statusToken;
    const cue = resolveCue(this.plugin.settings[CUE_SETTING_KEY[edge]], edge);
    if (cue.path === null) {
      this.paintCueStatus(edge, "");
      return;
    }
    const load = await this.plugin.timer.loadCustomCue(cue.path);
    if (token !== ui.statusToken) return;
    this.paintCueStatus(edge, load.ok ? "" : describeCueFallback(load.problem, cue.path, edge));
  }

  /** ▶. Silent while "Timer sounds" is off, and it says so rather than nothing. */
  private async previewCue(edge: CueEdge): Promise<void> {
    // Taken at the click: a pick made while this waits on a file bumps it, and
    // then owns the status line — its refusal must not be wiped by this.
    const statusToken = this.cueRowUi[edge].statusToken;
    const result = await this.plugin.timer.previewEndCue(edge);
    if (result === "muted") new Notice(CUE_MUTED_NOTICE);
    if (this.cueRowUi[edge].statusToken !== statusToken) return;
    // A saved file that could not load just played the built-in; the line says why.
    void this.refreshCueStatus(edge);
  }

  /**
   * A choice from the picker. A file is checked BEFORE it is saved — read,
   * decoded, measured — and refused with a reason if it cannot play, so
   * nothing unplayable is ever stored. Then the new sound plays once, the way
   * a ringtone picker does.
   */
  private async pickCue(edge: CueEdge, choice: CueChoice): Promise<void> {
    // Still inside the click that chose it: iOS lets only a user gesture start
    // WebAudio, and everything below is past an await.
    this.plugin.timer.wakeAudio();
    // Choosing another sound silences the one playing at once — not after the
    // new file has been read and checked, which can take a moment.
    this.plugin.timer.stopPreview();
    const ui = this.cueRowUi[edge];
    const token = ++ui.token;
    ui.statusToken++;
    if (choice.kind === "file") {
      const load = await this.plugin.timer.loadCustomCue(choice.path, true);
      // A later pick, a re-render or closing the tab has overtaken this one.
      // Its file was held for it — a pick's load keeps an unchosen file until
      // the pick decides — so let go of it, or it stays decoded all session.
      if (token !== ui.token) {
        this.plugin.timer.releaseUnchosenCues();
        return;
      }
      if (!load.ok) {
        // Moved as the outcome is painted, so a ▶ clicked while this pick
        // was reading its file skips its own refresh instead of wiping this.
        ui.statusToken++;
        this.paintCueStatus(edge, describeCueRefusal(load.problem, choice.path));
        return;
      }
    }
    this.plugin.settings[CUE_SETTING_KEY[edge]] = cueChoiceValue(choice);
    // Named now, with the setting, not after the save: a later pick can
    // overtake this one during the save and stop at its token check, and a
    // refused one never repaints — so waiting left the button naming a sound
    // that was no longer stored.
    this.paintCueButton(edge);
    await this.plugin.saveSettings();
    // The file it replaces — or the one refused just before — need not stay
    // decoded. Run for every saved pick, built-ins included: nothing else
    // sweeps the cache when a row goes back to a built-in.
    this.plugin.timer.releaseUnchosenCues();
    if (token !== ui.token) return;
    ui.statusToken++;
    this.paintCueStatus(edge, "");
    await this.previewCue(edge);
  }

  /**
   * The log folder row (0.6.9): a text box that checks what is typed and says
   * what it did under the row — the vault's top level refused, an existing
   * folder's own capitalisation used, and, once the folder moves away from
   * one holding logs, that those stay where they are (F37, F61). A render row
   * on both paths, like the music links, because a control row has nowhere to
   * say any of it.
   *
   * The stored value is checked too, as the tab opens: one saved before 0.6.9
   * can be the top level or another folder's capitalisation, and nothing else
   * would say so until it is retyped (F29). Said, not changed — opening the
   * tab writes nothing.
   */
  private buildLogFolderRow(setting: Setting): () => void {
    // The folder as the row found it — when its page opened, on 1.13, and
    // when the tab did before that: moving away from it leaves its logs
    // behind, whatever is typed on the way.
    const opened = this.plugin.settings.logFolderPath;
    const openedHoldsLogs = holdsLogs(this.app, opened);
    const note = setting.infoEl.createDiv("gp-setting-note");
    const problem = logFolderProblem(opened, this.app.vault);
    if (problem !== null) note.setText(logFolderProblemNote(problem));
    setting.addText((text) =>
      text
        .setPlaceholder("Example: pomodoro_logs")
        .setValue(opened)
        .onChange((value) => {
          void this.writeLogFolder(value, opened, openedHoldsLogs, note);
        })
    );
    // Under the description, outside the control column.
    return () => {
      note.remove();
    };
  }

  /** Check and store a typed log folder, and say what happened under the row. */
  private async writeLogFolder(
    value: string,
    opened: string,
    openedHoldsLogs: boolean,
    note: HTMLElement
  ): Promise<void> {
    const result = resolveLogFolderInput(value, this.app.vault);
    if (result.kind === "root") {
      // Not stored: what was saved before stays, and keeps being used — and
      // that may be the empty box of the keystroke before, so say which (F32).
      note.setText(logFolderRootMessage(this.plugin.settings.logFolderPath));
      note.toggleClass("gp-setting-note-info", false);
      return;
    }
    const messages: string[] = [];
    if (result.adopted !== null) messages.push(logFolderAdoptedMessage(result.adopted));
    if (openedHoldsLogs && !sameLogFolder(opened, result.value)) {
      messages.push(logFolderLeftMessage(opened));
    }
    note.setText(messages.join(" "));
    note.toggleClass("gp-setting-note-info", true);
    this.plugin.settings.logFolderPath = result.value;
    await this.plugin.saveSettings();
    // Today's total, the goal ring and the panels' goal line all come from
    // the log folder, and nothing else would re-read it while idle.
    this.plugin.logFolderChanged();
    // The copied code names the folder.
    this.refreshQueryPreview();
  }

  /**
   * This device's name (0.7.0): each line this device's timer or a recovery
   * writes carries it as Device. Kept in device storage, never data.json — a
   * name typed on the laptop must not reach the phone — so it is a render row
   * on both paths: a control row reads and writes a settings key. Stored as
   * typed (trimmed), at every keystroke like the tab's other text rows; the
   * note under it shows what a line will write when cleaning changes it.
   */
  private buildDeviceNameRow(setting: Setting): () => void {
    const storage = deviceStorage(this.app);
    const stored = readDeviceName(storage);
    const note = setting.infoEl.createDiv("gp-setting-note gp-setting-note-info");
    note.setText(deviceNameNote(stored));
    setting.addText((text) =>
      text
        .setPlaceholder("Example: Work laptop")
        .setValue(stored)
        .onChange((value) => {
          saveDeviceName(storage, value);
          note.setText(deviceNameNote(value));
        })
    );
    return () => {
      note.remove();
    };
  }

  /**
   * The Columns row (0.7.0): the Simple and Detailed buttons; under the name
   * the columns in the table, in order, each with ↑ / ↓ / ✕; and under them
   * "Add a column", one button per column not in the table, in catalog order.
   * No drag, which is 1.13-only and leaves a keyboard or a phone with nothing.
   * A render row on both paths. Every change is written at once, as the
   * tab's other rows are.
   *
   * Order only means something for a column in the table, so only those have
   * arrows (the first design gave all 18 a switch and arrows, 26 of which
   * moved columns nobody could see).
   */
  private buildColumnsRow(setting: Setting): () => void {
    setting.settingEl.addClass("gp-setting-wide");
    for (const preset of ["simple", "detailed"] as const) {
      setting.addButton((btn) =>
        btn.setButtonText(preset === "simple" ? "Simple" : "Detailed").onClick(() => {
          void this.applyColumnPreset(preset);
        })
      );
    }
    // Named by what is on screen, never an aria-label: Obsidian shows any
    // [aria-label] as a tooltip for whatever is under the pointer inside it
    // (both versions' app.js), so "Columns in the table" popped up over every
    // column name, and "Add a column" between two of its buttons.
    const list = setting.settingEl.createDiv({ cls: "gp-column-list", attr: { role: "list" } });
    const labelId = `gp-column-add-label-${String(++columnAddLabelSeq)}`;
    const add = setting.settingEl.createDiv({
      cls: "gp-column-add",
      attr: { role: "group", "aria-labelledby": labelId },
    });
    add.createDiv({ cls: "gp-column-add-label", text: COLUMN_ADD_LABEL, attr: { id: labelId } });
    const chips = add.createDiv("gp-column-chips");
    // Says what each change did, for a screen reader: after ✕ or an add,
    // focus lands on a button that does not name the column acted on. There
    // from the start, empty — a region made at its first message is often
    // not read.
    const status = setting.settingEl.createDiv({
      cls: "gp-column-status",
      attr: { role: "status", "aria-live": "polite" },
    });
    this.columnListEl = list;
    this.columnAddEl = add;
    this.columnChipsEl = chips;
    this.columnStatusEl = status;
    this.paintColumnList();
    return () => {
      // Outside the control column, which is all a re-render on the same
      // Setting would clear.
      list.remove();
      add.remove();
      status.remove();
      // Only this render's own list: a teardown that runs after the next
      // render must not take that one's away.
      if (this.columnListEl !== list) return;
      this.columnListEl = null;
      this.columnAddEl = null;
      this.columnChipsEl = null;
      this.columnStatusEl = null;
      this.columnItems = [];
      this.columnChips = [];
    };
  }

  /** Both parts built afresh from the stored columns. */
  private paintColumnList(): void {
    const list = this.columnListEl;
    const chips = this.columnChipsEl;
    if (list === null || chips === null) return;
    list.empty();
    chips.empty();
    const columns = arrangeQueryColumns(resolveQueryColumns(this.plugin.settings.queryColumns));
    this.columnItems = columns.filter((c) => c.on).map((c) => this.buildColumnItem(list, c.id));
    this.columnChips = columns.filter((c) => !c.on).map((c) => this.buildColumnChip(chips, c.id));
    this.paintColumnStates();
  }

  private buildColumnItem(list: HTMLElement, id: QueryColumnId): ColumnItemUi {
    const label = columnLabel(id);
    const el = list.createDiv({ cls: "gp-column-item", attr: { role: "listitem" } });
    el.createSpan({ cls: "gp-column-name", text: label });
    const up = columnControl(el, "arrow-up", `Move ${label} up`, () => {
      void this.moveColumn(id, -1);
    });
    const down = columnControl(el, "arrow-down", `Move ${label} down`, () => {
      void this.moveColumn(id, 1);
    });
    const remove = columnControl(el, "x", `Remove ${label}`, () => {
      void this.removeColumn(id);
    });
    remove.extraSettingsEl.addClass("gp-column-remove");
    // A double click on any of the three is one press. After ✕ the row below
    // slides up under the pointer, and after ↑ or ↓ this row moves away from
    // it and the neighbour it swapped with takes its place — so the second
    // click would take out the next column, or move the neighbour straight
    // back (in Chromium under both versions' CSS, a double click on ↓ left
    // the list as it was). Caught on the way down, before Obsidian's own
    // listener on the button, which gives the callback no event to read.
    el.addEventListener(
      "click",
      (event: MouseEvent) => {
        if (event.detail <= 1) return;
        const buttons = [up, down, remove].map((control) => control.extraSettingsEl);
        if (buttons.some((button) => button.contains(event.target as Node))) {
          event.stopPropagation();
        }
      },
      { capture: true }
    );
    return { id, el, up, down, remove };
  }

  /**
   * A plain button: Tab reaches it, and Enter and Space press it, on every
   * version, with nothing added. Its label says what pressing it does, and
   * the stylesheet keeps Obsidian from showing that label again as a tooltip
   * over the name it repeats.
   */
  private buildColumnChip(chips: HTMLElement, id: QueryColumnId): ColumnChipUi {
    const label = columnLabel(id);
    const el = chips.createEl("button", {
      cls: "gp-column-chip",
      attr: { type: "button", "aria-label": `Add ${label}` },
    });
    setIcon(el.createSpan({ cls: "gp-column-chip-icon" }), "plus");
    el.createSpan({ cls: "gp-column-chip-name", text: label });
    el.addEventListener("click", (event: MouseEvent) => {
      // One press for a double click: the next button slides under the pointer.
      if (event.detail > 1) return;
      void this.addColumn(id);
    });
    return { id, el };
  }

  private sayColumns(message: string): void {
    this.columnStatusEl?.setText(message);
  }

  /**
   * Which buttons can be used: ↑ not on the first column, ↓ not on the last,
   * and ✕ not on the one column left in the table — a table needs one. And
   * "Add a column" only while there is one to add.
   */
  private paintColumnStates(): void {
    const count = this.columnItems.length;
    this.columnItems.forEach((item, index) => {
      setControlDisabled(item.up, index === 0);
      setControlDisabled(item.down, index === count - 1);
      setControlDisabled(item.remove, count === 1);
      // The tooltip is the accessible name too: it says what the button does
      // and to which column even when it cannot, and then why.
      const name = `Remove ${columnLabel(item.id)}`;
      item.remove.setTooltip(count === 1 ? `${name}. ${COLUMN_LAST_SHOWN_TOOLTIP}` : name);
    });
    this.columnAddEl?.toggleClass("gp-column-add-empty", this.columnChips.length === 0);
  }

  /**
   * Take a column out of the table. Its button is put among the others first,
   * then focus moves — to the ✕ that takes this one's place, or the one above
   * it, or, when the column left is the last and its ✕ is disabled, to the
   * button just made — and only then is the row taken out: removing the node
   * that holds focus drops focus to the page in Chromium.
   */
  private async removeColumn(id: QueryColumnId): Promise<void> {
    const next = removeQueryColumn(resolveQueryColumns(this.plugin.settings.queryColumns), id);
    if (next === null) return;
    this.plugin.settings.queryColumns = formatQueryColumns(next);
    const at = this.columnItems.findIndex((item) => item.id === id);
    const item = this.columnItems[at];
    const chips = this.columnChipsEl;
    if (item === undefined || chips === null) {
      this.paintColumnList();
    } else {
      const chip = this.buildColumnChip(chips, id);
      const after = this.columnChips.findIndex((c) => catalogIndex(c.id) > catalogIndex(id));
      if (after === -1) {
        this.columnChips.push(chip);
      } else {
        this.columnChips[after].el.before(chip.el);
        this.columnChips.splice(after, 0, chip);
      }
      this.columnItems.splice(at, 1);
      this.paintColumnStates();
      const neighbour = (this.columnItems[at] ?? this.columnItems[at - 1])?.remove;
      (neighbour !== undefined && !neighbour.disabled
        ? neighbour.extraSettingsEl
        : chip.el
      ).focus();
      item.el.remove();
    }
    this.sayColumns(columnRemovedMessage(columnLabel(id)));
    this.refreshQueryPreview();
    await this.plugin.saveSettings();
  }

  /**
   * Add a column at the end of the table. Its row is built first, then focus
   * moves — to the button that takes this one's place, or the one before it,
   * or, when none is left, to the new row's ↑, the likely next press (never
   * disabled: the row is not the first) — and only then is the button taken
   * out, for the reason removeColumn gives.
   */
  private async addColumn(id: QueryColumnId): Promise<void> {
    const next = addQueryColumn(resolveQueryColumns(this.plugin.settings.queryColumns), id);
    if (next === null) return;
    this.plugin.settings.queryColumns = formatQueryColumns(next);
    const at = this.columnChips.findIndex((c) => c.id === id);
    const chip = this.columnChips[at];
    const list = this.columnListEl;
    if (chip === undefined || list === null) {
      this.paintColumnList();
    } else {
      const item = this.buildColumnItem(list, id);
      this.columnItems.push(item);
      this.columnChips.splice(at, 1);
      this.paintColumnStates();
      ((this.columnChips[at] ?? this.columnChips[at - 1])?.el ?? item.up.extraSettingsEl).focus();
      chip.el.remove();
    }
    this.sayColumns(columnAddedMessage(columnLabel(id), next.filter((c) => c.on).length));
    this.refreshQueryPreview();
    await this.plugin.saveSettings();
  }

  /**
   * Swap a column with its neighbour in the table. The NEIGHBOUR's node is
   * moved, never the pressed one: moving the node that holds focus drops
   * focus to the page in Chromium, and pressing ↑ again must keep going. When
   * the column reaches the top (or bottom), the pressed arrow is about to be
   * disabled, so focus goes to the other one FIRST: disabling the focused one
   * takes its tabindex off, which blurs it to the page for an instant.
   */
  private async moveColumn(id: QueryColumnId, delta: -1 | 1): Promise<void> {
    const next = moveShownColumn(resolveQueryColumns(this.plugin.settings.queryColumns), id, delta);
    if (next === null) return;
    this.plugin.settings.queryColumns = formatQueryColumns(next);
    const item = this.columnItems.find((i) => i.id === id);
    const at = item === undefined ? -1 : this.columnItems.indexOf(item);
    const other = this.columnItems[at + delta];
    if (item !== undefined && other !== undefined) {
      if (delta < 0) item.el.after(other.el);
      else item.el.before(other.el);
      this.columnItems[at] = other;
      this.columnItems[at + delta] = item;
      const pressed = delta < 0 ? item.up : item.down;
      const reachedEnd = delta < 0 ? at + delta === 0 : at + delta === this.columnItems.length - 1;
      const target = reachedEnd ? (delta < 0 ? item.down : item.up) : pressed;
      // Enabled ahead of the paint (it ends enabled anyway), or focus() on a
      // disabled one — no tabindex — would do nothing.
      setControlDisabled(target, false);
      target.extraSettingsEl.focus();
      this.paintColumnStates();
    } else {
      this.paintColumnList();
    }
    const shown = next.filter((c) => c.on);
    this.sayColumns(
      columnMovedMessage(columnLabel(id), shown.findIndex((c) => c.id === id) + 1, shown.length)
    );
    this.refreshQueryPreview();
    await this.plugin.saveSettings();
  }

  /** Simple or Detailed: a starting point the list is rewritten to, not a mode kept. */
  private async applyColumnPreset(preset: QueryPreset): Promise<void> {
    const columns = presetColumns(preset);
    this.plugin.settings.queryColumns = formatQueryColumns(columns);
    this.paintColumnList();
    this.sayColumns(columnPresetMessage(preset, columns.filter((c) => c.on).length));
    this.refreshQueryPreview();
    await this.plugin.saveSettings();
  }

  /**
   * The Code row: a closed "Show the code" holding the sessions table as the
   * first Copy button gives it, kept in step with the rows above it. No name:
   * the summary says what it is.
   */
  private buildQueryCodeRow(setting: Setting): () => void {
    setting.settingEl.addClass("gp-setting-code");
    const details = setting.settingEl.createEl("details", { cls: "gp-query-code" });
    // A tabindex, though a summary can be focused without one: Obsidian 1.13's
    // settings take Tab over and walk only the elements its own list names
    // (links, buttons, inputs, [tabindex] …), and a bare summary is not among
    // them, so Tab passed "Show the code" by and it could not be opened from
    // the keyboard (app.js, 1.13.7). Enter and Space still open it natively.
    details.createEl("summary", { text: QUERY_CODE_SUMMARY, attr: { tabindex: "0" } });
    const pre = details.createEl("pre", { cls: "gp-query-code-text" });
    this.queryCodeEl = pre;
    this.refreshQueryPreview();
    return () => {
      details.remove();
      if (this.queryCodeEl === pre) this.queryCodeEl = null;
    };
  }

  /** Rewrite the code preview from the settings as they are now. Safe before it renders. */
  private refreshQueryPreview(): void {
    if (this.queryCodeEl === null) return;
    const made = this.queryCodeFor("sessions");
    this.queryCodeEl.setText("code" in made ? made.code : QUERY_NO_FOLDER_PREVIEW);
  }

  /**
   * One Copy button's code, from the settings alone — nothing awaited, so the
   * clipboard is reached inside the click (copyText) — or the notice saying
   * why there is none: no log folder, or the vault's top level, which
   * Dataview's folder lookup cannot name.
   */
  private queryCodeFor(kind: QueryCopyKind): { code: string } | { notice: string } {
    const stored = this.plugin.settings.logFolderPath;
    const where = queryFolder(stored, logFolderProblem(stored, this.app.vault));
    if ("refused" in where) {
      return {
        notice:
          where.refused === "root"
            ? logFolderProblemNotice(stored, { kind: "root" })
            : NO_LOG_FOLDER_NOTICE,
      };
    }
    return { code: queryCode(kind, queryOptions(this.plugin.settings, where.folder)) };
  }

  private copyQuery(copy: (typeof QUERY_COPIES)[number]): void {
    const made = this.queryCodeFor(copy.kind);
    if ("notice" in made) {
      new Notice(made.notice);
      return;
    }
    copyText(this.app, made.code, copy.copied);
  }

  /**
   * The live outcome line closing each moment's group — the same sentence the
   * timer panel shows, for the same reason: "Play it when focus time is up" does
   * not say whether it still applies when the break starts on its own, and that
   * question should not need an experiment.
   *
   * It is a `render` row rather than a `desc` string because a description is
   * baked in at definition time, and 1.13.7 reads the definitions once, when
   * the plugin loads (its typings say "on every display()"; its code calls
   * them from update() alone) — so a static string would describe the
   * settings as they were then. And `refreshDomState()`, which is all
   * Obsidian runs after `setControlValue`, only re-evaluates
   * `visible`/`disabled` predicates and does not re-render, so the text would
   * sit there contradicting the toggle the user just flipped. Instead the
   * node is built at render and rewritten by `refreshEndSummaries()` from the
   * one place all four settings are written.
   *
   * `name`/`desc` are deliberately empty so the two render paths still describe
   * the row identically; everything visible is built in the callback.
   */
  private endSummaryRow(edge: SessionEndEdge): SettingRowSpec {
    return {
      name: "",
      desc: "",
      render: (setting: Setting) => {
        setting.settingEl.addClass("gp-setting-summary");
        const el = setting.settingEl.createDiv("gp-setting-summary-text");
        el.setText(sessionEndSummary(edge, this.plugin.settings));
        this.endSummaryEls.set(edge, el);
        // Built outside the control column, which is all a re-render on the
        // same Setting would clear.
        return () => {
          el.remove();
          if (this.endSummaryEls.get(edge) === el) this.endSummaryEls.delete(edge);
        };
      },
    };
  }

  /** Rewrite both outcome lines in place. Cheap, and safe before either renders. */
  private refreshEndSummaries(): void {
    for (const [edge, el] of this.endSummaryEls) {
      el.setText(sessionEndSummary(edge, this.plugin.settings));
    }
  }

  private applySettingsToOpenViews(): void {
    const hasApplySettings = (view: unknown): view is { applySettings: () => void } => {
      if (!view || typeof view !== "object") return false;
      return (
        "applySettings" in view &&
        typeof (view as { applySettings?: unknown }).applySettings === "function"
      );
    };

    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_GENTLE_POMO);
    for (const leaf of leaves) {
      const view: unknown = leaf.view;
      if (hasApplySettings(view)) view.applySettings();
    }
  }

  /**
   * Every settings row, once. Both paths render from this and nothing else,
   * which is what makes them incapable of drifting: on 1.13+
   * getSettingDefinitions maps it to Obsidian's declarative shape, and below
   * that display() walks it with renderSettingRow. Adding a setting means
   * adding one entry here — there is no second list to remember.
   */
  private settingPages(): SettingPageSpec[] {
    const settings = () => this.plugin.settings;
    return [
      {
        name: TIMER_PAGE,
        desc: TIMER_PAGE_DESC,
        value: () => timerPageValue(settings()),
        groups: [
          {
            heading: "Display & behavior",
            rows: [
              {
                name: "Auto-open on startup",
                desc: "Open the timer panel in the right sidebar when Obsidian starts.",
                control: { type: "toggle", key: "autoOpenOnStartup" },
              },
            ],
          },
          {
            heading: "Timer appearance",
            rows: [
              {
                name: "Theme",
                desc: "Visual style for the timer.",
                control: {
                  type: "dropdown",
                  key: "theme",
                  options: { ...THEMES },
                },
              },
              {
                name: "Show day/night indicator",
                desc: "Show a subtle sun/moon indicator above the timer.",
                control: { type: "toggle", key: "showDayNightIndicator" },
              },
              {
                name: "Show estimated end time",
                desc: "Show the projected finish time on the timer while a session is running.",
                control: { type: "toggle", key: "showEndTime" },
              },
            ],
          },
          {
            heading: "Long break",
            rows: [
              {
                name: "Long break duration (minutes)",
                desc: "Length of the long break that replaces a regular break.",
                control: { type: "number", key: "longBreakMinutes", min: 1 },
              },
              {
                name: "Focus sessions before a long break",
                desc: "After this many focus sessions, the next break is a long one. The classic technique uses 4.",
                control: { type: "number", key: "longBreakEvery", min: 1 },
              },
            ],
          },
          {
            heading: "Daily focus goal",
            rows: [
              {
                name: "Daily focus goal (minutes)",
                desc: "Set to 0 to turn it off. Today's progress shows in the status bar, or in the timer panel on phones and tablets.",
                control: { type: "number", key: "dailyFocusGoalMinutes", min: 0 },
              },
              {
                // "Show a…", not "Notice when…": read alone, as settings search
                // shows it, a leading "Notice" is a verb.
                name: "Show a notice when you reach the goal",
                desc: "Show a one-time notice when today's focus first crosses the daily goal.",
                control: { type: "toggle", key: "goalNoticeEnabled" },
              },
            ],
          },
        ],
      },
      // Its own group from 0.6.8, when the status bar gained a time choice and
      // a text option, and its own page from 0.7.0. Like Notifications, built
      // on the desktop app only: the mobile apps have no status bar, so these
      // rows could do nothing on the device in your hand. The values still
      // sync.
      ...(Platform.isDesktopApp
        ? [
            {
              name: STATUS_BAR_PAGE,
              desc: STATUS_BAR_PAGE_DESC,
              value: () => statusBarPageValue(settings()),
              groups: [
                {
                  heading: "Status bar",
                  rows: [
                    {
                      name: "Show in status bar",
                      desc: "Show the timer and today's goal ring in the status bar at the bottom of the window. Click it for timer controls; hover for the details.",
                      control: { type: "toggle", key: "showInStatusBar" },
                    } satisfies SettingRowSpec,
                    {
                      name: "Time in status bar",
                      desc: "What the status bar shows beside Focus or Break. Hidden keeps the countdown out of sight, like the timer panel does; hover to see it.",
                      control: {
                        type: "dropdown",
                        key: "statusBarTime",
                        options: { ...STATUS_BAR_TIMES },
                      },
                    } satisfies SettingRowSpec,
                    {
                      name: "Show today's total as text",
                      desc: 'Show today\'s focus time as text beside the ring, for example "Today 1h 24m / 4h 0m".',
                      control: { type: "toggle", key: "statusBarShowTotal" },
                    } satisfies SettingRowSpec,
                  ],
                },
              ],
            } satisfies SettingPageSpec,
          ]
        : []),
      {
        // "Sounds" where Notifications is not built: a page named for a group
        // it does not hold would send someone looking for it.
        name: Platform.isDesktopApp ? SOUNDS_PAGE : SOUNDS_PAGE_MOBILE,
        desc: SOUNDS_PAGE_DESC,
        value: () => soundsPageValue(settings()),
        groups: [
          {
            // The two switches, and nothing else. From 0.6.3 this group also held
            // the four end-of-session rows, and 0.6.7 first put the sound choosers
            // in a separate "Sounds" group after it — two headings that mean the
            // same thing, two auto-starts filed under a heading about sound, and
            // "what happens when focus ends?" answered in two places. The tab now
            // groups by MOMENT, with the headings the timer panel's gear uses, in
            // the panel's order (a test holds the two lists together).
            //
            // A mute is policy, so both switches are on both surfaces; a level is
            // moved while listening, so both volumes stay in the timer panel.
            heading: "Audio",
            rows: [
              {
                // The master gate for every timer sound on this page, and until
                // 0.6.3 it lived ONLY in the timer panel's gear — so a muted user
                // read "Rings when focus time is up" here with no way to see why
                // it did not, and no control on this screen to change it.
                name: MASTER_SOUND_LABEL,
                // Enumerates the two cues that have NO row of their own, positively.
                // The old "nothing below makes a sound" was true but taught the
                // wrong model — it implied the rows below were the whole set, so a
                // user could turn both off, expect silence, and meet a drum at
                // 00:00. It also has to disclaim the music: soundEnabled is read
                // only by TimerEngine.playSound and never reaches the player.
                desc: "Every sound the timer makes, including the drum when focus starts and the sound when you stop. Music is separate, and both volumes are in the timer panel.",
                control: { type: "toggle", key: "soundEnabled" },
              },
              // The music's mute belongs beside the timer's, not in the Music
              // group: that group is about which link plays, and its neighbour
              // "Show music player" STOPS playback, the opposite of a mute.
              //
              // The two VOLUMES are deliberately NOT here. A level is something you
              // move while listening, which is a timer-panel gesture; they have
              // been panel-only since 0.1.2 and stay that way. Both switches say
              // where to find them, so the omission reads as a decision, not a gap.
              {
                name: MUSIC_SOUND_LABEL,
                desc: "Off silences the music without stopping it, so a live stream stays live. Its volume is in the timer panel.",
                control: { type: "toggle", key: "musicSoundEnabled" },
              },
            ],
          },
          // The end of each session, one group per moment. The four switches are
          // fully INDEPENDENT: the sound governs the auto-start path too, so no
          // row is ever moot and none is hidden.
          //
          // The sound chooser comes FIRST. Below its switch it read as that
          // switch's child, and looked inert while the switch was off, though Stop
          // and Skip always play it; above it, the switch reads as one more
          // occasion for the sound just chosen — hence "Play it when…". The panel
          // keeps "Play a sound": it has no chooser for the "it" to point at.
          {
            heading: "When focus ends",
            rows: [
              this.cueRow("focus"),
              {
                name: "Play it when focus time is up",
                desc: "Off by default, so a session you want to keep going with is never interrupted.",
                control: { type: "toggle", key: "focusEndSoundEnabled" },
              },
              {
                name: AUTO_START_BREAK_LABEL,
                desc: "When focus time is up, begin the break without waiting. Silent unless the switch above is on too.",
                control: { type: "toggle", key: "autoStartBreak" },
              },
              this.endSummaryRow("focus"),
            ],
          },
          {
            heading: "When a break ends",
            rows: [
              this.cueRow("break"),
              {
                name: "Play it when break time is up",
                desc: "So a five-minute break doesn't quietly become twenty.",
                control: { type: "toggle", key: "breakEndSoundEnabled" },
              },
              {
                name: AUTO_START_FOCUS_LABEL,
                desc: "When break time is up, begin focusing without waiting. Silent unless the switch above is on too.",
                control: { type: "toggle", key: "autoStartFocus" },
              },
              this.endSummaryRow("break"),
            ],
          },
          // New in 0.6.6, and built on the desktop app only: the mobile apps have
          // no system notifications, and a switch that can do nothing on the
          // device in your hand is a switch that lies. The value itself still
          // syncs, so a phone never overwrites the choice made on a computer.
          //
          // Its own group rather than a row under either moment: it is one switch
          // for both ends, and the one end-of-session signal that is NOT a sound —
          // it exists for people who keep the sound off.
          ...(Platform.isDesktopApp
            ? [
                {
                  heading: "Notifications",
                  rows: [
                    {
                      name: SESSION_END_NOTIFICATION_LABEL,
                      desc: SESSION_END_NOTIFICATION_DESC,
                      control: { type: "toggle", key: "sessionEndNotification" },
                    } satisfies SettingRowSpec,
                  ],
                },
              ]
            : []),
        ],
      },
      {
        name: MUSIC_PAGE,
        desc: MUSIC_PAGE_DESC,
        value: () => musicPageValue(settings()),
        warning: () => musicPageWarning(settings()),
        groups: [
          {
            heading: "Music",
            rows: [
              // Rendered rather than declared, because the link check owns its own
              // debounce, its own staleness token and an error line of its own —
              // none of which the `validate` hook can carry (see buildMusicUrlRow).
              // setName/setDesc still come from here, so settings search keeps
              // finding these rows.
              ...this.musicLinkDefinitions(),
              {
                name: "Show music player",
                desc: "Show the music controls in the timer panel. Turning this off also stops playback.",
                control: { type: "toggle", key: "showMusicPlayer" },
              },
              {
                name: "Loop music",
                desc: "Replay the video or playlist from the start when it ends. Live streams aren't affected. Changing this reloads the player.",
                control: { type: "toggle", key: "musicLoop" },
              },
              {
                name: "Resume where you left off",
                desc: MUSIC_RESUME_DESC,
                control: { type: "toggle", key: "musicResume" },
              },
            ],
          },
        ],
      },
      {
        name: LOG_PAGE,
        desc: LOG_PAGE_DESC,
        value: () => logPageValue(settings()),
        // The top level, or another spelling of an existing folder: the note
        // under the folder row says which, and the sign says to look.
        warning: () => this.logFolderWarning(),
        groups: [
          // Everything about the log in one place (0.6.9, F56). The folder row
          // lived under "Display & behavior", where nothing said it switched the
          // log on, and the log's one command was in the palette alone.
          {
            heading: "Daily log",
            rows: [
              {
                name: LOG_FOLDER_NAME,
                desc: LOG_FOLDER_DESC,
                render: (setting: Setting) => this.buildLogFolderRow(setting),
              },
              {
                name: DAY_START_NAME,
                desc: DAY_START_DESC,
                control: {
                  type: "dropdown",
                  key: "dayStartHour",
                  options: Object.fromEntries(
                    DAY_START_HOURS.map((hour) => [
                      String(hour),
                      hour === 0 ? "Midnight" : `${String(hour)}:00`,
                    ])
                  ),
                },
              },
              {
                name: TASK_SWITCH_NAME,
                desc: TASK_SWITCH_DESC,
                control: {
                  type: "dropdown",
                  key: "taskSwitchLogging",
                  options: Object.fromEntries(TASK_SWITCH_OPTIONS.map((o) => [o.value, o.label])),
                },
              },
              {
                name: LONG_SESSION_NAME,
                desc: LONG_SESSION_DESC,
                control: {
                  type: "dropdown",
                  key: "longSessionPromptHours",
                  options: Object.fromEntries(
                    LONG_SESSION_PROMPT_HOURS.map((hours) => [
                      String(hours),
                      hours === 0 ? "Off" : `${String(hours)} hours`,
                    ])
                  ),
                },
              },
              {
                name: DEVICE_NAME_NAME,
                desc: DEVICE_NAME_DESC,
                render: (setting: Setting) => this.buildDeviceNameRow(setting),
              },
              {
                name: OPEN_LOG_NAME,
                desc: OPEN_LOG_DESC,
                action: () => {
                  void this.plugin.openTodayLog();
                },
                buttonText: "Open",
              },
              {
                name: REVIEW_SESSIONS_NAME,
                desc: REVIEW_SESSIONS_DESC,
                action: () => {
                  this.plugin.reviewSessions();
                },
                buttonText: "Review",
              },
              {
                name: CHECK_LOG_NAME,
                desc: CHECK_LOG_DESC,
                action: () => {
                  void this.plugin.checkLog();
                },
                buttonText: "Check",
              },
              {
                name: CONVERT_LOG_NAME,
                desc: CONVERT_LOG_DESC,
                action: () => {
                  void this.plugin.convertLog();
                },
                buttonText: "Convert",
              },
              {
                name: REFRESH_NAMES_NAME,
                desc: REFRESH_NAMES_DESC,
                action: () => {
                  void this.plugin.refreshLogTaskNames();
                },
                buttonText: "Refresh",
              },
              // 0.7.0: with the log's other one-off buttons.
              {
                name: EXPORT_SESSIONS_NAME,
                desc: EXPORT_SESSIONS_DESC,
                action: () => {
                  void this.plugin.exportSessions();
                },
                buttonText: "Export",
              },
            ],
          },
        ],
      },
      {
        // 0.7.1. Its own page (the maintainer's call, 2026-11-04): the switch
        // sat last under "When focus ends" on the Sounds page, where nobody
        // looking for a note would look. After the log, which keeps the
        // notes, and before Log tables, which can show them as a column. The
        // panel's gear keeps the switch under its own "When focus ends".
        name: FOCUS_NOTE_PAGE,
        desc: FOCUS_NOTE_PAGE_DESC,
        value: () => focusNotePageValue(settings()),
        warning: () => focusNotePageWarning(settings()),
        groups: [
          {
            heading: FOCUS_NOTE_PAGE,
            rows: [
              {
                name: FOCUS_NOTE_LABEL,
                desc: FOCUS_NOTE_DESC,
                control: { type: "toggle", key: "focusNoteEnabled" },
              },
              {
                name: LAST_NOTE_SETTING_LABEL,
                desc: LAST_NOTE_SETTING_DESC,
                control: { type: "toggle", key: "lastNoteEnabled" },
              },
              {
                name: FOCUS_NOTE_COMMAND_NAME,
                desc: FOCUS_NOTE_ACTION_DESC,
                action: () => {
                  // The command's own rule: only while the note is offered.
                  if (!this.plugin.settings.focusNoteEnabled) {
                    new Notice(FOCUS_NOTE_OFF_NOTICE);
                    return;
                  }
                  void this.plugin.openFocusNote();
                },
                buttonText: "Open",
              },
            ],
          },
        ],
      },
      {
        name: LOG_TABLES_PAGE,
        desc: LOG_TABLES_PAGE_DESC,
        value: () => logTablesPageValue(settings()),
        groups: [
          // Code to paste into a note, which Dataview draws (0.7.0). Right after
          // the log it reads; the plugin itself draws nothing in a note.
          {
            heading: QUERY_GROUP_HEADING,
            rows: [
              {
                name: QUERY_COLUMNS_NAME,
                desc: QUERY_COLUMNS_DESC,
                render: (setting: Setting) => this.buildColumnsRow(setting),
              },
              {
                name: QUERY_RANGE_NAME,
                desc: QUERY_RANGE_DESC,
                control: {
                  type: "dropdown",
                  key: "queryRange",
                  options: Object.fromEntries(QUERY_RANGES.map((o) => [o.value, o.label])),
                },
              },
              {
                name: QUERY_KINDS_NAME,
                desc: QUERY_KINDS_DESC,
                control: {
                  type: "dropdown",
                  key: "queryKinds",
                  options: Object.fromEntries(QUERY_KINDS.map((o) => [o.value, o.label])),
                },
              },
              {
                name: QUERY_SKIPPED_NAME,
                desc: QUERY_SKIPPED_DESC,
                control: { type: "toggle", key: "querySkipped" },
              },
              {
                name: QUERY_SORT_NAME,
                desc: QUERY_SORT_DESC,
                control: {
                  type: "dropdown",
                  key: "querySort",
                  options: Object.fromEntries(QUERY_SORTS.map((o) => [o.value, o.label])),
                },
              },
              {
                // Text, not a control: the summary names it, so the row has no name.
                name: "",
                desc: "",
                render: (setting: Setting) => this.buildQueryCodeRow(setting),
              },
              ...QUERY_COPIES.map(
                (copy): SettingRowSpec => ({
                  name: copy.name,
                  desc: copy.desc,
                  aliases: QUERY_COPY_ALIASES,
                  // Synchronous to the clipboard: the click is the gesture iOS
                  // asks for (copyText).
                  action: () => {
                    this.copyQuery(copy);
                  },
                  buttonText: "Copy",
                })
              ),
            ],
          },
        ],
      },
      {
        name: TASKS_PAGE,
        desc: TASKS_PAGE_DESC,
        value: () => tasksPageValue(settings()),
        groups: [
          {
            heading: "Task picker",
            rows: [
              {
                // First in the group, above the folder path it governs: choosing
                // "Current note" is what makes that path irrelevant, so the reader
                // meets the decision before the field it decides about. The path
                // row stays VISIBLE and editable either way — a control that
                // vanished because you changed a dropdown reads as a fault, and
                // this plugin has already learned that once (0.6.3's chimes).
                name: TASK_SOURCE_SETTING_NAME,
                desc: TASK_SOURCE_SETTING_DESC,
                control: {
                  type: "dropdown",
                  key: "taskSource",
                  options: Object.fromEntries(
                    TASK_SOURCE_ORDER.map((source) => [source, TASK_SOURCE_LABELS[source]])
                  ),
                },
              },
              {
                name: "Tasks folder path",
                desc: "Folder to search for tasks, e.g. projects/active. Leave empty to search the whole vault.",
                control: {
                  type: "text",
                  key: "tasksPath",
                  placeholder: "Example: projects/active",
                },
              },
              {
                name: "Show task picker",
                desc: "Show the task picker in the timer panel. Turning this off unlinks the current task.",
                control: { type: "toggle", key: "showTaskSelector" },
              },
              {
                name: "Task lookahead window",
                desc: "How many days ahead the task picker shows scheduled/due tasks. Overdue tasks always appear.",
                control: {
                  type: "dropdown",
                  key: "taskSelectorDays",
                  options: {
                    "3": "3 days",
                    "5": "5 days",
                    "7": "7 days",
                    "14": "14 days",
                    "30": "30 days",
                  },
                },
              },
            ],
          },
          {
            heading: "Task integration",
            rows: [
              {
                name: "Count pomodoros on the task",
                desc: POMO_COUNT_TOGGLE_DESC,
                control: { type: "toggle", key: "incrementPomodoroCountOnFinish" },
              },
              {
                name: POMO_TIME_TOGGLE_NAME,
                desc: POMO_TIME_TOGGLE_DESC,
                control: { type: "toggle", key: "pomodoroCountShowsTime" },
              },
              {
                name: CHECK_MARKERS_NAME,
                desc: CHECK_MARKERS_DESC,
                action: () => {
                  void this.plugin.checkPomodoroMarkers();
                },
                buttonText: "Check",
              },
              {
                name: REPAIR_MARKERS_NAME,
                desc: REPAIR_MARKERS_DESC,
                action: () => {
                  void this.plugin.repairPomodoroMarkers();
                },
                buttonText: "Repair",
              },
              {
                name: REMOVE_MARKERS_NAME,
                desc: REMOVE_MARKERS_DESC,
                action: () => {
                  void this.plugin.removeMisplacedPomodoroMarkers();
                },
                buttonText: "Remove",
                destructive: true,
              },
              {
                name: REMOVE_ALL_MARKERS_NAME,
                desc: REMOVE_ALL_MARKERS_DESC,
                action: () => {
                  void this.plugin.removeAllPomodoroMarkers();
                },
                buttonText: "Remove all",
                destructive: true,
              },
            ],
          },
        ],
      },
    ];
  }

  /** Every group, page by page: the flat list display() and the tests walk. */
  private settingGroups(): SettingGroupSpec[] {
    return this.settingPages().flatMap((page) => page.groups);
  }

  /** The log folder is one the timer writes to but the log's commands can't list. */
  private logFolderWarning(): boolean {
    const stored = this.plugin.settings.logFolderPath;
    if (typeof stored !== "string" || stored.trim() === "") return false;
    return logFolderProblem(stored, this.app.vault) !== null;
  }

  /**
   * Obsidian 1.13+ renders settings itself from these, which is also what puts
   * them in the settings search index — a row inside a page included, and a
   * result opens its page. A pure projection of settingPages(); the only things
   * dropped are the button text and the destructive flag, neither of which the
   * 1.13 action shape has room for (there the whole row is the control).
   *
   * Read ONCE, when the plugin adds the tab (and again only on update(), which
   * the tab never calls: it re-renders an open page in place, on the same
   * Setting objects, and every render row here builds outside the control
   * column too). So nothing in here may depend on the settings except through a
   * function Obsidian calls when it draws — the page values and warnings.
   *
   * A group whose heading is its page's name loses the heading here: the page
   * title already says it. display() keeps every heading, having no titles.
   */
  override getSettingDefinitions(): SettingDefinitionItem<SettingsKey>[] {
    return this.settingPages().map(
      (page): SettingDefinitionPage<SettingsKey> => ({
        type: "page",
        name: page.name,
        desc: page.desc,
        ...(page.value && {
          displayValue: () => safePageValue(page.value ?? (() => "")),
        }),
        ...(page.warning && {
          status: () => safePageStatus(page.warning ?? (() => false)),
        }),
        items: page.groups.map(
          (group): SettingDefinitionGroup<SettingsKey> => ({
            type: "group",
            ...(group.heading !== page.name && { heading: group.heading }),
            items: group.rows.map((row): SettingGroupItem<SettingsKey> => {
              const base = {
                name: row.name,
                desc: row.desc,
                ...(row.aliases && { aliases: row.aliases }),
              };
              if ("control" in row) return { ...base, control: row.control };
              if ("render" in row) return { ...base, render: row.render };
              return { ...base, action: row.action };
            }),
          })
        ),
      })
    );
  }

  override getControlValue(key: string): unknown {
    // The lookahead dropdown persists a number but renders string option keys.
    if (key === "taskSelectorDays") return this.plugin.settings.taskSelectorDays.toString();
    // Resolved rather than read raw: coerceToDefaults only drops a stored value
    // whose TYPE disagrees, so a hand-edited data.json can hold a string that
    // is not one of the three, and the dropdown would then show no selection at
    // all while the picker quietly behaved as "folder".
    if (key === "taskSource") return resolveTaskSource(this.plugin.settings.taskSource);
    // The same hole, for the same reason: an id this build does not know — a
    // newer theme synced from another device, or left behind by a downgrade —
    // is still a string. The view already resolves it (the square falls back
    // to the default theme); read raw here, the dropdown beside it would show
    // no selection at all.
    if (key === "theme") return resolveTheme(this.plugin.settings.theme);
    // Same again: any string survives the load, and an unknown one would show
    // an empty dropdown while the status bar quietly showed no time.
    if (key === "statusBarTime") return resolveStatusBarTime(this.plugin.settings.statusBarTime);
    // The Daily log's three choices (0.6.9): numbers or strings stored, string
    // option keys shown, and each read through its resolver for the same
    // reason as the three above.
    if (key === "dayStartHour")
      return String(resolveDayStartHour(this.plugin.settings.dayStartHour));
    if (key === "taskSwitchLogging") {
      return resolveTaskSwitchLogging(this.plugin.settings.taskSwitchLogging);
    }
    if (key === "longSessionPromptHours") {
      return String(resolveLongSessionPromptHours(this.plugin.settings.longSessionPromptHours));
    }
    // The Log tables' three choices (0.7.0), for the same reason again.
    if (key === "queryRange") return resolveQueryRange(this.plugin.settings.queryRange);
    if (key === "queryKinds") return resolveQueryKinds(this.plugin.settings.queryKinds);
    if (key === "querySort") return resolveQuerySort(this.plugin.settings.querySort);
    return this.plugin.settings[key as SettingsKey];
  }

  override async setControlValue(key: string, value: unknown): Promise<void> {
    const settings = this.plugin.settings;
    switch (key as SettingsKey) {
      // The other two thirds of the picker's scope. Like `taskSource` below
      // they must fan out: the view's `taskSettingsKey()` guard reloads an OPEN
      // picker when any of the three moves, but it only runs from
      // applySettings — and the engine emits nothing while the timer is idle,
      // which is exactly when someone is sitting in this tab. Without the
      // fan-out the guard covered one of the three fields it keys on.
      //
      // DELIBERATELY NOT DEBOUNCED, though both settings paths commit per
      // keystroke and this therefore reloads an open picker per character.
      // Measured before deciding, because it looks alarming: most half-typed
      // paths name no folder, and filesInFolder looks a folder up by its exact
      // path, so such a reload is one failed lookup that reads nothing. A
      // prefix that IS a folder ("Projects" on the way to "Projects/Research")
      // reads that folder, as the setting would if you stopped there. Only the
      // EMPTY string scans the vault — one scan, in a state the plugin fully
      // supports (nobody with a folder set stops there), served by
      // cachedRead from memory. Adding the link check's debounce-and-token
      // machinery here would buy nothing and is itself a source of staleness
      // bugs. The reload was already per-keystroke whenever the timer was
      // running; the fan-out widened WHEN it happens, not what it costs.
      case "tasksPath":
        settings.tasksPath = String(value);
        await this.plugin.saveSettings();
        this.applySettingsToOpenViews();
        return;
      // Dual-surface (the gear panel carries the same dropdown), so it fans
      // out. It deliberately does NOT touch the task link: changing where the
      // picker looks must never unlink the task you are timing — that is the
      // maintainer's second requirement on issue #4, and the fan-out is also
      // what makes an open picker reload against the new scope.
      case "taskSource":
        settings.taskSource = resolveTaskSource(value);
        await this.plugin.saveSettings();
        this.applySettingsToOpenViews();
        return;
      case "showTaskSelector": {
        const show = Boolean(value);
        settings.showTaskSelector = show;
        await this.plugin.saveSettings();
        // Linked is "has a note", never the name: a task can be called "No Task".
        // A task whose note was deleted mid-session is held by name for that
        // session, and hiding the picker unlinks it too (F28).
        if (!show && this.plugin.timer.holdsTask()) {
          this.plugin.timer.setTask(NO_TASK_LABEL);
        }
        this.applySettingsToOpenViews();
        return;
      }
      case "taskSelectorDays": {
        const n = numericSetting(value);
        if (n === null || n <= 0) return;
        settings.taskSelectorDays = Math.floor(n);
        await this.plugin.saveSettings();
        this.applySettingsToOpenViews();
        return;
      }
      // The log folder is a render row on both paths (buildLogFolderRow), which
      // owns its check, its message and its write; a case here would be dead
      // code that skipped the check.
      case "autoOpenOnStartup":
        settings.autoOpenOnStartup = Boolean(value);
        break;
      case "showInStatusBar":
        await this.plugin.setStatusBarVisibility(Boolean(value));
        return;
      // The status bar paints on timer emits and when a logged total lands;
      // the timer is silent while idle — which is when someone is in this
      // tab — so both repaint it themselves.
      case "statusBarTime":
        await this.plugin.setStatusBarTime(value);
        return;
      case "statusBarShowTotal":
        settings.statusBarShowTotal = Boolean(value);
        await this.plugin.saveSettings();
        this.plugin.refreshStatusBar();
        return;
      case "showDayNightIndicator":
        settings.showDayNightIndicator = Boolean(value);
        await this.plugin.saveSettings();
        this.applySettingsToOpenViews();
        return;
      // The dual-surface rows. Every one of them MUST fan out: they also
      // live on the gear panel, and the engine is silent while the timer is
      // idle, so without applySettingsToOpenViews an open panel would keep
      // showing the old value until it was closed and reopened. A missing case
      // here would be silent too — the switch ends in `default: return;`, and
      // `key` is a string, so nothing would flag it.
      case "autoStartBreak":
        settings.autoStartBreak = Boolean(value);
        await this.plugin.saveSettings();
        this.refreshEndSummaries();
        this.applySettingsToOpenViews();
        return;
      case "autoStartFocus":
        settings.autoStartFocus = Boolean(value);
        await this.plugin.saveSettings();
        this.refreshEndSummaries();
        this.applySettingsToOpenViews();
        return;
      case "soundEnabled":
        // The master gate: it changes what every summary line in this group
        // says, so it refreshes them exactly like the two chimes do.
        settings.soundEnabled = Boolean(value);
        // "Every sound the timer makes": a preview playing two rows below
        // this switch is one of them, and it is the one sound that CAN stop.
        if (!settings.soundEnabled) this.plugin.timer.stopPreview();
        await this.plugin.saveSettings();
        this.refreshEndSummaries();
        this.applySettingsToOpenViews();
        return;
      case "focusEndSoundEnabled":
        settings.focusEndSoundEnabled = Boolean(value);
        await this.plugin.saveSettings();
        this.refreshEndSummaries();
        this.applySettingsToOpenViews();
        return;
      case "breakEndSoundEnabled":
        settings.breakEndSoundEnabled = Boolean(value);
        await this.plugin.saveSettings();
        this.refreshEndSummaries();
        this.applySettingsToOpenViews();
        return;
      case "lastNoteEnabled":
        settings.lastNoteEnabled = Boolean(value);
        await this.plugin.saveSettings();
        // An open panel shows or hides the line now: its read key holds the
        // setting, and the timer may be idle (no tick to repaint it).
        this.applySettingsToOpenViews();
        return;
      case "focusNoteEnabled":
        settings.focusNoteEnabled = Boolean(value);
        await this.plugin.saveSettings();
        // Dual-surface: the gear panel carries the same switch, and a card
        // still open shows or hides with it.
        this.applySettingsToOpenViews();
        return;
      case "sessionEndNotification": {
        // A sample straight away when it goes ON: it proves the switch works,
        // and it is when the operating system asks whether to allow them.
        // "Went on" is decided BEFORE the await — read after it, a quick
        // off-then-on pair would have both writes see the later value and show
        // two samples — and it is re-checked after, so a write that was
        // overtaken by an OFF shows nothing.
        const turnedOn = Boolean(value) && !settings.sessionEndNotification;
        settings.sessionEndNotification = Boolean(value);
        await this.plugin.saveSettings();
        if (turnedOn && settings.sessionEndNotification) {
          this.plugin.previewSessionEndNotification();
        }
        // Dual-surface: the gear panel carries the same switch.
        this.applySettingsToOpenViews();
        return;
      }
      case "musicSoundEnabled":
        settings.musicSoundEnabled = Boolean(value);
        await this.plugin.saveSettings();
        // The mute is applied at the view's musicVolume() accessor, which
        // MusicController's convergence check reads — so the fan-out is what
        // actually silences the player, not just what repaints the toggle.
        this.applySettingsToOpenViews();
        return;
      case "showEndTime":
        settings.showEndTime = Boolean(value);
        await this.plugin.saveSettings();
        this.applySettingsToOpenViews();
        return;
      // The six station link/name rows are render rows on both paths now
      // (see musicLinkDefinitions / buildMusicUrlRow), so they own their reads
      // and writes and never come through here. Adding a case back would be
      // dead code that silently disagrees with the builder.
      case "showMusicPlayer":
        // The view-side reconciliation removes the iframe when this goes off —
        // that removal is what stops playback (no timer/engine side effect).
        settings.showMusicPlayer = Boolean(value);
        await this.plugin.saveSettings();
        this.applySettingsToOpenViews();
        return;
      case "musicLoop":
        // Loop is baked into the embed URL, so the view rebuilds the iframe
        // (stopping any current playback) when this flips.
        settings.musicLoop = Boolean(value);
        await this.plugin.saveSettings();
        this.applySettingsToOpenViews();
        return;
      case "musicResume":
        settings.musicResume = Boolean(value);
        // Turning it off drops every station's remembered position.
        // clearAllMusicPositions saves too, but only when there was something to
        // clear — so the save has to happen here unconditionally, or switching
        // this off with no position stored (a fresh install, or any time after
        // ⏹) would live in memory only and come back on at the next restart.
        if (!settings.musicResume) this.plugin.clearAllMusicPositions();
        await this.plugin.saveSettings();
        return;
      case "theme":
        settings.theme = resolveTheme(value);
        await this.plugin.saveSettings();
        this.applySettingsToOpenViews();
        return;
      case "longBreakMinutes": {
        const n = numericSetting(value);
        if (n === null || n <= 0) return;
        settings.longBreakMinutes = Math.floor(n);
        await this.plugin.saveSettings();
        // A long break already on the clock follows its own length, as a
        // regular break follows the panel's "Break (m)". Without this the
        // clock kept the old length while start() logged the new one.
        this.plugin.timer.updateDuration("longBreakMinutes");
        return;
      }
      case "longBreakEvery": {
        const n = numericSetting(value);
        if (n === null || n < 1) return;
        settings.longBreakEvery = Math.floor(n);
        break;
      }
      case "dailyFocusGoalMinutes": {
        const n = numericSetting(value);
        if (n === null || n < 0) return;
        settings.dailyFocusGoalMinutes = Math.floor(n);
        await this.plugin.saveSettings();
        // The ring, its tooltip and the panel's goal line all read this, and
        // the timer emits nothing while idle — which is when this tab is open.
        this.plugin.refreshGoalDisplays();
        // Today's log file records the goal as it is set now (0.6.9), so the
        // day keeps this one once it is past; written once the typing stops,
        // into the file of the day it changed on (kept until then).
        this.plugin.logManager.goalChanged();
        return;
      }
      case "goalNoticeEnabled":
        settings.goalNoticeEnabled = Boolean(value);
        break;
      case "dayStartHour": {
        // Only an hour the row offers: a value it cannot show must not be
        // stored and then read back as midnight.
        const hour = numericSetting(value);
        if (hour === null || !DAY_START_HOURS.some((h) => h === hour)) return;
        settings.dayStartHour = hour;
        // The copied code's "today" takes the hour back too.
        this.refreshQueryPreview();
        await this.plugin.saveSettings();
        // "Today" may be another file now: its total, the goal ring and the
        // panels' goal line are read again — the timer is silent while idle.
        this.plugin.logFolderChanged();
        return;
      }
      case "taskSwitchLogging":
        // Read at the next switch; nothing on screen shows it.
        settings.taskSwitchLogging = resolveTaskSwitchLogging(value);
        break;
      case "longSessionPromptHours": {
        const hours = numericSetting(value);
        if (hours === null || !LONG_SESSION_PROMPT_HOURS.some((h) => h === hours)) return;
        settings.longSessionPromptHours = hours;
        break;
      }
      case "incrementPomodoroCountOnFinish":
        settings.incrementPomodoroCountOnFinish = Boolean(value);
        break;
      case "pomodoroCountShowsTime":
        settings.pomodoroCountShowsTime = Boolean(value);
        break;
      // The Log tables group (0.7.0): only the copied code reads these,
      // so each repaints its preview — 1.13 re-renders nothing after this.
      // Stored resolved, so a value no row offers is never kept.
      case "queryRange":
        settings.queryRange = resolveQueryRange(value);
        this.refreshQueryPreview();
        break;
      case "queryKinds":
        settings.queryKinds = resolveQueryKinds(value);
        this.refreshQueryPreview();
        break;
      case "querySkipped":
        settings.querySkipped = Boolean(value);
        this.refreshQueryPreview();
        break;
      case "querySort":
        settings.querySort = resolveQuerySort(value);
        this.refreshQueryPreview();
        break;
      default:
        return;
    }
    await this.plugin.saveSettings();
  }

  /**
   * Fallback for Obsidian < 1.13.0 (minAppVersion is 1.7.2). Never called on
   * 1.13+, where the tab renders itself from getSettingDefinitions().
   *
   * Generic on purpose. This used to be ~300 lines that re-stated every
   * setting's name, description, control and side effects a second time, with
   * five separate warnings in the docs to keep the two in step. Both now render
   * from settingGroups(), and every write goes through setControlValue — the
   * one place the side effects live — so there is nothing left to keep in sync.
   */
  override display(): void {
    const { containerEl } = this;
    containerEl.empty();
    for (const group of this.settingGroups()) {
      new Setting(containerEl).setName(group.heading).setHeading();
      for (const row of group.rows) this.renderSettingRow(containerEl, row);
    }
  }

  /** Render one row the pre-1.13 way. Values are read and written through
   *  getControlValue/setControlValue, exactly as 1.13 does it. */
  private renderSettingRow(containerEl: HTMLElement, row: SettingRowSpec): void {
    const setting = new Setting(containerEl).setName(row.name).setDesc(row.desc);
    if ("render" in row) {
      // The music link rows own their own DOM on both paths — same builder,
      // so the link check, the error line and the name prefill are identical.
      row.render(setting);
      return;
    }
    if ("action" in row) {
      setting.addButton((btn) => {
        btn.setButtonText(row.buttonText).onClick(() => {
          row.action(btn.buttonEl, 0);
        });
        // The two that delete counts get the red treatment; 1.13 has no
        // equivalent, which is the one thing this path does that the other
        // cannot.
        if (row.destructive === true) markDestructive(btn);
      });
      return;
    }
    const control = row.control;
    const commit = (value: unknown) => {
      // setControlValue owns the validation and every side effect (the status
      // bar, the unlink-on-hide, the open-view reconcile), so an invalid entry
      // is simply not written — the same as on 1.13.
      void this.setControlValue(control.key, value);
    };
    const current = this.getControlValue(control.key);
    switch (control.type) {
      case "toggle":
        setting.addToggle((toggle) => toggle.setValue(Boolean(current)).onChange(commit));
        return;
      case "dropdown":
        setting.addDropdown((dropdown) => {
          for (const [value, label] of Object.entries(control.options)) {
            dropdown.addOption(value, String(label));
          }
          dropdown.setValue(controlText(current)).onChange(commit);
        });
        return;
      case "text":
        setting.addText((text) =>
          text
            .setPlaceholder(control.placeholder ?? "")
            .setValue(controlText(current))
            .onChange(commit)
        );
        return;
      case "number":
        // A plain text box, as this path always used: Setting has no number
        // component, and setControlValue rejects anything that isn't a usable
        // number rather than writing a NaN.
        setting.addText((text) => text.setValue(controlText(current)).onChange(commit));
        return;
      default:
        // A control type nobody has added a case for renders as a bare row
        // rather than silently losing the setting.
        return;
    }
  }
}
