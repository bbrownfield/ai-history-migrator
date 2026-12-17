import { cutWithEllipsis, oneLine as collapse } from '../text.js';
import type { Conversation } from '../types.js';

export interface Summarizer {
  summarize(c: Conversation, maxChars: number): Promise<string>;
}

/** Characters reserved per summarised thread by the planner. */
export const SUMMARY_CHARS = 600;
/** The planner shrinks summaries no further than this; below it, threads get index lines. */
export const MIN_SUMMARY_CHARS = 200;

/**
 * Offline summary: title, first user message, last assistant message
 * (main branch only), whitespace-collapsed and cut to maxChars with a trailing "…".
 */
export const extractiveSummarizer: Summarizer = {
  async summarize(c: Conversation, maxChars: number): Promise<string> {
    const main = c.messages.filter((m) => m.branch === 'main');
    const first = main.find((m) => m.role === 'user' && collapse(m.text) !== '');
    const last = [...main].reverse().find((m) => m.role === 'assistant' && collapse(m.text) !== '');
    const parts: string[] = [];
    const title = collapse(c.title);
    if (title !== '') parts.push(title);
    if (first) parts.push(`Asked: ${collapse(first.text)}`);
    if (last) parts.push(`Answer: ${collapse(last.text)}`);
    return cutWithEllipsis(parts.join('\n'), maxChars);
  },
};
