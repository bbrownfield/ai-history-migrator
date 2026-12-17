import { cutWithEllipsis, oneLine } from '../text.js';
import type { ConversationSummary } from '../types.js';
import { MIN_SUMMARY_CHARS, SUMMARY_CHARS } from './summarize.js';

export { MIN_SUMMARY_CHARS, SUMMARY_CHARS };
export type { Summarizer } from './summarize.js';
export { extractiveSummarizer } from './summarize.js';

/** Archive IDs in priority order. Every input thread is in exactly one list. */
export interface UploadPlan {
  /** Whole threads: pinned first, then the rest. */
  full: string[];
  /** Threads given a summary entry of at most `summaryChars` (separator included). */
  summarized: string[];
  /** Threads given only an index line (archive ID, title, dates). */
  indexed: string[];
  /** Threads that did not fit even as an index line. */
  omitted: string[];
  /** Per-summary size: SUMMARY_CHARS, or less (not under MIN_SUMMARY_CHARS) when shrunk. */
  summaryChars: number;
  /** Characters the plan uses; never more than the budget. */
  usedChars: number;
}

const INDEX_TITLE_MAX = 100;
const day = (iso: string): string => new Date(iso).toISOString().slice(0, 10);

/** One index line, newline included. */
export function indexEntry(c: Pick<ConversationSummary, 'archiveId' | 'title' | 'createdAt' | 'updatedAt'>): string {
  const title = cutWithEllipsis(oneLine(c.title), INDEX_TITLE_MAX);
  return `- Archive ID: ${c.archiveId} | Title: ${title} | Created: ${day(c.createdAt)} | Updated: ${day(c.updatedAt)}\n`;
}

/** Characters an index line takes in the package, with the one-character block separator. */
export const indexCost = (c: ConversationSummary): number => indexEntry(c).length + 1;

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

/**
 * Decides how each thread goes into a package of at most `maxTotalChars`:
 * 1. Pinned threads in full, in priority order, each if it fits while leaving room for an
 *    index line per other thread (when all index lines fit the budget at all).
 * 2. The rest in priority order, in full while there is room, reserving SUMMARY_CHARS
 *    for every other thread not in full.
 * 3. Threads left over get summaries of SUMMARY_CHARS, shrunk evenly to fit (not under
 *    MIN_SUMMARY_CHARS); failing that, index lines; failing that, as many index lines as
 *    fit in priority order, and the rest are omitted.
 */
export function planUpload(items: ConversationSummary[], maxTotalChars: number): UploadPlan {
  const ordered = prioritise(items);
  const budget = Math.max(0, maxTotalChars);
  const isFull = new Set<string>();
  let used = 0;

  const totalIndex = ordered.reduce((n, c) => n + indexCost(c), 0);
  const reserveIndex = totalIndex <= budget;
  let pendingIndex = totalIndex;
  for (const c of ordered) {
    if (c.pinned !== true) continue;
    const reserve = reserveIndex ? pendingIndex - indexCost(c) : 0;
    if (used + c.charCount + reserve <= budget) {
      isFull.add(c.archiveId);
      used += c.charCount;
      pendingIndex -= indexCost(c);
    }
  }

  for (const c of ordered) {
    if (c.pinned === true) continue;
    const others = ordered.length - isFull.size - 1; // threads, besides this one, not (yet) in full
    if (used + c.charCount + others * SUMMARY_CHARS <= budget) {
      isFull.add(c.archiveId);
      used += c.charCount;
    }
  }

  const full = ordered.filter((c) => isFull.has(c.archiveId)).map((c) => c.archiveId);
  const left = ordered.filter((c) => !isFull.has(c.archiveId));
  const plan: UploadPlan = { full, summarized: [], indexed: [], omitted: [], summaryChars: SUMMARY_CHARS, usedChars: used };
  if (left.length === 0) return plan;

  const avail = budget - used;
  const summaryChars = Math.min(SUMMARY_CHARS, Math.floor(avail / left.length));
  if (summaryChars >= MIN_SUMMARY_CHARS) {
    plan.summarized = left.map((c) => c.archiveId);
    plan.summaryChars = summaryChars;
    plan.usedChars += left.length * summaryChars;
    return plan;
  }
  for (const c of left) {
    if (plan.omitted.length === 0 && plan.usedChars + indexCost(c) <= budget) {
      plan.indexed.push(c.archiveId);
      plan.usedChars += indexCost(c);
    } else {
      plan.omitted.push(c.archiveId);
    }
  }
  return plan;
}
