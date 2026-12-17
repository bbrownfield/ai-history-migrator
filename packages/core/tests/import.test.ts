import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { archiveId } from '../src/ids.js';
import { detectReader, importExport, readers } from '../src/readers/index.js';
import { ArchiveStore } from '../src/store/ArchiveStore.js';
import type { Conversation, Message, Reader } from '../src/types.js';

let dir: string;
let store: ArchiveStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'import-'));
  store = ArchiveStore.open(join(dir, 'archive'));
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const fx = (...p: string[]) => join(__dirname, 'fixtures', ...p);

test('importing the same export twice adds then reports unchanged', async () => {
  const first = await importExport(fx('chatgpt', 'single'), store);
  expect(first.source).toBe('chatgpt');
  expect(first.added).toBeGreaterThan(0);
  expect(first.unchanged).toBe(0);
  const second = await importExport(fx('chatgpt', 'single'), store);
  expect(second.added).toBe(0);
  expect(second.unchanged).toBe(first.added);
});

test('raw copy is made, and a second one in the same second gets a suffix', async () => {
  await importExport(fx('claude'), store);
  await importExport(fx('claude'), store);
  const raws = readdirSync(join(store.dir, 'raw'));
  expect(raws).toHaveLength(2);
  expect(raws.every((r) => /^claude-\d{8}T\d{6}Z(-\d+)?$/.test(r))).toBe(true);
  expect(existsSync(join(store.dir, 'raw', raws[0]!, 'conversations.json'))).toBe(true);
});

test('single file export is copied into the raw folder by base name', async () => {
  const file = fx('claude', 'conversations.json');
  const report = await importExport(file, store);
  expect(report.source).toBe('claude');
  const raws = readdirSync(join(store.dir, 'raw'));
  expect(existsSync(join(store.dir, 'raw', raws[0]!, 'conversations.json'))).toBe(true);
});

test('unrecognised export rejects with the path', async () => {
  const bad = join(dir, 'bad');
  mkdirSync(bad);
  writeFileSync(join(bad, 'x.txt'), 'hi');
  await expect(importExport(bad, store)).rejects.toThrow(`Unrecognised export: ${bad}`);
  expect(readdirSync(join(store.dir, 'raw'))).toHaveLength(0);
});

test('detectReader follows registry order', () => {
  expect(readers.map((r) => r.service)).toEqual(['chatgpt', 'claude', 'gemini']);
});

test('detectReader returns null when nothing matches', async () => {
  const files = { root: '', list: () => [], readText: async () => '', close: async () => {} };
  expect(detectReader(files)).toBeNull();
});

test('reader warnings appear in the report and count as skipped', async () => {
  const fake: Reader = {
    service: 'claude',
    detect: () => true,
    read: async () => ({ conversations: [], profile: [], warnings: [{ originalId: 'a', message: 'bad' }, { originalId: 'b', message: 'worse' }] }),
  };
  const r = await importExport(fx('claude'), store, [fake]);
  expect(r.skipped).toBe(2);
  expect(r.warnings).toHaveLength(2);
});

test('a conversation that fails to store is skipped and the rest import', async () => {
  const m = (order: number): Message => ({ order, role: 'user', text: 't', time: null, model: null, branch: 'main', attachments: [] });
  const conv = (id: string, messages: Message[]): Conversation => ({
    archiveId: archiveId('claude', id, '2024-03-12T00:00:00Z'),
    source: 'claude',
    originalId: id,
    title: id,
    createdAt: '2024-03-12T00:00:00Z',
    updatedAt: '2024-03-12T00:00:00Z',
    pinned: null,
    project: null,
    messages,
  });
  const fake: Reader = {
    service: 'claude',
    detect: () => true,
    read: async () => ({
      conversations: [conv('good1', [m(0)]), conv('broken', [m(0), m(0)]), conv('good2', [m(0)])],
      profile: [],
      warnings: [],
    }),
  };
  const r = await importExport(fx('claude'), store, [fake]);
  expect(r.added).toBe(2);
  expect(r.skipped).toBe(1);
  expect(r.warnings).toHaveLength(1);
  expect(r.warnings[0]!.originalId).toBe('broken');
  expect(r.warnings[0]!.message).toMatch(/UNIQUE|constraint/i);
});
