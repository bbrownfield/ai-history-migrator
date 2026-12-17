import type { ConversationSummary } from '../types.js';
import { SUMMARY_CHARS } from './summarize.js';

export { SUMMARY_CHARS };
export type { Summarizer } from './summarize.js';
export { extractiveSummarizer } from './summarize.js';

/** Archive IDs in priority order. */
export interface UploadPlan {
  full: string[];
  summarized: string[];
  /**
   * Characters the plan will use. Normally <= the budget, but if the budget is
   * smaller than SUMMARY_CHARS per thread, every thread still gets a summary
   * and this exceeds the budget.
   */
  usedChars: number;
}

const month = (iso: string): string => new Date(iso).toISOString().slice(0, 7);

function byId(a: ConversationSummary, b: ConversationSummary): number {
  return a.archiveId < b.archiveId ? -1 : a.archiveId > b.archiveId ? 1 : 0;
}
const newestFirst = (a: ConversationSummary, b: ConversationSummary): number =>
  Date.parse(b.updatedAt) - Date.parse(a.updatedAt);

/**
 * Pinned first (newest first); then the rest by UTC month of updatedAt, newest
 * month first, larger threads first within a month, then newest, then archiveId.
 * Returns a new array.
 */
export function prioritise(items: ConversationSummary[]): ConversationSummary[] {
  const pinned = items.filter((i) => i.pinned === true).sort((a, b) => newestFirst(a, b) || byId(a, b));
  const rest = items
    .filter((i) => i.pinned !== true)
    .sort((a, b) => {
      const ma = month(a.updatedAt);
      const mb = month(b.updatedAt);
      if (ma !== mb) return ma < mb ? 1 : -1;
      return b.charCount - a.charCount || newestFirst(a, b) || byId(a, b);
    });
  return [...pinned, ...rest];
}

/** Decide which threads go in whole; the rest get a SUMMARY_CHARS-sized summary. */
export function planUpload(items: ConversationSummary[], maxTotalChars: number): UploadPlan {
  const ordered = prioritise(items);
  const full: string[] = [];
  const summarized: string[] = [];
  let remaining = ordered.length;
  let used = 0;
  for (const c of ordered) {
    remaining -= 1;
    if (used + c.charCount + remaining * SUMMARY_CHARS <= maxTotalChars) {
      full.push(c.archiveId);
      used += c.charCount;
    } else {
      summarized.push(c.archiveId);
      used += SUMMARY_CHARS;
    }
  }
  return { full, summarized, usedChars: used };
}
