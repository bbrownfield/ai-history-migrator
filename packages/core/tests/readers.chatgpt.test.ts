import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { openExport } from '../src/exportFiles.js';
import { chatgptReader } from '../src/readers/chatgpt.js';
import type { ExportFiles } from '../src/types.js';

const fixture = (p: string) => fileURLToPath(new URL(`./fixtures/chatgpt/${p}`, import.meta.url));
const open: ExportFiles[] = [];
const tmps: string[] = [];
async function openFx(p: string) {
  const f = await openExport(fixture(p));
  open.push(f);
  return f;
}
async function tmpFolder(files: Record<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), 'cgpt-'));
  tmps.push(dir);
  for (const [n, c] of Object.entries(files)) await writeFile(join(dir, n), c);
  const f = await openExport(dir);
  open.push(f);
  return f;
}
afterEach(async () => {
  await Promise.all(open.splice(0).map((f) => f.close()));
  await Promise.all(tmps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe('chatgptReader.detect', () => {
  it('detects split and single layouts', async () => {
    expect(chatgptReader.detect(await openFx('split'))).toBe(true);
    expect(chatgptReader.detect(await openFx('single'))).toBe(true);
  });
  it('does not detect a Claude-shaped folder (users.json, no chat.html)', async () => {
    const f = await tmpFolder({ 'conversations.json': '[]', 'users.json': '[]' });
    expect(chatgptReader.detect(f)).toBe(false);
  });
  it('does not detect a bare conversations.json with no ChatGPT companions', async () => {
    const f = await tmpFolder({ 'conversations.json': '[]' });
    expect(chatgptReader.detect(f)).toBe(false);
  });
});

describe('chatgptReader.read', () => {
  it('reads both files, warns on broken and empty, sorts by createdAt', async () => {
    const r = await chatgptReader.read(await openFx('split'));
    expect(r.conversations.map((c) => c.originalId)).toEqual(['conv-a', 'conv-img']);
    expect(r.warnings.map((w) => w.originalId).sort()).toEqual(['conv-empty', 'conv-nomap']);
    expect(r.profile).toEqual([]);
  });

  it('keeps the current path as main, drops hidden nodes, keeps regenerated reply as alt-1', async () => {
    const r = await chatgptReader.read(await openFx('split'));
    const a = r.conversations[0]!;
    const main = a.messages.filter((m) => m.branch === 'main');
    expect(main.map((m) => [m.role, m.text, m.order])).toEqual([
      ['user', 'Hello there', 0],
      ['assistant', 'Second answer', 1],
    ]);
    const alt = a.messages.filter((m) => m.branch === 'alt-1');
    expect(alt.map((m) => [m.text, m.order])).toEqual([['First answer', 0]]);
    expect(a.messages.some((m) => m.role === 'system')).toBe(false);
    expect(main[1]!.model).toBe('gpt-4o');
    expect(main[0]!.time).toBe('2024-03-12T10:23:21.000Z');
    expect(a.createdAt).toBe('2024-03-12T10:23:20.500Z');
    expect(a.archiveId).toMatch(/^CGPT-2024-0312-[0-9a-f]{6}$/);
  });

  it('renders image and other object parts as placeholders', async () => {
    const r = await chatgptReader.read(await openFx('split'));
    expect(r.conversations[1]!.messages[0]!.text).toBe(
      'Look at this\n[image: file-123]\n[audio_transcription]',
    );
  });

  it('sets pinned from is_starred / pinned_time, null when the export has neither field', async () => {
    const split = await chatgptReader.read(await openFx('split'));
    expect(split.conversations.map((c) => c.pinned)).toEqual([true, false]);
    const single = await chatgptReader.read(await openFx('single'));
    expect(single.conversations.map((c) => c.pinned)).toEqual([null]);
  });

  it('uses conversation_id, code text and a default title', async () => {
    const c = (await chatgptReader.read(await openFx('single'))).conversations[0]!;
    expect(c.originalId).toBe('conv-single');
    expect(c.title).toBe('Untitled conversation');
    expect(c.messages.map((m) => m.text)).toEqual(['Hi', "print('hi')"]);
  });

  it('treats pinned_time as pinned', async () => {
    const conv = (extra: object, id: string) => ({
      id, title: 't', create_time: 1710000000, update_time: 1710000000, current_node: 'u', ...extra,
      mapping: { r: { id: 'r', parent: null, children: ['u'], message: null },
        u: { id: 'u', parent: 'r', children: [], message: { author: { role: 'user' }, create_time: 1, content: { content_type: 'text', parts: ['x'] }, metadata: {} } } },
    });
    const f = await tmpFolder({
      'conversations.json': JSON.stringify([conv({ pinned_time: 1710000001 }, 'p'), conv({ pinned_time: null }, 'q')]),
      'chat.html': '',
    });
    const r = await chatgptReader.read(f);
    expect(r.conversations.map((c) => [c.originalId, c.pinned])).toEqual([['p', true], ['q', false]]);
  });

  it('maps function role to tool and skips unknown roles with a warning', async () => {
    const msg = (role: string, text: string) => ({ author: { role }, create_time: 1, content: { content_type: 'text', parts: [text] }, metadata: {} });
    const c = {
      id: 'roles', title: 't', create_time: 1710000000, update_time: 1710000000, current_node: 'c',
      mapping: {
        r: { id: 'r', parent: null, children: ['a'], message: null },
        a: { id: 'a', parent: 'r', children: ['b'], message: msg('user', 'q') },
        b: { id: 'b', parent: 'a', children: ['c'], message: msg('function', 'fn out') },
        c: { id: 'c', parent: 'b', children: [], message: msg('wizard', 'abra') },
      },
    };
    const f = await tmpFolder({ 'conversations-000.json': JSON.stringify([c]) });
    const r = await chatgptReader.read(f);
    expect(r.conversations[0]!.messages.map((m) => m.role)).toEqual(['user', 'tool']);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]!.originalId).toBe('roles');
  });

  it('throws a clear error on content that is not ChatGPT-shaped', async () => {
    const f = await tmpFolder({ 'conversations-000.json': JSON.stringify([{ uuid: 'x', chat_messages: [] }]) });
    await expect(chatgptReader.read(f)).rejects.toThrow(/do not look like a ChatGPT export/);
  });

  it('warns (does not abort) on a split file holding only a broken conversation', async () => {
    const good = (await openFx('split')).readText('conversations-000.json');
    const f = await tmpFolder({
      'conversations-000.json': await good,
      'conversations-001.json': JSON.stringify([{ id: 'x', title: 'Broken', create_time: 1 }]),
    });
    const r = await chatgptReader.read(f);
    expect(r.conversations.map((c) => c.originalId)).toEqual(['conv-a']);
    expect(r.warnings.map((w) => w.originalId)).toContain('x');
  });

  it('warns on out-of-range timestamps instead of throwing', async () => {
    const f = await tmpFolder({
      'conversations-000.json': JSON.stringify([{ id: 'big', title: 't', create_time: 1e20, mapping: {} }]),
    });
    const r = await chatgptReader.read(f);
    expect(r.conversations).toEqual([]);
    expect(r.warnings[0]!.originalId).toBe('big');
  });

  it('warns on duplicate ids across files and keeps the later update_time', async () => {
    const conv = (upd: number, text: string) => ({
      id: 'dup', title: 't', create_time: 1710000000, update_time: upd, current_node: 'u',
      mapping: { r: { id: 'r', parent: null, children: ['u'], message: null },
        u: { id: 'u', parent: 'r', children: [], message: { author: { role: 'user' }, create_time: 1, content: { content_type: 'text', parts: [text] }, metadata: {} } } },
    });
    const f = await tmpFolder({
      'conversations-000.json': JSON.stringify([conv(1710000500, 'newer')]),
      'conversations-001.json': JSON.stringify([conv(1710000100, 'older')]),
    });
    const r = await chatgptReader.read(f);
    expect(r.conversations).toHaveLength(1);
    expect(r.conversations[0]!.messages[0]!.text).toBe('newer');
    expect(r.warnings.filter((w) => w.originalId === 'dup')).toHaveLength(1);
  });

  it('I4: tags each warning with its kind', async () => {
    const r = await chatgptReader.read(await openFx('split'));
    expect(r.warnings.map((w) => [w.originalId, w.kind]).sort()).toEqual([
      ['conv-empty', 'skipped-conversation'],
      ['conv-nomap', 'skipped-conversation'],
    ]);
  });

  it('I5: reads custom instructions once each and warns only on unsupported content with a payload', async () => {
    const r = await chatgptReader.read(await openFx('instructions'));
    expect(r.profile).toEqual([
      { source: 'chatgpt', kind: 'custom_instructions', text: 'About me: I am a teacher in Lisbon.' },
      { source: 'chatgpt', kind: 'custom_instructions', text: 'How to respond: Answer briefly.' },
      { source: 'chatgpt', kind: 'custom_instructions', text: 'How to respond: Use metric units.' },
    ]);
    expect(r.conversations.map((c) => c.originalId)).toEqual(['conv-ci-1', 'conv-ci-2', 'conv-ci-3']);
    expect(r.conversations[0]!.messages.map((m) => m.text)).toEqual(['Hi', 'Hello']);
    expect(r.warnings).toEqual([
      {
        kind: 'skipped-item',
        originalId: 'conv-ci-1',
        message: 'Skipped node b1: content type "tether_browsing_display" is not supported yet',
      },
    ]);
  });

  it('I4: unknown roles are skipped items, duplicates and fallbacks are notes', async () => {
    const msg = (role: string) => ({ author: { role }, create_time: 1, content: { content_type: 'text', parts: ['x'] }, metadata: {} });
    const conv = (id: string, upd: number, current: string | null) => ({
      id, title: 't', create_time: 1710000000, update_time: upd, current_node: current,
      mapping: { r: { id: 'r', parent: null, children: ['u'], message: null },
        u: { id: 'u', parent: 'r', children: ['w'], message: msg('user') },
        w: { id: 'w', parent: 'u', children: [], message: msg('wizard') } },
    });
    const f = await tmpFolder({
      'conversations-000.json': JSON.stringify([conv('a', 1710000500, 'w'), conv('a', 1710000100, 'w'), conv('b', 1710000100, null)]),
    });
    const r = await chatgptReader.read(f);
    const kinds = r.warnings.map((w) => `${w.originalId}:${w.kind}:${w.message.slice(0, 12)}`);
    expect(kinds).toEqual([
      'a:skipped-item:Skipped node',
      'a:skipped-item:Skipped node',
      'a:note:Duplicate co',
      'b:note:current_node',
      'b:skipped-item:Skipped node',
    ]);
  });
});
