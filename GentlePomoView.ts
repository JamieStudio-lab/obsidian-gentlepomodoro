import { ItemView, Notice, Platform, WorkspaceLeaf, setIcon } from "obsidian";
import type { TAbstractFile } from "obsidian";
import { THEME_IDS, resolveTheme, themeClass } from "./themes";
import { ProgressEase } from "./progressPace";
import { MOON_PHASES_LAYERS } from "./moonPhasesArt";
import { registerMoonFont } from "./moonPhasesFont";
import { PIXEL_CITY_2_LAYERS } from "./pixelCity2Art";
import { PIXEL_CITY_LAYERS } from "./pixelCityArt";
import { activeSegmentIndex, VOLUME_OPTIONS } from "./segmentedChoice";
import type GentlePomoPlugin from "./main";
import type { TaskItem, TimerListener, TimerState } from "./types";
import {
  AUTO_START_BREAK_LABEL,
  AUTO_START_FOCUS_LABEL,
  MASTER_SOUND_LABEL,
  MUSIC_SOUND_LABEL,
  MUSIC_VOLUME_LABEL,
  TIMER_VOLUME_LABEL,
  sessionEndSummary,
  type SessionEndEdge,
} from "./sessionEndSummary";
import { SESSION_END_NOTIFICATION_LABEL } from "./sessionEndNotice";
import {
  FACE_LABELS,
  FOCUS_NOTE_EDIT_LABEL,
  FOCUS_NOTE_LABEL,
  LAST_NOTE_EDIT_LABEL,
  LAST_NOTE_EMPTY_LABEL,
  LAST_NOTE_LABEL,
  LAST_NOTE_REVIEW_LABEL,
  lastNoteWhen,
} from "./focusNote";
import { FocusNoteCard } from "./focusNoteCard";
import { SlotGroup, SlotPart, domSlotHost } from "./slotMotion";
import { LOG_FILE_SUFFIX, logicalDate } from "./logLine";
import type { LastTaskNote } from "./logManager";

/**
 * The dual-surface TOGGLES — the boolean settings that live on both the gear
 * panel and the Obsidian settings tab. Naming them as a union rather than plain
 * strings is what stops the two surfaces drifting: a key that exists on one and
 * not the other is a compile error, and `settings[key]` below stays
 * type-checked.
 *
 * Toggles only, because the re-seed for these writes `input.checked`. The two
 * VOLUMES are dual-surface as well since 0.6.3, and they re-seed through
 * `segmentedPanelRows` instead — a separate registry because a segmented row is
 * re-seeded by re-painting three buttons, not by writing one property.
 */
type SharedPanelKey =
  | "soundEnabled"
  | "autoStartBreak"
  | "autoStartFocus"
  | "focusEndSoundEnabled"
  | "breakEndSoundEnabled"
  | "musicSoundEnabled"
  | "sessionEndNotification"
  | "focusNoteEnabled";
import {
  DEFAULT_SETTINGS,
  VIEW_TYPE_GENTLE_POMO,
  NO_TASK_LABEL,
  ONE_MINUTE_MS,
  PEEK_REVEAL_MS,
  CAPTION_NAME_FADE_MS,
  LAST_NOTE_LOG_SETTLE_MS,
} from "./constants";
import { TimerEngine } from "./TimerEngine";
import {
  loadTasks as fetchTasks,
  countFreeTaskName,
  groupTasksByDate,
  linkedTaskDisplayName,
  taskLineKey,
} from "./taskLoader";
import {
  TASK_SOURCE_ORDER,
  TASK_SOURCE_LABELS,
  TASK_SOURCE_SETTING_NAME,
  resolveTaskSource,
  resolveTaskScope,
  taskScopeKey,
  taskPickerEmptyState,
  type TaskSource,
} from "./taskScope";
import {
  buildDayNightIcon,
  dayNightIconFor,
  skyPhase,
  buildMusicIcon,
  DAY_NIGHT_ICON_ORDER,
  type DayNightIcon,
} from "./icons";
import { MusicController, type MusicHost } from "./MusicController";
import { FrameWindow } from "./frameWindow";
import type { MomentFactory } from "./momentTypes";
import { formatEndTime } from "./endTime";
import {
  parseYouTubeUrl,
  buildEmbedUrl,
  planResume,
  MUSIC_STATION_LIMIT,
  resolveStationIndex,
  buildStationList,
  nextStationIndex,
  effectiveMusicVolume,
} from "./youtubeMusic";

declare const moment: MomentFactory;

export class GentlePomoView extends ItemView {
  plugin: GentlePomoPlugin;
  timer: TimerEngine;
  timerShape!: HTMLDivElement;
  timerVisual!: HTMLDivElement;
  dayNightIndicator!: HTMLDivElement;
  private dayNightIconEls: Partial<Record<DayNightIcon, HTMLSpanElement>> = {};
  timeLabel!: HTMLDivElement;
  totalTimeLabel!: HTMLDivElement;
  modeLabel!: HTMLDivElement;
  endTimeLabel!: HTMLDivElement;
  goalProgressEl!: HTMLDivElement;
  settingsPanel!: HTMLDivElement;

  /**
   * Panel toggles that are ALSO reachable from the Obsidian settings tab, so
   * they have to follow a change made over there. Rebuilt by
   * renderSettingsPanel(); empty until the gear panel has been opened once,
   * which is why syncSettingsPanel() is a no-op loop rather than a guard.
   */
  private sharedPanelRows: {
    key: SharedPanelKey;
    row: HTMLElement;
    input: HTMLInputElement;
  }[] = [];

  /**
   * The panel's segmented rows (the two volumes, both dual-surface since
   * 0.6.3), each reduced to the one thing a re-seed needs: a closure that
   * re-reads its setting and re-paints. Holding a closure rather than
   * {buttons, options, key} keeps the generic parameter inside segmentedRow,
   * where the option values are already typed — a registry of mixed-T rows
   * would have to widen to unknown and cast on the way out.
   */
  private segmentedPanelRows: { seed: () => void }[] = [];

  /**
   * The panel's number inputs. They re-seed like everything else, but each seed
   * refuses while the input has focus — writing `input.value` mid-edit rewrites
   * the field under the caret. Reset to defaults in a SECOND panel is the real
   * writer that makes this necessary.
   */
  private numberPanelRows: { seed: () => void }[] = [];

  /**
   * The panel's dropdown rows (the task source). Same closure shape as the
   * segmented rows and for the same reason — the option type stays inside
   * selectRow, where it is already known. Each seed re-reads its setting and
   * writes `select.value`, so a change made in the settings tab moves it.
   *
   * One row today. It is a registry rather than a field because that is the
   * shape syncSettingsPanel() iterates, and because a second dropdown must not
   * have to remember to add itself to a hand-written re-seed.
   */
  private selectPanelRows: { seed: () => void }[] = [];

  /**
   * Panel rows that belong to a feature switch, and the predicate that owns
   * them. Toggled by CSS class in syncSettingsPanel(), never by re-rendering:
   * renderSettingsPanel() empties the container and re-registers every
   * listener, and the sync runs on a 50ms tick.
   *
   * This is NOT a return of the visibility machinery 0.6.3 deleted, and the
   * difference is worth stating because the two look identical from outside.
   * There, a chime row hid because its auto-start was ON — a sibling that
   * merely *overruled* it, which turned out to be a three-state model wearing
   * a four-state costume. Here the parent is a FEATURE SWITCH: with the music
   * player off the iframe is destroyed, and with the task selector off the
   * picker is gone and the task unlinked, so these rows govern nothing that
   * exists. Both parents live in the settings tab, so nothing here can hide
   * its own way back.
   */
  private conditionalPanelRows: { el: HTMLElement; visible: () => boolean }[] = [];

  /**
   * The plain-English outcome line under each pair of toggles. Re-worded by
   * syncSettingsPanel() whenever either of its two settings moves, from either
   * surface — which is the whole point of it: it has to be true right now, not
   * true when the panel was last opened.
   */
  private endSummaryLines: { edge: SessionEndEdge; el: HTMLElement }[] = [];
  settingsVisible = false;

  // Wrappers for animation
  adjustWrapper!: HTMLDivElement;
  secondaryControlsWrapper!: HTMLDivElement;

  // Task List Elements
  taskSelectorRow!: HTMLDivElement;
  taskListContainer!: HTMLDivElement;
  taskListVisible = false;
  taskBtn!: HTMLButtonElement;
  private taskBtnText!: HTMLDivElement;
  /**
   * What the button last showed, so the ~20Hz tick writes it only on a change —
   * and the tooltip, which has to read layout, is re-measured only then.
   */
  private lastTaskBtnText: string | null = null;
  /** The linked task's whole name for the tooltip; "" while no task is linked. */
  private taskBtnFullText = "";
  /**
   * The rows currently on screen, addressed by the `data-gp-task-index` each
   * row carries. The delegated click handler reads through this rather than
   * closing over a TaskItem per row, so loadTasks() can rebuild the list as
   * often as it likes without registering a single new listener.
   */
  private loadedTasks: TaskItem[] = [];
  /** The scope the visible list was built from — see the active-leaf handler. */
  private lastTaskScopeKey: string | null = null;
  /** The task SETTINGS the visible list was built from; compared on each tick. */
  private lastTaskSettingsKey: string | null = null;
  /**
   * Monotonic token for loadTasks. Two loads can genuinely be in flight since
   * 0.6.4 — switching notes with the picker open starts a second one — and
   * whichever vault read finishes last would otherwise paint, which is not the
   * same as whichever was asked for last.
   */
  private taskLoadGeneration = 0;

  // Music (audio-only lofi playback; the YouTube iframe is a hidden audio engine)
  musicSection!: HTMLDivElement;
  private musicDivider!: HTMLDivElement;
  private musicSectionVisible = false; // mirrors musicSection's gp-hidden; feeds the divider rule
  private musicPlayBtn!: HTMLButtonElement;
  private musicPauseBtn!: HTMLButtonElement;
  private musicPlayerContainer!: HTMLDivElement; // visually-hidden iframe host
  // The frame itself stays here: the view is what owns DOM. Everything that
  // decides *what to do with it* lives in MusicController, reached through the
  // host object below.
  private musicIframe: HTMLIFrameElement | null = null;
  private readonly music: MusicController;
  // Where the frame's messages arrive and the controller's timers run: the
  // window holding the frame, which a pop-out makes a different one.
  private readonly frameWindow: FrameWindow;
  private windowMigratedOn = false;

  // Eased here and never by a CSS transition: progressPace.ts.
  private readonly progressEase = new ProgressEase({
    now: () => performance.now(),
    frame: (fn) => {
      // The panel's own window: a covered main window draws no frame for a pop-out.
      const win = this.containerEl.win;
      const id = win.requestAnimationFrame(fn);
      return () => win.cancelAnimationFrame(id);
    },
    still: () => this.prefersReducedMotion(),
    write: (progress) => this.timerVisual?.style.setProperty("--gp-progress", progress.toString()),
  });
  private timerListener: TimerListener | null = null;
  private lastState: TimerState | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private peekTimeout: number | null = null;
  // Mode, length and countdown string last rendered; used to skip the ~20Hz text/gradient writes on
  // ticks where the displayed second didn't change (avoids iPhone backdrop flicker).
  private lastSecond: string | null = null;
  // Last end-time string rendered; gates the ~once/minute DOM write (mirrors lastSecond).
  private lastEndText: string | null = null;
  // Music reconciliation guards (same write-guard family). lastMusicKey gates the
  // whole (toggle, url) reconcile to actual changes (panelChangedWindows clears
  // all three, as a move needs a new frame with no edit); lastMusicEmbedUrl and
  // lastMusicSourceUrl together gate iframe rebuilds (an offset no longer shows
  // up in the URL). Volume convergence is the controller's own bookkeeping.
  private lastMusicKey: string | null = null;
  private lastMusicEmbedUrl: string | null = null;
  private lastMusicSourceUrl: string | null = null;
  // The station picker's own repaint guard, deliberately separate from
  // lastMusicKey: names and inactive slots change what the buttons say without
  // changing what plays, and folding them into the embed key would reload the
  // player on a rename. Newline-delimited because names and URLs are free-form
  // and a printable separator could be typed into one, making two different
  // configurations compare equal — and a missed change here is a stale picker.
  private lastStationUiKey: string | null = null;
  private stationCaption: HTMLDivElement | null = null;
  private stationCaptionName: HTMLSpanElement | null = null;
  private stationCaptionTrack: HTMLSpanElement | null = null;
  private lastStationCaptionKey: string | null = null;
  private stationCaptionFullText = "";
  private nameSwapTimeout: number | null = null;
  private stationName = "";
  private stationListContainer: HTMLDivElement | null = null;
  private stationListBtn: HTMLButtonElement | null = null;
  private nextStationBtn: HTMLButtonElement | null = null;
  private musicVideoRow: HTMLDivElement | null = null;
  private stationRows: HTMLDivElement[] = [];
  private stationRowLabels: HTMLElement[] = [];
  private stationListVisible = false;

  // The focus note's card (0.7.1), a child component: built once in onOpen,
  // unloaded with the view, painted from the plugin's one FocusNoteStore.
  private focusNoteCard: FocusNoteCard | null = null;

  // "Last time" (0.7.1): the linked task's newest focus note, one quiet line
  // group under the task button. Read from the log only when what it depends
  // on moves (lastNoteReadKey) — never on the tick — and painted only when
  // what it shows moves (lastNotePaintKey).
  private lastNoteEl: HTMLDivElement | null = null;
  private lastNoteWhenEl: HTMLDivElement | null = null;
  private lastNoteFaceEl: HTMLSpanElement | null = null;
  private lastNoteTextEl: HTMLSpanElement | null = null;
  /** The note row's two icon buttons (0.7.3): the pencil and Review sessions. */
  private lastNoteEditBtn: HTMLButtonElement | null = null;
  private lastNoteReviewBtn: HTMLButtonElement | null = null;
  /** The logical day of the note the row shows, for Review sessions; null
   *  while it shows the plain label. Set when the words are written. */
  private lastNoteShownDay: string | null = null;
  /** The card's ✕ was pressed: the pencil takes the focus once the row shows. */
  private lastNoteFocusEdit = false;
  /** The line's turn in the note slot it shares with the card (slotMotion.ts). */
  private lastNotePart: SlotPart | null = null;
  private lastNoteReadKey: string | null = null;
  /** The task part of the read key: a new task drops the old task's note at once. */
  private lastNoteTaskKey: string | null = null;
  /** The task without its note's path: the same across a move of that note. */
  private lastNoteIdentityKey: string | null = null;
  /**
   * The task's note was moved (a task without a 🆔, matched through the log's
   * links to it): the read the move starts runs before Obsidian rewrites the
   * log's links and finds nothing, and hiding then to show again once the log
   * files settle (lastNoteLogTouched) is a blink. So that one read keeps what
   * shows when it finds nothing; the next read, whatever moved it, decides.
   */
  private lastNoteMoveHold = false;
  private lastNotePaintKey: string | null = null;
  /**
   * The pencil's name follows whether a focus runs (0.7.5): "Note for this
   * focus" then, else "Note for the last session". Its own key, kept apart
   * from lastNotePaintKey: a move of that key on a showing row dips its words
   * (slotMotion), and a focus starting or ending changes no word of the row.
   */
  private lastNoteEditRunning: boolean | null = null;
  /** Monotonic, as taskLoadGeneration: a read overtaken by a newer one paints nothing. */
  private lastNoteGeneration = 0;
  private lastNote: LastTaskNote | null = null;
  private readonly lastNoteListener = () => this.refreshLastNote();
  /**
   * Moves when a daily log file changes on disk (lastNoteLogTouched), so the
   * line re-reads what Fix, Delete, a sync or Obsidian's own link update put
   * there. A rename of a task's note is the case that needs it: the timer
   * follows the new path at once, before Obsidian rewrites the log's links
   * to it, so the read that runs then finds no line of the task's.
   */
  private lastNoteLogRevision = 0;
  private lastNoteLogTimer: number | null = null;
  private lastNoteLogEventsOn = false;

  constructor(leaf: WorkspaceLeaf, plugin: GentlePomoPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.timer = plugin.timer;
    // Only messages from *our* frame get through; the controller checks the
    // origin against its allowlist and learns the origin to address commands to
    // from it.
    this.frameWindow = new FrameWindow(window, (evt) => {
      if (!this.musicIframe || evt.source !== this.musicIframe.contentWindow) return;
      this.music.handleFrameMessage(evt.origin, evt.data);
    });
    this.music = new MusicController(this.createMusicHost());
  }

  getViewType(): string {
    return VIEW_TYPE_GENTLE_POMO;
  }

  getDisplayText(): string {
    return "Gentle pomodoro";
  }

  override getIcon(): string {
    return "clock";
  }

  override onOpen(): Promise<void> {
    const container = this.containerEl;
    container.empty();
    container.addClass("gp-root");
    registerMoonFont(container.doc);

    // Toggle .gp-compact when the panel is a short, wide leaf (e.g. iPhone landscape),
    // measured directly off the panel element. We can't use viewport media queries
    // here: Obsidian's mobile webview doesn't expose reliable @media for this leaf.
    // ResizeObserver catches the leaf resize; the window "resize" listener is a
    // belt-and-suspenders catch for rotation. See updateCompactClass + styles.css.
    this.resizeObserver = new ResizeObserver(() => {
      this.updateCompactClass();
      // Whether the caption is cut depends on the panel's width, not its text.
      this.updateCaptionTooltip();
      this.updateTaskBtnTooltip();
    });
    this.resizeObserver.observe(container);
    this.registerDomEvent(window, "resize", () => {
      this.updateCompactClass();
      this.updateCaptionTooltip();
    });
    // Both tooltips can also flip with NO box changing size: a wider or
    // narrower font re-wraps the text inside the same box, so the task name can
    // gain a hidden third line under an unchanged two-line clamp, and the
    // caption's cut point moves inside an unchanged width. Neither observer can
    // see that. css-change covers themes, snippets and the Appearance fonts;
    // loadingdone covers a theme's web font landing after the first measure.
    const remeasureText = () => {
      this.updateCaptionTooltip();
      this.updateTaskBtnTooltip();
    };
    this.registerEvent(this.plugin.app.workspace.on("css-change", remeasureText));
    const fonts = container.doc.fonts;
    fonts.addEventListener("loadingdone", remeasureText);
    this.register(() => fonts.removeEventListener("loadingdone", remeasureText));

    // --- Timer Visual Area ---
    const visual = container.createDiv("gp-timer-visual");
    this.timerVisual = visual;

    // Tap-to-peek: touch devices have no hover, so tapping the shape reveals
    // the running countdown via the .gp-peek class — the touch equivalent of
    // the desktop hover reveal (see styles.css). Since there's no hover-out to
    // re-hide it, auto-hide after a short peek; each tap restarts the countdown.
    // Harmless on desktop, where the :hover rule drives the reveal instead.
    this.registerDomEvent(visual, "click", () => {
      visual.addClass("gp-peek");
      if (this.peekTimeout !== null) window.clearTimeout(this.peekTimeout);
      this.peekTimeout = window.setTimeout(() => {
        visual.removeClass("gp-peek");
        this.peekTimeout = null;
      }, PEEK_REVEAL_MS);
    });

    // Create Shape
    this.timerShape = visual.createDiv("gp-timer-shape");

    // Artwork nodes for EVERY theme are built once, here, and carry `gp-art`:
    // hidden by default in CSS, and each theme's own block shows only its own.
    // Create Layers in Order: Day -> Dusk -> Night
    this.timerShape.createDiv("gp-art gp-layer-day");
    this.timerShape.createDiv("gp-art gp-layer-dusk");
    this.timerShape.createDiv("gp-art gp-layer-night");

    // Frosted-glass theme layers (CSS-toggled per theme; built once here).
    const orbs = this.timerShape.createDiv("gp-art gp-glass-orbs");
    orbs.createDiv("gp-orb gp-orb-1");
    orbs.createDiv("gp-orb gp-orb-2");
    orbs.createDiv("gp-orb gp-orb-3");
    this.timerShape.createDiv("gp-art gp-glass-pane");
    this.timerShape.createDiv("gp-art gp-glass-highlight");

    // Pixel City: sixteen bitmap plates (pixelCityArt.ts), bundled as data
    // URLs. Real <img> elements rather than background-images, so no style is
    // written from TypeScript and styles.css carries no base64. Hidden with
    // the rest of the artwork until the theme block shows them.
    for (const layer of PIXEL_CITY_LAYERS) {
      this.timerShape.createEl("img", {
        cls: `gp-art gp-pixel-city ${layer.cls}`,
        attr: { src: layer.src, alt: "", "aria-hidden": "true", draggable: "false" },
      });
    }

    // Pixel City 2: its 114 pictures (pixelCity2Art.ts, generated), built the same way.
    for (const layer of PIXEL_CITY_2_LAYERS) {
      this.timerShape.createEl("img", {
        cls: `gp-art gp-pixel-city-2 ${layer.cls}`,
        attr: { src: layer.src, alt: "", "aria-hidden": "true", draggable: "false" },
      });
    }

    // Moon Phases: its plates (moonPhasesArt.ts), built the same way.
    for (const layer of MOON_PHASES_LAYERS) {
      this.timerShape.createEl("img", {
        cls: `gp-art gp-moon-phases ${layer.cls}`,
        attr: { src: layer.src, alt: "", "aria-hidden": "true", draggable: "false" },
      });
    }

    const content = visual.createDiv("gp-timer-content");
    this.dayNightIndicator = content.createDiv("gp-daynight-indicator");
    this.dayNightIndicator.setAttribute("aria-hidden", "true");
    const badge = this.dayNightIndicator.createDiv("gp-daynight-badge");
    const iconStack = badge.createDiv("gp-daynight-icon-stack");

    DAY_NIGHT_ICON_ORDER.forEach((key) => {
      const iconEl = iconStack.createSpan({ cls: "gp-daynight-icon" });
      iconEl.appendChild(buildDayNightIcon(key));
      this.dayNightIconEls[key] = iconEl;
    });

    this.timeLabel = content.createDiv("gp-timer-time");
    this.totalTimeLabel = content.createDiv("gp-total-time");
    this.modeLabel = content.createDiv("gp-mode-label");
    this.endTimeLabel = content.createDiv("gp-end-time");

    // --- Controls ---
    const controls = container.createDiv("gp-controls");

    // ROW 1: Start, Pause, Stop, Reset, Skip
    const row1 = controls.createDiv("gp-controls-row");

    const startBtn = row1.createEl("button", { cls: "gp-btn gp-icon-btn gp-btn-primary" });
    setIcon(startBtn, "play");
    startBtn.setAttribute("aria-label", "Start");
    this.registerDomEvent(startBtn, "click", (evt) => {
      evt.preventDefault();
      this.timer.start();
    });

    const pauseBtn = row1.createEl("button", { cls: "gp-btn gp-icon-btn" });
    setIcon(pauseBtn, "pause");
    pauseBtn.setAttribute("aria-label", "Pause");
    this.registerDomEvent(pauseBtn, "click", (evt) => {
      evt.preventDefault();
      this.timer.pause();
    });

    this.secondaryControlsWrapper = row1.createDiv("gp-animated-wrapper gp-secondary-controls");

    const stopBtn = this.secondaryControlsWrapper.createEl("button", { cls: "gp-btn gp-icon-btn" });
    setIcon(stopBtn, "square");
    stopBtn.setAttribute("aria-label", "Finish & next");
    this.registerDomEvent(stopBtn, "click", (evt) => {
      evt.preventDefault();
      void this.timer.finish();
    });

    const resetBtn = this.secondaryControlsWrapper.createEl("button", {
      cls: "gp-btn gp-icon-btn",
    });
    setIcon(resetBtn, "rotate-ccw");
    resetBtn.setAttribute("aria-label", "Reset session");
    this.registerDomEvent(resetBtn, "click", (evt) => {
      evt.preventDefault();
      this.timer.reset();
    });

    const skipBtn = row1.createEl("button", { cls: "gp-btn gp-icon-btn" });
    setIcon(skipBtn, "skip-forward");
    skipBtn.setAttribute("aria-label", "Skip to next");
    this.registerDomEvent(skipBtn, "click", (evt) => {
      evt.preventDefault();
      void this.timer.skip();
    });

    // ROW 2: -5m, +5m, Settings
    const row2 = controls.createDiv("gp-controls-row");

    this.adjustWrapper = row2.createDiv("gp-animated-wrapper gp-adjust-wrapper");

    const minusBtn = this.adjustWrapper.createEl("button", { cls: "gp-btn gp-icon-btn" });
    setIcon(minusBtn, "minus");
    this.registerDomEvent(minusBtn, "click", (evt) => {
      evt.preventDefault();
      if (this.timer.getState().remainingMs > 5 * ONE_MINUTE_MS) {
        this.timer.addMinutes(-5);
      }
    });

    const plusBtn = this.adjustWrapper.createEl("button", { cls: "gp-btn gp-icon-btn" });
    setIcon(plusBtn, "plus");
    this.registerDomEvent(plusBtn, "click", (evt) => {
      evt.preventDefault();
      this.timer.addMinutes(5);
    });

    const settingsBtn = row2.createEl("button", {
      cls: "gp-btn gp-icon-btn",
      // Seeded here rather than only in the handler, so the very first render
      // already says what the button does.
      attr: { "aria-expanded": "false" },
    });
    setIcon(settingsBtn, "settings");
    this.registerDomEvent(settingsBtn, "click", (evt) => {
      evt.preventDefault();
      this.settingsVisible = !this.settingsVisible;
      this.setSettingsPanelVisible(this.settingsVisible);
      settingsBtn.setAttribute("aria-expanded", this.settingsVisible ? "true" : "false");
      if (this.settingsVisible) {
        this.renderSettingsPanel();
        // Give the open transition a moment to start, then scroll the
        // panel into view so the user sees it without manual scrolling.
        window.setTimeout(() => {
          this.settingsPanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }, 50);
      }
    });

    // --- Settings Panel ---
    // `inert` is SEEDED at construction, not left to the first toggle. The
    // panel is populated unconditionally with about a dozen controls,
    // including "Reset to defaults", and it is hidden by max-height: 0 — which
    // removes nothing from the tab order. Before 0.6.1 you could Tab straight
    // into an invisible settings panel and press Enter on a reset button you
    // could not see.
    this.settingsPanel = controls.createDiv("gp-settings-panel");
    this.settingsPanel.toggleAttribute("inert", true);
    this.renderSettingsPanel();

    // ROW 3: Task Selector
    const row3 = controls.createDiv("gp-controls-row");
    this.taskSelectorRow = row3;
    this.taskBtn = row3.createEl("button", { cls: "gp-btn gp-btn-full" });

    const btnLabel = this.taskBtn.createDiv("gp-task-btn-label");
    btnLabel.setText("Current task");

    const btnText = this.taskBtn.createDiv("gp-task-btn-text");
    btnText.setText("Select a task...");
    this.taskBtnText = btnText;
    // A fresh button shows the placeholder, whatever the last one showed.
    this.lastTaskBtnText = null;
    // Observed directly, not only through the panel: the control column is a
    // fixed 260px on desktop (capped at 360px on touch), so a panel resize need
    // not resize the button. The text box's own size does change when it is
    // first laid out, unhidden or given a new width — the cases a measurement
    // taken earlier cannot have seen. A re-wrap at the same size is the font
    // listener's job, above.
    this.resizeObserver.observe(btnText);

    this.registerDomEvent(this.taskBtn, "click", () => {
      this.taskListVisible = !this.taskListVisible;
      if (this.taskListVisible) {
        this.setStationListVisible(false);
        this.taskListContainer.addClass("gp-visible");
        this.taskListContainer.toggleAttribute("inert", false);
        void this.loadTasks();
      } else {
        this.taskListContainer.removeClass("gp-visible");
        this.taskListContainer.toggleAttribute("inert", true);
      }
    });

    // --- Task List Container ---
    this.taskListContainer = controls.createDiv("gp-task-list", (el) => {
      el.setAttribute("role", "listbox");
      el.setAttribute("aria-label", "Tasks");
      // Seeded closed, for the same reason as the settings panel above.
      el.toggleAttribute("inert", true);
    });
    // ONE delegated handler, registered once, rather than a listener per row.
    // loadTasks() rebuilds every row on each open and Component.registerDomEvent
    // releases on unload rather than on removal, so a per-row listener would
    // accumulate against detached nodes for the life of the session. Dispatching
    // the element's own click keeps activation on exactly the path the mouse
    // uses, so the two can never diverge.
    this.registerDomEvent(this.taskListContainer, "keydown", (evt: KeyboardEvent) => {
      if (evt.key !== "Enter" && evt.key !== " ") return;
      // closest() rather than instanceof: an Obsidian pop-out window is a
      // different realm, where `instanceof HTMLElement` is false and the rows
      // would silently stop responding.
      const row = (evt.target as Element | null)?.closest<HTMLElement>(".gp-task-item");
      if (!row || !this.taskListContainer.contains(row)) return;
      // Space would scroll the panel out from under the list.
      evt.preventDefault();
      row.click();
    });

    // Activation is delegated too, for exactly the reason the comment above
    // gives — which the per-row `click` listeners this replaces did not honour.
    // Every gear-open, every picker-open and (since 0.6.4) every note switch
    // rebuilt the rows, and each rebuild registered N more listeners against
    // nodes that were already detached.
    this.registerDomEvent(this.taskListContainer, "click", (evt: MouseEvent) => {
      const row = (evt.target as Element | null)?.closest<HTMLElement>(".gp-task-item");
      if (!row || !this.taskListContainer.contains(row)) return;

      if (row.hasClass("gp-task-item-clear")) {
        this.timer.setTask(NO_TASK_LABEL);
        this.closeTaskList();
        return;
      }

      const task = this.loadedTasks[Number(row.dataset.gpTaskIndex)];
      if (!task) return;
      this.timer.setTask(task.cleanText, task.path, task.taskId, task.text);
      this.closeTaskList();
    });

    // An open picker has to stay honest about which note it is reading. Only
    // the note scopes care, and only when the resolved scope actually moved:
    // active-leaf-change also fires when you click the timer panel itself, and
    // getActiveFile() deliberately does not change for that.
    this.registerEvent(
      this.plugin.app.workspace.on("active-leaf-change", () => {
        if (!this.taskListVisible) return;
        const settings = this.plugin.settings;
        const source = resolveTaskSource(settings.taskSource);
        if (source === "folder") return;
        const scope = resolveTaskScope(this.plugin.app.workspace, source, settings.tasksPath);
        if (taskScopeKey(scope) === this.lastTaskScopeKey) return;
        void this.loadTasks();
      })
    );

    // --- Focus note (0.7.1) ---
    // After a focus session is logged: between the task button and the music
    // rule, hidden until a counted focus ends and the setting is on. The card
    // builds its own section here, once, and keeps its own listeners; a
    // reopened view takes the old card down first, so no listener is left on
    // the store for a section that is gone.
    if (this.focusNoteCard) this.removeChild(this.focusNoteCard);
    // The card and the "Last time" line take turns in one place, folding and
    // unfolding (slotMotion.ts) — instant until the panel has painted once.
    const noteSlot = new SlotGroup(domSlotHost(controls.win));
    this.focusNoteCard = this.addChild(
      new FocusNoteCard(controls, this.plugin.focusNotes, {
        surface: "panel",
        app: this.plugin.app,
        moment,
        enabled: () => this.plugin.settings.focusNoteEnabled,
        slot: noteSlot,
        // Set before the store closes the card: the row may show within that
        // call (reduced motion), and its write is what moves the focus.
        onClose: () => {
          this.lastNoteFocusEdit = true;
        },
      })
    );

    // --- The note row (0.7.1 "Last time"; a row with two buttons since 0.7.3) ---
    // The linked task's newest focus note, under the task button — or, with
    // none to show, a plain "Focus notes" label — and at the right the pencil
    // (the card for the last session comes back) and Review sessions. Shown
    // whenever the focus note is on and the card is closed, so both buttons
    // are always in reach. After the card in the DOM, never between the task
    // list and the card: the card's spacing rules read `.gp-task-list… +
    // .gp-note`, and the two never show at once (one note at a time), so this
    // one sits where the card would. The words are written with setText.
    this.lastNoteEl = controls.createDiv("gp-last-note gp-hidden");
    // The chip, then the body: the label over the words, then the buttons
    // (styles.css).
    this.lastNoteFaceEl = this.lastNoteEl.createSpan({
      cls: "gp-last-note-face gp-hidden",
      attr: { role: "img" },
    });
    const lastNoteBody = this.lastNoteEl.createDiv("gp-last-note-body");
    this.lastNoteWhenEl = lastNoteBody.createDiv("gp-last-note-when");
    this.lastNoteTextEl = lastNoteBody.createSpan("gp-last-note-text gp-hidden");
    // Icon-only, so each one's name (and Obsidian's hover text) is its
    // aria-label.
    const lastNoteTools = this.lastNoteEl.createDiv("gp-last-note-tools");
    this.lastNoteEditBtn = lastNoteTools.createEl("button", {
      cls: "gp-last-note-btn gp-last-note-edit",
      attr: { type: "button", "aria-label": LAST_NOTE_EDIT_LABEL },
    });
    setIcon(this.lastNoteEditBtn, "pencil");
    this.lastNoteReviewBtn = lastNoteTools.createEl("button", {
      cls: "gp-last-note-btn gp-last-note-review",
      attr: { type: "button", "aria-label": LAST_NOTE_REVIEW_LABEL },
    });
    setIcon(this.lastNoteReviewBtn, "list");
    // One delegated listener for both buttons, on the row built here (a
    // reopened view builds a new row, and the old one goes with its node).
    // `contains`, as the card's: a click lands on the svg.
    const editBtn = this.lastNoteEditBtn;
    const reviewBtn = this.lastNoteReviewBtn;
    this.registerDomEvent(this.lastNoteEl, "click", (evt: MouseEvent) => {
      const target = evt.target as Node | null;
      if (editBtn.contains(target)) this.editLastNote();
      else if (reviewBtn.contains(target)) this.reviewLastNote();
    });
    this.lastNotePart = new SlotPart(this.lastNoteEl, noteSlot);
    // Two frames: the first paint (a card or a note already showing as the
    // panel opens) lands before motion is allowed.
    controls.win.requestAnimationFrame(() =>
      controls.win.requestAnimationFrame(() => noteSlot.arm())
    );
    this.lastNoteReadKey = null;
    this.lastNoteTaskKey = null;
    this.lastNoteIdentityKey = null;
    this.lastNoteMoveHold = false;
    this.lastNotePaintKey = null;
    this.lastNoteEditRunning = null;
    this.lastNote = null;
    this.lastNoteShownDay = null;
    this.lastNoteFocusEdit = false;
    // A save or a clear may be this task's; the card's open state decides
    // whether this shows. Taken off at unload (register), and a Set, so a
    // reopened view does not add it twice.
    this.plugin.focusNotes.onChange(this.lastNoteListener);
    this.register(() => this.plugin.focusNotes.offChange(this.lastNoteListener));
    // Once per view: registerEvent releases at unload, never on a reopen.
    if (!this.lastNoteLogEventsOn) {
      this.lastNoteLogEventsOn = true;
      const touched = (file: TAbstractFile, oldPath?: string) => {
        if (file.path.endsWith(LOG_FILE_SUFFIX) || oldPath?.endsWith(LOG_FILE_SUFFIX)) {
          this.lastNoteLogTouched();
        }
      };
      this.registerEvent(this.app.vault.on("modify", (file) => touched(file)));
      this.registerEvent(this.app.vault.on("create", (file) => touched(file)));
      this.registerEvent(this.app.vault.on("delete", (file) => touched(file)));
      this.registerEvent(this.app.vault.on("rename", (file, oldPath) => touched(file, oldPath)));
      this.register(() => {
        if (this.lastNoteLogTimer !== null) window.clearTimeout(this.lastNoteLogTimer);
        this.lastNoteLogTimer = null;
      });
    }

    // --- Music (audio-only lofi playback) ---
    // Hairline between the task selector and the music row. Reconciled in
    // applySettings — visible only when both neighbors are visible, so it
    // never dangles under a hidden selector or above a hidden music row.
    this.musicDivider = controls.createDiv("gp-music-divider");

    // The ▶️ row is the only playback UI — the YouTube iframe below is a
    // visually-hidden audio engine (see .gp-music-player in styles.css). The
    // iframe itself is (re)built in applySettings(), which reconciles the
    // showMusicPlayer/musicUrl settings against the DOM.
    this.musicSection = controls.createDiv("gp-music-section");

    // What is playing, as one quiet line above the transport. Deliberately not
    // a control: the list button below opens the picker, so making this
    // clickable too would be a second, heavier affordance for the same thing.
    this.stationCaption = this.musicSection.createDiv("gp-station-current");
    // Both words exist at once and hand over in sequence (see the CSS): the
    // arriving one's transition is delayed by the departing one's duration, so
    // they never overlap, and no timer is involved. Width rides max-width with
    // both words in flow, so the label is only ever as wide as what it says.
    const captionLabel = this.stationCaption.createSpan("gp-station-current-label");
    captionLabel.createSpan({ cls: "gp-station-label-idle", text: "Music" });
    captionLabel.createSpan({ cls: "gp-station-label-playing", text: "Now playing" });
    this.stationCaptionName = this.stationCaption.createSpan("gp-station-current-name");
    this.stationCaptionTrack = this.stationCaption.createSpan("gp-station-current-track gp-hidden");
    // The label's own width eases over --gp-caption-fade, so the measurement
    // taken when the text changed read the BEFORE width. Re-measure when the
    // width has actually settled. The transitions are on the child spans and
    // bubble; under prefers-reduced-motion no event fires, which is right —
    // with no transition the synchronous read already saw the final width.
    this.registerDomEvent(this.stationCaption, "transitionend", (evt: TransitionEvent) => {
      if (evt.propertyName !== "max-width") return;
      this.updateCaptionTooltip();
    });

    const musicRow = this.musicSection.createDiv("gp-controls-row");

    // The only way to open the picker — the caption above is a label, not a
    // control. Shown once there is a choice to make; with one link it would be
    // a control that changes nothing.
    this.stationListBtn = musicRow.createEl("button", {
      cls: "gp-btn gp-icon-btn gp-hidden",
      attr: { type: "button", "aria-haspopup": "listbox", "aria-expanded": "false" },
    });
    this.stationListBtn.appendChild(buildMusicIcon("station-list"));
    this.stationListBtn.setAttribute("aria-label", "Show music links");
    this.registerDomEvent(this.stationListBtn, "click", (evt) => {
      evt.preventDefault();
      this.toggleStationList();
    });

    this.musicPlayBtn = musicRow.createEl("button", { cls: "gp-btn gp-icon-btn" });
    setIcon(this.musicPlayBtn, "play");
    this.musicPlayBtn.setAttribute("aria-label", "Play music");
    this.registerDomEvent(this.musicPlayBtn, "click", (evt) => {
      evt.preventDefault();
      this.music.pressPlay();
    });

    this.musicPauseBtn = musicRow.createEl("button", { cls: "gp-btn gp-icon-btn gp-hidden" });
    setIcon(this.musicPauseBtn, "pause");
    this.musicPauseBtn.setAttribute("aria-label", "Pause music");
    this.registerDomEvent(this.musicPauseBtn, "click", (evt) => {
      evt.preventDefault();
      this.music.pressPause();
    });

    const musicStopBtn = musicRow.createEl("button", { cls: "gp-btn gp-icon-btn" });
    setIcon(musicStopBtn, "square");
    musicStopBtn.setAttribute("aria-label", "Stop music");
    this.registerDomEvent(musicStopBtn, "click", (evt) => {
      evt.preventDefault();
      this.music.pressStop();
    });

    // ⏭ next link. Hidden below two links, like the list button.
    this.nextStationBtn = musicRow.createEl("button", {
      cls: "gp-btn gp-icon-btn gp-hidden",
      attr: { type: "button" },
    });
    // The same glyph the timer's "Skip to next" button uses, deliberately: both
    // mean "move on to the next one", and two near-identical hand-drawn
    // variants of that idea in one panel read as a mistake.
    setIcon(this.nextStationBtn, "skip-forward");
    this.nextStationBtn.setAttribute("aria-label", "Next music link");
    this.registerDomEvent(this.nextStationBtn, "click", (evt) => {
      evt.preventDefault();
      // Keep playing only if something is audibly playing right now — or if a
      // previous press is still waiting for its player. Without the second
      // clause, tapping through 1→2→3 to find a station ends in silence: press
      // two sees a player that has not finished loading and reads it as stopped.
      void this.nextMusicStation(this.music.isPlayingForUser() || this.music.handOffPending);
    });

    // Playlist transport, on its own row so the first one keeps its four
    // controls at a comfortable size in a 260px column. The whole row animates
    // in and out, since it only applies to a playlist.
    this.musicVideoRow = this.musicSection.createDiv(
      "gp-controls-row gp-music-video-row gp-hidden-animated"
    );

    const prevVideoBtn = this.musicVideoRow.createEl("button", {
      cls: "gp-btn gp-icon-btn",
      attr: { type: "button" },
    });
    // The same artwork as ⏩, mirrored in CSS rather than drawn again: a
    // reflection preserves stroke length, so the pair cannot drift in weight.
    const prevIcon = buildMusicIcon("next-video");
    prevIcon.addClass("gp-icon-flip-x");
    prevVideoBtn.appendChild(prevIcon);
    prevVideoBtn.setAttribute("aria-label", "Previous video in playlist");
    this.registerDomEvent(prevVideoBtn, "click", (evt) => {
      evt.preventDefault();
      this.music.stepPlaylist("previousVideo");
    });

    const nextVideoBtn = this.musicVideoRow.createEl("button", {
      cls: "gp-btn gp-icon-btn",
      attr: { type: "button" },
    });
    nextVideoBtn.appendChild(buildMusicIcon("next-video"));
    nextVideoBtn.setAttribute("aria-label", "Next video in playlist");
    this.registerDomEvent(nextVideoBtn, "click", (evt) => {
      evt.preventDefault();
      this.music.stepPlaylist("nextVideo");
    });

    // The link list, below the button that opens it. Built once — every slot's
    // row exists from the start and is only ever re-labelled or hidden, never
    // re-created, because the pre-1.13 settings path commits on every keystroke
    // and a rebuild-per-reconcile would leak a detached row (and its listener,
    // which Component.registerDomEvent releases on unload rather than on
    // removal) for every character typed into a URL.
    //
    // Selecting is all a row does: it never starts playback, so picking a
    // station cannot surprise the user with sound. ⏭ is the one exception, and
    // it carries its own explicit opt-in.
    this.stationListContainer = this.musicSection.createDiv({
      cls: "gp-task-list gp-station-list",
      // `inert` is seeded HERE, not left to setStationListVisible. That method
      // early-returns when the value is unchanged, and stationListVisible starts
      // false — so a closing call is a no-op, and with two links and the player
      // on, neither of its conditional call sites is reached at all. The closed
      // list would keep its rows in the tab order until the user opened it once,
      // i.e. the attribute armed only after the action it exists to guard.
      // Seeded false-y the same way aria-expanded already is on the button.
      attr: { role: "listbox", "aria-label": "Music links", inert: "" },
    });
    for (let slot = 0; slot < MUSIC_STATION_LIMIT; slot++) {
      // A div, not a <button>, and that is the whole reason the rows look right:
      // Obsidian's own button styling is more specific than a plain class reset,
      // so a <button> here kept a filled background in dark mode and swallowed
      // the hover. The task list is built from divs; matching it exactly is the
      // only way the two lists cannot diverge. Keyboard operability is put back
      // by hand below, which the task list itself still lacks.
      const row = this.stationListContainer.createDiv({
        cls: "gp-task-item gp-station-item gp-hidden",
        attr: { role: "option", "aria-selected": "false", tabindex: "0" },
      });
      // Label and tick are separate children so relabelling never has to clear
      // the row (setText on the row itself would drop the icon).
      // Held rather than re-found: a querySelector result is typed Element, and
      // `instanceof HTMLElement` is false in an Obsidian pop-out window, whose
      // document is a different realm — the rows would render blank there, with
      // nothing logged. (The repo's prefer-instanceof lint rule does not catch
      // it: a union operand type defeats its check.)
      this.stationRowLabels.push(row.createSpan("gp-station-item-label"));
      setIcon(row.createDiv("gp-task-check-icon"), "check");
      this.stationRows.push(row);
      const choose = () => {
        // Close first, synchronously. selectMusicStation awaits saveSettings and
        // then fans out through applySettingsToOpenViews, which re-enters
        // applySettings on this very view — closing afterwards would be racing
        // a reconcile that has already repainted the row under this handler.
        this.setStationListVisible(false);
        // The row that was activated is now inside an inert container, so focus
        // would be dropped to the document. Put it back on the control that
        // opened the list.
        this.stationListBtn?.focus();
        void this.selectMusicStation(slot);
      };
      this.registerDomEvent(row, "click", (evt) => {
        evt.preventDefault();
        choose();
      });
      this.registerDomEvent(row, "keydown", (evt: KeyboardEvent) => {
        if (evt.key !== "Enter" && evt.key !== " ") return;
        // Space would scroll the panel out from under the list.
        evt.preventDefault();
        choose();
      });
    }

    this.musicPlayerContainer = this.musicSection.createDiv("gp-music-player");

    // One listener while the view is loaded: onOpen can run again on an open view,
    // and closing a view unloads it, so a later open has to put this back.
    if (!this.windowMigratedOn) {
      this.windowMigratedOn = true;
      const off = this.containerEl.onWindowMigrated(() => this.panelChangedWindows());
      this.register(() => {
        off();
        this.windowMigratedOn = false;
      });
    }

    // Daily-goal progress. Hidden on desktop via CSS (the status bar carries it
    // there); revealed on mobile, where Obsidian hides the status bar. Populated by
    // the plugin via refreshViewGoalProgress() — once now (so it shows immediately,
    // even idle) and again on every timer tick (in timerListener below). Driving it
    // from the view's own subscription rather than the status-bar update path is what
    // makes it appear on mobile, where the status bar (and its update loop) is absent.
    //
    // It also opens today's log (0.6.9, F56): the total is counted from that
    // file, so that is where a tap on it should lead. A button in all but
    // element, like the station rows — a <button> would take Obsidian's
    // button chrome — so it carries the role, the tab stop and Enter/Space.
    this.goalProgressEl = container.createDiv({
      cls: "gp-goal-progress",
      attr: { role: "button", tabindex: "0", title: "Open today's log" },
    });
    this.registerDomEvent(this.goalProgressEl, "click", () => {
      void this.plugin.openTodayLog();
    });
    this.registerDomEvent(this.goalProgressEl, "keydown", (evt: KeyboardEvent) => {
      if (evt.key !== "Enter" && evt.key !== " ") return;
      // Space would scroll the panel.
      evt.preventDefault();
      void this.plugin.openTodayLog();
    });
    this.plugin.refreshViewGoalProgress(this);

    // (Control-button glyph sizing — including the iPad min-width floor — lives in
    // styles.css; see the `.gp-icon-btn svg.svg-icon` rule in the Mobile & touch section.)

    // --- State Updates ---
    this.timerListener = (state) => {
      this.lastState = state;
      this.applySettings();
      this.plugin.refreshViewGoalProgress(this, state);

      if (state.isRunning) {
        startBtn.addClass("gp-hidden");
        pauseBtn.removeClass("gp-hidden");
        this.setSecondaryControlsHidden(false);
      } else {
        startBtn.removeClass("gp-hidden");
        pauseBtn.addClass("gp-hidden");
        this.setSecondaryControlsHidden(state.remainingMs === state.totalMs);
      }

      if (state.remainingMs <= 5 * ONE_MINUTE_MS) {
        minusBtn.setAttribute("disabled", "true");
        minusBtn.addClass("gp-btn-disabled");
      } else {
        minusBtn.removeAttribute("disabled");
        minusBtn.removeClass("gp-btn-disabled");
      }

      const isOvertime = state.remainingMs < 0;

      visual.toggleClass("gp-state-overtime", isOvertime);
      visual.toggleClass("gp-mode-focus", state.mode === "focus");
      visual.toggleClass("gp-mode-break", state.mode === "break");

      const absMs = Math.abs(state.remainingMs);
      const totalSec = Math.ceil(absMs / 1000);
      const m = Math.floor(totalSec / 60);
      const s = totalSec % 60;

      let timeText = `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
      if (isOvertime) {
        timeText = "+" + timeText;
        this.timeLabel.addClass("gp-overtime");
      } else {
        this.timeLabel.removeClass("gp-overtime");
      }

      this.modeLabel.setText(state.mode === "focus" ? "Focus" : "Rest");
      visual.toggleClass("gp-state-running", state.isRunning);

      // The engine's name keeps the task's #tags, because it is also the key
      // every task comparison uses and the name the log records — so the button
      // shows the display form the picker's rows show, never the raw name.
      const linked = state.taskPath !== undefined;
      const taskText = linked ? linkedTaskDisplayName(state.taskName) : "Select a task...";
      const fullText = linked ? taskText : "";
      if (taskText !== this.lastTaskBtnText || fullText !== this.taskBtnFullText) {
        this.lastTaskBtnText = taskText;
        this.taskBtnFullText = fullText;
        this.taskBtnText.setText(taskText);
        this.updateTaskBtnTooltip();
      }

      // The timer ticks every 50ms (see TimerEngine), but the displayed second — and
      // the gradient driven off it — only changes ~1×/sec. Writing the countdown text
      // and the gradient CSS variables on every tick makes the frosted-glass
      // backdrop-filter re-blur ~20×/sec, which flickers on iPhone. Gate those writes
      // on the second actually changing; the 0.8s CSS transitions bridge the steps.
      // With the mode and the length: a Skip between two sessions of one length,
      // or a Reset after +5, can keep the text and move the artwork.
      const second = `${state.mode} ${state.totalMs} ${timeText}`;
      if (second !== this.lastSecond) {
        this.lastSecond = second;

        this.timeLabel.setText(timeText);
        if (isOvertime) {
          const actualTotalMs = state.totalMs + absMs;
          const tSec = Math.floor(actualTotalMs / 1000);
          const tM = Math.floor(tSec / 60);
          const tS = tSec % 60;
          this.totalTimeLabel.setText(`Total: ${tM}:${tS.toString().padStart(2, "0")}`);
        } else {
          this.totalTimeLabel.setText("");
        }

        // --- Gradient Transition Logic ---
        // skyPhase() is shared with the day/night badge (icons.ts). Deriving it
        // twice is what let the badge run a whole phase behind the artwork.
        const phase = skyPhase(state);

        let duskOpacity = 0;
        let nightOpacity = 0;
        if (phase < 0.5) {
          duskOpacity = phase * 2;
          nightOpacity = 0;
        } else {
          duskOpacity = 1;
          nightOpacity = (phase - 0.5) * 2;
        }
        visual.style.setProperty("--gp-dusk-opacity", duskOpacity.toString());
        visual.style.setProperty("--gp-night-opacity", nightOpacity.toString());
        // Consumed by frosted-glass orb color-mix() in styles.css. Uses skyPhase
        // (not raw progress) so orbs warm→cool on focus and cool→warm on break,
        // matching the classic theme's narrative arc.
        // Writes --gp-progress: a tick at once, a jump over 0.8s.
        this.progressEase.to(phase);
      }
    };

    this.plugin.timer.onChange(this.timerListener);
    return Promise.resolve();
  }

  override onClose(): Promise<void> {
    if (this.timerListener) {
      this.plugin.timer.offChange(this.timerListener);
      this.timerListener = null;
    }
    this.progressEase.stop();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.peekTimeout !== null) {
      window.clearTimeout(this.peekTimeout);
      this.peekTimeout = null;
    }
    // The iframe would die with the view DOM anyway, but explicit teardown
    // clears the pending handshake timeout and nulls the refs.
    this.music.destroy();
    // After the teardown, not before: the teardown drops the track title
    // and re-renders the caption, which arms a fresh swap timer. Clearing first
    // made this a no-op in exactly the case it was written for. Not moved into
    // the controller's destroy() itself — that also runs on a live station
    // switch, where the pending swap is the animation we want.
    if (this.nameSwapTimeout !== null) {
      window.clearTimeout(this.nameSwapTimeout);
      this.nameSwapTimeout = null;
    }
    return Promise.resolve();
  }

  /**
   * The tab moved to another window, which moves this same view and its DOM.
   * Moving an iframe between documents reloads it, so the player has restarted
   * from nothing while the controller still believes its old state. Build a
   * fresh frame there instead: position is flushed (or a pending ⏹ honoured) by
   * destroy, ▶️ shows, and the reconcile plans the resume. Playback is not
   * carried across.
   */
  private panelChangedWindows(): void {
    // Fonts belong to a document, so the new one needs the Moon Phases face too.
    // Above the guard, which is about the music: with music off, a panel opened in
    // a pop-out and moved to the main window returns there.
    registerMoonFont(this.containerEl.doc);
    if (this.containerEl.win === this.frameWindow.win) return;
    this.rebuildMusicFrame();
  }

  /** A fresh frame in the panel's window now: position kept, ▶️ showing, not playing. */
  private rebuildMusicFrame(): void {
    this.music.destroy();
    this.lastMusicKey = null;
    this.lastMusicEmbedUrl = null;
    this.lastMusicSourceUrl = null;
    this.applySettings();
  }

  /**
   * Add .gp-compact to the panel when it's a short, wide leaf (e.g. iPhone
   * landscape), so styles.css can shrink + un-pin the timer. Detection keys off the
   * panel's measured *aspect ratio* (wider than tall) rather than an absolute height
   * threshold — Obsidian's mobile webview reports unreliable viewport state, and an
   * earlier `< 480px` height guess never matched. `h < 600` still excludes iPad
   * landscape (~760px+); `Platform.isMobile` keeps desktop out. Measured off the real
   * panel element, not a media query.
   */
  private updateCompactClass() {
    const w = this.containerEl.clientWidth;
    const h = this.containerEl.clientHeight;
    const compact = Platform.isMobile && h < w && h < 600;
    this.containerEl.toggleClass("gp-compact", compact);
  }

  /**
   * Update the in-view daily-goal progress line. Called from main.ts alongside
   * the status-bar update so mobile (no status bar) still sees goal progress.
   * The element is hidden on desktop via CSS, so this is a cheap no-op there.
   */
  setGoalProgress(text: string, met: boolean) {
    // "Last time" hangs off this too: main.ts calls it in every open panel
    // when the log folder or "Day starts at" changes (logFolderChanged) and
    // when today's total lands after midnight (the heartbeat) — the moments
    // its read key moves while the timer is idle and nothing else runs
    // applySettings. Two key compares when nothing moved.
    this.refreshLastNote();
    if (!this.goalProgressEl) return;
    this.goalProgressEl.setText(text);
    this.goalProgressEl.toggleClass("gp-goal-met", met);
  }

  /**
   * A daily log file changed: re-read the "Last time" line once things settle.
   * One read for a burst — a rename's link update rewrites every log file
   * that links the note, one modify each.
   */
  private lastNoteLogTouched(): void {
    if (this.lastNoteLogTimer !== null) window.clearTimeout(this.lastNoteLogTimer);
    this.lastNoteLogTimer = window.setTimeout(() => {
      this.lastNoteLogTimer = null;
      this.lastNoteLogRevision++;
      this.refreshLastNote();
    }, LAST_NOTE_LOG_SETTLE_MS);
  }

  /**
   * The "Last time" line (0.7.1): read the linked task's newest focus note
   * when something it depends on has moved, then paint. Runs from
   * applySettings (the 50ms tick while running, every setting change, the
   * view opening) and from every change of the focus note store (a keystroke
   * too), so the read key is what keeps the vault out of both: the setting,
   * the picker, the folder, "Day starts at", today, the link (the 🆔 — or,
   * for a task without one, its note's path and its name without the count)
   * and two revisions: the store's,
   * which moves when a write settles or a Fix changes the store's session's
   * note, and the log files'
   * (lastNoteLogTouched).
   */
  private refreshLastNote(): void {
    if (!this.lastNoteEl) return;
    const settings = this.plugin.settings;
    const timer = this.timer;
    const path = timer.currentTaskPath;
    const wanted =
      settings.focusNoteEnabled &&
      settings.lastNoteEnabled &&
      settings.showTaskSelector &&
      path !== undefined &&
      settings.logFolderPath !== "";
    const today = logicalDate(moment(), settings.dayStartHour);
    // A 🆔 task is matched by its 🆔 alone: a rename of its text or a move of
    // its note must not drop and re-read what it shows (a blink). A task
    // without one is matched by name, the counter's markers aside, and by the
    // log's links to its note.
    const id = timer.currentTaskId ?? null;
    const name = id ? null : countFreeTaskName(timer.currentTaskName);
    const identityKey = wanted ? JSON.stringify([settings.logFolderPath, id, name]) : null;
    const taskKey = wanted
      ? JSON.stringify([settings.logFolderPath, id ? null : path, id, name])
      : null;
    const readKey =
      taskKey === null
        ? null
        : JSON.stringify([
            taskKey,
            settings.dayStartHour,
            today,
            this.plugin.focusNotes.revision,
            this.lastNoteLogRevision,
          ]);
    if (readKey !== this.lastNoteReadKey) {
      this.lastNoteReadKey = readKey;
      const generation = ++this.lastNoteGeneration;
      // Another task (or none): its note must not show under this one while
      // the read runs. The same task re-read keeps what it shows until then,
      // and so does the same task whose note moved (lastNoteMoveHold).
      if (taskKey !== this.lastNoteTaskKey) {
        const moved = identityKey !== null && identityKey === this.lastNoteIdentityKey;
        this.lastNoteMoveHold = moved && this.lastNote !== null;
        if (!moved) this.lastNote = null;
      } else {
        // Anything else moved — the log files settled, a save or a clear: this
        // read's answer stands, nothing found included.
        this.lastNoteMoveHold = false;
      }
      this.lastNoteTaskKey = taskKey;
      this.lastNoteIdentityKey = identityKey;
      if (wanted) {
        const hold = this.lastNoteMoveHold;
        const task = { path, id: timer.currentTaskId, name: timer.currentTaskName };
        void this.plugin.logManager.lastTaskNote(task).then(
          (found) => {
            if (generation !== this.lastNoteGeneration) return;
            if (found === null && hold) return;
            this.lastNote = found;
            this.paintLastNote(today);
          },
          () => undefined
        );
      }
    }
    this.paintLastNote(today);
  }

  /**
   * Show or hide the note row, and write it, only when what it shows has
   * moved. The row shows while the focus note is on and the card does not
   * show in this panel: one note at a time — the card holds the session just
   * ended, and once the next focus starts (or the card's ✕) the card closes
   * and this shows the note just written. Its left side is the linked task's
   * last note when one was found, else the plain "Focus notes" label; the
   * pencil and Review sessions are there either way.
   */
  private paintLastNote(today: string): void {
    const el = this.lastNoteEl;
    if (!el || !this.lastNoteWhenEl || !this.lastNoteFaceEl || !this.lastNoteTextEl) return;
    const store = this.plugin.focusNotes;
    // The pencil's name, behind its own key and before the paint key's
    // return: no show, no dip, only the attribute (0.7.5).
    const running = store.running !== null;
    if (running !== this.lastNoteEditRunning && this.lastNoteEditBtn) {
      this.lastNoteEditRunning = running;
      this.lastNoteEditBtn.setAttr(
        "aria-label",
        running ? FOCUS_NOTE_EDIT_LABEL : LAST_NOTE_EDIT_LABEL
      );
    }
    // The card shows in this panel: the session's card after a counted end,
    // or the running focus's box the pencil opened (0.7.5).
    const cardShowing = store.cardShown;
    const shown = this.plugin.settings.focusNoteEnabled && !cardShowing;
    const found = !shown || this.lastNoteReadKey === null ? null : this.lastNote;
    const key = JSON.stringify(
      !shown
        ? null
        : found === null
          ? ["label"]
          : [found.sessionId, found.start, found.daysAgo, found.day, found.note, today]
    );
    if (key === this.lastNotePaintKey) return;
    this.lastNotePaintKey = key;
    const part = this.lastNotePart;
    if (!shown) {
      // A ✕ whose row never came (the setting went off meanwhile) moves no
      // focus later, on some other show.
      this.lastNoteFocusEdit = false;
      if (part) part.hide();
      else el.addClass("gp-hidden");
      return;
    }
    const whenEl = this.lastNoteWhenEl;
    const faceEl = this.lastNoteFaceEl;
    const textEl = this.lastNoteTextEl;
    // Written when the row starts to show, or in the middle of a dip when it
    // is showing already — never under a fold, where the old words leave.
    const write = () => {
      this.lastNoteShownDay = found === null ? null : found.day;
      el.toggleClass("gp-last-note-empty", found === null);
      if (found === null) {
        whenEl.setText(LAST_NOTE_EMPTY_LABEL);
        faceEl.addClass("gp-hidden");
        textEl.addClass("gp-hidden");
        textEl.setText("");
        textEl.removeAttribute("title");
      } else {
        const when = lastNoteWhen(moment, found.daysAgo, found.start, found.day);
        whenEl.setText(`${LAST_NOTE_LABEL} · ${when}`);
        const { face, text } = found.note;
        faceEl.toggleClass("gp-hidden", face === null);
        if (face !== null) {
          setIcon(faceEl, face);
          faceEl.setAttribute("aria-label", FACE_LABELS[face]);
        }
        textEl.toggleClass("gp-hidden", text === "");
        textEl.setText(text);
        // The whole note for a pointer: the words are clamped to two lines.
        if (text === "") textEl.removeAttribute("title");
        else textEl.setAttribute("title", text);
      }
      // The card's ✕ sent the focus here: to the pencil, once the row is no
      // longer hidden — a microtask, as the slot writes before it takes the
      // hidden class off.
      if (this.lastNoteFocusEdit) {
        this.lastNoteFocusEdit = false;
        const editBtn = this.lastNoteEditBtn;
        queueMicrotask(() => {
          if (editBtn && !el.classList.contains("gp-hidden")) editBtn.focus();
        });
      }
    };
    if (part) {
      part.show(write);
    } else {
      write();
      el.removeClass("gp-hidden");
    }
  }

  /**
   * The row's pencil: the card for the last session comes back in this panel
   * (main.ts chooses the session as the command does), and the caret goes into
   * its box once it has unfolded in the row's place. During a focus (0.7.5)
   * it opens that focus's box instead, with no session to choose.
   */
  private editLastNote(): void {
    void this.plugin.reopenFocusNoteCard().then(
      (opened) => {
        if (opened) this.focusNoteCard?.focusText();
      },
      () => undefined
    );
  }

  /** The row's list: Review sessions, on the shown note's day when one shows. */
  private reviewLastNote(): void {
    const day = this.lastNoteShownDay;
    this.plugin.reviewSessions(day === null ? undefined : { date: day });
  }

  applySettings() {
    // Driven by the registry, so a new theme needs no change here. resolveTheme
    // rather than a comparison: artwork is opt-in per theme since 0.6.0, so an
    // id matching no theme would leave the square empty — before that it fell
    // through to classic's unscoped rules and the damage was invisible.
    const theme = resolveTheme(this.plugin.settings.theme);
    for (const id of THEME_IDS) {
      this.containerEl.toggleClass(themeClass(id), id === theme);
    }

    const state = this.lastState ?? this.timer.getState();

    // Follow settings changed on the OTHER surface. Cheap: a handful of
    // property writes over rows that already exist, no allocation, no listener
    // churn. See syncSettingsPanel for why this must not re-render.
    this.syncSettingsPanel();

    // The focus note's setting, from either surface. Behind the card's own
    // key, so the 50ms tick touches no DOM; a note's own changes reach the
    // card through the store's listener, not through here.
    this.focusNoteCard?.sync();
    // And the "Last time" line: two key compares on the tick, no read.
    this.refreshLastNote();

    // Task-selector visibility. Idempotent, so safe to run on every tick. The
    // unlink-on-hide side effect lives in the settings toggle's onChange (calling
    // setTask here would fire every tick); on load no task is ever pre-linked.
    const showSelector = this.plugin.settings.showTaskSelector;
    this.taskSelectorRow?.toggleClass("gp-hidden", !showSelector);
    this.taskListContainer?.toggleClass("gp-hidden", !showSelector);
    if (!showSelector && this.taskListVisible) {
      this.taskListVisible = false;
      this.taskListContainer.removeClass("gp-visible");
      this.taskListContainer.toggleAttribute("inert", true);
    }

    // A source / lookahead / path change has to reach a picker that is already
    // open — including one changed from the settings tab or a second panel,
    // which arrive here through applySettingsToOpenViews. Compared as a
    // three-field string and NOT by resolving the scope: this runs on the 50ms
    // tick, and resolving would walk every workspace leaf twenty times a second.
    // A change of note is the other half, handled by the active-leaf listener.
    const taskKey = this.taskSettingsKey();
    if (taskKey !== this.lastTaskSettingsKey) {
      this.lastTaskSettingsKey = taskKey;
      if (this.taskListVisible) void this.loadTasks();
    }

    // Station picker reconciliation. Separate from the embed reconcile below and
    // running first, so an edit to ANY slot is retired before the plan for the
    // active one is worked out. The embed key only moves when the *active* URL
    // changes, so it would never notice a slot the user is not listening to.
    const stationUrls = this.plugin.musicStationUrls();
    const stationNames = [
      this.plugin.settings.musicName1,
      this.plugin.settings.musicName2,
      this.plugin.settings.musicName3,
    ];
    const activeSlot = resolveStationIndex(stationUrls, this.plugin.settings.musicStationIndex);
    const stationUiKey = [
      this.plugin.settings.showMusicPlayer ? "1" : "0",
      String(activeSlot),
      ...stationUrls,
      ...stationNames,
    ].join("\n");
    if (stationUiKey !== this.lastStationUiKey) {
      this.lastStationUiKey = stationUiKey;
      // Heals the selected slot and drops positions belonging to links no slot
      // holds any more. Idempotent and write-free unless something actually
      // changed, which is what makes it safe to call from every open view.
      this.plugin.reconcileMusicStations();
      const rows = buildStationList(stationUrls, stationNames, activeSlot);
      // Rows are positional — row N is always slot N — so an empty slot keeps
      // its (hidden) row rather than shifting the ones after it. buildStationList
      // returns filled slots only, hence the lookup by slot rather than by index.
      for (let slot = 0; slot < this.stationRows.length; slot++) {
        const row = this.stationRows[slot];
        if (!row) continue;
        const entry = rows.find((candidate) => candidate.slot === slot) ?? null;
        row.toggleClass("gp-hidden", entry === null);
        row.toggleClass("gp-task-selected", entry?.active === true);
        row.setAttribute("aria-selected", entry?.active === true ? "true" : "false");
        this.stationRowLabels[slot]?.setText(entry?.label ?? "");
        // The full link lives in the tooltip: a name is optional, and a URL is
        // far too long to render in a narrow sidebar. Deliberately `title` and
        // not `aria-label` — the latter REPLACES the accessible name, so a
        // screen reader would announce a 60-character URL instead of the
        // station's name.
        if (entry === null) row.removeAttribute("title");
        else row.setAttribute("title", entry.url);
      }
      const activeEntry = rows.find((candidate) => candidate.active) ?? null;
      this.stationName = activeEntry?.label ?? "";
      this.renderStationCaption();
      // With one link there is nothing to switch between, so the shortcut button
      // would be a control that changes nothing. The box above still names what
      // is playing, which is the part that has to survive at any count.
      const multi = rows.length > 1;
      this.stationListBtn?.toggleClass("gp-hidden", !multi);
      this.nextStationBtn?.toggleClass("gp-hidden", !multi);
      // A list left open under a picker that just lost its choices would spring
      // back open the next time the section is shown.
      if (!multi) this.setStationListVisible(false);
    }

    // Music player reconciliation. Runs here so the per-tick call and the settings
    // tab's applySettingsToOpenViews() converge on the same DOM. The lastMusicKey
    // string guard keeps the ~20Hz hot path to one concat + compare — the URL is
    // only parsed when the (toggle, loop, url) triple actually changes, or the
    // panel changed windows (panelChangedWindows clears the key). Removing
    // the iframe is what stops playback, which implements "toggle off = hide + stop".
    // Loop is baked into the embed URL, so flipping it rebuilds the iframe too.
    // Only the ACTIVE station's URL is in this key. Names are display-only and
    // the inactive slots do not affect playback, so neither may appear here —
    // renaming a station or editing a slot you are not listening to must never
    // reload the player. The station picker's own repaint is gated separately,
    // by lastStationUiKey below.
    const activeMusicUrl = this.plugin.activeMusicUrl();
    const musicKey = `${this.plugin.settings.showMusicPlayer ? "1" : "0"}|${this.plugin.settings.musicLoop ? "1" : "0"}|${activeMusicUrl}`;
    if (musicKey !== this.lastMusicKey) {
      this.lastMusicKey = musicKey;
      // Parsed once per key change, and kept separate from the visibility
      // toggle: `parsed` answers "is this a URL yet?", `target` answers "is
      // there anything to embed right now?". Conflating them made the retire
      // below follow the toggle — every URL edit made while the player was
      // hidden kept its old position, so hiding the player quietly changed what
      // an edit meant.
      const parsed = parseYouTubeUrl(activeMusicUrl);
      const target = this.plugin.settings.showMusicPlayer ? parsed : null;
      // Retiring an edited link's position is NOT done here any more — it moved
      // to the station block above, which sees every slot rather than only the
      // active one, and which runs first so an edit is still honoured on the
      // very rebuild it triggers. planResume's own URL check remains the last
      // line of defence either way.
      //
      // Work out the remembered position here, at build time — deliberately NOT
      // part of musicKey, since keying on a value that moves every second would
      // rebuild the iframe ~20×/sec. The offset is carried as a pending seek,
      // not baked into the URL, so the embed stays exactly what 0.5.2 built.
      // While a ⏹ is pending, plan as if the store were already empty: its
      // clearMusicPosition rides in the fade landing, and a rebuild inside that
      // window (flipping Loop, say) would otherwise snapshot the position the
      // stop is in the middle of forgetting and seed the new iframe with it.
      //
      // But the pending stop belongs to the OUTGOING station only — musicStopPending
      // is set on the ⏹ click and not cleared until destroyMusicIframe (below) or
      // the embed reports the halt, both of which run *after* this plan is worked
      // out. A station switch inside that window therefore used to plan the
      // INCOMING station against an empty store, opening it from the top and then
      // overwriting the position it should have resumed. Scope the suppression to
      // the station the stop is actually for; musicSourceUrl is that station,
      // frozen at build time. (Trim-tolerant via the shared helper: data.json is
      // hand-editable.) The window is longer than the fade — a stop landing on a
      // still-running player keeps the flag up until the halt is reported.
      const stopSuppressesResume = this.music.stopSuppressesResumeFor(activeMusicUrl);
      const plan = target
        ? planResume(
            target,
            stopSuppressesResume ? null : this.plugin.musicResumeState(activeMusicUrl),
            activeMusicUrl
          )
        : null;
      const embedUrl = plan ? buildEmbedUrl(plan.target, this.plugin.settings.musicLoop) : null;
      // The URL *setting* this build comes from, tracked alongside the embed URL
      // in the rebuild decision because no offset reaches the embed URL any
      // more: editing only a t= leaves the built URL byte-identical, and the
      // embed URL alone would skip the rebuild and drop the fresh seek on the
      // floor. Keying on the seek instead is not enough — a new t= that happens
      // to equal the offset the last build used compares equal too, which is the
      // same failure one step removed. Null when nothing is embedded, so a view
      // that has never had a player doesn't rebuild on its first tick. Bounded
      // by the musicKey guard, so it fires only on a real edit, or when the panel
      // changed windows (panelChangedWindows clears the keys).
      const sourceUrl = embedUrl === null ? null : activeMusicUrl;
      // Visible whenever a link is configured — deliberately NOT `embedUrl !==
      // null`, which would hide the whole section, picker included, exactly when
      // a station whose link does not parse needs switching away from.
      // resolveStationIndex falls back to the first filled slot, so an empty
      // active URL means every slot is empty; both inputs are therefore part of
      // musicKey and this can never be left stale inside the guard.
      this.musicSectionVisible =
        this.plugin.settings.showMusicPlayer && activeMusicUrl.trim() !== "";
      this.musicSection?.toggleClass("gp-hidden", !this.musicSectionVisible);
      // ⏩ belongs to a real playlist only. Read from the PARSED URL's list=,
      // never from the message stream: with Loop on, buildEmbedUrl gives a plain
      // single video a `playlist=<its own id>` param (YouTube's quirk — loop
      // needs one), so the embed then reports a one-item playlist and the button
      // would appear on every looped video and merely restart the track. Sitting
      // inside the musicKey guard is what keeps it fresh: both the URL and the
      // loop flag are already in that key.
      // gp-hidden-animated, not gp-hidden: display:none cannot animate, and this
      // row is meant to ease in and out the way the session controls do.
      this.musicVideoRow?.toggleClass("gp-hidden-animated", parsed?.playlistId == null);
      // gp-hidden-animated collapses and fades but does NOT remove the row from
      // the tab order, and pointer-events does not gate Enter on a focused
      // button. Without this, Tab reaches two invisible controls that skip
      // tracks or pop a Notice. (The old gp-hidden was display:none, which did.)
      this.musicVideoRow?.toggleAttribute("inert", parsed?.playlistId == null);
      // Same reason the task selector clears its own flag when hidden: a list
      // left open behind a hidden section reappears with it.
      if (!this.musicSectionVisible) this.setStationListVisible(false);
      // Now that the section has a layout again, whatever was measured while it
      // was hidden (and skipped) can finally be resolved.
      else this.updateCaptionTooltip();
      if (embedUrl !== this.lastMusicEmbedUrl || sourceUrl !== this.lastMusicSourceUrl) {
        this.lastMusicEmbedUrl = embedUrl;
        this.lastMusicSourceUrl = sourceUrl;
        this.music.destroy();
        if (embedUrl !== null && plan !== null) {
          this.music.build(embedUrl, plan, activeMusicUrl);
        }
      }
    }
    // Outside the station guard: the caption's wording follows playback, which
    // changes without any settings key moving. Its own key keeps this to one
    // concat and one compare on the ~20Hz path.
    this.renderStationCaption();
    // The task-selector/music divider needs both neighbors visible. Outside the
    // musicKey guard because showTaskSelector can change independently of it.
    this.musicDivider?.toggleClass("gp-hidden", !showSelector || !this.musicSectionVisible);
    // Volume convergence (settings changed from another view or a reload while
    // the player was still booting). No-op per tick once applied.
    this.music.syncVolume();

    // Estimated end time. Shown only while running and before overtime — a static
    // "you'll finish at 15:30", the calm counterpart to the hidden countdown.
    // Driven from here (not just the tick listener, which calls applySettings) so
    // toggling the setting updates open views at once; the lastEndText guard keeps
    // the DOM write to ~once/minute. See endTime.ts for the day-rollover suffix.
    if (this.endTimeLabel) {
      const showEnd = this.plugin.settings.showEndTime && state.isRunning && state.remainingMs > 0;
      this.endTimeLabel.toggleClass("gp-visible", showEnd);
      if (showEnd) {
        const endText = formatEndTime(moment, Date.now() + state.remainingMs);
        if (endText !== this.lastEndText) {
          this.lastEndText = endText;
          this.endTimeLabel.setText(endText);
        }
      } else {
        this.lastEndText = null;
      }
    }

    if (!this.dayNightIndicator) return;
    const enabled = this.plugin.settings.showDayNightIndicator;
    this.dayNightIndicator.toggleClass("gp-hidden", !enabled);
    if (!enabled) return;

    const icon = dayNightIconFor(state);
    for (const key of DAY_NIGHT_ICON_ORDER) {
      this.dayNightIconEls[key]?.toggleClass("is-active", key === icon);
    }
  }

  /**
   * ⏭: move to the next slot holding a link, wrapping and stepping over empty
   * ones. `continuePlayback` carries the music across the switch — see
   * MusicController.armHandOff for why that is a hand-off to the newly built
   * player rather than a fade across the gap.
   */
  private async nextMusicStation(continuePlayback: boolean): Promise<void> {
    const urls = this.plugin.musicStationUrls();
    // Step from the RESOLVED slot: the stored index is only a preference, and
    // stepping from a stale one can land on the slot already playing, where
    // selectMusicStation's "already selected" early return swallows the press.
    const from = resolveStationIndex(urls, this.plugin.settings.musicStationIndex);
    const to = nextStationIndex(urls, from);
    if (to === from) return;
    // Captured before the settings write, which is a real file write a ⏸ or ⏹
    // can land inside — the controller decides on the way out whether the press
    // still means anything.
    const handOff = this.music.snapshotHandOff();
    await this.selectMusicStation(to);
    if (!continuePlayback) return;
    this.music.armHandOff(handOff);
  }

  /**
   * Paint the "Now playing" line: the station's own name, plus the track the
   * embed is actually on when the station is a playlist (a playlist moves
   * between items under one unchanged link, so its name alone stops being an
   * answer to "what is this?"). A plain video is its own track, so naming it
   * twice would just be noise.
   *
   * Guarded by its own key because the title arrives on the ~4Hz info stream:
   * without it this would rewrite the DOM several times a second.
   */
  private renderStationCaption() {
    const track = this.music.playlistId !== null ? (this.music.videoTitle ?? "") : "";
    // "Now playing" only while it is true. Picking a station does not start it,
    // so the idle line names what ▶️ would play rather than claiming it already
    // is. Read from the transport's own state rather than recomputed, so the
    // wording and the ▶️/⏸ button can never disagree — and so it does not
    // depend on the timer ticking (the engine is silent while no session runs,
    // which is exactly when someone is most likely to be only playing music).
    const playing = this.music.showingAsPlaying;
    const key = `${playing ? "1" : "0"}\n${this.stationName}\n${track}`;
    if (key === this.lastStationCaptionKey) return;
    this.lastStationCaptionKey = key;
    // The wording is two fixed words, so it hands over in pure CSS (see the
    // label rules). The names are arbitrary strings, which cannot be
    // pre-rendered that way — they dip out, change while invisible, and come
    // back, which is the one place a timer earns its keep here.
    this.stationCaption?.toggleClass("is-playing", playing);
    this.stationCaptionFullText = [playing ? "Now playing" : "Music", this.stationName, track]
      .filter((part) => part !== "")
      .join("  |  ");
    this.writeStationNames(this.stationName, track);
    // Nothing to announce at all: no station selected.
    this.stationCaption?.toggleClass("gp-hidden", this.stationName === "");
  }

  /**
   * Put the station and track names on screen, dipping them out and back when
   * they actually change so a switch or a playlist advance does not snap.
   *
   * Skipped — written straight through — on the first paint, when only the
   * wording changed, and under prefers-reduced-motion, where a fade the user
   * asked not to see would just make the text arrive late.
   */
  private writeStationNames(name: string, track: string) {
    const nameEl = this.stationCaptionName;
    const trackEl = this.stationCaptionTrack;
    if (!nameEl || !trackEl) return;

    const paint = () => {
      nameEl.setText(name);
      trackEl.setText(track);
      trackEl.toggleClass("gp-hidden", track === "");
      // After the text, never before: the tooltip decides on a measurement.
      this.updateCaptionTooltip();
    };

    const changed = nameEl.textContent !== name || trackEl.textContent !== track;
    const firstPaint = nameEl.textContent === "" && trackEl.textContent === "";
    if (!changed || firstPaint || this.prefersReducedMotion()) {
      if (this.nameSwapTimeout !== null) {
        window.clearTimeout(this.nameSwapTimeout);
        this.nameSwapTimeout = null;
      }
      this.stationCaption?.removeClass("is-swapping");
      paint();
      return;
    }

    // A second change landing mid-dip replaces the first: the names are already
    // invisible, so it just repaints and rides the same rise back.
    if (this.nameSwapTimeout !== null) window.clearTimeout(this.nameSwapTimeout);
    this.stationCaption?.addClass("is-swapping");
    this.nameSwapTimeout = window.setTimeout(() => {
      this.nameSwapTimeout = null;
      paint();
      this.stationCaption?.removeClass("is-swapping");
    }, CAPTION_NAME_FADE_MS);
  }

  /** Honour the OS motion setting for the timer-driven fades CSS cannot gate. */
  private prefersReducedMotion(): boolean {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /**
   * Offer the whole line as a tooltip, but only while some of it is actually
   * hidden. Both halves ellipsize independently, so either can be the one that
   * is cut; a tooltip that merely repeats fully-visible text is noise.
   *
   * Measured rather than assumed because it depends on the panel's width, not
   * on the text: the same name fits a wide sidebar and not a narrow one. Reads
   * layout, so it is called only when the text changes (renderStationCaption is
   * behind its own key), when the label's width transition lands, when the
   * section is unhidden, or when the panel is resized — never per tick. Writing
   * `title` cannot itself affect layout, so this is safe inside the
   * ResizeObserver callback.
   */
  private updateCaptionTooltip() {
    const caption = this.stationCaption;
    if (!caption) return;
    // Nothing is laid out: the section is hidden, or the panel is closed. A
    // measurement here reads 0 for both widths and concludes "not cut", which
    // would strip a tooltip that is needed — and for a plain video the caption
    // key never moves again, so nothing would re-measure for the rest of the
    // session. Leave whatever is there; the unhide re-measures.
    if (caption.clientWidth === 0) return;
    const cut = [this.stationCaptionName, this.stationCaptionTrack].some(
      (el) => el !== null && !el.hasClass("gp-hidden") && el.scrollWidth > el.clientWidth + 1
    );
    if (cut) caption.setAttribute("title", this.stationCaptionFullText);
    else caption.removeAttribute("title");
  }

  /**
   * Offer the linked task's whole name as a tooltip on the task button, but
   * only while the two-line clamp is actually hiding some of it — the same
   * rule as the station caption's. A pointer-only aid: `title` is suppressed on
   * touch, where the two lines are all there is.
   *
   * `title`, not `setTooltip()`: Obsidian's tooltip reads `aria-label`, which
   * would replace the button's accessible name ("Current task" and the name)
   * with the name alone. Reads layout, so it runs when the text changes and
   * from the ResizeObserver — never per tick. A box that is not laid out reads
   * 0 for both heights and so drops the tooltip, which nobody can hover
   * anyway; the observer fires again the moment it is laid out.
   */
  private updateTaskBtnTooltip() {
    const text = this.taskBtnText;
    const cut = this.taskBtnFullText !== "" && text.scrollHeight > text.clientHeight + 1;
    if (cut) this.taskBtn.setAttribute("title", this.taskBtnFullText);
    else this.taskBtn.removeAttribute("title");
  }

  /**
   * Open or close the station list. Mirrors the task selector's expander, and
   * closes that one on the way — on mobile both lose their height cap and the
   * task list sits above the music section, so leaving both open would push the
   * thing just opened below the fold.
   */
  /**
   * Collapse or reveal the Stop / Reset / -5 / +5 groups.
   *
   * The class and the `inert` attribute must move together: gp-hidden-animated
   * collapses the wrapper to max-width: 0, which removes NOTHING from the tab
   * order, and pointer-events: none does not gate Enter on a focused control.
   * Before 0.6.1 a paused-at-full timer still let you Tab to a Stop button
   * that was not on screen.
   */
  private setSecondaryControlsHidden(hidden: boolean) {
    for (const el of [this.secondaryControlsWrapper, this.adjustWrapper]) {
      el.toggleClass("gp-hidden-animated", hidden);
      el.toggleAttribute("inert", hidden);
    }
  }

  /**
   * Close the task picker after a row is activated, and hand focus back.
   *
   * The row that was just used is now inside an inert container, so focus would
   * be dropped to the document and a keyboard user would land back at the top
   * of the panel. The station list already does this; the two pickers are meant
   * to be indistinguishable.
   */
  private closeTaskList() {
    this.taskListVisible = false;
    this.taskListContainer.removeClass("gp-visible");
    this.taskListContainer.toggleAttribute("inert", true);
    this.taskBtn?.focus();
  }

  /** Same pairing for the settings panel, which hides by max-height instead. */
  private setSettingsPanelVisible(visible: boolean) {
    this.settingsPanel.toggleClass("gp-visible", visible);
    this.settingsPanel.toggleAttribute("inert", !visible);
  }

  private setStationListVisible(visible: boolean) {
    if (visible === this.stationListVisible) return;
    this.stationListVisible = visible;
    this.stationListContainer?.toggleClass("gp-visible", visible);
    // The closed list is max-height:0, not display:none, so its rows stay
    // focusable — Tab into one and Enter switches station, silencing whatever is
    // playing from a control that is not on screen. (Predates the div rewrite:
    // the buttons it replaced were equally reachable.)
    this.stationListContainer?.toggleAttribute("inert", !visible);
    this.stationListBtn?.setAttribute("aria-expanded", visible ? "true" : "false");
    if (visible && this.taskListVisible) {
      this.taskListVisible = false;
      this.taskListContainer.removeClass("gp-visible");
      this.taskListContainer.toggleAttribute("inert", true);
    }
  }

  private toggleStationList() {
    this.setStationListVisible(!this.stationListVisible);
  }

  /**
   * Pick a station. Selection only — it never posts a play command, so a tap can
   * never produce sound the user did not ask for. Switching therefore reloads
   * the player and lands silent; ▶️ starts it.
   *
   * No fade on the way out: a fade would have to carry "now actually switch" in
   * a ramp completion callback, and cancelMusicRamps drops those — a duck, a ▶️
   * press or another reconcile inside the fade window would leave the setting
   * changed and the iframe not. Teardown is instant, so this cannot desync.
   */
  private async selectMusicStation(slot: number): Promise<void> {
    const urls = this.plugin.musicStationUrls();
    if ((urls[slot] ?? "").trim() === "") return; // empty slot: nothing to select
    if (resolveStationIndex(urls, this.plugin.settings.musicStationIndex) === slot) return;
    this.plugin.settings.musicStationIndex = slot;
    await this.plugin.saveSettings();
    // Every open panel converges on the new station through the same reconcile
    // path a settings edit uses, so a second panel can't be left on the old one.
    this.plugin.applySettingsToOpenViews();
  }

  /**
   * Dip the music under a sound cue. Called (via the plugin) from
   * TimerEngine.playSound, which must not touch the DOM itself; the controller
   * no-ops unless a player is ready and actually playing.
   */
  duckMusic(cueDurationSec: number) {
    this.music.duck(cueDurationSec);
  }

  /** A previewed sound was stopped early; see MusicController.shortenDuck. */
  shortenMusicDuck(owedSec: number) {
    this.music.shortenDuck(owedSec);
  }

  /**
   * The view's half of the music contract: real timers, the hidden iframe, the
   * plugin's position store, and the two statements the controller makes to the
   * panel. Everything the state machine touches outside itself goes through
   * here — which is what lets tests drive it with a fake clock and a recording
   * message sink instead of a browser. See [MusicController.ts](MusicController.ts).
   */
  private createMusicHost(): MusicHost {
    return {
      now: () => Date.now(),
      setTimeout: (fn, ms) => this.frameWindow.setTimeout(fn, ms),
      clearTimeout: (id) => {
        this.frameWindow.clearTimeout(id);
      },
      setInterval: (fn, ms) => this.frameWindow.setInterval(fn, ms),
      clearInterval: (id) => {
        this.frameWindow.clearInterval(id);
      },
      mountPlayer: (src, onLoad) => {
        const iframe = this.musicPlayerContainer.createEl("iframe", {
          attr: {
            src,
            allow: "autoplay; encrypted-media; picture-in-picture; fullscreen",
            referrerpolicy: "strict-origin-when-cross-origin", // YouTube needs a Referer or it throws error 153
            allowfullscreen: "",
            title: "Lofi music player",
          },
        });
        this.musicIframe = iframe;
        this.frameWindow.listen(iframe.win);
        // A frame adopted into another window fires load again. This catches a
        // move onWindowMigrated misses: that one rides a CSS animation, which
        // waits for the panel to be shown and never starts if a theme kills
        // animations.
        this.registerDomEvent(iframe, "load", () => {
          if (iframe.win !== this.frameWindow.win) {
            this.panelChangedWindows();
            return;
          }
          onLoad();
        });
      },
      unmountPlayer: () => {
        this.musicIframe?.remove();
        this.musicIframe = null;
        this.frameWindow.stop();
      },
      postToPlayer: (payload, origin) => {
        this.musicIframe?.contentWindow?.postMessage(payload, origin);
      },
      broadcastToPlayer: (payload, origins) => {
        for (const origin of origins) {
          this.musicIframe?.contentWindow?.postMessage(payload, origin);
        }
      },
      // The mute is applied HERE, at the single accessor, which is why
      // MusicController needed no change at all: its eight reads of the user
      // volume (convergence check, duck base, both fade endpoints, three
      // stamps) all come through this lambda and so cannot disagree.
      musicVolume: () =>
        effectiveMusicVolume(
          this.plugin.settings.musicVolume,
          this.plugin.settings.musicSoundEnabled
        ),
      recordPosition: (position) => {
        this.plugin.recordMusicPosition(position);
      },
      clearPosition: (url) => {
        this.plugin.clearMusicPosition(url);
      },
      flushPosition: () => {
        this.plugin.flushMusicPosition();
      },
      setTransportPlaying: (playing) => {
        this.musicPlayBtn?.toggleClass("gp-hidden", playing);
        this.musicPauseBtn?.toggleClass("gp-hidden", !playing);
        // The caption's wording is the same statement as the button's shape, so
        // it repaints from this one call rather than being recomputed — see
        // MusicController.setButtonsPlaying for the two reasons that matters.
        this.renderStationCaption();
      },
      rebuildPlayer: () => {
        this.rebuildMusicFrame();
      },
      onTrackChanged: () => {
        this.renderStationCaption();
      },
      notice: (message) => {
        new Notice(message);
      },
      isIosApp: () => Platform.isIosApp,
    };
  }

  /** Re-render the task picker. Sources tasks via taskLoader so regex parsing stays centralized. */
  async loadTasks() {
    const generation = ++this.taskLoadGeneration;
    this.taskListContainer.empty();
    this.loadedTasks = [];

    const clearItem = this.taskListContainer.createDiv("gp-task-item");
    clearItem.setAttribute("role", "option");
    clearItem.setAttribute("aria-selected", "false");
    clearItem.setAttribute("tabindex", "0");
    clearItem.addClass("gp-task-item-clear");
    setIcon(clearItem, "x-circle");
    clearItem.createSpan({ text: "Unlink Current Task" });

    const settings = this.plugin.settings;
    const source = resolveTaskSource(settings.taskSource);
    const scope = resolveTaskScope(this.plugin.app.workspace, source, settings.tasksPath);
    this.lastTaskScopeKey = taskScopeKey(scope);
    this.lastTaskSettingsKey = this.taskSettingsKey();

    // The linked task travels with the request so the loader can fetch it out
    // of scope. Its identity is its 🆔 when it has one, else (path, line text)
    // — what the tick below matches on (isLinkedRow), and what TimerEngine
    // counts and unlinks by, so the three cannot disagree about which line is
    // "the" task. The line text, not the linked name: the 🍅 counter rewrites
    // the line, and the name it was linked by stops matching it after the first
    // count.
    const linkedPath = this.timer.currentTaskPath;
    const pin = linkedPath
      ? {
          path: linkedPath,
          lineText: this.timer.currentTaskLineText,
          taskId: this.timer.currentTaskId,
        }
      : null;

    const tasks = await fetchTasks(this.plugin.app, {
      scope,
      limitDays: settings.taskSelectorDays,
      // Only the note scopes. A folder scan is wide enough to need the date
      // filter; one note is not, and requiring a date there would answer issue
      // #4's "my tasks live in my notes" with an empty list.
      includeUndated: scope.kind === "notes",
      pin,
    });
    // A newer load started while this one was reading the vault — it has
    // already emptied the container and will paint its own rows. Returning
    // before the render is what stops the slower answer to an older question
    // from landing on top of the newer one.
    if (generation !== this.taskLoadGeneration) return;

    const groups = groupTasksByDate(tasks);

    if (groups.length === 0) {
      const copy = taskPickerEmptyState({
        source,
        tasksPath: settings.tasksPath,
        limitDays: settings.taskSelectorDays,
        scopeIsEmpty: scope.kind === "notes" && scope.paths.length === 0,
      });
      const empty = this.taskListContainer.createDiv("gp-task-empty");
      setIcon(empty.createDiv("gp-task-empty-icon"), copy.icon);
      empty.createDiv({ cls: "gp-task-empty-title", text: copy.title });
      empty.createDiv({ cls: "gp-task-empty-hint", text: copy.hint });
      return;
    }

    for (const group of groups) {
      this.taskListContainer.createDiv("gp-task-group-header").setText(group.label);

      for (const task of group.items) {
        const index = this.loadedTasks.push(task) - 1;
        const item = this.taskListContainer.createDiv("gp-task-item");
        item.dataset.gpTaskIndex = String(index);
        item.setAttribute("role", "option");
        item.setAttribute("tabindex", "0");
        item.setAttribute("aria-selected", "false");
        item.createSpan({ text: task.displayText });

        if (this.isLinkedRow(task)) {
          item.addClass("gp-task-selected");
          item.setAttribute("aria-selected", "true");
          const iconContainer = item.createDiv("gp-task-check-icon");
          setIcon(iconContainer, "check");
        }
      }
    }
  }

  /**
   * Is this picker row the linked task? By its 🆔 when the linked task has one
   * — another task whose text differs only by its fields is another task —
   * else by its line text, count left out (taskLineKey): the list may hold
   * the line from before or after a count the timer has followed.
   */
  private isLinkedRow(task: TaskItem): boolean {
    if (task.path !== this.timer.currentTaskPath) return false;
    const id = this.timer.currentTaskId;
    if (id) return task.taskId === id;
    return taskLineKey(task.text) === taskLineKey(this.timer.currentTaskLineText);
  }

  /**
   * The task settings the visible picker depends on, as one string.
   *
   * Compared on every tick, so it must stay a read of three fields — resolving
   * the scope here would walk the workspace's leaves twenty times a second,
   * which is the shape of the iPhone-flicker regressions. A change of NOTE is
   * caught by the active-leaf-change handler instead.
   */
  private taskSettingsKey(): string {
    const s = this.plugin.settings;
    return `${s.taskSource}|${s.taskSelectorDays}|${s.tasksPath}`;
  }

  renderSettingsPanel() {
    this.settingsPanel.empty();

    // EVERY registry is re-armed here, above the first row of any kind.
    // renderSettingsPanel() runs again on every gear-open and empties the
    // container first, so a reset placed lower down silently drops the rows
    // built above it — and this plugin has now shipped that exact bug three
    // times. The third: this block used to sit BELOW the two Timing number
    // rows, so `numberPanelRows` was cleared immediately after they registered
    // and the caret-guarded re-seed those rows exist for never ran once.
    // The rule is positional, so the test that guards it is positional too.
    this.sharedPanelRows = [];
    this.numberPanelRows = [];
    this.segmentedPanelRows = [];
    this.selectPanelRows = [];
    this.conditionalPanelRows = [];
    this.endSummaryLines = [];

    const settings = this.plugin.settings;

    const section = (label: string) => {
      this.settingsPanel.createDiv({ cls: "gp-settings-section-label", text: label });
    };

    const numberRow = (
      label: string,
      read: () => number,
      onChange: (next: number) => Promise<void>
    ) => {
      const row = this.settingsPanel.createDiv("gp-settings-row");
      row.createSpan({ text: label });
      const input = row.createEl("input", { type: "number" });
      input.value = read().toString();
      this.registerDomEvent(input, "change", () => {
        const val = parseInt(input.value);
        if (val > 0) void onChange(val);
      });
      this.registerDomEvent(input, "keydown", (e: KeyboardEvent) => {
        if (e.key === "Enter") input.blur();
      });
      // These ARE reachable from elsewhere — "Reset to defaults" in a second
      // panel fans out — so they re-seed like every other row. The caret guard
      // is what the earlier "number inputs are deliberately not re-seeded" note
      // was really protecting: writing input.value mid-edit rewrites the field
      // under the user's cursor. Guarding on focus keeps that safe AND lets the
      // value converge the rest of the time. Same shape as the settings tab's
      // own guard on its text inputs.
      this.numberPanelRows.push({
        seed: () => {
          if (activeDocument.activeElement === input) return;
          const next = read().toString();
          if (input.value !== next) input.value = next;
        },
      });
    };

    const toggleRow = (
      label: string,
      initial: boolean,
      onChange: (next: boolean) => Promise<void>
    ) => {
      const row = this.settingsPanel.createDiv("gp-settings-row");
      row.createSpan({ text: label });
      const wrap = row.createEl("label", { cls: "gp-toggle" });
      const input = wrap.createEl("input", { type: "checkbox" });
      input.checked = initial;
      wrap.createSpan({ cls: "gp-toggle-slider" });
      this.registerDomEvent(input, "change", () => void onChange(input.checked));
      return { row, input };
    };

    /**
     * Takes a READ, not an initial value. That is the whole re-seed: the same
     * closure fills the row at construction and again from syncSettingsPanel(),
     * so the two can never seed from different places — and neither can pick a
     * different button, because both go through activeSegmentIndex().
     */
    const segmentedRow = <T>(
      label: string,
      options: readonly { label: string; value: T }[],
      read: () => T,
      onChange: (next: T) => Promise<void>
    ) => {
      const row = this.settingsPanel.createDiv("gp-settings-row");
      row.createSpan({ text: label });
      const seg = row.createDiv({ cls: "gp-segmented", attr: { role: "radiogroup" } });
      const buttons: HTMLButtonElement[] = [];
      const paint = (activeIndex: number) => {
        buttons.forEach((btn, i) => {
          const isActive = i === activeIndex;
          btn.toggleClass("is-active", isActive);
          btn.setAttribute("aria-checked", String(isActive));
        });
      };
      options.forEach((opt, index) => {
        const btn = seg.createEl("button", { cls: "gp-segmented-btn", text: opt.label });
        btn.type = "button";
        btn.setAttribute("role", "radio");
        buttons.push(btn);
        this.registerDomEvent(btn, "click", () => {
          // Paint from the index pressed, not from a re-read: onChange writes
          // the setting synchronously before its first await, so a re-read would
          // agree — but only by accident, and only for values that are options.
          paint(index);
          void onChange(opt.value);
        });
      });
      const seed = () => {
        paint(activeSegmentIndex(options, read()));
      };
      seed();
      this.segmentedPanelRows.push({ seed });
    };

    section("Timing");
    numberRow(
      "Focus (m)",
      () => settings.focusMinutes,
      async (v) => {
        settings.focusMinutes = v;
        await this.plugin.saveSettings();
        this.timer.updateDuration("focusMinutes");
        // A second open panel re-seeds only from this: the engine emits
        // only for the session this setting times, and not at all while
        // a different one is on the clock.
        this.plugin.applySettingsToOpenViews();
      }
    );
    numberRow(
      "Break (m)",
      () => settings.breakMinutes,
      async (v) => {
        settings.breakMinutes = v;
        await this.plugin.saveSettings();
        this.timer.updateDuration("breakMinutes");
        // See Focus (m): the other open panels re-seed from this.
        this.plugin.applySettingsToOpenViews();
      }
    );

    /**
     * A labelled dropdown, stacked rather than side-by-side: three multi-word
     * options and their question do not both fit the panel's hard 260px column
     * on one line. The <label> WRAPS the select, which associates the two
     * without needing an id — the panel builds several of these and ids would
     * have to be minted and kept unique.
     */
    const selectRow = <T extends string>(
      label: string,
      options: readonly T[],
      optionLabel: (value: T) => string,
      read: () => T,
      onChange: (next: T) => Promise<void>
    ) => {
      const wrap = this.settingsPanel.createEl("label", { cls: "gp-settings-stack" });
      wrap.createSpan({ text: label });
      // `dropdown` is Obsidian's own class and it is load-bearing, not
      // decoration: the app's BARE `select` rule already sets
      // `appearance: none`, but only `.dropdown` carries the chevron
      // background-image — so a select without it renders as a plain filled
      // rectangle with no arrow at all.
      const select = wrap.createEl("select", { cls: "gp-settings-select dropdown" });
      for (const value of options) {
        select.createEl("option", { value, text: optionLabel(value) });
      }
      select.value = read();

      this.registerDomEvent(select, "change", () => {
        void onChange(select.value as T);
      });

      // Obsidian's own trick for its dropdowns, which this select is not: a
      // clicked <select> matches :focus-visible in Chromium, so the focus
      // ring would stay on as an accent band across the column after every
      // mouse choice. `mouse-focus` marks focus that came from the pointer
      // (app.css already quiets `.dropdown.mouse-focus:focus-visible`, and
      // the plugin's ring rule excludes it); a key press hands the ring back.
      this.registerDomEvent(select, "mousedown", () => select.addClass("mouse-focus"));
      this.registerDomEvent(select, "keydown", () => select.removeClass("mouse-focus"));
      this.registerDomEvent(select, "blur", () => select.removeClass("mouse-focus"));

      // Re-seeded like every other shared control, so a change made in the
      // settings tab moves it. A <select> has no caret to write over, so unlike
      // the number inputs this needs no focus guard.
      this.selectPanelRows.push({
        seed: () => {
          const next = read();
          if (select.value !== next) select.value = next;
        },
      });
    };

    const sharedToggle = (
      key: SharedPanelKey,
      label: string,
      afterChange?: (next: boolean) => void
    ) => {
      const { row, input } = toggleRow(label, Boolean(settings[key]), async (v) => {
        settings[key] = v;
        await this.plugin.saveSettings();
        // Fan out: the engine is silent while the timer is idle, so without
        // this a second open panel (and the settings tab) never converges.
        this.plugin.applySettingsToOpenViews();
        afterChange?.(v);
      });
      this.sharedPanelRows.push({ key, row, input });
      return { row, input };
    };

    /**
     * Build a run of rows that only exist while `visible()` holds.
     *
     * Captures whatever the block appended rather than asking each row helper
     * to hand its element back — the helpers write straight into the panel, so
     * the children after the block ARE the block, headings and captions
     * included. An empty section heading left behind is the failure this
     * shape rules out by construction.
     */
    const onlyWhen = (visible: () => boolean, build: () => void) => {
      const before = this.settingsPanel.childElementCount;
      build();
      const built = Array.from(this.settingsPanel.children).slice(before) as HTMLElement[];
      for (const el of built) this.conditionalPanelRows.push({ el, visible });
    };

    // The picker's own switch lives in the settings tab, and turning it off
    // hides the picker AND unlinks the task — so where that picker looks is
    // then a setting for something that is not on screen.
    onlyWhen(
      () => settings.showTaskSelector,
      () => {
        section("Tasks");
        selectRow<TaskSource>(
          TASK_SOURCE_SETTING_NAME,
          TASK_SOURCE_ORDER,
          (value) => TASK_SOURCE_LABELS[value],
          () => resolveTaskSource(settings.taskSource),
          async (next) => {
            settings.taskSource = next;
            await this.plugin.saveSettings();
            // Dual-surface, so it fans out like the audio rows. That also
            // re-runs applySettings on THIS view, which is what reloads an open
            // picker — the engine emits nothing while the timer is idle, and
            // the gear panel is most often opened precisely then.
            this.plugin.applySettingsToOpenViews();
          }
        );
      }
    );

    section("Audio");
    // Dual-surface since 0.6.3 (it gained a row in the settings tab, where it
    // is the master gate for the two per-edge sounds), so it fans out and
    // re-seeds like the other shared rows rather than being written and
    // forgotten.
    sharedToggle("soundEnabled", MASTER_SOUND_LABEL);
    // No caption under this row. 0.6.3 put one here to argue that "Timer
    // sounds" does not reach the music, because the panel has no row
    // descriptions — but the music then gained its own mute and volume two
    // rows below, so the section now shows two matched pairs and the layout
    // makes the same argument without prose. The settings tab still carries
    // the wording for anyone who wants it in words.
    segmentedRow(
      TIMER_VOLUME_LABEL,
      VOLUME_OPTIONS,
      () => this.plugin.settings.soundVolume,
      async (v) => {
        settings.soundVolume = v;
        await this.plugin.saveSettings();
        // Dual-surface since 0.6.3. The fan-out is not about the sound — the
        // engine reads soundVolume at cue time, so nothing needs applying —
        // it is about the OTHER open panels' segmented rows, which have no
        // other way to hear about this. It was missing before this release,
        // so two open panels genuinely disagreed about timer volume.
        this.plugin.applySettingsToOpenViews();
      }
    );
    // Both music rows belong to "Show music player": with that off the iframe
    // is destroyed, so a mute and a level here would govern nothing. The switch
    // itself is in the settings tab, so this cannot hide its own way back.
    //
    // Only the MUTE has a tab row, though — the two volumes were cut back out
    // of the tab at the end of 0.6.3, on the rule that a level belongs on the
    // surface you are looking at. So while the player is off, Music volume has
    // no home anywhere. That is deliberate and not a trap: with the player off
    // there is nothing playing to set a level for, and turning it back on
    // brings the row with it.
    onlyWhen(
      () => settings.showMusicPlayer,
      () => {
        // The music's own mute, so the Audio section reads as two matched pairs
        // (mute / volume, twice) rather than one control with a mute and one
        // without — which is also what lets the captions go: the pairing makes
        // the scope argument the prose used to. Note the pairing is conditional
        // now; with the player off this row and its volume are hidden and the
        // section shows the timer's pair alone. Dual-surface since 0.6.3: the whole mixer moved into the
        // tab's Audio group TOGETHER, which is what the earlier "panel-only" note
        // here was actually protecting — a tab-only mute would have split one
        // channel across two screens. The Music group stayed the wrong home for
        // it, directly above "Show music player", which STOPS playback; Audio, one
        // row under "Music volume", says the opposite thing in the right place.
        sharedToggle("musicSoundEnabled", MUSIC_SOUND_LABEL);
        segmentedRow(
          MUSIC_VOLUME_LABEL,
          VOLUME_OPTIONS,
          () => this.plugin.settings.musicVolume,
          async (v) => {
            settings.musicVolume = v;
            await this.plugin.saveSettings();
            // Live-apply to THIS view's playing iframe: applyVolume posts
            // unconditionally, so it also wins over an in-flight duck or fade,
            // which the convergence check below deliberately does not.
            this.music.applyVolume();
            // Then the other surfaces: every open panel's segmented row re-seeds
            // and its own syncVolume() converges its player. Without this the
            // "next reconcile" the old comment relied on never comes while the
            // timer is idle — the engine emits nothing at all.
            this.plugin.applySettingsToOpenViews();
          }
        );
      }
    );

    // Two sections keyed by EVENT, replacing the flat "Auto-start" pair. The
    // heading names the moment once, so both rows under it answer the same
    // question and the duplicate "Play a sound" labels are unambiguous. Flat
    // rows put opposite mode words side by side ("Auto-start break" above
    // "Play a sound when focus ends"), where adjacency fought comprehension —
    // pairing is also what makes a disappearing chime row self-explanatory.
    //
    // Four independent rows, nothing conditional. "Play a sound" governs BOTH
    // paths — the clock running out into overtime and the next session starting
    // on its own — so neither row is ever moot and neither is hidden. An
    // earlier cut hid each chime while its auto-start was on, which read
    // backwards: turning something on should reveal choices, not remove them.
    //
    // The chime sits ABOVE its start toggle so reading order presents it as a
    // property of the whole event rather than a fallback for when nothing else
    // happens, and each pair closes with a line saying what will actually
    // happen — because "Play a sound" cannot carry its own scope, and the
    // question it leaves ("does it still play if the break auto-starts?")
    // deserves an answer on screen rather than by experiment.
    const summaryFor = (edge: SessionEndEdge) => {
      const el = this.settingsPanel.createDiv({ cls: "gp-settings-hint" });
      this.endSummaryLines.push({ edge, el });
    };

    section("When focus ends");
    sharedToggle("focusEndSoundEnabled", "Play a sound");
    sharedToggle("autoStartBreak", AUTO_START_BREAK_LABEL);
    summaryFor("focus");
    // After the outcome line, as in the settings tab: the line closes the
    // sound/start pair, and the note is no part of that outcome. A policy
    // switch, so on both surfaces (0.6.3's rule).
    sharedToggle("focusNoteEnabled", FOCUS_NOTE_LABEL);

    section("When a break ends");
    sharedToggle("breakEndSoundEnabled", "Play a sound");
    sharedToggle("autoStartFocus", AUTO_START_FOCUS_LABEL);
    summaryFor("break");

    // The one end-of-session signal that is not a sound (0.6.6), so it is not
    // in either section above — it covers both edges, and a copy in each would
    // be one setting wearing two switches. Desktop only, like the tab's row:
    // the mobile apps have no system notifications to post, and the platform
    // cannot change while the panel is open, so there is nothing to re-check.
    if (Platform.isDesktopApp) {
      section("Notifications");
      sharedToggle("sessionEndNotification", SESSION_END_NOTIFICATION_LABEL, (on) => {
        // Same sample the settings tab shows, for the same reason: the
        // operating system asks about notifications on the first one. The
        // live setting is checked too, because this runs after the save's
        // await — a quick on-then-off must not announce "Notifications are on".
        if (on && settings.sessionEndNotification) this.plugin.previewSessionEndNotification();
      });
    }

    // Seed the summaries now rather than waiting for the next engine emit: the
    // rows above are built empty, and the tick that would fill them does not
    // run while the timer is idle — which is exactly when someone opens the
    // gear panel to read what these toggles do.
    this.syncSettingsPanel();

    const resetWrap = this.settingsPanel.createDiv("gp-settings-reset");
    const resetBtn = resetWrap.createEl("button", {
      cls: "gp-reset-button",
      text: "Reset to defaults",
    });
    resetBtn.type = "button";
    this.registerDomEvent(resetBtn, "click", async () => {
      settings.focusMinutes = DEFAULT_SETTINGS.focusMinutes;
      settings.breakMinutes = DEFAULT_SETTINGS.breakMinutes;
      settings.soundEnabled = DEFAULT_SETTINGS.soundEnabled;
      settings.soundVolume = DEFAULT_SETTINGS.soundVolume;
      settings.musicSoundEnabled = DEFAULT_SETTINGS.musicSoundEnabled;
      settings.musicVolume = DEFAULT_SETTINGS.musicVolume;
      // Every control the panel SHOWS is restored, and taskSource is one since
      // 0.6.4 — an omission here is invisible except as one row that ignores
      // the button. (tasksPath and taskSelectorDays are deliberately absent:
      // they have no panel row, so a panel reset does not speak for them.)
      settings.taskSource = DEFAULT_SETTINGS.taskSource;
      settings.autoStartBreak = DEFAULT_SETTINGS.autoStartBreak;
      settings.autoStartFocus = DEFAULT_SETTINGS.autoStartFocus;
      settings.focusEndSoundEnabled = DEFAULT_SETTINGS.focusEndSoundEnabled;
      // NOT DEFAULT_SETTINGS.breakEndSoundEnabled: that is false because it is
      // the upgrade merge base (see settingsStore.deriveBreakEndChime). What a
      // reset should restore is the value a NEW install gets, which is on.
      settings.breakEndSoundEnabled = true;
      // Off, the value a new install gets: the card is opt-in.
      settings.focusNoteEnabled = DEFAULT_SETTINGS.focusNoteEnabled;
      // Only where the panel shows it. On a phone the row is not built, and a
      // panel reset does not speak for a setting it has no row for — nor
      // should a phone switch off the notification chosen on a computer.
      if (Platform.isDesktopApp) {
        settings.sessionEndNotification = DEFAULT_SETTINGS.sessionEndNotification;
      }
      await this.plugin.saveSettings();
      this.timer.updateDuration("focusMinutes");
      this.timer.updateDuration("breakMinutes");
      this.music.applyVolume();
      this.renderSettingsPanel();
      // Reset writes shared settings, so other open panels and the settings tab
      // have to hear about it too.
      this.plugin.applySettingsToOpenViews();
    });
  }

  /**
   * Re-seed the panel controls that can also be changed from the settings tab.
   * Called on every engine emit via applySettings().
   *
   * This re-SEEDS; it must never call renderSettingsPanel(), which empties the
   * container and re-registers every listener. `registerDomEvent` releases on
   * unload rather than on removal, and applySettings() runs on a 50ms tick — so
   * a rebuild here would leak twenty detached rows a second. Same rule as the
   * station rows, which are built once and only re-labelled.
   *
   * Only SHARED controls are re-seeded — the toggles and, since 0.6.3, the two
   * volume rows. The number inputs are still deliberately left alone, and the
   * volumes joining does not weaken that: a segmented control has no caret to
   * write over, whereas assigning `input.value` mid-keystroke rewrites the
   * field under the user's cursor. (The number inputs also have no settings-tab
   * row at all, so nothing else can change them — if they ever gain one, the
   * answer is a focus guard like the tab's name prefill uses, not this loop.)
   */
  private syncSettingsPanel() {
    const settings = this.plugin.settings;
    for (const entry of this.sharedPanelRows) {
      entry.input.checked = Boolean(settings[entry.key]);
    }
    for (const entry of this.segmentedPanelRows) {
      entry.seed();
    }
    for (const entry of this.numberPanelRows) {
      entry.seed();
    }
    for (const entry of this.selectPanelRows) {
      entry.seed();
    }
    // Feature-switch visibility. A CSS class, never a re-render — and cheap
    // enough for the 50ms tick: a predicate read and an idempotent toggleClass
    // per row. `gp-hidden` is display:none, so a hidden row leaves the tab
    // order too and needs no `inert` of its own.
    for (const entry of this.conditionalPanelRows) {
      entry.el.toggleClass("gp-hidden", !entry.visible());
    }
    for (const line of this.endSummaryLines) {
      // The whole mapping lives in the pure function, so the view holds no
      // branch a test cannot reach.
      line.el.setText(sessionEndSummary(line.edge, settings));
    }
  }
}
