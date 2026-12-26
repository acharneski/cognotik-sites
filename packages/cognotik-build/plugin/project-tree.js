/**
 * Pure collapsible project tree model & selection logic for the cbuild Run Launcher.
 *
 * Semantics:
 *  - Every discovered workspace module is a node in the hierarchy (parentModuleId -> childModuleIds).
 *  - All nodes default to checked (`true`).
 *  - Unchecking a parent disables all of its descendants (they cannot be toggled and are excluded
 *    from builds). Re-checking the parent re-enables its children while preserving their individual
 *    checked states.
 */

/**
 * Compute a concise display label for a node relative to its parent.
 */
function formatNodeLabel(mod, parentId) {
  if (mod.id === '.') {
    return mod.name && mod.name !== '.' ? `. (${mod.name})` : '. (root)';
  }
  if (parentId && parentId !== '.' && mod.id.startsWith(`${parentId}/`)) {
    return mod.id.slice(parentId.length + 1);
  }
  return mod.id;
}

/**
 * Build a hierarchical project tree from `cbuild graph --json` output.
 * @param {{ modules?: Array<object>, repos?: Array<object> }} workspaceData
 */
export function buildProjectTree(workspaceData) {
  const modules = workspaceData?.modules || [];
  const repoById = new Map((workspaceData?.repos || []).map((r) => [r.id, r]));
  const byId = new Map();

  for (const mod of modules) {
    const repo = repoById.get(mod.id);
    byId.set(mod.id, {
      id: mod.id,
      name: mod.name || mod.id,
      label: mod.id,
      parentId: mod.parentModuleId ?? null,
      children: [],
      ecosystems: mod.ecosystems || [],
      repoId: mod.repoId || mod.id,
      dirty: Boolean(repo?.git?.dirty),
      depth: 0,
    });
  }

  const roots = [];
  for (const node of byId.values()) {
    if (node.parentId && byId.has(node.parentId) && node.parentId !== node.id) {
      node.label = formatNodeLabel(node, node.parentId);
      byId.get(node.parentId).children.push(node);
    } else {
      node.parentId = null;
      node.label = formatNodeLabel(node, null);
      roots.push(node);
    }
  }

  const sortNodes = (list, depth) => {
    list.sort((a, b) => a.id.localeCompare(b.id));
    for (const n of list) {
      n.depth = depth;
      if (n.children.length > 0) {
        sortNodes(n.children, depth + 1);
      }
    }
  };
  sortNodes(roots, 0);

  const allIds = [];
  const collectIds = (list) => {
    for (const n of list) {
      allIds.push(n.id);
      if (n.children.length > 0) collectIds(n.children);
    }
  };
  collectIds(roots);

  return { roots, byId, allIds };
}

/**
 * Create a selection & expansion state for a project tree.
 * Defaults to all nodes checked and depth-0 root nodes expanded.
 * Optionally preserves previous checked/expanded state across workspace refreshes.
 */
export function createProjectSelection(tree, previous = null) {
  const checked = new Map();
  const expanded = new Set();

  for (const id of tree.allIds) {
    if (previous?.checked?.has(id)) {
      checked.set(id, previous.checked.get(id));
    } else {
      checked.set(id, true);
    }
  }

  if (previous?.expanded) {
    for (const id of previous.expanded) {
      if (tree.byId.has(id)) expanded.add(id);
    }
  } else {
    for (const root of tree.roots) {
      if (root.children.length > 0) expanded.add(root.id);
    }
  }

  return { checked, expanded };
}

/**
 * Returns true if any ancestor of `id` is unchecked (which disables `id`).
 */
export function isNodeDisabled(tree, selection, id) {
  let cur = tree.byId.get(id);
  while (cur && cur.parentId) {
    if (selection.checked.get(cur.parentId) === false) {
      return true;
    }
    cur = tree.byId.get(cur.parentId);
  }
  return false;
}

/**
 * Returns true if `id` is checked AND none of its ancestors are unchecked.
 */
export function isNodeEffectivelySelected(tree, selection, id) {
  if (selection.checked.get(id) === false) return false;
  return !isNodeDisabled(tree, selection, id);
}

/**
 * Toggle a node's own checked state.
 * Ignored if the node is currently disabled by an unchecked ancestor.
 */
export function setNodeChecked(tree, selection, id, isChecked) {
  if (!tree.byId.has(id)) return false;
  if (isNodeDisabled(tree, selection, id)) return false;
  selection.checked.set(id, Boolean(isChecked));
  return true;
}

/**
 * Check all nodes in the tree.
 */
export function selectAllNodes(tree, selection) {
  for (const id of tree.allIds) {
    selection.checked.set(id, true);
  }
}

/**
 * Uncheck all nodes in the tree.
 */
export function deselectAllNodes(tree, selection) {
  for (const id of tree.allIds) {
    selection.checked.set(id, false);
  }
}

/**
 * Select only a target node (its ancestors so it stays enabled, itself, and its descendants),
 * unchecking all other siblings along the ancestor chain.
 */
export function selectOnlySubtree(tree, selection, targetId) {
  const target = tree.byId.get(targetId);
  if (!target) return false;

  // Build ancestor path from root down to target
  const pathIds = new Set();
  let cur = target;
  while (cur) {
    pathIds.add(cur.id);
    cur = cur.parentId ? tree.byId.get(cur.parentId) : null;
  }

  // First uncheck everything, then enable the ancestor chain + target + target's descendants
  for (const id of tree.allIds) {
    selection.checked.set(id, false);
  }
  for (const id of pathIds) {
    selection.checked.set(id, true);
    const n = tree.byId.get(id);
    if (n && n.children.length > 0 && id !== targetId) {
      selection.expanded.add(id);
    }
  }
  const checkSubtree = (node) => {
    selection.checked.set(node.id, true);
    for (const child of node.children) checkSubtree(child);
  };
  checkSubtree(target);
  return true;
}

/**
 * Expand all parent nodes in the tree.
 */
export function expandAllNodes(tree, selection) {
  for (const node of tree.byId.values()) {
    if (node.children.length > 0) selection.expanded.add(node.id);
  }
}

/**
 * Collapse all parent nodes in the tree (keeping root expanded if keepRootExpanded is true).
 */
export function collapseAllNodes(tree, selection, { keepRootExpanded = false } = {}) {
  selection.expanded.clear();
  if (keepRootExpanded) {
    for (const root of tree.roots) {
      if (root.children.length > 0) selection.expanded.add(root.id);
    }
  }
}

/**
 * Count selected vs total nodes in the tree.
 */
export function getSelectionSummary(tree, selection) {
  const total = tree.allIds.length;
  let selected = 0;
  for (const id of tree.allIds) {
    if (isNodeEffectivelySelected(tree, selection, id)) selected++;
  }
  return {
    total,
    selected,
    excluded: total - selected,
    allSelected: total > 0 && selected === total,
    noneSelected: total > 0 && selected === 0,
  };
}

/**
 * Count selected vs total descendants for a parent node (excluding the node itself).
 */
export function getSubtreeCounts(tree, selection, nodeId) {
  const node = tree.byId.get(nodeId);
  if (!node || node.children.length === 0) return { total: 0, selected: 0 };
  let total = 0;
  let selected = 0;
  const walk = (n) => {
    for (const child of n.children) {
      total++;
      if (isNodeEffectivelySelected(tree, selection, child.id)) selected++;
      if (child.children.length > 0) walk(child);
    }
  };
  walk(node);
  return { total, selected };
}

/**
 * Compute minimal exact `--skip` filter tokens representing unchecked nodes & their disabled subtrees.
 * Returns:
 *  - `{ noneSelected: true, skipFilters: [] }` when 0 projects are selected
 *  - `{ noneSelected: false, skipFilters: [] }` when all projects are selected
 *  - `{ noneSelected: false, skipFilters: string[] }` otherwise
 */
export function computeTreeSkipFilters(tree, selection) {
  const summary = getSelectionSummary(tree, selection);
  if (summary.total === 0) {
    return { noneSelected: false, skipFilters: [] };
  }
  if (summary.noneSelected) {
    return { noneSelected: true, skipFilters: [] };
  }
  if (summary.allSelected) {
    return { noneSelected: false, skipFilters: [] };
  }

  const skipFilters = [];
  const walk = (node) => {
    if (selection.checked.get(node.id) === false) {
      skipFilters.push(`=${node.id}`);
      if (node.children.length > 0 && node.id !== '.') {
        skipFilters.push(`${node.id}/*`);
      }
      return;
    }
    for (const child of node.children) {
      walk(child);
    }
  };

  for (const root of tree.roots) {
    walk(root);
  }
  return { noneSelected: false, skipFilters };
}

/**
 * Compute the set of node IDs that should be visible for a search query
 * (matches node id/name/ecosystems, plus ancestors of matching nodes).
 * Returns `null` when query is empty (meaning show all nodes).
 */
export function computeVisibleIdsForQuery(tree, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return null;

  const visible = new Set();
  const markAncestors = (node) => {
    let cur = node;
    while (cur) {
      visible.add(cur.id);
      cur = cur.parentId ? tree.byId.get(cur.parentId) : null;
    }
  };

  for (const node of tree.byId.values()) {
    const hay = `${node.id} ${node.name} ${node.ecosystems.join(' ')}`.toLowerCase();
    if (hay.includes(q)) {
      markAncestors(node);
    }
  }
  return visible;
}
