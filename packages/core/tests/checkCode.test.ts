import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { archiveId } from '../src/ids.js';
import { parseCheckCode } from '../src/plan/checkCode.js';
import { ArchiveStore } from '../src/store/ArchiveStore.js';
import type { Conversation, ServiceId } from '../src/types.js';
import { writePackage } from '../src/writers/writePackage.js';

// --- parseCheckCode ---

describe('parseCheckCode', () => {
  test('returns true when code appears verbatim', () => {
    expect(parseCheckCode('MIG-A3KPX7', 'MIG-A3KPX7')).toBe(true);
  });

  test('returns true when code is embedded in prose', () => {
    expect(parseCheckCode('Your migration check code is MIG-A3KPX7.', 'MIG-A3KPX7')).toBe(true);
  });

  test('returns true when code appears mid-sentence', () => {
    expect(parseCheckCode('Here is MIG-A3KPX7 as requested.', 'MIG-A3KPX7')).toBe(true);
  });

  test('returns false when code does not match', () => {
    expect(parseCheckCode('MIG-ZZZZZZ', 'MIG-A3KPX7')).toBe(false);
  });

  test('returns false when no MIG- code present', () => {
    expect(parseCheckCode('No code here.', 'MIG-A3KPX7')).toBe(false);
  });

  test('returns false for empty response', () => {
    expect(parseCheckCode('', 'MIG-A3KPX7')).toBe(false);
  });

  test('returns false for empty expected', () => {
    expect(parseCheckCode('MIG-A3KPX7', '')).toBe(false);
  });

  test('uses only the first match when multiple codes present', () => {
    expect(parseCheckCode('MIG-A3KPX7 and also MIG-ZZZZZZ', 'MIG-A3KPX7')).toBe(true);
    expect(parseCheckCode('MIG-ZZZZZZ and also MIG-A3KPX7', 'MIG-A3KPX7')).toBe(false);
  });

  test('is case-sensitive — lowercase does not match', () => {
    expect(parseCheckCode('mig-a3kpx7', 'MIG-A3KPX7')).toBe(false);
  });
});

// --- setup-checklist.md integration ---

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

let dir: string;
let store: ArchiveStore;
let out: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ck-'));
  store = ArchiveStore.open(join(dir, 'archive'));
  out = join(dir, 'out');
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const NOW = new Date('2024-06-01T12:00:00Z');

describe('writePackage — setup-checklist.md', () => {
  test('writes setup-checklist.md alongside manifest.json', async () => {
    store.upsert(conv('c1', 'chatgpt', 'hello world'));
    await writePackage(store, { destination: 'claude', outDir: out, now: NOW });
    expect(existsSync(join(out, 'setup-checklist.md'))).toBe(true);
  });

  test('checklist contains the heading', async () => {
    store.upsert(conv('c1', 'chatgpt', 'hello world'));
    await writePackage(store, { destination: 'claude', outDir: out, now: NOW });
    const text = readFileSync(join(out, 'setup-checklist.md'), 'utf8');
    expect(text).toContain('# Migration setup checklist');
  });

  test('code steps include the re-verify note', async () => {
    store.upsert(conv('c1', 'chatgpt', 'hello world'));
    await writePackage(store, { destination: 'claude', outDir: out, now: NOW });
    const text = readFileSync(join(out, 'setup-checklist.md'), 'utf8');
    expect(text).toContain('Come back to the app and paste');
  });

  test('manual steps use checkbox syntax', async () => {
    store.upsert(conv('c1', 'chatgpt', 'hello world', { pinned: true }));
    await writePackage(store, { destination: 'claude', outDir: out, now: NOW });
    const text = readFileSync(join(out, 'setup-checklist.md'), 'utf8');
    expect(text).toMatch(/- \[ \]/);
  });
});
