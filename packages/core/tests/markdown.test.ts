import { describe, expect, it } from 'vitest';
import { renderConversation } from '../src/render/markdown.js';
import type { Conversation, Message } from '../src/types.js';

const msg = (over: Partial<Message>): Message => ({
  order: 0,
  role: 'user',
  text: 'hi',
  time: '2024-03-12T10:00:00.000Z',
  model: null,
  branch: 'main',
  attachments: [],
  ...over,
});

const conv = (over: Partial<Conversation> = {}): Conversation => ({
  archiveId: 'CGPT-2024-0312-a1b2c3',
  source: 'chatgpt',
  originalId: 'orig-1',
  title: 'Hello',
  createdAt: '2024-03-12T10:00:00.000Z',
  updatedAt: '2024-03-12T11:00:00.000Z',
  pinned: true,
  project: 'Apollo',
  messages: [msg({})],
  ...over,
});

describe('renderConversation', () => {
  it('writes the header block', () => {
    const out = renderConversation(conv());
    expect(out.startsWith('# Hello\n')).toBe(true);
    expect(out).toContain('Archive ID: CGPT-2024-0312-a1b2c3');
    expect(out).toContain('Source: chatgpt');
    expect(out).toContain('Created: 2024-03-12T10:00:00.000Z');
    expect(out).toContain('Updated: 2024-03-12T11:00:00.000Z');
    expect(out).toContain('Pinned: yes');
    expect(out).toContain('Project: Apollo');
  });

  it('renders pinned yes/no/unknown and omits a null project', () => {
    expect(renderConversation(conv({ pinned: false }))).toContain('Pinned: no');
    const out = renderConversation(conv({ pinned: null, project: null }));
    expect(out).toContain('Pinned: unknown');
    expect(out).not.toContain('Project:');
  });

  it('renders main messages in order with capitalised roles and times', () => {
    const out = renderConversation(
      conv({
        messages: [
          msg({ order: 1, role: 'assistant', text: 'second' }),
          msg({ order: 0, role: 'user', text: 'first' }),
        ],
      }),
    );
    expect(out).toContain('## User · 2024-03-12T10:00:00.000Z\n\nfirst');
    expect(out.indexOf('first')).toBeLessThan(out.indexOf('second'));
    expect(out).toContain('## Assistant · ');
  });

  it('omits the time separator when time is null', () => {
    const out = renderConversation(conv({ messages: [msg({ time: null, role: 'tool' })] }));
    expect(out).toContain('## Tool\n');
    expect(out).not.toContain('Tool ·');
  });

  it('puts alternates only under ## Alternate branches, grouped in branch order', () => {
    const out = renderConversation(
      conv({
        messages: [
          msg({ order: 0, text: 'main-one' }),
          msg({ order: 1, text: 'alt-two-text', branch: 'alt-2' }),
          msg({ order: 2, text: 'alt-one-text', branch: 'alt-1', role: 'assistant' }),
        ],
      }),
    );
    const altIdx = out.indexOf('## Alternate branches');
    expect(altIdx).toBeGreaterThan(out.indexOf('main-one'));
    expect(out.indexOf('alt-one-text')).toBeGreaterThan(altIdx);
    expect(out.indexOf('### alt-1')).toBeLessThan(out.indexOf('### alt-2'));
    expect(out.indexOf('alt-one-text')).toBeLessThan(out.indexOf('alt-two-text'));
  });

  it('orders alt-2 before alt-10 (numeric, not text, order)', () => {
    const out = renderConversation(
      conv({
        messages: [
          msg({ order: 0, text: 'main-one' }),
          msg({ order: 1, text: 'ten-text', branch: 'alt-10' }),
          msg({ order: 2, text: 'two-text', branch: 'alt-2' }),
          msg({ order: 3, text: 'other-text', branch: 'zz' }),
        ],
      }),
    );
    expect(out.indexOf('### alt-2')).toBeLessThan(out.indexOf('### alt-10'));
    expect(out.indexOf('### alt-10')).toBeLessThan(out.indexOf('### zz'));
  });

  it('collapses whitespace in the title line only', () => {
    const out = renderConversation(conv({ title: '  Line one\n\nline\ttwo  ' }));
    expect(out.startsWith('# Line one line two\n')).toBe(true);
  });

  it('has no alternate section when there are no alternates', () => {
    expect(renderConversation(conv())).not.toContain('Alternate branches');
  });

  it('renders attachments', () => {
    const out = renderConversation(
      conv({
        messages: [
          msg({ attachments: [{ fileName: 'a.png', mimeType: null, archivePath: null }] }),
        ],
      }),
    );
    expect(out).toContain('[attachment: a.png]');
  });

  it('preserves special characters and non-Latin text byte for byte', () => {
    const title = 'Plans: Q3/Q4 "final"? 🚀';
    const arabic = 'مرحبا بالعالم';
    const japanese = 'こんにちは世界 # not escaped * _';
    const out = renderConversation(
      conv({ title, messages: [msg({ text: arabic }), msg({ order: 1, text: japanese })] }),
    );
    expect(out).toContain(`# ${title}\n`);
    expect(out).toContain(arabic);
    expect(out).toContain(japanese);
  });

  it('ends with exactly one trailing newline', () => {
    const out = renderConversation(conv({ messages: [msg({ text: 'x\n\n' })] }));
    expect(out.endsWith('\n')).toBe(true);
    expect(out.endsWith('\n\n')).toBe(false);
  });
});
