

export function fencedCodeRanges(text: string) {
  const ranges: { start: number; end: number }[] = [];
  let open: { start: number; marker: string } | undefined;
  for (const line of text.matchAll(/^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/gm)) {
    const [, marker, suffix] = line;
    if (!open) {
      if (marker[0] !== "`" || !suffix.includes("`")) open = { start: line.index, marker };
    } else if (marker[0] === open.marker[0] && marker.length >= open.marker.length && /^[ \t]*$/.test(suffix)) {
      ranges.push({ start: open.start, end: line.index + line[0].length });
      open = undefined;
    }
  }
  if (open) ranges.push({ start: open.start, end: text.length });
  return ranges;
}
