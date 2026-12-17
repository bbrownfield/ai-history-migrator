import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { archiveId, makeCheckCode } from '../src/ids.js';
import { renderConversation } from '../src/render/markdown.js';
import { ArchiveStore } from '../src/store/ArchiveStore.js';
import type { Conversation, ServiceId } from '../src/types.js';
import { LIMITS, writePackage } from '../src/writers/writePackage.js';
import { packParts } from '../src/writers/packParts.js';

let dir: string;
let store: ArchiveStore;
let out: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wp-'));
  store = ArchiveStore.open(join(dir, 'archive'));
  out = join(dir, 'out');
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const NOW = new Date('2024-06-01T12:00:00Z');

function conv(id: string, source: ServiceId, text: string, over: Partial<Conversation> = {}): Conversation {
  const createdAt = over.createdAt ?? '2024-03-12T10:00:00Z';
  return {
    archiveId: archiveId(source, id, createdAt),
    source,
    originalId: id,
    title: `Title ${id}`,
    createdAt,
    updatedAt: createdAt,
    pinned: null,
    project: null,
    messages: [
      { order: 0, role: 'user', text, time: null, model: null, branch: 'main', attachments: [] },
      { order: 1, role: 'assistant', text: 'ok', time: null, model: null, branch: 'main', attachments: [] },
    ],
    ...over,
  };
}
const lines = (n: number, w = 79): string => Array.from({ length: n }, (_, i) => `${String(i).padStart(6, '0')} ${'x'.repeat(w - 8)}`).join('\n');
const readPart = (n: string): string => readFileSync(join(out, 'upload', n), 'utf8');

describe('writePackage', () => {
  test('default sources exclude the destination', async () => {
    const a = conv('a', 'chatgpt', 'hello a');
    const b = conv('b', 'claude', 'hello b');
    store.upsert(a);
    store.upsert(b);
    const m = await writePackage(store, { destination: 'claude', outDir: out, now: NOW });
    expect(m.full).toEqual([a.archiveId]);
    const all = m.files.map(readPart).join('');
    expect(all).toContain(a.archiveId);
    expect(all).not.toContain(b.archiveId);
    expect(m.createdAt).toBe(NOW.toISOString());
    expect(m.masterCheckCode).toBe(makeCheckCode('claude:2024-06-01T12:00:00.000Z:master'));
    expect(JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'))).toEqual(m);
  });

  test('parts respect limits, start with the master code, and a huge thread spans three parts', async () => {
    const big = conv('big', 'chatgpt', lines(11_500)); // ~900k chars
    store.upsert(big);
    const m = await writePackage(store, { destination: 'claude', outDir: out, now: NOW });
    const { maxFiles, maxFileChars } = LIMITS.claude;
    expect(m.files).toEqual(['archive-part-01.md', 'archive-part-02.md', 'archive-part-03.md']);
    expect(m.files.length).toBeLessThanOrEqual(maxFiles);
    const parts = m.files.map(readPart);
    for (const p of parts) {
      expect(p.length).toBeLessThanOrEqual(maxFileChars);
      expect(p.startsWith(`Migration check code: ${m.masterCheckCode}\n`)).toBe(true);
    }
    const cont = `(continued) Archive ID: ${big.archiveId}\n\n`;
    expect(parts[1]!).toContain(cont);
    expect(parts[2]!).toContain(cont);
    const header = (p: string): number => p.indexOf('\n\n') + 2;
    const joined =
      parts[0]!.slice(header(parts[0]!)) +
      parts[1]!.slice(header(parts[1]!) + cont.length) +
      parts[2]!.slice(header(parts[2]!) + cont.length);
    expect(joined).toBe(renderConversation(big));
  });

  test('summaries section holds summarized threads only as summaries', async () => {
    for (let i = 0; i < 5; i++) {
      store.upsert(conv(`c${i}`, 'chatgpt', `UNIQUE${i} ` + lines(3_800), { createdAt: `2024-0${i + 1}-10T10:00:00Z` }));
    }
    const m = await writePackage(store, { destination: 'gemini', outDir: out, now: NOW });
    expect(m.summarized.length).toBeGreaterThan(0);
    expect(m.full.length).toBeGreaterThan(0);
    const all = m.files.map(readPart).join('');
    expect(all).toContain('## Summaries of older conversations');
    const sectionStart = all.indexOf('## Summaries of older conversations');
    for (const id of m.summarized) {
      expect(all.slice(sectionStart)).toContain(`Archive ID: ${id}`);
      expect(all.slice(0, sectionStart)).not.toContain(id);
    }
    const entries = all.slice(sectionStart).split('Archive ID: ').slice(1);
    for (const e of entries) expect(e.length + 'Archive ID: '.length).toBeLessThanOrEqual(600);
    expect(m.files.length).toBeLessThanOrEqual(LIMITS.gemini.maxFiles);
  });

  test('starters, memory and checklist', async () => {
    const p1 = conv('p1', 'chatgpt', 'one', { pinned: true, createdAt: '2024-05-01T00:00:00Z' });
    const p0 = conv('p0', 'claude', 'zero', { pinned: true, createdAt: '2024-01-01T00:00:00Z' });
    store.upsert(p1);
    store.upsert(p0);
    store.upsert(conv('n', 'chatgpt', 'plain'));
    store.addProfile([
      { source: 'chatgpt', kind: 'memory', text: 'Likes oak' },
      { source: 'claude', kind: 'custom_instructions', text: 'Be brief' },
    ]);
    const m = await writePackage(store, { destination: 'gemini', outDir: out, now: NOW });
    expect(m.memoryFile).toBe('memory.txt');
    expect(m.startersFile).toBe('pinned-starters.md');
    expect(m.starters.map((s) => s.archiveId)).toEqual([p0.archiveId, p1.archiveId]);
    const starters = readFileSync(join(out, 'pinned-starters.md'), 'utf8');
    expect(starters.split('\n---\n')).toHaveLength(2);
    for (const s of m.starters) expect(starters).toContain(`reply with exactly ${s.checkCode}`);
    expect(readFileSync(join(out, 'memory.txt'), 'utf8')).toBe(
      'From ChatGPT:\n- Likes oak\n\nFrom Claude:\n- (instructions) Be brief\n',
    );
    const ids = m.checklist.map((s) => s.id);
    expect(ids).toEqual([
      'create-space', 'upload-files', 'import-memory', 'check-archive',
      `starter-${p0.archiveId}`, `pin-${p0.archiveId}`, `starter-${p1.archiveId}`, `pin-${p1.archiveId}`,
    ]);
    expect(m.checklist.find((s) => s.id === 'check-archive')).toMatchObject({ verify: 'code', expectedCode: m.masterCheckCode });
    expect(m.checklist.filter((s) => s.verify === 'manual' && s.id.startsWith('pin-'))).toHaveLength(2);
  });

  test('claude checklist: memory step links import page; no memory means no memory.txt or step', async () => {
    store.upsert(conv('a', 'chatgpt', 'x', { pinned: true }));
    const m = await writePackage(store, { destination: 'claude', outDir: out, now: NOW });
    expect(existsSync(join(out, 'memory.txt'))).toBe(false);
    expect(m.memoryFile).toBeNull();
    expect(m.checklist.some((s) => s.id === 'import-memory')).toBe(false);
    expect(m.checklist.every((s) => !s.text.includes(m.masterCheckCode))).toBe(true);
    store.addProfile([{ source: 'chatgpt', kind: 'memory', text: 'm' }]);
    const out2 = join(dir, 'out2');
    const m2 = await writePackage(store, { destination: 'claude', outDir: out2, now: NOW });
    expect(m2.checklist.find((s) => s.id === 'import-memory')!.text).toContain('https://claude.ai/import-memory');
  });

  test('empty selection', async () => {
    const m = await writePackage(store, { destination: 'claude', outDir: out, now: NOW });
    expect(m.files).toEqual([]);
    expect(m.startersFile).toBeNull();
    expect(existsSync(join(out, 'pinned-starters.md'))).toBe(false);
    expect(m.checklist).toEqual([
      { id: 'nothing-to-migrate', text: 'Nothing to migrate from the selected sources.', verify: 'manual' },
    ]);
    expect(existsSync(join(out, 'manifest.json'))).toBe(true);
    store.addProfile([{ source: 'chatgpt', kind: 'memory', text: 'm' }]);
    const m2 = await writePackage(store, { destination: 'claude', outDir: join(dir, 'o2'), now: NOW });
    expect(m2.checklist.map((s) => s.id)).toEqual(['import-memory']);
  });

  test('refuses a non-empty output folder; accepts an empty one', async () => {
    mkdirSync(out);
    await expect(writePackage(store, { destination: 'claude', outDir: out, now: NOW })).resolves.toBeDefined();
    await expect(writePackage(store, { destination: 'claude', outDir: out, now: NOW })).rejects.toThrow(
      `Output folder is not empty: ${out}`,
    );
    expect(readdirSync(out).length).toBeGreaterThan(0);
  });
});

describe('writePackage budget and edge cases', () => {
  test('total written chars respect the destination budget even with many small messages', async () => {
    const many = (id: string, i: number): Conversation => {
      const c = conv(id, 'chatgpt', 'x'.repeat(40), { createdAt: `2024-0${(i % 9) + 1}-10T10:00:00Z` });
      c.messages = Array.from({ length: 100 }, (_, k) => ({
        order: k, role: k % 2 ? 'assistant' : 'user', text: 'y'.repeat(40), time: '2024-03-12T10:00:00Z',
        model: null, branch: 'main', attachments: [],
      }));
      return c;
    };
    for (let i = 0; i < 300; i++) store.upsert(many(`m${i}`, i));
    const m = await writePackage(store, { destination: 'claude', outDir: out, now: NOW });
    const total = m.files.reduce((n, f) => n + readPart(f).length, 0);
    const { maxTotalChars, maxFiles, maxFileChars } = LIMITS.claude;
    expect(total).toBeLessThanOrEqual(Math.min(maxTotalChars, maxFiles * maxFileChars));
    expect(m.summarized.length).toBeGreaterThan(0);
    expect(m.files.length).toBeLessThanOrEqual(maxFiles);
  });

  test('full and summarized partition the selected conversations', async () => {
    for (let i = 0; i < 5; i++) {
      store.upsert(conv(`c${i}`, 'chatgpt', lines(3_800), { createdAt: `2024-0${i + 1}-10T10:00:00Z` }));
    }
    store.upsert(conv('other', 'gemini', 'not selected'));
    const m = await writePackage(store, { destination: 'gemini', outDir: out, now: NOW });
    const selected = store.list({ sources: ['chatgpt', 'claude'] }).map((c) => c.archiveId).sort();
    expect([...m.full, ...m.summarized].sort()).toEqual(selected);
    expect(m.full.filter((id) => m.summarized.includes(id))).toEqual([]);
  });

  test('outDir that is a file is rejected clearly', async () => {
    writeFileSync(out, 'x');
    await expect(writePackage(store, { destination: 'claude', outDir: out, now: NOW })).rejects.toThrow(
      `Output path is not a folder: ${out}`,
    );
  });

  test('summary title with emoji at the cut point keeps valid surrogate pairs', async () => {
    store.upsert(conv('e', 'chatgpt', 'hi', { title: '😀'.repeat(400), createdAt: '2020-01-01T00:00:00Z' }));
    store.upsert(conv('f', 'chatgpt', lines(11_000)));
    const m = await writePackage(store, { destination: 'gemini', outDir: out, now: NOW });
    for (const f of m.files) expect(readPart(f)).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/);
  });
});

describe('packParts', () => {
  test('rejects a part size too small for header and continuation prefix', () => {
    expect(() => packParts([{ archiveId: 'A', text: 'x' }], 'MIG-AAAAAA', 50)).toThrow(/too small/);
  });

  test('never cuts inside a surrogate pair and loses nothing when there is no newline', () => {
    const text = '😀'.repeat(300);
    const parts = packParts([{ archiveId: 'A', text }], 'MIG-AAAAAA', 400);
    let joined = '';
    for (const p of parts) {
      expect(p.length).toBeLessThanOrEqual(400);
      const body = p.slice(p.indexOf('\n\n') + 2).replace(/^\(continued\) Archive ID: A\n\n/, '');
      expect(/[\ud800-\udbff]$/.test(body)).toBe(false);
      joined += body;
    }
    expect(joined).toBe(text);
  });

  test('a block that does not fit the rest starts a new part when it fits one', () => {
    const parts = packParts([{ archiveId: 'A', text: 'a'.repeat(250) }, { archiveId: 'B', text: 'b'.repeat(250) }], 'MIG-AAAAAA', 400);
    expect(parts).toHaveLength(2);
  });
});
