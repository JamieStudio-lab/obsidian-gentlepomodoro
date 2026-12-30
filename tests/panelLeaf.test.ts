import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { WorkspaceLeaf } from "obsidian";
import { showPanel, type PanelWorkspace } from "../panelLeaf";

const TYPE = "gentle-pomo-view";

/** A leaf as far as the panel's opening sees one. */
class FakeLeaf {
  constructor(public type: string) {}
  setViewState(state: { type: string }) {
    this.type = state.type;
    return Promise.resolve();
  }
}

/**
 * The workspace as Obsidian 1.16 behaves (read from its code, and traced in the
 * running app): registering a view type swaps every leaf of that type for an
 * empty one AT ONCE, and gives it the view back a few milliseconds later.
 */
class FakeWorkspace {
  leaves: FakeLeaf[] = [];
  revealed: FakeLeaf[] = [];

  registerView(type: string): Promise<void> {
    const rebuilt = this.leaves.filter((l) => l.type === type);
    for (const leaf of rebuilt) leaf.type = "empty";
    return new Promise((done) => {
      setTimeout(() => {
        for (const leaf of rebuilt) leaf.type = type;
        done();
      }, 5);
    });
  }
  getLeavesOfType(type: string) {
    return this.leaves.filter((l) => l.type === type);
  }
  getRightLeaf() {
    const leaf = new FakeLeaf("empty");
    this.leaves.push(leaf);
    return leaf;
  }
  iterateAllLeaves(callback: (leaf: FakeLeaf) => void) {
    this.leaves.forEach(callback);
  }
  revealLeaf(leaf: FakeLeaf) {
    this.revealed.push(leaf);
    return Promise.resolve();
  }
}

const show = (ws: FakeWorkspace, rebuilding: FakeLeaf | null = null) =>
  showPanel(ws as unknown as PanelWorkspace, TYPE, rebuilding as unknown as WorkspaceLeaf | null);

/** What main.ts does as the plugin loads with the layout already there. */
async function load(ws: FakeWorkspace) {
  const panel = ws.getLeavesOfType(TYPE)[0] ?? null;
  const rebuilt = ws.registerView(TYPE);
  await show(ws, panel);
  await rebuilt;
}

describe("showPanel", () => {
  it("opens one panel in the right sidebar when there is none", async () => {
    const ws = new FakeWorkspace();
    await load(ws);
    expect(ws.getLeavesOfType(TYPE)).toHaveLength(1);
    expect(ws.revealed).toEqual(ws.leaves);
  });

  it("shows the panel that is open", async () => {
    const ws = new FakeWorkspace();
    const other = new FakeLeaf("markdown");
    const panel = new FakeLeaf(TYPE);
    ws.leaves.push(other, panel);
    await show(ws);
    expect(ws.leaves).toEqual([other, panel]);
    expect(ws.revealed).toEqual([panel]);
  });

  it("keeps one panel however often the plugin is turned off and on", async () => {
    const ws = new FakeWorkspace();
    const panel = new FakeLeaf(TYPE);
    ws.leaves.push(panel);
    for (let i = 0; i < 3; i++) await load(ws);
    expect(ws.leaves).toEqual([panel]);
    expect(panel.type).toBe(TYPE);
    expect(ws.revealed).toEqual([panel, panel, panel]);
  });

  it("opens a new panel when the one it was given has been closed", async () => {
    const ws = new FakeWorkspace();
    const closed = new FakeLeaf("empty");
    await show(ws, closed);
    expect(ws.leaves).toHaveLength(1);
    expect(ws.leaves[0]).not.toBe(closed);
    expect(ws.revealed).toEqual(ws.leaves);
  });
});

// main.ts cannot be imported here (CLAUDE.md, Important Quirks), so its half is
// read as text.
describe("main.ts finds the panel before Obsidian takes it away", () => {
  const main = readFileSync(resolve(__dirname, "..", "main.ts"), "utf8").replace(/\s+/g, " ");

  it("looks for it before registerView, and hands it to the opening at load", () => {
    const look = main.indexOf(
      "const openPanel = this.app.workspace.getLeavesOfType(VIEW_TYPE_GENTLE_POMO)[0] ?? null;"
    );
    const register = main.indexOf("this.registerView(VIEW_TYPE_GENTLE_POMO,");
    const open = main.indexOf(
      "this.app.workspace.onLayoutReady(() => { this.maybeAutoOpenView(openPanel);"
    );
    expect(look).toBeGreaterThan(-1);
    expect(register).toBeGreaterThan(look);
    expect(open).toBeGreaterThan(register);
    expect(main).toContain(
      "if (!this.isSettingsModalOpen()) { void this.activateView(openPanel); return; }"
    );
    expect(main).toContain(
      "await showPanel(this.app.workspace, VIEW_TYPE_GENTLE_POMO, rebuilding);"
    );
  });
});
