const words = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:['’\-][\p{L}\p{N}\p{M}]+)*/gu;
// Wiki links, Markdown destinations, plain URLs and bare filenames or domains.
const references = /!?\[\[([^\]|\r\n]+)(?:\|([^\]\r\n]*))?\]\]|\]\(\s*(?:<([^>\r\n]+)>|([^\s)]+))(?:\s+"[^"\r\n]*")?\s*\)|(?:https?:\/\/|www\.)[^\s<>"\]]+|(?<![\p{L}\p{N}_.\/\\-])[\p{L}\p{N}_.\/\\-]+\.\p{L}[\p{L}\p{N}]+(?:\/[^\s<>"\]]*)?/giu;

function wordText(text: string, exclude: boolean, mentions?: Map<string, number>) {
  return text.replace(references, (match, wiki, alias, angled, destination) => {
    const target = (wiki ?? angled ?? destination ?? match.replace(/[.,;:!?)]+$/, "")).trim();
    if (target && !target.startsWith("#") && mentions) {
      mentions.set(target, (mentions.get(target) ?? 0) + 1);
    }
    if (!exclude) return match;
    const punctuation = match.startsWith("](") || wiki ? "" : match.slice(target.length);
    return " " + (alias ?? "") + punctuation + " ";
  });
}

function frequencies(counts: Map<string, number>) {
  return [...counts].sort((a, b) => b[1] - a[1]);
}

function characters(text: string) {
  // A surrogate pair represents one character.
  return text.length - (text.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g)?.length ?? 0);
}

export function selectionStats(text: string, exclude: boolean) {
  return {
    characters: characters(text),
    words: wordText(text, exclude).match(words)?.length ?? 0,
  };
}

export function fileStats(text: string, exclude: boolean) {
  const mentions = new Map<string, number>();
  const counts = new Map<string, number>();
  const body = wordText(text, exclude, mentions);
  let total = 0;
  for (const [token] of body.matchAll(words)) {
    const word = token.toLowerCase();
    counts.set(word, (counts.get(word) ?? 0) + 1);
    total++;
  }
  return {
    characters: characters(text),
    words: total,
    sentences: body.match(/[.!?。！？]+(?=["'’”)]*(?:\s|$))/gu)?.length ?? 0,
    paragraphs: text.trim() ? text.trim().split(/\r?\n(?:[ \t]*\r?\n)+/).length : 0,
    pages: (total / 300).toFixed(2),
    frequency: frequencies(counts),
    mentions: frequencies(mentions),
  };
}
