import { describe, expect, test } from 'vitest';
import { archiveId, contentHash, makeCheckCode } from '../src/ids.js';
import type { Conversation } from '../src/types.js';

function sample(): Conversation {
  return {
    archiveId: 'CGPT-2024-0312-a1b2c3',
    source: 'chatgpt',
    originalId: 'abc',
    title: 'Hello',
    createdAt: '2024-03-12T10:00:00Z',
    updatedAt: '2024-03-12T10:05:00Z',
    pinned: null,
    project: null,
    messages: [
      { order: 0, role: 'user', text: 'Hi', time: null, model: null, branch: 'main', attachments: [] },
    ],
  };
}

describe('ids', () => {
  test('archiveId follows PREFIX-YYYY-MMDD-hex6', () => {
    expect(archiveId('chatgpt', 'abc', '2024-03-12T10:00:00Z')).toMatch(/^CGPT-2024-0312-[0-9a-f]{6}$/);
    expect(archiveId('claude', 'abc', '2024-03-12T23:30:00Z').startsWith('CLDE-2024-0312-')).toBe(true);
    expect(archiveId('gemini', 'x', '2025-01-02T00:00:00Z').startsWith('GEMI-2025-0102-')).toBe(true);
  });
  test('archiveId can extend the hash suffix, keeping the short one as its prefix', () => {
    const short = archiveId('chatgpt', 'abc', '2024-03-12T10:00:00Z');
    const long = archiveId('chatgpt', 'abc', '2024-03-12T10:00:00Z', 8);
    expect(long).toMatch(/^CGPT-2024-0312-[0-9a-f]{8}$/);
    expect(long.startsWith(short)).toBe(true);
  });
  test('archiveId is stable and source-specific', () => {
    expect(archiveId('chatgpt', 'abc', '2024-03-12T10:00:00Z')).toBe(archiveId('chatgpt', 'abc', '2024-03-12T10:00:00Z'));
    expect(archiveId('chatgpt', 'abc', '2024-03-12T10:00:00Z').slice(-6)).not.toBe(archiveId('claude', 'abc', '2024-03-12T10:00:00Z').slice(-6));
  });
  test('archiveId uses the UTC date', () => {
    expect(archiveId('claude', 'abc', '2024-03-12T23:30:00-05:00').startsWith('CLDE-2024-0313-')).toBe(true);
  });
  test('makeCheckCode is MIG- plus 6 unambiguous chars, deterministic per seed', () => {
    expect(makeCheckCode('s1')).toMatch(/^MIG-[A-HJ-NP-Z2-9]{6}$/);
    expect(makeCheckCode('s1')).toBe(makeCheckCode('s1'));
    expect(makeCheckCode('s1')).not.toBe(makeCheckCode('s2'));
  });
  test('contentHash changes when a message is added', () => {
    const c = sample();
    const before = contentHash(c);
    expect(before).toMatch(/^[0-9a-f]{64}$/);
    expect(contentHash(sample())).toBe(before);
    c.messages.push({ order: 1, role: 'assistant', text: 'Hello!', time: null, model: null, branch: 'main', attachments: [] });
    expect(contentHash(c)).not.toBe(before);
  });
  test('contentHash changes with title but not with timestamps', () => {
    const a = sample();
    const b = sample();
    b.updatedAt = '2030-01-01T00:00:00Z';
    expect(contentHash(b)).toBe(contentHash(a));
    b.title = 'Other';
    expect(contentHash(b)).not.toBe(contentHash(a));
  });
});
