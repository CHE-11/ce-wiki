export type TabDropZone = "left" | "right" | "up" | "down" | "center";

export function zoneAt(x: number, y: number, rect: DOMRect, canSplit: boolean, forceEdge: boolean): TabDropZone {
  if (!canSplit) return "center";
  const px = (x - rect.left) / Math.max(1, rect.width);
  const py = (y - rect.top) / Math.max(1, rect.height);
  const edges: { zone: TabDropZone; distance: number }[] = [
    { zone: "left", distance: px },
    { zone: "right", distance: 1 - px },
    { zone: "up", distance: py },
    { zone: "down", distance: 1 - py },
  ];
  edges.sort((left, right) => left.distance - right.distance);
  if (forceEdge || edges[0].distance <= 0.22) return edges[0].zone;
  return "center";
}
