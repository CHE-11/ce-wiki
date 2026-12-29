import assert from "node:assert/strict";
import test from "node:test";
import * as graph from "./wiki-graph-layout.ts";

test("the note info handle snaps to six regions relative to the graph pane", () => {
  const pane = { left: 160, top: 80, width: 900, height: 440 };
  const position = (x, y) => graph.snapGraphInfo(x, y, pane);
  assert.deepEqual([160, 610, 1060].map(x => position(x, 100)), ["Top left", "Top center", "Top right"]);
  assert.deepEqual([160, 610, 1060].map(x => position(x, 510)), ["Bottom left", "Bottom center", "Bottom right"]);
  assert.equal(position(459, 299), "Top left");
  assert.equal(position(460, 300), "Bottom center");
  assert.equal(position(760, 300), "Bottom right");
  assert.equal(position(-20, 700), "Bottom left");
});

test("focus counts distinct notes by shortest distance in either link direction", () => {
  const links = [
    { from: "A", to: "A" },
    { from: "A", to: "B" }, { from: "B", to: "A" },
    { from: "C", to: "A" }, { from: "B", to: "C" },
    { from: "B", to: "D" }, { from: "D", to: "C" },
    { from: "E", to: "B" }, { from: "F", to: "E" },
  ];
  const { first, second } = graph.graphNeighborhood("A", links);
  assert.deepEqual(first, new Set(["B", "C"]));
  assert.deepEqual(second, new Set(["D", "E"]));
  assert.deepEqual(graph.localGraphIds("A", links, 2), new Set(["A", "B", "C", "D", "E"]));
  assert.deepEqual(graph.graphNeighborhood("orphan", links), { first: new Set(), second: new Set() });
});

test("focus fits the selected note at the center and keeps second-degree notes outside the first layer", () => {
  const first = new Set(Array.from({ length: 60 }, (_, i) => String(i)));
  const second = new Set(["X", "Y"]);
  for (const size of [{ width: 265, height: 410 }, { width: 840, height: 260 }]) {
    const direct = graph.focusLayout("root", size, first);
    assert.equal(direct.size, first.size + 1);
    assert.deepEqual(direct.get("root"), { x: 0, y: 0 });
    const all = graph.focusLayout("root", size, first, second);
    const radius = id => Math.hypot(all.get(id).x, all.get(id).y);
    assert.ok(Math.max(...Array.from(first, radius)) < Math.min(...Array.from(second, radius)));
    for (const { x, y } of all.values()) {
      assert.ok(Math.abs(x) < size.width / 2 && Math.abs(y) < size.height / 2);
    }
  }
});

test("a dense vault with hubs and orphans has no stacked notes or rows pinned to the border", () => {
  const ids = Array.from({ length: 220 }, (_, i) => String(i));
  const links = ids.slice(5, 160).map((to, i) => ({ from: ids[i % 5], to }));
  const points = graph.forceLayout(ids, links, 320, 280);
  assert.deepEqual(points.map(p => p.id), ids);
  const distances = points.flatMap((p, i) => points.slice(i + 1).map(q => Math.hypot(p.x - q.x, p.y - q.y)));
  assert.ok(Math.min(...distances) >= 30, "each note needs its own space before fitting the view");
  for (const axis of ["x", "y"]) {
    assert.ok(new Set(points.map(p => p[axis])).size > ids.length * 0.95);
  }
});

test("fit centers a lone note and keeps the whole graph inside resized panes", () => {
  for (const size of [{ width: 280, height: 600 }, { width: 1100, height: 420 }]) {
    assert.deepEqual(graph.fitGraph([], size), []);
    assert.deepEqual(graph.fitGraph([{ x: -120, y: 32 }], size), [{ x: 0, y: 0 }]);
    const points = graph.forceLayout(["a", "b", "c"], [{ from: "b", to: "hidden" }]);
    for (const p of graph.fitGraph(points, size)) {
      assert.ok(Math.abs(p.x) <= size.width / 2 - 30);
      assert.ok(Math.abs(p.y) <= size.height / 2 - 30);
    }
  }
});

test("zoom preserves the pointer location after panning, including at the limits", () => {
  const view = { zoom: 2, x: -80, y: 36 };
  const pointer = { x: 70, y: -4 };
  for (const factor of [0.01, 0.8, 1.25, 100]) {
    const next = graph.zoomAt(view, factor, pointer);
    assert.ok(next.zoom >= 0.25 && next.zoom <= 32);
    for (const axis of ["x", "y"]) {
      assert.equal((pointer[axis] - next[axis]) / next.zoom, (pointer[axis] - view[axis]) / view.zoom);
    }
  }
});

test("titles stay inside the pane, clear dots and each other, and yield to the active note", () => {
  const size = { width: 520, height: 360 };
  const points = Array.from({ length: 40 }, (_, i) => ({
    id: String(i), x: 16 + i % 8 * 68, y: 12 + Math.floor(i / 8) * 82,
    priority: i === 17 ? Infinity : 0, labelWidth: 164,
  }));
  const labels = graph.graphLabels(points, size);
  assert.ok(labels.has("17"));
  assert.ok(labels.size > 1 && labels.size < points.length);
  for (const [id, a] of labels) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.width <= size.width && a.y + a.height <= size.height);
    for (const p of points) {
      assert.ok(p.x + 6 <= a.x || p.x - 6 >= a.x + a.width || p.y + 6 <= a.y || p.y - 6 >= a.y + a.height);
    }
    for (const [other, b] of labels) {
      if (id !== other) assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
    }
  }
});
