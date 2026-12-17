import { describe, expect, test } from 'vitest';
import { SERVICE_NAMES, buildStarter } from '../src/starters.js';
import type { Conversation } from '../src/types.js';

function sample(over: Partial<Conversation> = {}): Conversation {
  return {
    archiveId: 'CGPT-2024-0312-a1b2c3',
    source: 'chatgpt',
    originalId: 'abc',
    title: 'Planning the kitchen: "budget" / ideas?',
    createdAt: '2024-03-12T23:30:00Z',
    updatedAt: '2024-04-02T08:00:00Z',
    pinned: true,
    project: null,
    messages: [],
    ...over,
  };
}

describe('buildStarter', () => {
  const text = buildStarter(sample(), 'We chose oak cabinets and a $20k budget.', 'MIG-ABC234');

  test('contains the required parts in order', () => {
    const parts = [
      'This chat continues a conversation I had in ChatGPT',
      'Original title: Planning the kitchen: "budget" / ideas?',
      'Archive ID: CGPT-2024-0312-a1b2c3',
      'Originally created: 2024-03-12',
      'Last updated: 2024-04-02',
      'We chose oak cabinets and a $20k budget.',
      'migration archive',
      'Before anything else, reply with exactly MIG-ABC234 and nothing else. After that, wait for my next message.',
    ];
    const idx = parts.map((p) => text.indexOf(p));
    expect(idx.every((i) => i >= 0)).toBe(true);
    for (let i = 1; i < idx.length; i++) expect(idx[i]!).toBeGreaterThan(idx[i - 1]!);
  });

  test('puts a multi-line title on one line', () => {
    const t = buildStarter(sample({ title: 'First line\r\nsecond   line' }), 's', 'MIG-ABC234');
    expect(t).toContain('Original title: First line second line\n');
  });

  test('tells the AI to look up the full conversation by archive ID', () => {
    expect(text).toMatch(/look up the full conversation.*CGPT-2024-0312-a1b2c3/s);
  });

  test('check code appears only in the reply instruction', () => {
    expect(text.split('MIG-ABC234')).toHaveLength(2);
  });

  test('uses human-readable service names', () => {
    expect(SERVICE_NAMES).toEqual({ chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini' });
    expect(buildStarter(sample({ source: 'gemini' }), 's', 'MIG-AAAAAA')).toContain('I had in Gemini');
  });

  test('is deterministic', () => {
    expect(buildStarter(sample(), 's', 'MIG-AAAAAA')).toBe(buildStarter(sample(), 's', 'MIG-AAAAAA'));
  });
});
