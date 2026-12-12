import { Component, Modal, Platform, Scope, setIcon } from "obsidian";
import type { App } from "obsidian";
import { confirmAction } from "./confirmModal";
import {
  FACE_LABELS,
  FOCUS_NOTE_CLOSE_LABEL,
  FOCUS_NOTE_HINT,
  NOTE_DRAFT_MAX,
  noteFromInput,
  type FocusNoteStore,
} from "./focusNote";
import { NOTE_FACES, type NoteFace } from "./logLine";
import { SlotPart, type SlotGroup } from "./slotMotion";
import type { MomentFactory } from "./momentTypes";

declare const moment: MomentFactory;

/** The card's own words; what changes with the note comes from cardView. */
export const FOCUS_NOTE_TITLE = "Focus note";
export const FOCUS_NOTE_FACES_LABEL = "How did it go?";
export const FOCUS_NOTE_TEXT_LABEL = "A few words about this session";
export const CLEAR_NOTE_TITLE = "Clear this focus note?";
export const CLEAR_NOTE_BODY =
  "The face and the words are taken off the session's line in the log.";

/**
 * Mod+Enter saves from the box: Cmd on macOS, Ctrl elsewhere — Obsidian's own
 * "Mod" (Platform.isMacOS is the flag its keymap reads). Exactly that chord:
 * with Shift or Alt it is another key (Obsidian binds Mod+Alt+Enter to "Open
 * link in new split"), and Ctrl on a Mac is not Mod.
 */
export function isSaveShortcut(
  evt: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">
): boolean {
  if (evt.key !== "Enter" || evt.shiftKey || evt.altKey) return false;
  return Platform.isMacOS ? evt.metaKey && !evt.ctrlKey : evt.ctrlKey && !evt.metaKey;
}

/**
 * An input method is composing: the Enter commits a candidate, it is not the
 * user's shortcut. WebKit (the iPad) sends that Enter with isComposing false
 * and keyCode 229, hence both. keyCode is read through a structural type: it
 * is deprecated in the DOM typings, and 229 is the only way to see that case.
 */
export function isComposing(evt: Pick<KeyboardEvent, "isComposing">): boolean {
  return evt.isComposing || (evt as { keyCode?: number }).keyCode === 229;
}

/** The shortcut as the Save button's tooltip names it, and as ARIA names it. */
export function saveShortcutText(): { label: string; aria: string } {
  return Platform.isMacOS
    ? { label: "⌘ Enter", aria: "Meta+Enter" }
    : { label: "Ctrl+Enter", aria: "Control+Enter" };
}

/**
 * A module counter for the title's id: two cards (two panels, or a panel and
 * the dialog) are in the document at once, and `aria-labelledby` must name
 * the card's own title, never the other one's.
 */
let titleIds = 0;

export interface FocusNoteCardOptions {
  /** The timer panel shows the card only while it is open and the setting is
   *  on; the dialog always shows it (the form, or the hint with no folder). */
  surface: "panel" | "modal";
  app: App;
  moment: MomentFactory;
  /** The setting, read now. */
  enabled: () => boolean;
  /**
   * The panel's note slot (slotMotion.ts): the card folds away and unfolds
   * there, taking turns with the "Last time" line. None in the dialog, and
   * without it the card shows and hides at once.
   */
  slot?: SlotGroup;
  /**
   * The panel's ✕ was pressed (0.7.3), just before the store closes the card:
   * the panel moves the keyboard focus to its note row's pencil once that row
   * shows. Called first, as the row may show within closeCard itself (reduced
   * motion, or a panel not yet armed).
   */
  onClose?: () => void;
  /**
   * The dialog: the store has no subject any more (a first-ever focus that
   * wrote no line), so the card hides and the dialog would stand empty — it
   * closes instead (review round 1). Called once the current call stack is
   * done and only if the subject is still gone (review round 2: a Reset
   * closes one focus and starts the next in one call). Never for the panel.
   */
  onEmpty?: () => void;
}

/**
 * The focus note's card (0.7.1, §9 of the spec): a face, a few words, Save
 * and Clear, under the task button in the timer panel and in the dialog the
 * command opens. Every card reads and writes the plugin's one FocusNoteStore,
 * so two panels and the dialog show the same note. Since 0.7.5 it edits the
 * store's subject: during a focus, that focus's box (Save keeps the words for
 * the end, Clear empties it without asking), else the last session's note.
 *
 * Built once, in the constructor, where the caller puts it; nothing is
 * rebuilt afterwards. Its listeners are the component's own (registerDomEvent,
 * and the store's listener taken off by a register() callback), so they go
 * when the panel or the dialog unloads it — Component.registerDomEvent
 * releases on unload, never on removal.
 *
 * Two rules that read like tidy-up targets and are not (DESIGN.md entry 15):
 *  - A button that cannot act is `aria-disabled="true"`, never `disabled`. A
 *    disabled button that has focus drops it to the document in Chromium, and
 *    Save goes inactive the moment it is pressed — focus must stay on it.
 *  - Save's accent is `can-save` on the section, set from `saveActive`, not
 *    from `dirty`: a note being saved, and a saved note emptied, are dirty
 *    and inactive at once.
 */
export class FocusNoteCard extends Component {
  readonly sectionEl: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly statusIconEl: HTMLElement;
  private readonly statusTextEl: HTMLElement;
  private readonly sessionEl: HTMLElement;
  private readonly formEl: HTMLElement;
  private readonly emptyEl: HTMLElement;
  private readonly faceButtons = new Map<NoteFace, HTMLButtonElement>();
  private readonly textarea: HTMLTextAreaElement;
  private readonly clearBtn: HTMLButtonElement;
  private readonly saveBtn: HTMLButtonElement;
  /** The panel's ✕ (0.7.3); none in the dialog, which has its own close. */
  private readonly closeBtn: HTMLButtonElement | null = null;
  /** What sync() last painted from: the DOM is touched only when it moves. */
  private lastKey: string | null = null;
  /** The card's turn in the panel's note slot; null in the dialog. */
  private readonly slotPart: SlotPart | null = null;
  /** The panel's Mod+Enter scope (shieldSaveShortcut); null in the dialog. */
  private shield: Scope | null = null;
  /** Loaded and not yet unloaded: a deferred onEmpty checks it (review round 2). */
  private live = false;
  private readonly listener = (change: { reseed: boolean }) => {
    this.seed(change.reseed);
    this.sync();
  };

  constructor(
    parent: HTMLElement,
    private readonly store: FocusNoteStore,
    private readonly options: FocusNoteCardOptions
  ) {
    super();
    const titleId = `gp-note-title-${++titleIds}`;
    const cls = options.surface === "modal" ? "gp-note gp-note-in-modal" : "gp-note gp-hidden";
    this.sectionEl = parent.createEl("section", { cls, attr: { "aria-labelledby": titleId } });
    if (options.slot) this.slotPart = new SlotPart(this.sectionEl, options.slot);

    const header = this.sectionEl.createDiv("gp-note-header");
    const titleRow = header.createDiv("gp-note-title-row");
    titleRow.createSpan({ cls: "gp-note-title", text: FOCUS_NOTE_TITLE, attr: { id: titleId } });
    const status = (this.statusEl = titleRow.createSpan({
      cls: "gp-note-status",
      attr: { role: "status" },
    }));
    // Its own span, so setting the text never takes the icon with it.
    this.statusIconEl = status.createSpan({ cls: "gp-note-status-icon gp-hidden" });
    setIcon(this.statusIconEl, "check");
    this.statusTextEl = status.createSpan({ cls: "gp-note-status-text" });
    // The panel's ✕ (0.7.3), at the row's right end: the card goes, its words
    // stay, and the note row's pencil brings it back. Icon-only, so its name
    // is the aria-label. The dialog has its own close and no ✕ here.
    if (options.surface === "panel") {
      this.closeBtn = titleRow.createEl("button", {
        cls: "gp-note-close",
        attr: { type: "button", "aria-label": FOCUS_NOTE_CLOSE_LABEL },
      });
      setIcon(this.closeBtn, "x");
    }
    // The full line in `title` too: a native tooltip for a task name the
    // ellipsis cuts (an aria-label would replace what a screen reader reads).
    this.sessionEl = header.createDiv("gp-note-session");

    this.formEl = this.sectionEl.createDiv("gp-note-form");
    const faces = this.formEl.createDiv({
      cls: "gp-note-faces",
      attr: { role: "group", "aria-label": FOCUS_NOTE_FACES_LABEL },
    });
    for (const face of NOTE_FACES) {
      const btn = faces.createEl("button", {
        cls: "gp-note-face",
        attr: {
          type: "button",
          "data-face": face,
          "aria-label": FACE_LABELS[face],
          "aria-pressed": "false",
        },
      });
      setIcon(btn, face);
      this.faceButtons.set(face, btn);
    }
    this.textarea = this.formEl.createEl("textarea", {
      cls: "gp-note-text",
      attr: {
        rows: "2",
        maxlength: String(NOTE_DRAFT_MAX),
        "aria-label": FOCUS_NOTE_TEXT_LABEL,
        "aria-keyshortcuts": saveShortcutText().aria,
      },
    });
    const actions = this.formEl.createDiv("gp-note-actions");
    this.clearBtn = actions.createEl("button", {
      cls: "gp-note-btn gp-note-clear",
      text: "Clear",
      attr: { type: "button" },
    });
    this.saveBtn = actions.createEl("button", {
      cls: "gp-note-btn gp-note-save",
      text: "Save",
      attr: { type: "button" },
    });

    // No log folder: nothing to keep the note in. No settings button — the
    // typings give no public way to open a plugin's settings page.
    this.emptyEl = this.sectionEl.createDiv("gp-note-empty gp-hidden");
    this.emptyEl.createEl("p", { cls: "gp-note-hint", text: FOCUS_NOTE_HINT });
  }

  override onload(): void {
    // One delegated listener for the five buttons. `contains` rather than
    // closest(): a click on a face lands on its svg, and contains works on
    // any node, in a pop-out window's realm too.
    this.registerDomEvent(this.sectionEl, "click", (evt: MouseEvent) => {
      const target = evt.target as Node | null;
      for (const [face, btn] of this.faceButtons) {
        if (btn.contains(target)) {
          this.pressFace(face);
          return;
        }
      }
      if (this.saveBtn.contains(target)) void this.save();
      else if (this.clearBtn.contains(target)) void this.clear();
      else if (this.closeBtn?.contains(target)) this.close();
    });
    // The card's own DOM, never through the timer's tick.
    this.registerDomEvent(this.textarea, "input", () => {
      this.store.setDraft(this.store.draft.face, this.textarea.value);
    });
    // Enter (and Shift+Enter) is a new line; Mod+Enter saves, through the
    // click's own save(), so it does nothing a click on an inactive Save could
    // not. The chord never types a newline, a held one included (Chromium
    // reads Ctrl+Enter in a textarea as a new line), but a repeat saves
    // nothing, and a composing input method keeps its Enter.
    this.registerDomEvent(this.textarea, "keydown", (evt: KeyboardEvent) => {
      if (!isSaveShortcut(evt) || isComposing(evt)) return;
      evt.preventDefault();
      if (!evt.repeat) void this.save();
    });
    if (this.options.surface === "panel") this.shieldSaveShortcut();
    this.store.onChange(this.listener);
    this.register(() => this.store.offChange(this.listener));
    this.live = true;
    this.register(() => {
      this.live = false;
    });
    this.seed(true);
    this.sync();
  }

  /**
   * In the timer panel Mod+Enter never reaches the box on its own. Obsidian's
   * keymap listens on the window in the capture phase and runs hotkeys before
   * any element sees the key, and Mod+Enter is a default hotkey, "Open link
   * under cursor in new tab" (editor:open-link-in-new-leaf). Its command runs
   * even with no editor, executeCommand reports it ran, and the keymap then
   * calls preventDefault and stopPropagation: the box's keydown never fires.
   * (app.js 1.14.5 and 1.15.0, HotkeyManager.onTrigger on app.scope and
   * Keymap.onKeyEvent; 1.7.7 the same.)
   *
   * So while the box has the caret, a scope sits on top of the keymap's stack
   * that matches Mod+Enter and answers anything but false. A matched key ends
   * the scope walk without asking the parent (Scope.handleKey), so no hotkey
   * runs, and with no false nothing is prevented: the key goes on to the box.
   * Every other key falls through to app.scope, the parent Obsidian documents
   * for a view's own scope. Taken off on blur and at unload.
   *
   * The dialog needs none of this: a Modal pushes a scope with no parent and
   * only Escape in it, so no hotkey runs while it is open — and pushing this
   * one over it would hand Escape to the hotkeys instead of the dialog.
   */
  private shieldSaveShortcut(): void {
    const { app } = this.options;
    const shield = (this.shield = new Scope(app.scope));
    shield.register(["Mod"], "Enter", () => true);
    this.registerDomEvent(this.textarea, "focus", () => app.keymap.pushScope(shield));
    this.registerDomEvent(this.textarea, "blur", () => app.keymap.popScope(shield));
    // popScope does nothing for a scope that is not on a stack.
    this.register(() => app.keymap.popScope(shield));
  }

  /**
   * The card hid with the caret still in the box (a focus that starts on its
   * own while the user types, or the setting turned off): take the scope off
   * here too, not only on blur. A browser that blurs a hidden element without
   * a blur event would otherwise leave it on the stack, swallowing Mod+Enter
   * everywhere and keeping the active view's own keys from it.
   */
  private dropShield(): void {
    if (this.shield !== null) this.options.app.keymap.popScope(this.shield);
  }

  /**
   * Whether this card shows now. The dialog shows the store's subject — the
   * running focus's box, else the last session's card — whenever there is
   * one; the panel only while the store says the card is shown (the pencil
   * opened the box during a focus, or a counted end opened the session's
   * card) and the setting is on (0.7.5).
   */
  private wanted(): boolean {
    const s = this.store;
    return this.options.surface === "modal"
      ? s.subject !== null
      : s.cardShown && this.options.enabled();
  }

  /**
   * Paint the card from the store, when something it shows has moved. Run by
   * every store change and, on the panel, from the view's applySettings() for
   * the setting — which runs on the 50ms tick, so the key below is what keeps
   * this from touching the DOM there. Nothing in the key moves with the clock
   * (0.7.5): a running focus is keyed by its Session ID, start and folder,
   * never by its remaining time.
   */
  sync(): void {
    const s = this.store;
    const target = s.target;
    const running = s.running;
    const owed = s.targetOwed;
    const shown = this.wanted();
    const key = JSON.stringify([
      shown,
      s.subject,
      running?.sessionId,
      running?.startMs,
      running?.logs,
      target?.sessionId,
      target?.logged,
      target?.startMs,
      target?.endMs,
      target?.taskName,
      s.saved,
      s.busy,
      s.draft,
      owed?.waiting,
      owed?.note,
    ]);
    if (key === this.lastKey) return;
    this.lastKey = key;
    if (this.slotPart === null) this.sectionEl.toggleClass("gp-hidden", !shown);
    else if (shown) this.slotPart.show();
    else this.slotPart.hide();
    if (!shown) this.dropShield();
    if (!shown && this.options.surface === "modal") {
      // Once the current call stack is done, and only if the subject is still
      // gone (review round 2): a Reset closes its focus and starts the next in
      // one call, and with no earlier session the subject is null in between.
      // A microtask, never a timer: it runs before anything else can, and
      // does nothing once the card is unloaded.
      const onEmpty = this.options.onEmpty;
      if (onEmpty) {
        void Promise.resolve().then(() => {
          if (this.live && !this.wanted()) onEmpty();
        });
      }
      return;
    }
    const view = shown ? s.view(this.options.moment) : null;
    if (view === null) return;

    this.sessionEl.setText(view.sessionLine);
    this.sessionEl.setAttr("title", view.sessionLine);
    // The ✓ marks a note in the log, and only that (`written`): "Kept for the
    // end" and "Waiting for its line" (0.7.5) are not in it yet.
    this.statusIconEl.toggleClass("gp-hidden", !view.written);
    this.statusTextEl.setText(view.status);
    // The whole status for a pointer: the words may be cut by the ellipsis.
    if (view.statusTitle === "") this.statusEl.removeAttribute("title");
    else this.statusEl.setAttr("title", view.statusTitle);

    const hint = view.mode === "hint";
    this.formEl.toggleClass("gp-hidden", hint);
    this.emptyEl.toggleClass("gp-hidden", !hint);
    if (hint) return;

    this.sectionEl.toggleClass("can-save", view.saveActive);
    this.saveBtn.setText(view.saveLabel);
    // `title`, never aria-label or setTooltip: those replace the button's
    // name, "Save" / "Update" (DESIGN.md register entry 9).
    this.saveBtn.setAttr("title", `${view.saveLabel} (${saveShortcutText().label})`);
    this.saveBtn.setAttr("aria-disabled", view.saveActive ? "false" : "true");
    this.clearBtn.setAttr("aria-disabled", view.clearActive ? "false" : "true");
    this.textarea.setAttr("placeholder", view.placeholder);
  }

  /**
   * The faces and the box from the store's draft. The faces always; the box
   * only when forced (a save, a clear, a new session — every card, the one
   * typed in too) or when it has no caret in it, the rule the panel's number
   * inputs use. A box typed into during a save already holds the store's
   * draft (the store keeps it), so forcing never takes a keystroke away.
   */
  private seed(force: boolean): void {
    const draft = this.store.draft;
    for (const [face, btn] of this.faceButtons) {
      btn.setAttr("aria-pressed", draft.face === face ? "true" : "false");
    }
    if (!force && activeDocument.activeElement === this.textarea) return;
    if (this.textarea.value !== draft.text) this.textarea.value = draft.text;
  }

  /**
   * The ✕: tell the panel first (it moves the focus to its pencil once the
   * row shows), then close. The store keeps the draft and says nothing.
   */
  private close(): void {
    this.options.onClose?.();
    this.store.closeCard();
  }

  /**
   * Put the caret in the box once the card shows (0.7.3: the panel's pencil
   * reopened it). In the panel the card unfolds only after the note row has
   * folded away, so the focus waits for its turn in the slot; a card that is
   * hidden again first takes none. Never called on its own: the card takes
   * focus only when the user asked for it.
   */
  focusText(): void {
    if (!this.wanted()) return;
    const part = this.slotPart;
    const out = () => part !== null && (part.current === "hidden" || part.current === "hiding");
    if (!out()) {
      this.textarea.focus();
      return;
    }
    // Run as the card starts to show, once it is no longer hidden: a
    // microtask, as the slot writes before it takes the hidden class off. A
    // card hidden again first drops the write, and the focus with it.
    part?.show(() =>
      queueMicrotask(() => {
        if (!out()) this.textarea.focus();
      })
    );
  }

  /** Pressing the pressed face takes it off; at most one is pressed. */
  private pressFace(face: NoteFace): void {
    const next = this.store.draft.face === face ? null : face;
    this.store.setDraft(next, this.textarea.value);
  }

  /**
   * Save what the card shows, as the line will store it. The target and the
   * note are captured here, at the click: the store applies the result only
   * to that session, and re-seeds every card from that note, so a face taken
   * out of the words shows pressed and the box shows the cleaned words.
   * During a focus (0.7.5) nothing is written: Save marks the words kept for
   * the end (saveKept), and the end writes the box as it is then.
   */
  private async save(): Promise<void> {
    if (!this.store.view(this.options.moment)?.saveActive) return;
    const { face, text } = noteFromInput(this.store.draft.face, this.textarea.value);
    if (this.store.running !== null) {
      this.store.saveKept({ face, text });
      return;
    }
    const target = this.store.target;
    if (target === null) return;
    await this.store.save(target, { face, text });
  }

  /**
   * Take the note off. With a note in the log it asks first and writes; with
   * only words typed, nothing in the log changes, so they just go.
   */
  private async clear(): Promise<void> {
    if (!this.store.view(this.options.moment)?.clearActive) return;
    // During a focus (0.7.5) nothing is in the log yet: the box just empties.
    if (this.store.running !== null) {
      this.store.clearKept();
      return;
    }
    const target = this.store.target;
    if (target === null) return;
    if (this.store.saved === null) {
      this.store.clearDraft();
      return;
    }
    const confirmed = await confirmAction(this.options.app, {
      title: CLEAR_NOTE_TITLE,
      body: CLEAR_NOTE_BODY,
      ctaText: "Clear",
      destructive: true,
    });
    // The next session may have ended while the question was open, or a focus
    // started (0.7.5): that start may have written the box's words, and the
    // Clear the user was asked about is not carried out over them.
    if (!confirmed || this.store.running !== null) return;
    if (this.store.target?.sessionId !== target.sessionId) return;
    await this.store.clear(target);
  }
}

/**
 * The focus note for the last session, in a dialog — the command "Add a note
 * to the last session" and the status bar menu (0.7.1), so a note can be kept
 * with the timer panel closed and on a phone. main.ts opens one at a time and
 * chooses the session first (chooseLastSession), so this only shows the
 * store's subject: during a focus (0.7.5) the running focus's box, chosen by
 * nothing, else the target. It follows the subject while open: a focus that
 * ends turns it into that session's card, and one that starts into the new
 * focus's box.
 *
 * Escape or a click outside closes it; the draft stays in the store. Closed
 * at unload with the other session dialogs (main.ts's sessionDialogs).
 */
export class FocusNoteModal extends Modal {
  private card: FocusNoteCard | null = null;

  constructor(
    app: App,
    readonly store: FocusNoteStore,
    private readonly openDialogs?: Set<{ close(): void }>,
    private readonly onClosed?: () => void
  ) {
    super(app);
  }

  override onOpen(): void {
    this.openDialogs?.add(this);
    // A desktop width cap like the confirmation dialog's; a phone keeps its
    // bottom sheet.
    this.modalEl.addClass("gp-note-modal");
    this.card = new FocusNoteCard(this.contentEl, this.store, {
      surface: "modal",
      app: this.app,
      // Read when a time is shown, not when the dialog is built.
      moment: (input) => moment(input),
      enabled: () => true,
      // With no subject left the dialog would be empty: it closes.
      onEmpty: () => this.close(),
    });
    this.card.load();
  }

  override onClose(): void {
    // Takes the card's store listener and its DOM events with it.
    this.card?.unload();
    this.card = null;
    this.openDialogs?.delete(this);
    this.contentEl.empty();
    this.onClosed?.();
  }
}
