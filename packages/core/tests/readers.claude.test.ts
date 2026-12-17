import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { openExport } from '../src/exportFiles.js';
import { claudeReader } from '../src/readers/claude.js';
import type { ExportFiles } from '../src/types.js';

const fixture = (p: string) => fileURLToPath(new URL(`./fixtures/${p}`, import.meta.url));
const open: ExportFiles[] = [];
const tmps: string[] = [];
async function openFx(p: string) {
  const f = await openExport(fixture(p));
  open.push(f);
  return f;
}
async function tmpFolder(files: Record<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), 'clde-'));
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

describe('claudeReader.detect', () => {
  it('detects the Claude fixture', async () => {
    expect(claudeReader.detect(await openFx('claude'))).toBe(true);
  });
  it('does not detect ChatGPT fixtures', async () => {
    expect(claudeReader.detect(await openFx('chatgpt/single'))).toBe(false);
    expect(claudeReader.detect(await openFx('chatgpt/split'))).toBe(false);
  });
  it('detects a bare conversations.json with no companions', async () => {
    expect(claudeReader.detect(await tmpFolder({ 'conversations.json': '[]' }))).toBe(true);
  });
});

describe('claudeReader.read', () => {
  it('converts good conversations and warns on empty and malformed ones', async () => {
    const r = await claudeReader.read(await openFx('claude'));
    expect(r.conversations.map((c) => c.originalId)).toEqual(['cl-a', 'cl-att']);
    expect(r.warnings.map((w) => w.originalId).sort()).toEqual(['cl-empty', null]);
    const a = r.conversations[0]!;
    expect(a.source).toBe('claude');
    expect(a.archiveId).toMatch(/^CLDE-2024-0312-[0-9a-f]{6}$/);
    expect(a.title).toBe('Planning a trip');
    expect(a.pinned).toBe(true);
    expect(a.project).toBe('Travel');
    expect(a.messages.map((m) => [m.order, m.role, m.text, m.branch])).toEqual([
      [0, 'user', 'Where should I go?', 'main'],
      [1, 'assistant', 'Try Lisbon.', 'main'],
    ]);
    expect(a.messages[0]!.time).toBe('2024-03-12T10:00:00.000Z');
  });

  it('appends attachment text, records files, pinned null when unknown', async () => {
    const r = await claudeReader.read(await openFx('claude'));
    const c = r.conversations[1]!;
    expect(c.pinned).toBeNull();
    expect(c.project).toBeNull();
    const m = c.messages[0]!;
    expect(m.text).toBe('Summarise this\n\n[attachment: notes.txt]\nBuy milk\n\n[attachment: photo.png]');
    expect(m.attachments).toEqual([
      { fileName: 'notes.txt', mimeType: 'text/plain', archivePath: null },
      { fileName: 'photo.png', mimeType: null, archivePath: null },
    ]);
  });

  it('reads memories and project instructions as profile items', async () => {
    const r = await claudeReader.read(await openFx('claude'));
    expect(r.profile).toEqual([
      { source: 'claude', kind: 'custom_instructions', text: 'Project Travel: Be concise.' },
      { source: 'claude', kind: 'memory', text: 'Likes window seats' },
      { source: 'claude', kind: 'memory', text: 'Lives in Lisbon' },
    ]);
  });

  it('accepts other memory shapes and warns once on unknown ones', async () => {
    const base = { 'conversations.json': '[]' };
    let r = await claudeReader.read(await tmpFolder({ ...base, 'memories.json': '{"memories":[{"content":"A"},{"text":"B"}]}' }));
    expect(r.profile.map((p) => p.text)).toEqual(['A', 'B']);
    r = await claudeReader.read(await tmpFolder({ ...base, 'memories.json': '[{"conversations_memory":"C"}]' }));
    expect(r.warnings).toHaveLength(1);
    r = await claudeReader.read(await tmpFolder({ ...base, 'memories.json': '{"conversations_memory":"Whole"}' }));
    expect(r.profile).toEqual([{ source: 'claude', kind: 'memory', text: 'Whole' }]);
    r = await claudeReader.read(await tmpFolder({ ...base, 'memories.json': '42' }));
    expect(r.profile).toEqual([]);
    expect(r.warnings).toHaveLength(1);
  });

  it('skips a bad time, keeps the later duplicate, drops empty messages', async () => {
    const conv = (id: string, created: string, upd: string, text: string) => ({
      uuid: id, name: id, created_at: created, updated_at: upd,
      chat_messages: [{ uuid: 'm', sender: 'human', text, created_at: created }, { uuid: 'n', sender: 'assistant', text: '  ' }],
    });
    const f = await tmpFolder({
      'conversations.json': JSON.stringify([
        conv('bad', 'yesterday', 'x', 'hi'),
        conv('dup', '2024-01-01T00:00:00Z', '2024-01-02T00:00:00Z', 'new'),
        conv('dup', '2024-01-01T00:00:00Z', '2024-01-01T12:00:00Z', 'old'),
      ]),
    });
    const r = await claudeReader.read(f);
    expect(r.conversations.map((c) => [c.originalId, c.messages.length, c.messages[0]!.text])).toEqual([['dup', 1, 'new']]);
    expect(r.warnings.filter((w) => w.originalId === 'bad')).toHaveLength(1);
    expect(r.warnings.filter((w) => w.originalId === 'dup')).toHaveLength(1);
  });

  it('warns for every silently-skippable item and de-duplicates attachments', async () => {
    const f = await tmpFolder({
      'conversations.json': JSON.stringify([
        7,
        {
          uuid: 'w1', name: 'w', created_at: '2024-01-01T00:00:00Z',
          chat_messages: [
            'junk',
            { uuid: 'm1', sender: 'human', text: '  ', attachments: [null, { file_name: 'a.txt', extracted_content: 'X' }], files: [{ file_name: 'a.txt' }, {}] },
          ],
        },
      ]),
      'projects.json': '[5, {"uuid":"p","name":"P"}]',
    });
    const r = await claudeReader.read(f);
    const c = r.conversations[0]!;
    expect(c.messages[0]!.text).toBe('[attachment: a.txt]\nX');
    expect(c.messages[0]!.attachments.map((a) => a.fileName)).toEqual(['a.txt']);
    const msgs = r.warnings.map((w) => w.message).join('\n');
    expect(r.warnings).toHaveLength(5);
    expect(msgs).toMatch(/1 conversation entry/);
    expect(msgs).toMatch(/chat_messages entry/);
    expect(msgs).toMatch(/attachment entry/);
    expect(msgs).toMatch(/files entry/);
    expect(msgs).toMatch(/1 project entry/);
    expect(r.warnings.filter((w) => w.originalId === 'w1')).toHaveLength(3);
    expect(r.warnings.map((w) => [w.kind, w.count])).toEqual(
      expect.arrayContaining([
        ['skipped-conversation', 1],
        ['skipped-item', 1],
        ['skipped-item', undefined],
      ]),
    );
    expect(r.warnings.filter((w) => w.kind === 'skipped-conversation')).toHaveLength(1);
    expect(r.warnings.filter((w) => w.kind === 'skipped-item')).toHaveLength(4);
  });

  it('M2: project is the project name, falling back to the uuid when unknown', async () => {
    const conv = (id: string, project: string) => ({
      uuid: id, name: id, created_at: '2024-01-01T00:00:00Z', project_uuid: project,
      chat_messages: [{ uuid: 'm', sender: 'human', text: 'hi' }],
    });
    const f = await tmpFolder({
      'conversations.json': JSON.stringify([conv('k', 'p-known'), conv('u', 'p-unknown')]),
      'projects.json': JSON.stringify([{ uuid: 'p-known', name: 'Garden' }]),
    });
    const r = await claudeReader.read(f);
    expect(r.conversations.map((c) => [c.originalId, c.project])).toEqual([['k', 'Garden'], ['u', 'p-unknown']]);
  });

  it('I4: kinds for conversation skips, notes and duplicates', async () => {
    const f = await tmpFolder({
      'conversations.json': JSON.stringify([
        { uuid: 'nomsg', name: 'n', created_at: '2024-01-01T00:00:00Z', chat_messages: [] },
        { uuid: 'd', name: 'd', created_at: '2024-01-01T00:00:00Z', updated_at: 'garbage', chat_messages: [{ sender: 'human', text: 'a' }] },
        { uuid: 'd', name: 'd', created_at: '2024-01-01T00:00:00Z', chat_messages: [{ sender: 'human', text: 'b' }] },
      ]),
    });
    const r = await claudeReader.read(f);
    expect(r.warnings.map((w) => [w.originalId, w.kind])).toEqual([
      ['nomsg', 'skipped-conversation'],
      ['d', 'note'],
      ['d', 'note'],
    ]);
  });

  it('rejects a non-Claude shape', async () => {
    const f = await tmpFolder({ 'conversations.json': '[{"mapping":{}}]' });
    await expect(claudeReader.read(f)).rejects.toThrow('Conversation files do not look like a Claude export');
  });
});
