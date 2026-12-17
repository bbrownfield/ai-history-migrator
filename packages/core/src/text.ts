/** Largest end <= n that does not split a surrogate pair (may be 0). */
export function safeEnd(text: string, n: number): number {
  if (n >= text.length) return text.length;
  if (n <= 0) return 0;
  const code = text.charCodeAt(n - 1);
  return code >= 0xd800 && code <= 0xdbff ? n - 1 : n;
}

/** Collapses every run of whitespace (newlines included) to one space and trims. For title lines. */
export const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** `s` if it is at most `max` characters, else a surrogate-safe cut ending in "…" (at most `max`). */
export function cutWithEllipsis(s: string, max: number): string {
  if (s.length <= max) return s;
  if (max <= 0) return '';
  return s.slice(0, safeEnd(s, max - 1)).trimEnd() + '…';
}
