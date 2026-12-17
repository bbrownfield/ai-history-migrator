import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import yauzl from 'yauzl';
import type { ExportFiles } from './types.js';

/**
 * Open an export given as a ZIP, a folder, or a single JSON file.
 * Listed paths use `/` and are relative to the export root.
 */
export async function openExport(path: string): Promise<ExportFiles> {
  const root = resolve(path);
  let info;
  try {
    info = await stat(root);
  } catch {
    throw new Error(`Export not found: ${path}`);
  }
  if (info.isDirectory()) return openFolder(root);
  if (root.toLowerCase().endsWith('.zip')) return openZip(root);
  return openSingleFile(root);
}

function closedError(root: string): Error {
  return new Error(`Export closed: ${root}`);
}

function notInExport(path: string): Error {
  return new Error(`File not in export: ${path}`);
}

async function openSingleFile(root: string): Promise<ExportFiles> {
  const name = basename(root);
  let closed = false;
  return {
    root,
    list: () => [name],
    readText: async (p) => {
      if (closed) throw closedError(root);
      if (p !== name) throw notInExport(p);
      return readFile(root, 'utf8');
    },
    close: async () => {
      closed = true;
    },
  };
}

async function openFolder(root: string): Promise<ExportFiles> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const names = entries
    .filter((e) => e.isFile())
    .map((e) => relative(root, join(e.parentPath, e.name)).split(sep).join('/'));
  const known = new Set(names);
  let closed = false;
  return {
    root,
    list: () => [...names],
    close: async () => {
      closed = true;
    },
    readText: async (p) => {
      if (closed) throw closedError(root);
      const full = resolve(root, p);
      const rel = relative(root, full);
      if (!known.has(p) || rel.startsWith('..') || isAbsolute(rel)) throw notInExport(p);
      return readFile(full, 'utf8');
    },
  };
}

function openZip(root: string): Promise<ExportFiles> {
  return new Promise((resolveOpen, reject) => {
    // autoClose off: the handle stays open so readText can inflate single entries later.
    yauzl.open(root, { lazyEntries: true, autoClose: false }, (err, zip) => {
      if (err) return reject(new Error(`Cannot open ZIP ${root}: ${err.message}`));
      const entries = new Map<string, yauzl.Entry>();
      zip.on('error', (e) => reject(new Error(`Cannot read ZIP ${root}: ${e.message}`)));
      zip.on('entry', (entry: yauzl.Entry) => {
        if (!entry.fileName.endsWith('/')) entries.set(entry.fileName, entry);
        zip.readEntry();
      });
      zip.on('end', () => {
        let closed = false;
        resolveOpen({
          root,
          list: () => [...entries.keys()],
          close: async () => {
            if (closed) return;
            closed = true;
            zip.close();
          },
          readText: (p) =>
            new Promise<string>((res, rej) => {
              if (closed) return rej(closedError(root));
              const entry = entries.get(p);
              if (!entry) return rej(notInExport(p));
              zip.openReadStream(entry, (e, stream) => {
                if (e) return rej(new Error(`Cannot read ${p}: ${e.message}`));
                const chunks: Buffer[] = [];
                stream.on('data', (c: Buffer) => chunks.push(c));
                stream.on('error', rej);
                stream.on('end', () => res(Buffer.concat(chunks).toString('utf8')));
              });
            }),
        });
      });
      zip.readEntry();
    });
  });
}
