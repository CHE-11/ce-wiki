

function slug(text: string) {
  return text.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\s-]/gu, "").replace(/\s/g, "-");
}

export function findHeading<T extends { textContent: string | null }>(headings: T[], fragment: string) {
  if (!fragment) return;
  const used = new Set<string>();
  const target = slug(fragment);
  return headings.find(node => {
    const base = slug(node.textContent ?? "");
    let name = base;
    for (let i = 1; used.has(name); i++) name = base + "-" + i;
    used.add(name);
    return name === target;
  });
}
