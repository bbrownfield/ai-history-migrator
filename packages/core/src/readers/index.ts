import { cp, mkdir, rm, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { openExport } from '../exportFiles.js';
import type { ArchiveStore } from '../store/ArchiveStore.js';
import type { ExportFiles, Reader, ReadWarning, ServiceId } from '../types.js';
import { chatgptReader } from './chatgpt.js';
import { claudeReader } from './claude.js';
import { geminiReader } from './gemini.js';
import { isClaudeManifest, downloadManifestFiles, type FetchFn } from './claudeManifest.js';

/** Detection order: the first reader whose `detect` is true wins. */
export const readers: Reader[] = [chatgptReader, claudeReader, geminiReader];

export function detectReader(files: ExportFiles, readerList: Reader[] = readers): Reader | null {
  return readerList.find((r) => r.detect(files)) ?? null;
}

export interface ImportReport {
  source: ServiceId;
  added: number;
  updated: number;
  unchanged: number;
  /** Conversations kept as stored because the export's copy is older. */
  stale: number;
  /** Conversations not imported: skipped-conversation warnings (by count) plus conversations that failed to store. */
  skipped: number;
  warnings: ReadWarning[];
}

/** UTC `YYYYMMDDTHHmmssZ`. */
function timestamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

/** Copy the export unchanged into a fresh `<archive>/raw/<service>-<timestamp>[-N]/` folder. */
async function copyRaw(path: string, service: ServiceId, store: ArchiveStore, now: Date): Promise<void> {
  const base = `${service}-${timestamp(now)}`;
  let dest = join(store.dir, 'raw', base);
  for (let n = 2; ; n++) {
    try {
      await mkdir(dest);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      dest = join(store.dir, 'raw', `${base}-${n}`);
    }
  }
  const src = resolve(path);
  if ((await stat(src)).isDirectory()) await cp(src, dest, { recursive: true });
  else await cp(src, join(dest, basename(src)));
}

/**
 * Import an export (ZIP, folder or single JSON) into the archive. A conversation
 * that fails to store is counted as skipped with a warning; it never aborts the import.
 * `readerList` exists only so tests can inject fake readers.
 * `fetchFn` is injectable for tests (defaults to global fetch).
 */
export async function importExport(
  path: string,
  store: ArchiveStore,
  readerList: Reader[] = readers,
  fetchFn?: FetchFn,
  onDownloadProgress?: (p: import('./claudeManifest.js').DownloadProgress) => void,
): Promise<ImportReport> {
  // Handle Claude's multi-file manifest format: download all zips then import the
  // conversations zip as a normal export.
  const manifestFiles = await openExport(path);
  if (isClaudeManifest(manifestFiles)) {
    const filename = manifestFiles.list()[0] ?? '';
    let manifestContent: string;
    try {
      manifestContent = await manifestFiles.readText(filename);
    } finally {
      await manifestFiles.close();
    }
    const rawDir = join(store.dir, 'raw', `claude-manifest-${timestamp(new Date())}`);
    let conversationsZip: string;
    try {
      ({ conversationsZip } = await downloadManifestFiles(manifestContent, rawDir, onDownloadProgress, fetchFn));
    } catch (e) {
      await rm(rawDir, { recursive: true, force: true });
      throw e;
    }
    return importExport(conversationsZip, store, readerList, fetchFn);
  }

  const files = manifestFiles;
  try {
    const reader = detectReader(files, readerList);
    if (!reader) throw new Error(`Unrecognised export: ${path}`);
    await copyRaw(path, reader.service, store, new Date());
    const result = await reader.read(files);

    const warnings = [...result.warnings];
    let added = 0;
    let updated = 0;
    let unchanged = 0;
    let stale = 0;
    let failed = 0;
    for (const c of result.conversations) {
      try {
        const { result } = store.upsert(c);
        if (result === 'added') added++;
        else if (result === 'updated') updated++;
        else if (result === 'stale') {
          stale++;
          warnings.push({ kind: 'note', originalId: c.originalId, message: 'Kept newer stored copy; this export is older' });
        } else unchanged++;
      } catch (e) {
        failed++;
        warnings.push({
          kind: 'skipped-conversation',
          originalId: c.originalId,
          message: `Could not store conversation: ${e instanceof Error ? e.message : String(e)}`,
        });
      }
    }
    store.addProfile(result.profile);
    const skipped =
      result.warnings.reduce((n, w) => n + (w.kind === 'skipped-conversation' ? (w.count ?? 1) : 0), 0) + failed;
    store.logImport({
      source: reader.service,
      exportPath: path,
      importedAt: new Date().toISOString(),
      added,
      updated,
      unchanged,
      stale,
      skipped,
    });
    return { source: reader.service, added, updated, unchanged, stale, skipped, warnings };
  } finally {
    await files.close();
  }
}
