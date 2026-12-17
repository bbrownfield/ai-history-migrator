import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { openExport } from '../src/exportFiles.js';
import { GEMINI_SESSION_GAP_MINUTES, geminiReader } from '../src/readers/gemini.js';
import type { ExportFiles } from '../src/types.js';

const fixture = (p: string) => fileURLToPath(new URL(`./fixtures/${p}`, import.meta.url));
const open: ExportFiles[] = [];
const tmps: string[] = [];
async function openFx(p: string) {
  const f = await openExport(fixture(p));
  open.push(f);
  return f;
}
async function tmpExport(relPath: string, content: string) {
  const dir = await mkdtemp(join(tmpdir(), 'gemi-'));
  tmps.push(dir);
  const full = join(dir, relPath);
  await mkdir(join(full, '..'), { recursive: true });
  await writeFile(full, content);
  const f = await openExport(dir);
  open.push(f);
  return f;
}
afterEach(async () => {
  await Promise.all(open.splice(0).map((f) => f.close()));
  await Promise.all(tmps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe('geminiReader.detect', () => {
  it('detects the Gemini fixture', async () => {
    expect(geminiReader.detect(await openFx('gemini'))).toBe(true);
  });
  it('accepts alternative Takeout layouts', async () => {
    expect(geminiReader.detect(await tmpExport('Gemini Apps/MyActivity.json', '[]'))).toBe(true);
    expect(geminiReader.detect(await tmpExport('Takeout/My Activity/Gemini/MyActivity.json', '[]'))).toBe(true);
  });
  it('rejects other layouts and is case-sensitive', async () => {
    expect(geminiReader.detect(await tmpExport('Takeout/My Activity/Search/MyActivity.json', '[]'))).toBe(false);
    expect(geminiReader.detect(await tmpExport('my activity/gemini apps/myactivity.json', '[]'))).toBe(false);
  });
  it('does not detect ChatGPT or Claude fixtures', async () => {
    expect(geminiReader.detect(await openFx('chatgpt/single'))).toBe(false);
    expect(geminiReader.detect(await openFx('chatgpt/split'))).toBe(false);
    expect(geminiReader.detect(await openFx('claude'))).toBe(false);
  });
});

describe('geminiReader.read', () => {
  it('groups fixture exchanges by session gap, oldest first', async () => {
    const r = await geminiReader.read(await openFx('gemini'));
    expect(GEMINI_SESSION_GAP_MINUTES).toBe(30);
    // 10:00 -> 10:30 is exactly 30 minutes (new conversation); 10:30 -> 11:20 is 50; 11:20 -> 11:40 is 20 (joined)
    expect(r.conversations.map((c) => [c.originalId, c.messages.length])).toEqual([
      ['2024-03-11T09:00:00.000Z', 1],
      ['2024-03-12T10:00:00.000Z', 2],
      ['2024-03-12T10:30:00.000Z', 2],
      ['2024-03-12T11:20:00.000Z', 4],
    ]);
  });

  it('starts a new conversation after 30 minutes and joins closer exchanges', async () => {
    const mk = (t: string) => ({ title: `Prompted q${t}`, time: t });
    const f = await tmpExport(
      'Takeout/My Activity/Gemini Apps/MyActivity.json',
      JSON.stringify([
        mk('2024-01-01T11:00:00Z'),
        mk('2024-01-01T10:29:59Z'),
        mk('2024-01-01T10:00:00Z'),
      ]),
    );
    const r = await geminiReader.read(f);
    expect(r.conversations.map((c) => c.messages.length)).toEqual([2, 1]);
    expect(r.conversations[1]!.messages.map((m) => m.text)).toEqual(['q2024-01-01T11:00:00Z']);
  });

  it('converts messages, decodes entities, joins replies, sets metadata', async () => {
    const r = await geminiReader.read(await openFx('gemini'));
    const c = r.conversations[1]!;
    expect(c.source).toBe('gemini');
    expect(c.archiveId).toMatch(/^GEMI-2024-0312-[0-9a-f]{6}$/);
    expect(c.pinned).toBeNull();
    expect(c.project).toBeNull();
    expect(c.title).toBe('Hello Gemini');
    expect(c.createdAt).toBe('2024-03-12T10:00:00.000Z');
    expect(c.updatedAt).toBe('2024-03-12T10:00:00.000Z');
    expect(c.messages.map((m) => [m.order, m.role, m.text, m.branch, m.time])).toEqual([
      [0, 'user', 'Hello Gemini', 'main', '2024-03-12T10:00:00.000Z'],
      [1, 'assistant', 'Hello! How can I help?', 'main', '2024-03-12T10:00:00.000Z'],
    ]);
  });

  it('decodes prompt entities, appends attachments, joins multiple html items', async () => {
    const f = await tmpExport(
      'Takeout/My Activity/Gemini Apps/MyActivity.json',
      JSON.stringify([
        {
          title: 'Prompted Say &quot;hi&quot; &amp; bye, it&#39;s fine',
          time: '2024-03-12T11:40:00.000Z',
          attachedFiles: ['notes.txt'],
          safeHtmlItem: [{ html: '<p>Done &amp; dusted.</p><p>Second.</p>' }, { html: '<ul><li>one</li><li>two</li></ul>' }],
        },
      ]),
    );
    const c = (await geminiReader.read(f)).conversations[0]!;
    expect(c.title).toBe('Say "hi" & bye, it\'s fine');
    const [u, a] = c.messages;
    expect(u!.text).toBe('Say "hi" & bye, it\'s fine\n\n[attachment: notes.txt]');
    expect(u!.attachments).toEqual([{ fileName: 'notes.txt', mimeType: null, archivePath: null }]);
    expect(a!.text).toBe('Done & dusted.\n\nSecond.\n\n* one\n * two');
    expect(a!.attachments).toEqual([]);
  });

  it('gives an exchange with no reply a user message only, without a warning', async () => {
    const r = await geminiReader.read(await openFx('gemini'));
    const c = r.conversations[0]!;
    expect(c.title).toBe('Pending question with no reply');
    expect(c.messages.map((m) => m.role)).toEqual(['user']);
    expect(r.warnings.some((w) => w.message.includes('Pending question'))).toBe(false);
  });

  it('cuts the title to 60 characters', async () => {
    const f = await tmpExport(
      'Takeout/My Activity/Gemini Apps/MyActivity.json',
      JSON.stringify([{ title: `Prompted ${'x'.repeat(100)}`, time: '2024-01-01T00:00:00Z' }]),
    );
    expect((await geminiReader.read(f)).conversations[0]!.title).toBe('x'.repeat(60));
  });

  it('uses first and last exchange times for createdAt and updatedAt', async () => {
    const f = await tmpExport(
      'Takeout/My Activity/Gemini Apps/MyActivity.json',
      JSON.stringify([
        { title: 'Prompted b', time: '2024-01-01T10:20:00Z' },
        { title: 'Prompted a', time: '2024-01-01T10:00:00Z' },
      ]),
    );
    const c = (await geminiReader.read(f)).conversations[0]!;
    expect([c.createdAt, c.updatedAt]).toEqual(['2024-01-01T10:00:00.000Z', '2024-01-01T10:20:00.000Z']);
    expect(c.messages.map((m) => [m.order, m.text])).toEqual([[0, 'a'], [1, 'b']]);
  });

  it('warns on every skipped item and aggregates non-prompt entries', async () => {
    const r = await geminiReader.read(await openFx('gemini'));
    const msgs = r.warnings.map((w) => w.message);
    expect(msgs).toHaveLength(4);
    expect(msgs.filter((m) => /not an object/.test(m))).toHaveLength(1);
    expect(msgs.filter((m) => /no title/.test(m))).toHaveLength(1);
    expect(msgs.filter((m) => /no readable time/.test(m))).toHaveLength(1);
    expect(msgs.filter((m) => /Skipped 2 activity entries/.test(m))).toHaveLength(1);
    expect(r.warnings.every((w) => w.kind === 'skipped-item')).toBe(true);
    expect(r.warnings.find((w) => /Skipped 2 activity/.test(w.message))?.count).toBe(2);
  });

  it('I6: accepts a no-break space after "Prompted"', async () => {
    const f = await tmpExport(
      'Gemini Apps/MyActivity.json',
      JSON.stringify([{ title: 'Prompted\u00a0Hola', time: '2024-01-01T00:00:00Z' }]),
    );
    const r = await geminiReader.read(f);
    expect(r.conversations[0]!.messages[0]!.text).toBe('Hola');
    expect(r.warnings).toEqual([]);
  });

  it('I6: notes when a Takeout with entries yields no recognised prompts', async () => {
    const f = await tmpExport(
      'Gemini Apps/MyActivity.json',
      JSON.stringify([{ title: 'Solicitaste algo', time: '2024-01-01T00:00:00Z' }]),
    );
    const r = await geminiReader.read(f);
    expect(r.conversations).toEqual([]);
    expect(r.warnings.map((w) => w.kind)).toEqual(['skipped-item', 'note']);
    expect(r.warnings[1]!.message).toBe(
      "No Gemini prompts were recognised in this Takeout; it may be in a language this version doesn't support yet.",
    );
    const empty = await geminiReader.read(await tmpExport('Gemini Apps/MyActivity.json', '[]'));
    expect(empty.warnings).toEqual([]);
  });

  it('throws on unparseable or non-array files', async () => {
    await expect(geminiReader.read(await tmpExport('Gemini Apps/MyActivity.json', '{'))).rejects.toThrow(/Cannot parse/);
    await expect(geminiReader.read(await tmpExport('Gemini Apps/MyActivity.json', '{}'))).rejects.toThrow(/not a Gemini/);
  });
});
