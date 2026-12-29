import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import yazl from 'yazl';
import { openExport } from '../src/exportFiles.js';

let dir: string;
const opened: Awaited<ReturnType<typeof openExport>>[] = [];
const track = async (p: string) => { const f = await openExport(p); opened.push(f); return f; };

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'export-files-'));
  await mkdir(join(dir, 'folder', 'a'), { recursive: true });
  await writeFile(join(dir, 'folder', 'top.json'), '{"top":true}');
  await writeFile(join(dir, 'folder', 'a', 'b.json'), '{"b":"héllo 日本"}');
  await writeFile(join(dir, 'single.json'), '[1,2,3]');

  const zip = new yazl.ZipFile();
  zip.addBuffer(Buffer.from('{"b":"zip héllo"}', 'utf8'), 'a/b.json');
  zip.addBuffer(Buffer.from('plain'), 'c.txt');
  zip.addEmptyDirectory('emptydir/');
  zip.end();
  await pipeline(zip.outputStream, createWriteStream(join(dir, 'sample.zip')));
});

afterAll(async () => {
  await Promise.all(opened.map(f => f.close().catch(() => {})));
  await rm(dir, { recursive: true, force: true });
});

describe('openExport', () => {
  it('lists nested files in a folder with / separators and reads them', async () => {
    const files = await track(join(dir, 'folder'));
    expect(files.root).toBe(join(dir, 'folder'));
    expect([...files.list()].sort()).toEqual(['a/b.json', 'top.json']);
    expect(await files.readText('a/b.json')).toBe('{"b":"héllo 日本"}');
  });

  it('lists ZIP entries (no directories) and reads one by path', async () => {
    const files = await track(join(dir, 'sample.zip'));
    expect(files.root).toBe(join(dir, 'sample.zip'));
    expect([...files.list()].sort()).toEqual(['a/b.json', 'c.txt']);
    expect(await files.readText('a/b.json')).toBe('{"b":"zip héllo"}');
    expect(await files.readText('c.txt')).toBe('plain');
    expect(await files.readText('a/b.json')).toBe('{"b":"zip héllo"}');
  });

  it('treats a single .json file as a one-entry export', async () => {
    const files = await track(join(dir, 'single.json'));
    expect(files.list()).toEqual(['single.json']);
    expect(await files.readText('single.json')).toBe('[1,2,3]');
  });

  it('rejects with the path when the export is missing', async () => {
    const missing = join(dir, 'nope.zip');
    await expect(openExport(missing)).rejects.toThrow(missing);
  });

  it('rejects MSMAMARPCRYPT files with a clear Intune message', async () => {
    const magic = Buffer.from([
      0x00, 0x4d, 0x53, 0x4d, 0x41, 0x4d, 0x41, 0x52, 0x50, 0x43, 0x52, 0x59, 0x50, 0x54,
    ]);
    const msmaFile = join(dir, 'manifest-fake.json');
    await writeFile(msmaFile, Buffer.concat([magic, Buffer.alloc(32)]));
    await expect(openExport(msmaFile)).rejects.toThrow('Microsoft Intune');
  });

  it('rejects readText for a path not in the listing, naming it', async () => {
    for (const p of ['folder', 'sample.zip', 'single.json']) {
      const files = await track(join(dir, p));
      await expect(files.readText('not/there.json')).rejects.toThrow('not/there.json');
    }
  });

  it('does not allow reading outside the folder root', async () => {
    const files = await track(join(dir, 'folder'));
    await expect(files.readText('../single.json')).rejects.toThrow('../single.json');
  });

  it('rejects readText after close for every export kind; close is idempotent', async () => {
    for (const p of ['folder', 'sample.zip', 'single.json']) {
      const full = join(dir, p);
      const files = await openExport(full);
      await files.close();
      await files.close();
      await expect(files.readText(files.list()[0] ?? 'x')).rejects.toThrow(`Export closed: ${full}`);
    }
  });
});
