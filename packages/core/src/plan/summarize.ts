import type { Conversation } from '../types.js';

export interface Summarizer {
  summarize(c: Conversation, maxChars: number): Promise<string>;
}

/** Characters reserved per summarised thread by the planner. */
export const SUMMARY_CHARS = 600;

const collapse = (s: string): string => s.replace(/\s+/g, ' ').trim();

/**
 * Offline summary: title, first user message, last assistant message
 * (main branch only), whitespace-collapsed and cut to maxChars with a trailing "…".
 */
export const extractiveSummarizer: Summarizer = {
  async summarize(c: Conversation, maxChars: number): Promise<string> {
    const main = c.messages.filter((m) => m.branch === 'main');
    const first = main.find((m) => m.role === 'user' && collapse(m.text) !== '');
    const last = [...main].reverse().find((m) => m.role === 'assistant' && collapse(m.text) !== '');
    const parts = [collapse(c.title)];
    if (first) parts.push(`Asked: ${collapse(first.text)}`);
    if (last) parts.push(`Answer: ${collapse(last.text)}`);
    const text = parts.join('\n');
    if (text.length <= maxChars) return text;
    if (maxChars <= 0) return '';
    return text.slice(0, maxChars - 1).trimEnd() + '…';
  },
};
