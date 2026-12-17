import { describe, it, expect } from 'vitest';
import type { Conversation, ConversationSummary, Message } from '../src/types.js';
import { prioritise, planUpload, SUMMARY_CHARS } from '../src/plan/planner.js';
import { extractiveSummarizer } from '../src/plan/summarize.js';

function item(id: string, updatedAt: string, charCount: number, pinned: boolean | null = false): ConversationSummary {
  return { archiveId: id, source: 'chatgpt', title: id, createdAt: updatedAt, updatedAt, pinned, charCount, messageCount: 2 };
}

describe('prioritise', () => {
  it('puts pinned first, even if old', () => {
    const r = prioritise([item('new', '2026-12-16T00:00:00Z', 10), item('old', '2022-01-01T00:00:00Z', 10, true)]);
    expect(r.map((x) => x.archiveId)).toEqual(['old', 'new']);
  });
  it('treats null as unpinned and orders pinned newest first', () => {
    const r = prioritise([
      item('n', '2026-01-01T00:00:00Z', 10, null),
      item('p1', '2020-01-01T00:00:00Z', 10, true),
      item('p2', '2021-01-01T00:00:00Z', 10, true),
    ]);
    expect(r.map((x) => x.archiveId)).toEqual(['p2', 'p1', 'n']);
  });
  it('orders by month, then size, then recency', () => {
    const r = prioritise([
      item('small-late', '2025-03-30T00:00:00Z', 2000),
      item('mar-big', '2025-03-02T00:00:00Z', 50000),
      item('apr', '2025-04-01T00:00:00Z', 5),
      item('mar-small-early', '2025-03-01T00:00:00Z', 2000),
    ]);
    expect(r.map((x) => x.archiveId)).toEqual(['apr', 'mar-big', 'small-late', 'mar-small-early']);
  });
  it('uses UTC months and does not mutate input; ties break by archiveId', () => {
    const input = [item('b', '2025-03-01T00:00:00Z', 5), item('a', '2025-03-01T00:00:00Z', 5), item('feb', '2025-02-28T23:59:59Z', 9)];
    const copy = [...input];
    const r = prioritise(input);
    expect(input).toEqual(copy);
    expect(r.map((x) => x.archiveId)).toEqual(['a', 'b', 'feb']);
  });
});

describe('planUpload', () => {
  const items = [
    item('a', '2025-04-01T00:00:00Z', 1000),
    item('b', '2025-03-01T00:00:00Z', 5000),
    item('c', '2025-02-01T00:00:00Z', 3000),
    item('d', '2025-01-01T00:00:00Z', 4000),
  ];
  it('puts everything in full when budget is ample', () => {
    const p = planUpload(items, 1_000_000);
    expect(p.summarized).toEqual([]);
    expect(p.full).toEqual(['a', 'b', 'c', 'd']);
    expect(p.usedChars).toBe(13000);
  });
  it('handles an empty list', () => {
    expect(planUpload([], 100)).toEqual({ full: [], summarized: [], usedChars: 0 });
  });
  it('respects a tight budget and assigns each id once', () => {
    const budget = 1000 + 2 * SUMMARY_CHARS + 3000; // fits a and c whole; b and d become summaries
    const p = planUpload(items, budget);
    expect(p.usedChars).toBeLessThanOrEqual(budget);
    expect([...p.full, ...p.summarized].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(p.full[0]).toBe(prioritise(items)[0]!.archiveId);
    expect(p.summarized.length).toBeGreaterThan(0);
  });
  it('still assigns everything when the budget cannot even hold the summaries (usedChars may exceed budget)', () => {
    const p = planUpload(items, 10);
    expect(p.full).toEqual([]);
    expect(p.summarized).toEqual(['a', 'b', 'c', 'd']);
    expect(p.usedChars).toBe(4 * SUMMARY_CHARS);
    expect(p.usedChars).toBeGreaterThan(10);
  });
});

function msg(order: number, role: Message['role'], text: string, branch = 'main'): Message {
  return { order, role, text, time: null, model: null, branch, attachments: [] };
}
function conv(messages: Message[], title = 'My Title'): Conversation {
  return { archiveId: 'X', source: 'claude', originalId: 'x', title, createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-01-01T00:00:00Z', pinned: false, project: null, messages };
}

describe('extractiveSummarizer', () => {
  it('includes title, first user and last assistant message, whitespace-collapsed', async () => {
    const s = await extractiveSummarizer.summarize(
      conv([msg(0, 'user', 'Hello\n\n  there'), msg(1, 'assistant', 'first'), msg(2, 'user', 'more'), msg(3, 'assistant', 'final   answer'), msg(4, 'assistant', 'alt', 'alt-1')]),
      600,
    );
    expect(s).toBe('My Title\nAsked: Hello there\nAnswer: final answer');
  });
  it('never exceeds maxChars and ends with an ellipsis when cut', async () => {
    const s = await extractiveSummarizer.summarize(conv([msg(0, 'user', 'q'.repeat(2000)), msg(1, 'assistant', 'a')]), 100);
    expect(s.length).toBeLessThanOrEqual(100);
    expect(s.endsWith('…')).toBe(true);
    expect(s).toContain('My Title');
  });
  it('omits missing parts', async () => {
    expect(await extractiveSummarizer.summarize(conv([msg(0, 'user', 'only')]), 600)).toBe('My Title\nAsked: only');
    expect(await extractiveSummarizer.summarize(conv([]), 600)).toBe('My Title');
  });
});
