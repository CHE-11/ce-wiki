export type GraphNode = {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
};

export type GraphLink = { from: string; to: string };

// Spread points in world coordinates. Only the camera knows about pane boundaries.
export function forceLayout(ids: readonly string[], links: readonly GraphLink[], width = 0, height = 0, steps = 80) {
  const nodes = ids.map((id, i) => {
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    const radius = 52 * Math.sqrt(i);
    return { id, x: width / 2 + radius * Math.cos(angle), y: height / 2 + radius * Math.sin(angle), vx: 0, vy: 0, degree: 0 };
  });
  const byId = new Map(nodes.map(node => [node.id, node]));
  const springs = links.flatMap(({ from, to }) => {
    const a = byId.get(from);
    const b = byId.get(to);
    if (!a || !b || a === b) return [];
    a.degree++;
    b.degree++;
    return [{ a, b }];
  });

  for (let step = 0; step < steps; step++) {
    for (const { a, b } of springs) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.hypot(dx, dy);
      if (distance <= 96) continue;
      const tension = (1 - 96 / distance) * 0.065;
      a.vx += dx * tension / a.degree;
      a.vy += dy * tension / a.degree;
      b.vx -= dx * tension / b.degree;
      b.vy -= dy * tension / b.degree;
    }
    const limit = 36 * (1 - step / steps);
    for (const node of nodes) {
      node.vx = node.vx * 0.55 + (width / 2 - node.x) * 0.006;
      node.vy = node.vy * 0.55 + (height / 2 - node.y) * 0.006;
      const speed = Math.max(1, Math.hypot(node.vx, node.vy) / limit);
      node.vx /= speed;
      node.vy /= speed;
      node.x += node.vx;
      node.y += node.vy;
    }
    separateNodes(nodes, 116, 0.04 + 0.24 * step / steps);
  }
  // Relax remaining collisions without springs pulling dense hubs back together.
  for (let pass = 0; pass < 8; pass++) separateNodes(nodes, 48, 0.5);
  return nodes;
}

// Only inspect nearby cells, even when the vault contains thousands of orphans.
function separateNodes(nodes: GraphNode[], spacing: number, strength: number) {
  const cells = new Map<string, GraphNode[]>();
  for (const a of nodes) {
    const col = Math.floor(a.x / spacing);
    const row = Math.floor(a.y / spacing);
    for (let x = col - 1; x <= col + 1; x++) {
      for (let y = row - 1; y <= row + 1; y++) {
        const others = cells.get(x + "," + y);
        if (!others) continue;
        for (const b of others) {
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const distance = Math.sqrt(dx * dx + dy * dy);
          if (distance >= spacing) continue;
          const push = (spacing - distance) * strength;
          const sx = distance ? dx / distance * push : push;
          const sy = distance ? dy / distance * push : 0;
          a.x += sx;
          a.y += sy;
          b.x -= sx;
          b.y -= sy;
        }
      }
    }
    const key = col + "," + row;
    const bucket = cells.get(key);
    if (bucket) bucket.push(a);
    else cells.set(key, [a]);
  }
}

type Point = { x: number; y: number };
type Size = { width: number; height: number };
export const fitCamera = { zoom: 1, x: 0, y: 0 };

export const graphInfoPositions = ["Top left", "Top center", "Top right", "Bottom left", "Bottom center", "Bottom right"] as const;

export function snapGraphInfo(x: number, y: number, pane: Size & { left: number; top: number }) {
  const column = Math.max(0, Math.min(2, Math.floor(3 * (x - pane.left) / pane.width)));
  return graphInfoPositions[column + (y < pane.top + pane.height / 2 ? 0 : 3)];
}

// Camera offsets and the zoom anchor are relative to the center of the pane.
export function zoomAt(camera: typeof fitCamera, factor: number, anchor: Point = fitCamera) {
  const zoom = Math.max(0.25, Math.min(32, camera.zoom * factor));
  return {
    zoom,
    x: anchor.x + (camera.x - anchor.x) * zoom / camera.zoom,
    y: anchor.y + (camera.y - anchor.y) * zoom / camera.zoom,
  };
}

export function fitGraph(points: readonly Point[], size: Size) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const p of points) {
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
  }
  const scaleX = Math.max(1, size.width - 64) / Math.max(1, right - left);
  const scaleY = Math.max(1, size.height - 72) / Math.max(1, bottom - top);
  const limit = Math.min(1.6, 2.4 * Math.min(scaleX, scaleY));
  return points.map(p => ({
    x: (p.x - (left + right) / 2) * Math.min(limit, scaleX),
    y: (p.y - (top + bottom) / 2) * Math.min(limit, scaleY),
  }));
}

type LabelPoint = Point & { id: string; priority: number; labelWidth: number };
type Box = Point & Size;

// Reserve dot and label rectangles in screen pixels so zoom reveals detail
// without enlarging the type or obscuring neighboring notes.
export function graphLabels(points: readonly LabelPoint[], size: Size) {
  const labels = new Map<string, Box>();
  const occupied = points.map(p => ({ x: p.x - 5, y: p.y - 5, width: 10, height: 10 }));
  const budget = Math.max(1, Math.floor(size.width * size.height / 16500));
  for (const p of [...points].sort((a, b) => b.priority - a.priority)) {
    if (labels.size >= budget) break;
    const width = Math.min(p.labelWidth, size.width - 12);
    const centered = Math.max(6, Math.min(size.width - width - 6, p.x - width / 2));
    const candidates = [
      { x: centered, y: p.y + 10 },
      { x: centered, y: p.y - 28 },
      { x: p.x + 10, y: p.y - 9 },
      { x: p.x - width - 10, y: p.y - 9 },
      { x: p.x - 12, y: p.y + 10 },
      { x: p.x - width + 12, y: p.y + 10 },
      { x: p.x - 12, y: p.y - 28 },
      { x: p.x - width + 12, y: p.y - 28 },
    ];
    for (const { x, y } of candidates) {
      if (x < 6 || y < 6 || x + width > size.width - 6 || y + 18 > size.height - 6) continue;
      if (occupied.some(b => x < b.x + b.width + 3 && x + width + 3 > b.x &&
        y < b.y + b.height + 3 && y + 21 > b.y)) continue;
      const box = { x, y, width, height: 18 };
      labels.set(p.id, box);
      occupied.push(box);
      break;
    }
  }
  return labels;
}

// Follow both directions, without walking a second edge in the same pass.
export function adjacentGraphIds(ids: ReadonlySet<string>, links: readonly GraphLink[]) {
  const next = new Set<string>();
  for (const { from, to } of links) {
    if (ids.has(from) && !ids.has(to)) next.add(to);
    if (ids.has(to) && !ids.has(from)) next.add(from);
  }
  return next;
}

export function graphNeighborhood(active: string, links: readonly GraphLink[]) {
  const first = adjacentGraphIds(new Set([active]), links);
  const second = adjacentGraphIds(first, links);
  second.delete(active);
  return { first, second };
}

// Place the selected note at the camera origin. Dense layers get extra rings
// so that zooming in can separate their dots even for very large hubs.
export function focusLayout(active: string, size: Size, first: ReadonlySet<string>, second?: ReadonlySet<string>) {
  const positions = new Map<string, Point>([[active, { x: 0, y: 0 }]]);
  const rings = (count: number) => Math.ceil(Math.sqrt(count / 24));
  const inner = rings(first.size);
  const total = inner + rings(second?.size ?? 0);
  const count = first.size + (second?.size ?? 0);
  const maxRadius = Math.min(320, 110 + 22 * count) + 48 * (total - 1);
  const radius = Math.min(maxRadius, Math.max(1, size.width / 2 - 38), Math.max(1, size.height / 2 - 38));

  function place(ids: ReadonlySet<string>, offset: number) {
    const count = rings(ids.size);
    let i = 0;
    for (const id of ids) {
      const ring = i % count;
      const length = Math.ceil((ids.size - ring) / count);
      const angle = 2 * Math.PI * (Math.floor(i / count) + ring * 0.5) / length - Math.PI / 2;
      const distance = radius * (offset + ring + 1) / total;
      positions.set(id, { x: distance * Math.cos(angle), y: distance * Math.sin(angle) });
      i++;
    }
  }
  place(first, 0);
  if (second) place(second, inner);
  return positions;
}

export function localGraphIds(active: string, links: readonly GraphLink[], depth = 1) {
  const keep = new Set(active ? [active] : []);
  for (let hop = 0; hop < depth; hop += 1) {
    for (const id of adjacentGraphIds(keep, links)) keep.add(id);
  }
  return keep;
}
