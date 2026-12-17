import { describe, it, expect } from 'vitest';
import type { Conversation, ConversationSummary, Message } from '../src/types.js';
import { indexEntry, MIN_SUMMARY_CHARS, prioritise, planUpload, SUMMARY_CHARS } from '../src/plan/planner.js';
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
    expect(planUpload([], 100)).toEqual({ full: [], summarized: [], indexed: [], omitted: [], summaryChars: SUMMARY_CHARS, usedChars: 0 });
  });
  it('respects a tight budget and assigns each id once', () => {
    const budget = 1000 + 2 * SUMMARY_CHARS + 3000; // fits a and c whole; b and d become summaries
    const p = planUpload(items, budget);
    expect(p.usedChars).toBeLessThanOrEqual(budget);
    expect([...p.full, ...p.summarized].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(p.full[0]).toBe(prioritise(items)[0]!.archiveId);
    expect(p.summarized.length).toBeGreaterThan(0);
  });
  it('omits what does not fit even as index lines, never exceeding the budget', () => {
    const p = planUpload(items, 10);
    expect(p).toMatchObject({ full: [], summarized: [], indexed: [], omitted: ['a', 'b', 'c', 'd'], usedChars: 0 });
  });

  const cost = (i: ConversationSummary): number => indexEntry(i).length + 1;
  const many = (n: number): ConversationSummary[] =>
    Array.from({ length: n }, (_, k) => item(`t${String(k).padStart(4, '0')}`, `2025-0${(k % 9) + 1}-01T00:00:00Z`, 5_000));

  it('I3: pinned threads go in full even when the budget is below N x SUMMARY_CHARS, and summaries shrink', () => {
    const rest = many(20);
    const pinned = item('pin', '2020-01-01T00:00:00Z', 3_000, true);
    const budget = 3_000 + 20 * 300; // room for the pinned thread and 300-char summaries
    const p = planUpload([...rest, pinned], budget);
    expect(p.full).toEqual(['pin']);
    expect(p.summaryChars).toBe(300);
    expect(p.summaryChars).toBeLessThan(SUMMARY_CHARS);
    expect(p.summarized).toEqual(prioritise(rest).map((i) => i.archiveId));
    expect(p).toMatchObject({ indexed: [], omitted: [] });
    expect(p.usedChars).toBeLessThanOrEqual(budget);
  });

  it('I3: falls back to index lines when summaries would be under the floor', () => {
    const rest = many(50);
    const pinned = item('pin', '2020-01-01T00:00:00Z', 3_000, true);
    const budget = 3_000 + 50 * (MIN_SUMMARY_CHARS - 1);
    const p = planUpload([pinned, ...rest], budget);
    expect(p.full).toEqual(['pin']);
    expect(p.summarized).toEqual([]);
    expect(p.indexed).toEqual(prioritise(rest).map((i) => i.archiveId));
    expect(p.omitted).toEqual([]);
    expect(p.usedChars).toBe(3_000 + rest.reduce((n, i) => n + cost(i), 0));
    expect(p.usedChars).toBeLessThanOrEqual(budget);
  });

  it('I3: when index lines do not all fit, keeps as many as fit in priority order and omits the rest', () => {
    const rest = many(50);
    const ordered = prioritise(rest);
    const budget = ordered.slice(0, 10).reduce((n, i) => n + cost(i), 0);
    const p = planUpload(rest, budget);
    expect(p.indexed).toEqual(ordered.slice(0, 10).map((i) => i.archiveId));
    expect(p.omitted).toEqual(ordered.slice(10).map((i) => i.archiveId));
    expect(p.usedChars).toBe(budget);
  });

  it('I3: a pinned thread larger than the budget is not full; others still placed', () => {
    const p = planUpload([item('huge', '2025-01-01T00:00:00Z', 50_000, true), item('x', '2025-01-01T00:00:00Z', 100)], 2_000);
    expect(p.full).toEqual(['x']);
    expect(p.summarized).toEqual(['huge']);
  });

  it('I3: pinned threads reserve index lines for every other thread', () => {
    const rest = many(10);
    const pinned = item('pin', '2020-01-01T00:00:00Z', 3_000, true);
    const others = rest.reduce((n, i) => n + cost(i), 0);
    expect(planUpload([pinned, ...rest], 3_000 + others).full).toEqual(['pin']);
    expect(planUpload([pinned, ...rest], 3_000 + others - 1).full).toEqual([]);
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
  it('cuts on a surrogate-safe boundary', async () => {
    const s = await extractiveSummarizer.summarize(conv([msg(0, 'user', 'q')], '😀'.repeat(20)), 12);
    expect(s.length).toBeLessThanOrEqual(12);
    expect(s).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });
  it('an empty title adds no leading newline', async () => {
    expect(await extractiveSummarizer.summarize(conv([msg(0, 'user', 'only')], '  '), 600)).toBe('Asked: only');
  });
  it('omits missing parts', async () => {
    expect(await extractiveSummarizer.summarize(conv([msg(0, 'user', 'only')]), 600)).toBe('My Title\nAsked: only');
    expect(await extractiveSummarizer.summarize(conv([]), 600)).toBe('My Title');
  });
});
