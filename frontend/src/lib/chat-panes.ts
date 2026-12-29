export type Pane = { kind: "pane"; id: string; tabs: string[]; active: string };
type Split = { kind: "split"; id: string; row: boolean; ratio: number; first: Layout; second: Layout };
export type Layout = Pane | Split;
export type Box = { x: number; y: number; width: number; height: number };

export function panes(tree: Layout): Pane[] {
  return tree.kind === "pane" ? [tree] : [...panes(tree.first), ...panes(tree.second)];
}

// Keep content keyed by tab, independent of the split tree. Reparenting a
// terminal or native browser when a split collapses would restart its session.
export function positions(tree: Layout) {
  const groups = new Map<Pane, Box>();
  const dividers = new Map<Split, Box>();
  function visit(node: Layout, box: Box) {
    if (node.kind === "pane") {
      groups.set(node, box);
      return;
    }
    dividers.set(node, box);
    const size = node.row ? "width" : "height";
    const axis = node.row ? "x" : "y";
    const offset = box[size] * node.ratio;
    visit(node.first, { ...box, [size]: offset });
    visit(node.second, { ...box, [axis]: box[axis] + offset, [size]: box[size] - offset });
  }
  visit(tree, { x: 0, y: 0, width: 100, height: 100 });
  return { groups, dividers };
}

function edit(tree: Layout, id: string, update: (node: Layout) => Layout): Layout {
  if (tree.id === id) return update(tree);
  if (tree.kind === "pane") return tree;
  const first = edit(tree.first, id, update);
  const second = edit(tree.second, id, update);
  return first === tree.first && second === tree.second ? tree : { ...tree, first, second };
}

export function resize(tree: Layout, id: string, ratio: number) {
  return edit(tree, id, node => node.kind === "split"
    ? { ...node, ratio: Math.min(.85, Math.max(.15, ratio)) } : node);
}
