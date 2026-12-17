/** Characters of every part taken by its header; the planner budget reserves this per part. */
export const PART_HEADER_RESERVE = 300;

export interface PackBlock {
  /** Archive ID that heads a continuation chunk when this block is split. */
  archiveId: string;
  text: string;
}

const partHeader = (masterCheckCode: string): string =>
  `Migration check code: ${masterCheckCode}\n` +
  'Each conversation below is headed by its Archive ID.\n\n';

/** Largest end <= n that does not split a surrogate pair (may be 0). */
export function safeEnd(text: string, n: number): number {
  if (n >= text.length) return text.length;
  const code = text.charCodeAt(n - 1);
  return code >= 0xd800 && code <= 0xdbff ? n - 1 : n;
}

/** Cut index <= max, after the last newline when there is one, never inside a surrogate pair. */
function cutIndex(text: string, max: number): number {
  const nl = text.lastIndexOf('\n', max - 1);
  if (nl >= 0) return nl + 1;
  return safeEnd(text, max);
}

/**
 * Packs blocks, in order, into parts of at most maxFileChars. A block that does not fit
 * the room left starts a new part if it fits an empty one; otherwise it is split
 * across consecutive parts with a "(continued)" header on each later chunk.
 */
export function packParts(blocks: PackBlock[], masterCheckCode: string, maxFileChars: number): string[] {
  const header = partHeader(masterCheckCode);
  const longestId = blocks.reduce((n, b) => Math.max(n, b.archiveId.length), 0);
  const minimum = header.length + `(continued) Archive ID: ${'x'.repeat(longestId)}\n\n`.length + 1;
  if (maxFileChars <= minimum) {
    throw new Error(`maxFileChars (${maxFileChars}) is too small: must exceed ${minimum}`);
  }
  const parts: string[] = [];
  let cur = header;
  let started = false;
  let hasBody = false;

  const open = (): void => {
    if (started) parts.push(cur);
    started = true;
    cur = header;
    hasBody = false;
  };

  for (const block of blocks) {
    if (!started) open();
    const sep = (): string => (hasBody ? '\n' : '');
    const room = (): number => maxFileChars - cur.length - sep().length;
    if (block.text.length <= room()) {
      cur += sep() + block.text;
      hasBody = true;
      continue;
    }
    if (block.text.length <= maxFileChars - header.length) {
      open();
      cur += block.text;
      hasBody = true;
      continue;
    }
    // Split across parts.
    let rest = block.text;
    let first = true;
    while (rest.length > 0) {
      const prefix = first ? '' : `(continued) Archive ID: ${block.archiveId}\n\n`;
      let space = room() - prefix.length;
      if (space <= 0) {
        open();
        space = room() - prefix.length;
      }
      if (rest.length <= space) {
        cur += sep() + prefix + rest;
        hasBody = true;
        break;
      }
      const cut = cutIndex(rest, space);
      if (cut === 0) {
        open();
        continue;
      }
      cur += sep() + prefix + rest.slice(0, cut);
      hasBody = true;
      rest = rest.slice(cut);
      first = false;
      open();
      // the continuation prefix is added at the top of the next iteration
    }
  }
  if (started) parts.push(cur);
  return parts;
}
