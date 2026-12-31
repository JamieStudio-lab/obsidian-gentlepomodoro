import type { Workspace, WorkspaceLeaf } from "obsidian";

/** The calls on the workspace that opening the panel needs. */
export type PanelWorkspace = Pick<
  Workspace,
  "getLeavesOfType" | "getRightLeaf" | "iterateAllLeaves" | "revealLeaf"
>;

/**
 * Shows the timer panel: the one that is open, else a new one in the right
 * sidebar.
 *
 * `rebuilding` is the panel found just before `registerView` (0.7.7). When a
 * plugin is turned back on, or reloaded, while Obsidian runs, registering its
 * view makes Obsidian swap the panel for an empty tab and give it the view back
 * a few milliseconds later. "Open on startup" runs inside that gap, where
 * `getLeavesOfType` finds nothing, and it used to open one more panel each
 * time. That tab is ours, so it is shown and left alone: Obsidian is still
 * filling it, and ignores a `setViewState` meanwhile.
 */
export async function showPanel(
  workspace: PanelWorkspace,
  viewType: string,
  rebuilding: WorkspaceLeaf | null = null
): Promise<void> {
  let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(viewType)[0] ?? null;
  if (!leaf && rebuilding && isOpen(workspace, rebuilding)) leaf = rebuilding;
  if (!leaf) {
    leaf = workspace.getRightLeaf(false);
    await leaf?.setViewState({ type: viewType, active: true });
  }
  if (leaf) await workspace.revealLeaf(leaf);
}

function isOpen(workspace: PanelWorkspace, wanted: WorkspaceLeaf): boolean {
  let open = false;
  workspace.iterateAllLeaves((leaf) => {
    if (leaf === wanted) open = true;
  });
  return open;
}
