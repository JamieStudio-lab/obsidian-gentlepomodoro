import {
  Menu,
  Notice,
  Platform,
  Plugin,
  TFile,
  WorkspaceLeaf,
  normalizePath,
  setTooltip,
} from "obsidian";
import { DEFAULT_THEME } from "./themes";

import { confirmAction } from "./confirmModal";
import { askLongSession } from "./longSessionModal";
import {
  longSessionMessage,
  longSessionPlannedLabel,
  sleepPauseMessage,
  type LongSessionAnswer,
  type LongSessionQuestion,
} from "./sessionGaps";
import { GentlePomoSettingTab } from "./GentlePomoSettingTab";
import { GentlePomoView } from "./GentlePomoView";
import { unregisterMoonFonts } from "./moonPhasesFont";
import {
  FocusTotalTracker,
  GoalNotice,
  focusGoalText,
  formatHoursMinutes,
  liveFocusSecondsToday,
  logFolderHint,
  panelGoalText,
  type FocusTotalHost,
  type GoalNoticeHost,
} from "./focusTotals";
import { deviceStorage } from "./deviceStorage";
import {
  FOCUS_NOTE_COMMAND_NAME,
  FOCUS_NOTE_OFF_NOTICE,
  FocusNoteStore,
  NO_SESSION_NOTICE,
  chooseLastSession,
} from "./focusNote";
import { FocusNoteModal } from "./focusNoteCard";
import { askRecovery } from "./recoveryModal";
import { recoveryMessage, savedSessionSeconds } from "./sessionRecovery";
import { LogManager, resolveLogLink } from "./logManager";
import { createLogApi, type GentlePomoApi } from "./logApi";
import { LogTools } from "./logTools";
import { REVIEW_COMMAND_NAME } from "./reviewSessions";
import { deriveLogFormatNotice, offerLogFormatNotice } from "./logFormatNotice";
import { SettingsStore, coerceToDefaults, deriveEndChimes } from "./settingsStore";
import { logger } from "./logger";
import {
  linkedTaskDisplayName,
  removeAllPomodoroMarkersInVault,
  removeMisplacedPomodoroMarkersInVault,
  repairPomodoroMarkersInVault,
  setTimeMarkerSource,
  scanAllPomodoroMarkersInVault,
  scanMisplacedPomodoroMarkersInVault,
} from "./taskLoader";
import { MusicStationStore, type MusicStationStoreHost } from "./musicStationStore";
import { SessionEndNotifier, systemNotificationFactory } from "./sessionEndNotice";
import { showPanel } from "./panelLeaf";
import { TimerEngine } from "./TimerEngine";
import {
  DEFAULT_SETTINGS,
  FOCUS_TOTAL_HEARTBEAT_MS,
  MUSIC_POSITION_SAVE_MS,
  OPEN_SESSION_SAVE_MS,
  VIEW_TYPE_GENTLE_POMO,
} from "./constants";
import { clockLabel, formatEndTime } from "./endTime";
import { buildStatusGlyph } from "./icons";
import {
  deriveStatusBarTime,
  goalFraction,
  isOvertime,
  isTimerAction,
  resolveStatusBarTime,
  statusBarClasses,
  statusBarPhase,
  statusMenuEntries,
  statusMenuKey,
  statusModeLabel,
  statusTimeText,
  statusTooltip,
  type StatusMenuAction,
} from "./statusBar";
import type { GentlePomoSettings, PomoMode, TimerListener, TimerState } from "./types";
import { MUSIC_STATION_LIMIT, normalizeMusicPositions } from "./youtubeMusic";
import type { MusicResumeState } from "./youtubeMusic";
import type { MomentFactory } from "./momentTypes";
import { logicalDate, logicalDateBefore } from "./logLine";

declare const moment: MomentFactory;

export default class GentlePomoPlugin extends Plugin {
  override settings!: GentlePomoSettings;
  timer!: TimerEngine;
  logManager!: LogManager;
  /**
   * The focus note's one state (focusNote.ts, 0.7.1): every open panel's
   * card, the modal and the command read it, so they cannot disagree.
   */
  focusNotes!: FocusNoteStore;
  /** The daily log's own commands: open, check, convert, add, fix. */
  logTools!: LogTools;
  /**
   * The read-only API for templates (logApi.ts):
   * `app.plugins.plugins["gentle-pomo"]?.api` in a dataviewjs block. Set in
   * onload, gone after unload, so a template finds none while the plugin is
   * off rather than one that reads through a disabled plugin.
   */
  api?: GentlePomoApi;
  private statusBarEl: HTMLElement | null = null;
  private statusModeEl: HTMLElement | null = null;
  private statusTimeEl: HTMLElement | null = null;
  private statusTotalEl: HTMLElement | null = null;
  /** Everything the item's paint depends on that changes between ticks. The
   *  engine emits 20 times a second; the item repaints when this moves. */
  private lastStatusKey: string | null = null;
  private lastStatusTooltip: string | null = null;
  /** The ring's last written value, rounded — see updateStatusBar. */
  private lastStatusGoal: string | null = null;
  /** The status bar's menu while it is open, and the session and phase its
   *  timer entries were chosen for (statusMenuKey). */
  private statusMenu: Menu | null = null;
  private statusMenuFor: string | null = null;
  /** Today's logged focus total, TTL- and date-stamped. */
  private readonly focusTotals = new FocusTotalTracker(this.createFocusTotalHost());
  /** The once-a-day "goal hit" notice, checked against data.json first (C5). */
  private readonly goalNotice = new GoalNotice(this.createGoalNoticeHost());
  /** Reads and writes data.json, and reports when either fails. */
  private readonly settingsStore = new SettingsStore({
    read: () => this.loadData(),
    write: (data) => this.writePluginData(data),
    now: () => Date.now(),
    notice: (message) => {
      new Notice(message);
    },
    warn: (message, error) => {
      logger.error(message, error);
    },
  });
  private statusTimerListener: TimerListener | null = null;
  private goalTimerListener: TimerListener | null = null;
  private autoOpenObserver: MutationObserver | null = null;
  // The session questions open now: Stop's about a long focus, and the
  // startup's about an unfinished session. Closed at unload (F19).
  private readonly sessionDialogs = new Set<{ close(): void }>();
  // The focus note's dialog while it is open: one at a time.
  private focusNoteDialog: FocusNoteModal | null = null;
  // Set by onunload, never cleared: Obsidian builds a new plugin to enable it
  // again. Work this one started and still awaits stops on it (F19).
  private unloaded = false;
  private repairInFlight = false;
  /** Station slots and their remembered positions. Constructed here rather
   *  than in onload because loadSettings() reconciles through it. */
  private readonly musicStations = new MusicStationStore(this.createMusicStationHost());
  /** The opt-in "time is up" system notification (desktop only). */
  private readonly sessionEndNotifier = new SessionEndNotifier({
    enabled: () => this.settings.sessionEndNotification,
    create: systemNotificationFactory(
      Platform.isDesktopApp,
      typeof Notification === "function" ? Notification : undefined
    ),
  });

  override async onload() {
    // Before anything reads a task line: whether a ⏱️ time standing alone is
    // the plugin's marker or the user's text is this setting, read live
    // (`this.settings` is replaced whole by every load).
    setTimeMarkerSource(() => this.settings?.pomodoroCountShowsTime === true);
    await this.loadSettings();
    // Kept on this device, never in data.json: the open session, so a quit or
    // a crash can offer it back, and lines a write failed on. Constructing the
    // manager takes what an earlier run left — before anything can start a
    // session and save over it.
    this.logManager = new LogManager(this, {
      storage: deviceStorage(this.app),
      plannedMs: () => this.timer.getState().totalMs,
    });
    // The focus note (0.7.1): its state is kept on this device too, and the
    // log manager tells it when a counted focus ends and when a focus opens.
    this.focusNotes = new FocusNoteStore({
      storage: deviceStorage(this.app),
      enabled: () => this.settings.focusNoteEnabled,
      write: (target, note, moved) => this.logManager.writeSessionNote(target, note, moved),
      notice: (message) => {
        new Notice(message);
      },
      now: () => Date.now(),
      // The day window of owed notes (0.7.5): today or the day before, as the
      // log names its days.
      recentDay: (ms) => {
        const { dayStartHour } = this.settings;
        const day = logicalDate(moment(ms), dayStartHour);
        return (
          day === logicalDate(moment(), dayStartHour) ||
          day === logicalDateBefore(moment(), dayStartHour, 1)
        );
      },
    });
    this.logManager.setFocusNoteHooks({
      ended: (target) => {
        this.focusNotes.ended(target);
      },
      focusStarted: (open) => {
        this.focusNotes.focusStarted(open);
      },
      focusClosed: (sessionId) => {
        this.focusNotes.focusClosed(sessionId);
      },
      recovered: (target) => {
        this.focusNotes.recovered(target);
      },
      linesWritten: (sessionIds) => {
        this.focusNotes.linesWritten(sessionIds);
      },
    });
    this.logTools = new LogTools({
      app: this.app,
      settings: () => this.settings,
      confirm: (options) => confirmAction(this.app, options),
      duplicateTaskIds: () => this.logManager.findDuplicateTaskIds(),
      // A line converted, added or fixed may be one of today's: read the
      // total again and repaint, as for a new folder.
      logChanged: () => {
        this.logFolderChanged();
      },
      // Export reads the log as a template does. A call: the API is set just
      // below, and gone once the plugin unloads.
      readDays: (from, to) =>
        this.api
          ? this.api.getDays(from, to)
          : Promise.reject(new Error("Gentle Pomodoro is not loaded.")),
      saveSettings: () => this.saveSettings(),
      noteEdited: (sessionId, note) => {
        this.focusNotes.lineEdited(sessionId, note);
      },
      // Review sessions (0.7.3) is closed at unload with the other dialogs.
      dialogs: this.sessionDialogs,
    });
    this.timer = new TimerEngine(this);
    this.api = createLogApi({
      settings: () => this.settings,
      read: async (path) => {
        const file = this.app.vault.getAbstractFileByPath(path);
        return file instanceof TFile ? this.app.vault.cachedRead(file) : null;
      },
      resolveLink: (linktext, sourcePath) => resolveLogLink(this.app, linktext, sourcePath),
      moment: (ms) => moment(ms),
      now: () => Date.now(),
    });

    this.registerEvent(
      this.app.vault.on("modify", async (file) => {
        await this.timer.onFileModify(file);
      })
    );
    // The linked task's note moved (C1): the link follows it. Or it went: the
    // session under way keeps its link as it was, and the timer lets go of
    // the task once that session ends (F28).
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        this.timer.onFileRename(file, oldPath);
      })
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        this.timer.onFileDelete(file);
      })
    );

    // Before registerView, which takes an open panel away for a moment: see
    // showPanel. None at an ordinary start, where the layout comes later.
    const openPanel = this.app.workspace.getLeavesOfType(VIEW_TYPE_GENTLE_POMO)[0] ?? null;
    this.registerView(VIEW_TYPE_GENTLE_POMO, (leaf) => new GentlePomoView(leaf, this));

    this.addRibbonIcon("clock", "Gentle pomodoro", () => {
      void this.activateView();
    });

    this.addSettingTab(new GentlePomoSettingTab(this.app, this));

    this.addCommand({
      id: "refresh-logs-by-task-id",
      name: "Refresh log task names by ID",
      callback: async () => {
        await this.refreshLogTaskNames();
      },
    });

    // The daily log's own commands (0.6.9). Until then nothing opened the log
    // or wrote to it but a running timer (F56, C6).
    this.addCommand({
      id: "open-todays-log",
      name: "Open today's log",
      callback: async () => {
        await this.openTodayLog();
      },
    });

    // 0.7.1: the focus note for the last session, with the panel closed and on
    // a phone. Only while the note is offered at all.
    this.addCommand({
      id: "add-focus-note",
      name: FOCUS_NOTE_COMMAND_NAME,
      checkCallback: (checking: boolean) => {
        if (!this.settings.focusNoteEnabled) return false;
        if (!checking) void this.openFocusNote();
        return true;
      },
    });

    this.addCommand({
      id: "check-log",
      name: "Check log",
      callback: async () => {
        await this.checkLog();
      },
    });

    this.addCommand({
      id: "convert-old-log-lines",
      name: "Convert old log lines",
      callback: async () => {
        await this.convertLog();
      },
    });

    this.addCommand({
      id: "add-session",
      name: "Add a session",
      callback: async () => {
        await this.addSession();
      },
    });

    this.addCommand({
      // Renamed "Review sessions" in 0.7.3; the id stays, so hotkeys survive.
      id: "fix-logged-session",
      name: REVIEW_COMMAND_NAME,
      callback: () => {
        this.reviewSessions();
      },
    });

    // 0.7.0: a CSV or JSON Lines file of the log's sessions. Reads the log only.
    this.addCommand({
      id: "export-sessions",
      name: "Export sessions",
      callback: async () => {
        await this.exportSessions();
      },
    });

    this.addCommand({
      id: "open-view",
      name: "Open view",
      callback: async () => {
        await this.activateView();
      },
    });

    this.addCommand({
      id: "start",
      name: "Start",
      checkCallback: (checking: boolean) => {
        const state = this.timer.getState();
        if (checking) return !state.isRunning;
        this.timer.start();
        return true;
      },
    });

    this.addCommand({
      id: "pause",
      name: "Pause",
      checkCallback: (checking: boolean) => {
        const state = this.timer.getState();
        if (checking) return state.isRunning;
        this.timer.pause();
        return true;
      },
    });

    this.addCommand({
      id: "finish",
      name: "Finish & next",
      checkCallback: (checking: boolean) => {
        const state = this.timer.getState();
        const canShow = state.isRunning || state.remainingMs !== state.totalMs;
        if (checking) return canShow;
        void this.timer.finish();
        return true;
      },
    });

    this.addCommand({
      id: "skip",
      name: "Skip to next",
      callback: () => {
        void this.timer.skip();
      },
    });

    this.addCommand({
      id: "show-status-bar",
      name: "Show in status bar",
      checkCallback: (checking: boolean) => {
        if (checking) return !this.settings.showInStatusBar;
        void this.setStatusBarVisibility(true);
        return true;
      },
    });

    this.addCommand({
      id: "hide-status-bar",
      name: "Hide from status bar",
      checkCallback: (checking: boolean) => {
        if (checking) return this.settings.showInStatusBar;
        void this.setStatusBarVisibility(false);
        return true;
      },
    });

    this.addCommand({
      id: "check-task-pomodoro-markers",
      name: "Check for misplaced pomodoro count markers",
      callback: () => {
        void this.checkPomodoroMarkers();
      },
    });

    this.addCommand({
      id: "repair-task-pomodoro-markers",
      name: "Repair misplaced pomodoro count markers",
      callback: () => {
        void this.repairPomodoroMarkers();
      },
    });

    this.addCommand({
      id: "remove-task-pomodoro-markers",
      name: "Remove misplaced pomodoro count markers",
      callback: () => {
        void this.removeMisplacedPomodoroMarkers();
      },
    });

    this.addCommand({
      id: "remove-all-task-pomodoro-markers",
      name: "Remove all pomodoro count markers",
      callback: () => {
        void this.removeAllPomodoroMarkers();
      },
    });

    // Goal bookkeeping subscribes to the engine directly, independent of the
    // status bar — it must keep working with "Show in status bar" off, where
    // the status-bar listener is unregistered. Emits only kick the guarded
    // refetch; the once-per-day goal notice fires from the refetch landing in
    // maybeRefreshFocusTotal, against logged totals only (see
    // createGoalNoticeHost for why). onChange invokes the listener immediately,
    // so no extra bootstrap call is needed.
    this.goalTimerListener = () => {
      void this.maybeRefreshFocusTotal();
    };
    this.timer.onChange(this.goalTimerListener);

    // Idle heartbeat: every trigger above is engine-emit-driven, and the engine
    // is silent while idle — so an app left open across local midnight keeps
    // yesterday's total on screen until the first interaction of the new day.
    // The refetch is fully guarded (30s TTL, stale-date bypass), so quiet beats
    // are nearly free; when the date stamp is stale it refetches, and the
    // landing force-renders the status bar and pushes into open views. The
    // window-focus kick corrects a laptop waking from overnight sleep
    // immediately instead of within a minute.
    this.registerInterval(
      window.setInterval(() => {
        void this.maybeRefreshFocusTotal();
      }, FOCUS_TOTAL_HEARTBEAT_MS)
    );
    this.registerDomEvent(window, "focus", () => {
      void this.maybeRefreshFocusTotal();
      this.timer.rewakeAudio();
    });
    // Coming back from another desktop shows the window before it is clicked
    // (and sometimes without focusing it): wake the timer's sound output then,
    // so the next cue does not start late or broken.
    // The MAIN window's page, where the timer's audio lives, whichever window
    // is active.
    const mainPage = window.document;
    this.registerDomEvent(mainPage, "visibilitychange", () => {
      if (!mainPage.hidden) this.timer.rewakeAudio();
    });

    // The open session's once-a-minute save on this device (F23): a quit or a
    // crash on a computer loses at most this. A phone that suspends Obsidian
    // in the background runs no timer, so its saves stop when the app is left
    // and a recovered session ends at about then.
    this.registerInterval(
      window.setInterval(() => {
        this.logManager.heartbeat();
      }, OPEN_SESSION_SAVE_MS)
    );

    // Safety net for the remembered music position. Every deliberate save is a
    // boundary (pause, stop, track end, panel close, unload); this catches the
    // force-quit/crash case, and writes nothing unless the position moved.
    this.registerInterval(
      window.setInterval(() => {
        this.flushMusicPosition();
      }, MUSIC_POSITION_SAVE_MS)
    );

    void this.setStatusBarVisibility(this.settings.showInStatusBar, false);

    // Defer auto-open until Obsidian has finished initial layout setup.
    this.app.workspace.onLayoutReady(() => {
      this.maybeAutoOpenView(openPanel);
      // Decode a chosen end-of-session sound file now, so the first cue after
      // startup plays it rather than the built-in. After layout-ready because
      // the vault index is not complete before it. Nothing at all happens on
      // the default sounds.
      this.timer.prepareEndCues();
      // Lines a write failed on (F53), and sessions an earlier run left open
      // (F23). After layout-ready: the vault index is complete, and a dialog
      // has a window to open in. In this order (0.7.5): the retry, then the
      // focus notes still owed, then the look for the lines of parked notes —
      // an end written as Obsidian closed — and only then the dialog, which
      // no longer asks about a session whose line it found. A step that
      // throws is logged and the dialog still opens: before 0.7.5 it ran
      // beside the retry and depended on nothing.
      void this.logManager
        .retryUnwrittenLines()
        .then(() => {
          this.focusNotes.flushOwed();
          return this.settleParkedNotes();
        })
        .catch((e: unknown) => logger.error("Startup look for focus notes failed:", e))
        .then(() => this.offerUnfinishedSessions());
      // A goal change a quit or an update cut short (LogManager.goalChanged),
      // into the file of the day it was made on.
      void this.logManager.writeWaitingGoals();
      // After upgrading to 0.6.9, once: lines in the old format left in the
      // log, and where Convert is. Not awaited — it reads the log folder, and
      // nothing at startup waits on it. Unloaded meanwhile, it stops: the
      // reloaded plugin looks for itself.
      void offerLogFormatNotice({
        app: this.app,
        settings: () => this.settings,
        save: () => this.saveSettings(),
        notice: (message, durationMs) => {
          new Notice(message, durationMs);
        },
        unloaded: () => this.unloaded,
      });
    });
  }

  /**
   * Shared runner for the marker-maintenance actions (check / repair /
   * remove): one at a time, failures reported instead of thrown.
   */
  private async runMarkerMaintenance(label: string, action: () => Promise<void>): Promise<void> {
    if (this.repairInFlight) return;
    this.repairInFlight = true;
    try {
      await action();
    } catch (e) {
      logger.error(`Failed to ${label} pomodoro markers`, e);
      new Notice(`Gentle pomodoro: ${label} failed — see the developer console for details.`);
    } finally {
      this.repairInFlight = false;
    }
  }

  /**
   * Dry run for the ≤0.5.0 marker misplacement (issue #2): count affected
   * lines without changing any file, and log the per-file breakdown so the
   * user can inspect before repairing or removing.
   */
  /** What a marker sweep's wording calls its markers: with the time on they include ⏱️ times. */
  private markerKind(): { kind: string; kept: string } {
    return this.settings.pomodoroCountShowsTime
      ? { kind: "🍅 or ⏱️", kept: "counts and times" }
      : { kind: "🍅", kept: "counts (and any ⏱️ time beside a count)" };
  }

  async checkPomodoroMarkers(): Promise<void> {
    await this.runMarkerMaintenance("check", async () => {
      const result = await scanMisplacedPomodoroMarkersInVault(
        this.app,
        this.settings.pomodoroCountShowsTime
      );
      if (result.linesAffected === 0) {
        new Notice(
          `Gentle pomodoro: no misplaced ${this.markerKind().kind} markers found (${result.filesScanned} file(s) scanned). Nothing to repair.`
        );
        return;
      }
      for (const f of result.affected) {
        logger.warn(`Misplaced 🍅 marker check: ${f.lines} line(s) in "${f.path}"`);
      }
      new Notice(
        `Gentle pomodoro: found ${result.markersAffected} misplaced ${this.markerKind().kind} marker(s) in ${result.filesAffected} of ${result.filesScanned} file(s). Nothing was changed — the affected files are listed in the developer console.`
      );
    });
  }

  /**
   * One-shot fix for task lines written by ≤0.5.0, whose 🍅 marker landed
   * after the Tasks fields and hid them from the Tasks plugin (issue #2).
   * Rewrites only lines whose marker is in a harmful position, keeping the
   * counts, and reports what it did.
   */
  async repairPomodoroMarkers(): Promise<void> {
    await this.runMarkerMaintenance("repair", async () => {
      const scan = await scanMisplacedPomodoroMarkersInVault(
        this.app,
        this.settings.pomodoroCountShowsTime
      );
      if (scan.linesAffected === 0) {
        new Notice(
          `Gentle pomodoro: no misplaced ${this.markerKind().kind} markers found (${scan.filesScanned} file(s) scanned).`
        );
        return;
      }

      const confirmed = await confirmAction(this.app, {
        title: "Repair misplaced pomodoro markers?",
        body: `Move ${scan.markersAffected} misplaced ${this.markerKind().kind} marker(s) in ${scan.filesAffected} file(s) back in front of the Tasks fields? Their ${this.markerKind().kept} are kept — a line with two markers keeps the first one's.`,
        ctaText: `Repair ${scan.markersAffected} marker(s)`,
      });
      if (!confirmed) return;

      const result = await repairPomodoroMarkersInVault(
        this.app,
        this.settings.pomodoroCountShowsTime
      );
      new Notice(
        `Gentle pomodoro: repaired ${result.linesAffected} task line(s) in ${result.filesAffected} file(s).`
      );
    });
  }

  /**
   * Alternative to repair: delete misplaced 🍅 (and, with the time on, ⏱️) markers, restoring affected
   * lines to their pre-bug form (their lifetime counts are lost). Correctly
   * placed markers are never touched.
   */
  async removeMisplacedPomodoroMarkers(): Promise<void> {
    await this.runMarkerMaintenance("remove", async () => {
      const scan = await scanMisplacedPomodoroMarkersInVault(
        this.app,
        this.settings.pomodoroCountShowsTime
      );
      if (scan.linesAffected === 0) {
        new Notice(
          `Gentle pomodoro: no misplaced ${this.markerKind().kind} markers found (${scan.filesScanned} file(s) scanned).`
        );
        return;
      }

      const confirmed = await confirmAction(this.app, {
        title: "Remove misplaced pomodoro markers?",
        body: `Delete ${scan.markersAffected} misplaced ${this.markerKind().kind} marker(s) in ${scan.filesAffected} file(s)? Their lifetime ${this.markerKind().kept} will be lost.`,
        ctaText: `Remove ${scan.markersAffected} marker(s)`,
        destructive: true,
      });
      if (!confirmed) return;

      const result = await removeMisplacedPomodoroMarkersInVault(
        this.app,
        this.settings.pomodoroCountShowsTime
      );
      new Notice(
        `Gentle pomodoro: removed ${result.markersAffected} misplaced ${this.markerKind().kind} marker(s) in ${result.filesAffected} file(s).`
      );
    });
  }

  /**
   * The counter's "uninstall": delete every plugin-written 🍅 marker,
   * correctly placed or misplaced. A `🍅 N` the user typed mid-description
   * is never touched (see removeAnyPomodoroMarker).
   */
  async removeAllPomodoroMarkers(): Promise<void> {
    // Read once: what the dialog counted is what gets deleted, whatever the
    // setting is by the time the answer comes. While "Add the focus time" is
    // on, the sweep takes ⏱️ times standing alone too, and says so.
    const loneTime = this.settings.pomodoroCountShowsTime;
    const kind = loneTime ? "🍅 or ⏱️" : "🍅";
    await this.runMarkerMaintenance("remove", async () => {
      const scan = await scanAllPomodoroMarkersInVault(this.app, loneTime);
      if (scan.linesAffected === 0) {
        new Notice(
          `Gentle pomodoro: no ${kind} markers found (${scan.filesScanned} file(s) scanned).`
        );
        return;
      }

      const confirmed = await confirmAction(this.app, {
        title: "Remove all pomodoro markers?",
        body: `Delete ${scan.markersAffected} ${kind} marker(s) in ${scan.filesAffected} file(s)? All lifetime ${loneTime ? "counts and times" : "counts (and any ⏱️ time beside a count)"} will be lost and this cannot be undone — consider backing up your vault first.`,
        ctaText: `Remove ${scan.markersAffected} marker(s)`,
        destructive: true,
      });
      if (!confirmed) return;

      const result = await removeAllPomodoroMarkersInVault(this.app, loneTime);
      new Notice(
        `Gentle pomodoro: removed ${result.markersAffected} ${kind} marker(s) in ${result.filesAffected} file(s).`
      );
    });
  }

  /** Open today's log — the command, the settings button, the panel's goal
   *  line and the status bar menu all come here. Never creates the file. */
  openTodayLog(): Promise<void> {
    return this.logTools.openToday();
  }

  /**
   * The focus note of "the last session" in a dialog — the command, the
   * status bar menu and the settings button (0.7.1). Which session is
   * chooseLastSession's call: this device's own while it is the newest of
   * today's and yesterday's, else the newest focus line in those files.
   * During a focus (0.7.5) the dialog is that focus's box and no session is
   * chosen. One dialog at a time: while it is open this does nothing more, as
   * it is already in front.
   */
  async openFocusNote(): Promise<void> {
    if (this.focusNoteDialog) return;
    if (this.focusNotes.running === null) {
      const chosen = await this.chooseFocusNoteSession(
        () => !this.unloaded && !this.focusNoteDialog
      );
      if (!chosen) return;
    }
    const dialog = new FocusNoteModal(this.app, this.focusNotes, this.sessionDialogs, () => {
      if (this.focusNoteDialog === dialog) this.focusNoteDialog = null;
    });
    this.focusNoteDialog = dialog;
    dialog.open();
  }

  /**
   * The panel's pencil (0.7.3): the card for "the last session" comes back in
   * the timer panel — the session openFocusNote's dialog would show, chosen
   * the same way — with its draft as it was. True when the card is open.
   * During a focus (0.7.5) the box of that focus opens instead: no session is
   * chosen, so no read and no Notice.
   */
  async reopenFocusNoteCard(): Promise<boolean> {
    if (!this.settings.focusNoteEnabled) {
      new Notice(FOCUS_NOTE_OFF_NOTICE);
      return false;
    }
    if (this.focusNotes.running !== null) {
      this.focusNotes.openCard();
      return true;
    }
    const chosen = await this.chooseFocusNoteSession(() => !this.unloaded);
    if (!chosen) return false;
    this.focusNotes.openCard();
    return true;
  }

  /**
   * Make "the last session" the focus note store's target, for the command's
   * dialog and the panel's pencil alike. Which session is chooseLastSession's
   * call: this device's own while it is the newest of today's and yesterday's,
   * else the newest focus line in those files; with none, NO_SESSION_NOTICE
   * and false. `stillWanted` is asked after each read: false drops the choice
   * (the plugin unloaded, or a dialog opened meanwhile).
   */
  private async chooseFocusNoteSession(stillWanted: () => boolean): Promise<boolean> {
    const store = this.focusNotes;
    const file = await this.logManager.lastLoggedSessionNote();
    if (!stillWanted()) return false;
    const dayStartHour = this.settings.dayStartHour;
    const choice = chooseLastSession({
      store: store.target,
      file,
      days: [logicalDate(moment(), dayStartHour), logicalDateBefore(moment(), dayStartHour, 1)],
      dayOf: (ms) => logicalDate(moment(ms), dayStartHour),
    });
    if (choice.kind === "none") {
      new Notice(NO_SESSION_NOTICE);
      return false;
    }
    if (choice.kind === "file") {
      store.adopt(choice.target, choice.saved);
    } else if (store.target !== null) {
      // This device's session: the note its line has, when this device knows
      // of none (another device wrote it, or this one before a reinstall).
      const target = store.target;
      const note =
        file !== null && file.line.sessionId === target.sessionId
          ? file.note
          : await this.logManager.readSessionNoteFor(target);
      if (!stillWanted()) return false;
      store.knowSaved(target.sessionId, note);
    }
    return true;
  }

  /** Read-only: old lines, and anything in the log that looks wrong. */
  checkLog(): Promise<void> {
    return this.logTools.check();
  }

  /** Rewrite lines from before 0.6.9 in the format Dataview reads, after asking. */
  convertLog(): Promise<void> {
    return this.logTools.convert();
  }

  /** "Refresh log task names by ID", from the palette or the settings tab. */
  refreshLogTaskNames(): Promise<void> {
    return this.logManager.refreshLoggedTaskNamesById();
  }

  /** Log a session done away from the timer. */
  async addSession(): Promise<void> {
    await this.logTools.addSession();
  }

  /** Change or delete one logged session: Review sessions since 0.7.3. */
  fixSession(): void {
    this.reviewSessions();
  }

  /** The day-by-day session list (0.7.3). `date`: the day to open on. */
  reviewSessions(options?: { date?: string }): void {
    this.logTools.reviewSessions(options);
  }

  /** The sessions as a new CSV or JSON Lines file — the command and the settings button. */
  exportSessions(): Promise<void> {
    return this.logTools.exportSessions();
  }

  override onunload() {
    // Gone first: a template that runs from here on finds no API (see `api`).
    this.api = undefined;
    // And the work still awaited stops: the look for old log lines.
    this.unloaded = true;
    setTimeMarkerSource(() => false);
    // document.fonts outlives the plugin: take the Moon phases face back out.
    unregisterMoonFonts();
    // A session question answered after unload acted from this disposed
    // plugin, beside the reloaded one that asks again: two lines for one
    // session (F19). Closed, each answers as Esc does — the Stop is cancelled,
    // the session kept for the next start — and the disposed timer and log
    // manager act on neither.
    for (const dialog of [...this.sessionDialogs]) dialog.close();
    // The store hears nothing more from this log manager: an end still
    // writing at unload opens no card in either plugin (the reloaded one's
    // log manager never ran it); its line is written, and the command finds
    // it as the newest in the file.
    if (this.logManager) this.logManager.setFocusNoteHooks(null);
    // And the store goes quiet (0.7.5): a late save of this one would write
    // over the reloaded store's kept and owed notes (one key, two stores).
    if (this.focusNotes) this.focusNotes.dispose();

    // Best effort — saveSettings is async and a hard quit may cut it short,
    // which is what the MUSIC_POSITION_SAVE_MS interval backstops.
    this.flushMusicPosition();

    if (this.autoOpenObserver) {
      this.autoOpenObserver.disconnect();
      this.autoOpenObserver = null;
    }

    if (this.goalTimerListener) {
      this.timer.offChange(this.goalTimerListener);
      this.goalTimerListener = null;
    }

    this.destroyStatusBar();
    this.sessionEndNotifier.dispose();
    // Saves the open session on this device, to be offered back at the next
    // start, and drops the task renames still waiting (see dispose).
    if (this.logManager) this.logManager.dispose();

    // Release the tick loop + shared AudioContext so they don't leak across
    // plugin disable/enable cycles.
    if (this.timer) this.timer.dispose();
  }

  async activateView(rebuilding: WorkspaceLeaf | null = null) {
    await showPanel(this.app.workspace, VIEW_TYPE_GENTLE_POMO, rebuilding);
  }

  async loadSettings() {
    // data.json is hand-editable and sync-merged, so it can arrive malformed
    // through no fault of ours. loadData() never throws on that — it returns
    // `undefined` (see DataRead) — so the damage has to be read off the result,
    // not caught. Starting on the defaults is recoverable; writing over a file
    // we could not read is not.
    const read = await this.settingsStore.read();
    const loadFailed = read.kind === "damaged";
    // Fields whose type disagrees with the default are dropped here: a
    // hand-edited `"tasksPath": 123` is valid JSON and a valid object, and the
    // first `.trim()` on it would take onload down a few lines below.
    const loaded =
      read.kind === "ok"
        ? (coerceToDefaults(
            read.data,
            DEFAULT_SETTINGS as unknown as Record<string, unknown>
          ) as Partial<GentlePomoSettings> | null)
        : null;
    // Migrate legacy "sunset" → "classic" (renamed in 2026-05-26). Saved
    // once so future loads don't repeat the rewrite.
    let migrated = false;
    if (loaded && (loaded.theme as unknown) === "sunset") {
      loaded.theme = DEFAULT_THEME;
      migrated = true;
    }
    // First-run/upgrade default for the task-selector toggle: derive it once from
    // the tasks path (hidden when no path is set, shown when a path exists), then
    // persist so the user's explicit choice sticks on later loads.
    const deriveTaskSelector = !loaded || loaded.showTaskSelector === undefined;
    // First-run values for the two end-of-session chimes. A fresh install gets
    // break-end on and focus-end off; an upgrading user inherits each chime
    // from the matching auto-start toggle, which is exactly what they hear
    // today. The rule lives in settingsStore so it can be tested, and returns
    // only the keys the user has no stored choice for.
    const chimes = deriveEndChimes(read, loaded);
    // 0.6.8's time display. Read off the legacy click-to-show switch before the
    // merge, which would otherwise fill in the default and hide the question.
    const statusBarTime = deriveStatusBarTime(loaded);
    // 0.6.9's one look for log lines in the old format (logFormatNotice.ts):
    // pending whenever data.json has no such field — an upgrade, a damaged
    // file, a first install or a reinstall over old logs. Read before the
    // merge, which would fill in the default and hide that it was missing.
    const logFormatNotice = deriveLogFormatNotice(loaded);
    this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded ?? {});
    if (deriveTaskSelector) {
      this.settings.showTaskSelector = this.settings.tasksPath.trim() !== "";
      migrated = true;
    }
    if (chimes.focusEndSoundEnabled !== undefined) {
      this.settings.focusEndSoundEnabled = chimes.focusEndSoundEnabled;
      migrated = true;
    }
    if (chimes.breakEndSoundEnabled !== undefined) {
      this.settings.breakEndSoundEnabled = chimes.breakEndSoundEnabled;
      migrated = true;
    }
    if (statusBarTime !== undefined) {
      this.settings.statusBarTime = statusBarTime;
      migrated = true;
    }
    if (logFormatNotice !== undefined) {
      this.settings.logFormatNoticePending = logFormatNotice;
      migrated = true;
    }
    // Music stations. musicUrl keeps its pre-0.5.7 meaning as slot 1, so the
    // URLs themselves need no migration at all — only the remembered position
    // moves, from the old single slot into the per-URL list.
    //
    // The normalize call is not optional bookkeeping: data.json is
    // hand-editable and sync-merged, the Partial<> cast above cannot vouch for
    // its shape, and — critically — the shallow Object.assign copies
    // DEFAULT_SETTINGS' array by REFERENCE, so this replacement is what stops a
    // later push from corrupting the module default.
    // Typed as unknown on purpose: the Partial<> cast above cannot vouch for
    // what a hand-edited or sync-merged data.json actually holds.
    const loadedPositions: unknown = loaded?.musicPositions;
    const positions = normalizeMusicPositions(loadedPositions, MUSIC_STATION_LIMIT);
    if (loadedPositions === undefined) {
      // Upgrading from <= 0.5.6: fold the single stored position in, keeping its
      // URL stamp. An unstamped one is left behind deliberately — its
      // provenance is unknown, and guessing would guess wrong in exactly the
      // case the stamp was added for.
      // Typed `string | null`, but its default is null — so coerceToDefaults
      // deliberately lets any type through (a null default carries no type to
      // check against) and the reader is responsible. This is that reader: a
      // hand-edited numeric value here would throw out of onload and take the
      // whole plugin down.
      const legacyUrl =
        typeof this.settings.lastMusicUrl === "string" ? this.settings.lastMusicUrl : null;
      if (
        legacyUrl !== null &&
        legacyUrl.trim() !== "" &&
        this.settings.lastMusicVideoId !== null
      ) {
        positions.push({
          videoId: this.settings.lastMusicVideoId,
          playlistId: this.settings.lastMusicPlaylistId,
          seconds: this.settings.lastMusicSeconds,
          url: legacyUrl,
        });
      }
      migrated = true;
    } else if (
      positions.length !== (Array.isArray(loadedPositions) ? loadedPositions.length : -1)
    ) {
      migrated = true; // normalization dropped something; persist the clean list
    }
    this.settings.musicPositions = positions;
    // Retire anything no slot holds any more (a link edited in another vault, a
    // slot cleared by hand) and heal the selected slot. Same rules as the
    // running reconcile, so there is one source of truth for both; its own save
    // is harmless here but the migrated flag below already covers this load.
    this.reconcileMusicStations();
    // Never write back over a file we could not read. `migrated` is true on
    // that path anyway (a null `loaded` derives the task-selector default), so
    // without this guard the very first thing a failed load does is overwrite
    // the settings the user still has, and can still fix by hand.
    if (migrated && !loadFailed) {
      await this.saveSettings();
    }
  }

  /**
   * Persist settings.
   *
   * Wrapped because no caller is in a position to handle a rejection: five fire
   * and forget (`void this.saveSettings()`), and the rest are awaited inside
   * handlers that Obsidian itself does not await. An unhandled rejection here
   * is therefore invisible — the user changes a setting, watches the UI agree,
   * and finds it reverted after a restart with nothing to explain it. A vault
   * write can fail for reasons that have nothing to do with this plugin: a
   * read-only vault, a sync client holding the file, storage pressure on
   * mobile. writeLog has carried the same guard since 0.3.0.
   */
  async saveSettings() {
    await this.settingsStore.save(this.settings);
  }

  /**
   * Write data.json ourselves rather than through `Plugin.saveData()`.
   *
   * `saveData()` is `vault.writePluginData` → `Vault.writeJson`, and that
   * method's try/catch has an **empty catch body**: every failure resolves
   * `undefined`. So there is no way to learn that a save failed through it, and
   * a try/catch around it is a handler that can never run. `vault.adapter.write`
   * is what `writeJson` itself calls, minus the swallow, so this is the same
   * write with the failure left visible — the same reason `writeLog` reaches
   * for the adapter. Byte-for-byte the same output, too: `writeJson` stringifies
   * with an indent of 2 and no replacer.
   *
   * Skipping `saveData` also skips its `_lastDataModifiedTime` stamp, which is
   * inert here: Obsidian's `_onConfigFileChange` returns immediately unless the
   * plugin implements `onExternalSettingsChange`, and this one does not.
   */
  private async writePluginData(data: unknown): Promise<void> {
    const dir = this.manifest.dir;
    if (dir === undefined) throw new Error("plugin directory is unknown");
    await this.app.vault.adapter.write(
      normalizePath(`${dir}/data.json`),
      JSON.stringify(data, undefined, 2)
    );
  }

  private maybeAutoOpenView(openPanel: WorkspaceLeaf | null) {
    if (!this.settings.autoOpenOnStartup) return;

    if (!this.isSettingsModalOpen()) {
      void this.activateView(openPanel);
      return;
    }

    if (this.autoOpenObserver) return;

    this.autoOpenObserver = new MutationObserver(() => {
      if (!this.isSettingsModalOpen()) {
        this.autoOpenObserver?.disconnect();
        this.autoOpenObserver = null;
        void this.activateView();
      }
    });

    this.autoOpenObserver.observe(activeDocument.body, { childList: true, subtree: true });
  }

  private isSettingsModalOpen(): boolean {
    return Boolean(
      activeDocument.querySelector(
        ".modal.mod-settings, .modal-container.mod-settings, .modal.mod-community-plugins, .modal-container.mod-community-plugins"
      )
    );
  }

  async setStatusBarVisibility(show: boolean, persist = true) {
    if (persist) {
      this.settings.showInStatusBar = show;
      await this.saveSettings();
    }

    if (show) {
      this.createStatusBar();
    } else {
      this.destroyStatusBar();
    }
  }

  private createStatusBar() {
    if (this.statusBarEl) return;
    const item = this.addStatusBarItem();
    this.statusBarEl = item;
    // mod-clickable is Obsidian's own: the pointer and the hover background
    // its other clickable status bar items get.
    item.addClasses(["gp-status", "mod-clickable"]);
    buildStatusGlyph(item.createSpan({ cls: "gp-status-glyph", attr: { "aria-hidden": "true" } }));
    this.statusModeEl = item.createSpan({ cls: "gp-status-mode" });
    this.statusTimeEl = item.createSpan({ cls: "gp-status-time" });
    this.statusTotalEl = item.createSpan({ cls: "gp-status-total" });

    // One target, one action. Until 0.6.8 the dot opened the panel and the
    // word toggled the clock, and nothing on screen said either; now the whole
    // item opens a menu that names everything it can do. Right-click opens the
    // same menu, since that is where people look for one.
    this.registerDomEvent(item, "click", (evt) => {
      evt.preventDefault();
      this.openStatusMenu(evt);
    });
    this.registerDomEvent(item, "contextmenu", (evt) => {
      evt.preventDefault();
      this.openStatusMenu(evt);
    });

    this.statusTimerListener = (state) => {
      this.closeStaleStatusMenu(state);
      this.updateStatusBar(state);
    };
    this.timer.onChange(this.statusTimerListener);
    this.updateStatusBar(this.timer.getState(), true);
  }

  private destroyStatusBar() {
    if (this.statusTimerListener) {
      this.timer.offChange(this.statusTimerListener);
      this.statusTimerListener = null;
    }
    if (this.statusBarEl) {
      this.statusBarEl.remove();
    }
    this.statusMenu?.hide();
    this.statusBarEl = null;
    this.statusModeEl = null;
    this.statusTimeEl = null;
    this.statusTotalEl = null;
    this.lastStatusKey = null;
    this.lastStatusTooltip = null;
    this.lastStatusGoal = null;
  }

  /** The status bar item's menu, built fresh on every click from the timer's
   *  state at that moment (statusMenuEntries owns what it offers). */
  private openStatusMenu(evt: MouseEvent): void {
    this.statusMenu?.hide();
    // Always Obsidian's own DOM menu, never the operating system's. On macOS
    // Obsidian uses native menus by default, and a native popup cannot be
    // closed from code: Menu.hide() only tidies up the plugin side, so a menu
    // over a session that has ended stayed on screen with every timer entry
    // silently dead. The DOM menu also shows the entry icons, which a native
    // one drops.
    const menu = new Menu().setUseNativeMenu(false);
    const state = this.timer.getState();
    const builtFor = statusMenuKey(this.timer.session, state);
    this.statusMenu = menu;
    this.statusMenuFor = builtFor;
    menu.onHide(() => {
      if (this.statusMenu === menu) {
        this.statusMenu = null;
        this.statusMenuFor = null;
      }
    });
    const time = resolveStatusBarTime(this.settings.statusBarTime);
    const focusOpen = this.focusNotes.running !== null;
    for (const entry of statusMenuEntries(state, time, this.settings.focusNoteEnabled, focusOpen)) {
      if (entry === null) {
        menu.addSeparator();
        continue;
      }
      menu.addItem((item) => {
        item.setTitle(entry.title).setIcon(entry.icon);
        if (entry.checked !== undefined) item.setChecked(entry.checked);
        item.onClick(() => {
          void this.runStatusMenuAction(entry.action, builtFor);
        });
      });
    }
    menu.showAtMouseEvent(evt);
  }

  /** Close the menu once the timer has moved to another session or phase:
   *  its timer entries were chosen for the one that is gone. */
  private closeStaleStatusMenu(state: TimerState): void {
    if (!this.statusMenu) return;
    if (statusMenuKey(this.timer.session, state) !== this.statusMenuFor) this.statusMenu.hide();
  }

  private async runStatusMenuAction(action: StatusMenuAction, builtFor: string): Promise<void> {
    // The menu closes when the timer moves on (closeStaleStatusMenu), but a
    // click can still land in between. A timer action chosen for a session
    // that is gone does nothing: before this, a menu left open across a zero
    // crossing that auto-started the next session finished THAT session —
    // logged it, bumped the task's 🍅 and moved the long-break count.
    if (
      isTimerAction(action) &&
      statusMenuKey(this.timer.session, this.timer.getState()) !== builtFor
    ) {
      return;
    }
    switch (action) {
      case "start":
      case "resume":
        this.timer.start();
        return;
      case "pause":
        this.timer.pause();
        return;
      case "finish":
        // Offered only once a session has begun — the same rule as the "Finish
        // & next" command. The session check above already holds the phase
        // the menu was built for; this states the rule where it applies.
        if (statusBarPhase(this.timer.getState()) === "idle") return;
        await this.timer.finish();
        return;
      case "skip":
        await this.timer.skip();
        return;
      case "open":
        await this.activateView();
        return;
      case "log":
        await this.openTodayLog();
        return;
      // Needed: the default below reads any other action as a time display,
      // and "note" would reset the time display to its default (hidden).
      case "note":
        await this.openFocusNote();
        return;
      default:
        await this.setStatusBarTime(action.slice("time:".length));
    }
  }

  /** Choose what time the status bar shows. Shared by the menu and the
   *  settings tab so both write the legacy field the same way. */
  async setStatusBarTime(value: unknown): Promise<void> {
    const time = resolveStatusBarTime(value);
    this.settings.statusBarTime = time;
    // Kept in step for a rollback: 0.6.7 reads only this, and shows the clock
    // when it is on.
    this.settings.showStatusBarTimeLeft = time !== "hidden";
    await this.saveSettings();
    this.refreshStatusBar();
  }

  /** Repaint the status bar now, for a settings change the timer cannot see —
   *  the engine emits nothing while idle. */
  refreshStatusBar(): void {
    this.updateStatusBar(this.timer.getState(), true);
  }

  /** The log folder moved: today's total must be read from the new one, and
   *  everything that shows it repainted — the timer is silent while idle. */
  logFolderChanged(): void {
    this.logManager.invalidateTodayTotal();
    // The running focus's box says what its end will do, which reads the
    // folder again then (review round 2).
    this.focusNotes.setRunningLogs(this.logManager.keepsLog());
    this.refreshGoalDisplays();
  }

  /** Repaint everything that shows today's goal — the status bar and every
   *  open panel's goal line — for a goal changed in the settings tab while
   *  the timer is idle and emitting nothing. */
  refreshGoalDisplays(): void {
    const state = this.timer.getState();
    this.updateStatusBar(state, true);
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_GENTLE_POMO)) {
      if (leaf.view instanceof GentlePomoView) this.refreshViewGoalProgress(leaf.view, state);
    }
  }

  private updateStatusBar(state: TimerState, force = false): void {
    const item = this.statusBarEl;
    if (!item || !this.statusModeEl || !this.statusTimeEl || !this.statusTotalEl) return;

    const time = resolveStatusBarTime(this.settings.statusBarTime);
    const goalMinutes = this.settings.dailyFocusGoalMinutes;
    const showTotal = this.settings.statusBarShowTotal;
    // The displayed second (the clock's own rounding), plus the phase and
    // overtime outright: a pause and a Reset inside the same second, or the
    // tick that crosses zero, change what is shown without changing the
    // second. The live focus seconds move with the second; a logged total
    // that lands arrives with force=true. Whether a task is linked is its own
    // entry: a task can be called "No Task", so linking it while idle changes
    // the hover text without changing the name (F36).
    const second = Math.ceil(Math.abs(state.remainingMs) / 1000);
    const key = [
      second,
      statusBarPhase(state),
      isOvertime(state),
      state.mode,
      state.breakType,
      state.isRunning,
      state.totalMs,
      state.taskName,
      state.taskPath !== undefined,
      time,
      showTotal,
      goalMinutes,
    ].join("\n");
    if (!force && key === this.lastStatusKey) return;
    this.lastStatusKey = key;

    const focusSeconds = this.currentFocusSeconds(state);
    const { text: totalText, met: goalMet } = this.focusGoalText(state);
    const look = {
      phase: statusBarPhase(state),
      overtime: isOvertime(state),
      goalOn: goalMinutes > 0,
      goalMet,
      time,
      showTotal,
    };
    for (const [cls, on] of statusBarClasses(state, look)) item.toggleClass(cls, on);
    // A custom property with a computed value: the one style write the lint
    // rule allows, and the ring's only input. Rounded to a hundredth and
    // written only when that changes: live focus moves the fraction every
    // second, by a fraction of a pixel, and each write restarted the ring's
    // 300ms transition.
    const goal = (Math.round(goalFraction(focusSeconds, goalMinutes) * 100) / 100).toString();
    if (goal !== this.lastStatusGoal) {
      this.lastStatusGoal = goal;
      item.style.setProperty("--gp-goal", goal);
    }

    const now = Date.now();
    const formatEnd = (endMs: number): string => formatEndTime(moment, endMs);
    this.statusModeEl.setText(statusModeLabel(state));
    this.statusTimeEl.setText(statusTimeText(state, time, now, formatEnd));
    this.statusTotalEl.setText(showTotal ? totalText : "");

    const tooltip = statusTooltip({
      state,
      nowMs: now,
      formatEnd,
      taskName: state.taskPath !== undefined ? linkedTaskDisplayName(state.taskName) : null,
      todayText: formatHoursMinutes(focusSeconds),
      goalText: goalMinutes > 0 ? formatHoursMinutes(goalMinutes * 60) : null,
      goalMet,
      logFolderHint: logFolderHint(this.settings.logFolderPath),
    });
    // Obsidian's tooltip reads aria-label, so this is also the item's
    // accessible name — the whole state in words, which the colours cannot be.
    if (tooltip !== this.lastStatusTooltip) {
      this.lastStatusTooltip = tooltip;
      setTooltip(item, tooltip, { placement: "top" });
    }

    // Mirror the same goal progress into the view (which surfaces it on mobile,
    // where Obsidian hides the status bar). The view also pushes this from its own
    // timer subscription, so this is just a belt-and-suspenders refresh during
    // status-bar updates; the view element is CSS-hidden on desktop.
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_GENTLE_POMO)) {
      if (leaf.view instanceof GentlePomoView) {
        leaf.view.setGoalProgress(panelGoalText(totalText, this.settings.logFolderPath), goalMet);
      }
    }

    void this.maybeRefreshFocusTotal();
  }

  /** Focus seconds counted toward today's goal: the date-guarded cached base
   *  (a base fetched on an earlier day counts as 0 until the refetch lands)
   *  plus the live in-progress focus session — only if it began today, since
   *  its line is filed under the day it started (F8). */
  private currentFocusSeconds(state: TimerState): number {
    return (
      this.focusTotals.loggedSeconds() +
      liveFocusSecondsToday(state, this.logManager.openSessionDay(), this.logicalToday())
    );
  }

  /** "Today Xh / Yh" focus-time + goal text and whether the goal is met, from the
   *  current focus total. Shared by the status bar and the in-view mobile meter. */
  private focusGoalText(state: TimerState): { text: string; met: boolean } {
    return focusGoalText(this.currentFocusSeconds(state), this.settings.dailyFocusGoalMinutes);
  }

  /** Push the current focus-goal text into a view's in-view meter. Independent of the
   *  status bar, so the goal renders on mobile (where the status bar is hidden) and even
   *  when "Show in status bar" is off. Called by the view on open and on every timer tick. */
  refreshViewGoalProgress(view: GentlePomoView, state: TimerState = this.timer.getState()): void {
    const { text, met } = this.focusGoalText(state);
    // With no log folder the line says so (F5): it then counts only the
    // running session, and drops to zero at every Stop.
    view.setGoalProgress(panelGoalText(text, this.settings.logFolderPath), met);
    void this.maybeRefreshFocusTotal();
  }

  /** Ask every open view to duck its lofi music under a sound cue. Called by
   *  TimerEngine.playSound (the engine can't touch the DOM); views without an
   *  active, playing music iframe no-op. */
  duckMusicInOpenViews(cueDurationSec: number): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_GENTLE_POMO)) {
      if (leaf.view instanceof GentlePomoView) {
        leaf.view.duckMusic(cueDurationSec);
      }
    }
  }

  /** A previewed sound stopped before its end: let the music come back once
   *  the real cues still ringing (`owedSec`) are done. Called by TimerEngine. */
  shortenMusicDuckInOpenViews(owedSec: number): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_GENTLE_POMO)) {
      if (leaf.view instanceof GentlePomoView) {
        leaf.view.shortenMusicDuck(owedSec);
      }
    }
  }

  /** Called by TimerEngine at the zero crossing — the engine does no UI of its
   *  own. `endedMode` is the session that just ran out; `nextStarts` says
   *  whether the next one began on its own. Gated on the setting inside. */
  notifySessionEnd(endedMode: PomoMode, nextStarts: boolean): void {
    this.sessionEndNotifier.sessionEnded(endedMode, nextStarts);
  }

  /** Called by TimerEngine when it paused a session the computer slept
   *  through (desktop only); `gapMs` is the time not counted. */
  notifySleepPause(gapMs: number): void {
    new Notice(sleepPauseMessage(gapMs));
  }

  /**
   * The startup look for the focus notes an earlier run parked (0.7.5): a
   * line found is given its note, with no card; a session that will write no
   * line frees its note to carry. Never rejects: the recovery dialog waits on
   * it.
   */
  private async settleParkedNotes(): Promise<void> {
    try {
      await this.focusNotes.settleParked({
        find: (sessionId, startMs) => this.logManager.findSessionLine(sessionId, startMs),
        exists: (sessionId, startMs) => this.logManager.hasSessionLine(sessionId, startMs),
        unfinished: (sessionId) =>
          this.logManager.unfinishedSessions().some((s) => s.sessionId === sessionId),
        stillWanted: () => !this.unloaded,
        failed: (sessionId, e) => {
          logger.warn(`Could not look for the line of focus ${sessionId}`, e);
        },
      });
    } catch (e) {
      logger.error("Could not settle the focus notes left from an earlier run", e);
    }
  }

  /**
   * Ask about each session an earlier run left open (F23): "Unfinished focus
   * from 09:00 (24m)." — Log it, or Discard; and for a long one past its plan,
   * Log up to planned end as well (F18).
   */
  private offerUnfinishedSessions(): Promise<void> {
    return this.logManager.offerUnfinishedSessions((saved, long) =>
      askRecovery(
        this.app,
        {
          message: recoveryMessage(
            saved.mode,
            clockLabel(moment, saved.startMs),
            savedSessionSeconds(saved, (ms) => moment(ms)),
            long && {
              overtimeSeconds: long.overtimeSeconds,
              plannedEndLabel: clockLabel(moment, long.plannedEndAt),
            }
          ),
          plannedEnd: long !== null,
        },
        this.sessionDialogs
      )
    );
  }

  /** Stop's question about a long focus, asked for TimerEngine. "cancel" — the
   *  dialog closed without an answer — cancels the Stop. */
  askAboutLongSession(question: LongSessionQuestion): Promise<LongSessionAnswer> {
    return askLongSession(
      this.app,
      {
        message: longSessionMessage(question.activeSeconds, question.overtimeSeconds),
        plannedLabel: longSessionPlannedLabel(clockLabel(moment, question.plannedEndAt)),
      },
      this.sessionDialogs
    );
  }

  /** Shows a sample notification when the switch is turned on, from either
   *  surface, so the operating system's "allow notifications?" question comes
   *  now rather than at the end of the next session. */
  previewSessionEndNotification(): void {
    this.sessionEndNotifier.preview();
  }

  /**
   * Push the current settings into every open panel. The view's own reconcile
   * runs on each engine tick, but the engine is silent while the timer is idle —
   * so a change made in one panel needs this to reach a second one.
   */
  applySettingsToOpenViews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_GENTLE_POMO)) {
      if (leaf.view instanceof GentlePomoView) leaf.view.applySettings();
    }
  }
  /**
   * The store's view of the plugin. `settings` is a call rather than a
   * captured reference because loadSettings() replaces the object wholesale —
   * a snapshot taken here would leave the store reading and writing the
   * pre-load settings for the rest of the session.
   */
  private createMusicStationHost(): MusicStationStoreHost {
    return {
      settings: () => this.settings,
      save: () => {
        void this.saveSettings();
      },
    };
  }

  /* ===== Music stations =====
   *
   * The rules themselves live in MusicStationStore, which takes the settings
   * and a save hook and nothing else — so the provenance and retire rules that
   * 0.5.6 and 0.5.7 were spent on are reachable from a test. These stay as the
   * plugin's public surface because the view and the settings tab call them.
   */

  /** The three station URLs, slot order. */
  musicStationUrls(): string[] {
    return this.musicStations.stationUrls();
  }

  /** The station URL that should actually play, after resolving a stale index. */
  activeMusicUrl(): string {
    return this.musicStations.activeUrl();
  }

  /** The remembered position for one station URL, or null. */
  musicResumeState(url: string): MusicResumeState | null {
    return this.musicStations.resumeState(url);
  }

  /** Heal the selected slot and drop positions no slot holds any more. */
  reconcileMusicStations(): void {
    this.musicStations.reconcile();
  }

  /** Track where the music has reached (in memory; flushed on boundaries). */
  recordMusicPosition(position: MusicResumeState): void {
    this.musicStations.record(position);
  }

  /** Forget one station's position — ⏹ Stop, and a finished track. */
  clearMusicPosition(url: string | null): void {
    this.musicStations.clear(url);
  }

  /** Forget every station's position — used when resume is switched off. */
  clearAllMusicPositions(): void {
    this.musicStations.clearAll();
  }

  /** Persist a moved position. No-op when it hasn't changed since the last save. */
  flushMusicPosition(): void {
    this.musicStations.flush();
  }

  /**
   * The once-per-day "goal hit" notice's view of the plugin. Fed *logged*
   * seconds only — deliberately no live in-progress time: the notice lands at
   * the session boundary alongside the end bell instead of interrupting
   * mid-focus, and time that never reaches the log (Obsidian quit or plugin
   * disabled mid-session) can never consume the once-per-day flag. The status
   * bar and in-view meter still count live seconds — display is reversible,
   * the notice is not. Checked only from the totals tracker's landing: the
   * logged total is its sole input, and it only changes when a fetch lands.
   *
   * Before it fires, the flag is read again from data.json (C5): another
   * device may have fired it today, and this one's copy dates from its start.
   */
  private createGoalNoticeHost(): GoalNoticeHost {
    return {
      goalMinutes: () => this.settings.dailyFocusGoalMinutes,
      noticeEnabled: () => this.settings.goalNoticeEnabled,
      lastGoalHitDate: () => this.settings.lastGoalHitDate,
      storedGoalHitDate: () => this.settingsStore.storedValue("lastGoalHitDate"),
      today: () => this.logicalToday(),
      adopt: (date) => {
        this.settings.lastGoalHitDate = date;
      },
      fire: (date) => {
        const goalHm = formatHoursMinutes(this.settings.dailyFocusGoalMinutes * 60);
        new Notice(`[GentlePomo] Daily focus goal hit: ${goalHm}`);
        this.settings.lastGoalHitDate = date;
        void this.saveSettings();
      },
    };
  }

  /** Today as the log names it: English digits, and "Day starts at" applied —
   *  the same rule as the daily log's file name and the long-break counter. */
  private logicalToday(): string {
    return logicalDate(moment(), this.settings.dayStartHour);
  }

  /** A log line was just written; the next refresh must actually read the file. */
  invalidateFocusTotalCache(): void {
    this.focusTotals.invalidate();
  }

  /**
   * The tracker's view of the plugin. The two landing hooks are deliberately
   * separate: repainting a stale number for a moment is harmless and
   * self-correcting, while firing the once-per-day notice off one is not.
   */
  private createFocusTotalHost(): FocusTotalHost {
    return {
      now: () => Date.now(),
      today: () => this.logicalToday(),
      fetchLoggedSeconds: () => this.logManager.getTodayFocusSeconds(),
      checkGoalNotice: (loggedSeconds) => {
        void this.goalNotice.check(loggedSeconds);
      },
      setTimer: (callback, ms) => {
        const id = window.setTimeout(callback, ms);
        return () => window.clearTimeout(id);
      },
      onLanded: () => {
        const state = this.timer.getState();
        this.updateStatusBar(state, true);
        // The status-bar path mirrors into open views only while the bar
        // exists; push directly so the in-view meter corrects with the bar
        // hidden too.
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_GENTLE_POMO)) {
          if (leaf.view instanceof GentlePomoView) {
            this.refreshViewGoalProgress(leaf.view, state);
          }
        }
      },
    };
  }

  /** Read the logged total if the cache is due, then repaint and check the goal. */
  private maybeRefreshFocusTotal(): Promise<void> {
    return this.focusTotals.refresh();
  }
}
