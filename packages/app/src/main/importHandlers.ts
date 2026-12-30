/**
 * Import IPC handlers: start/stop the downloads watcher, run importExport,
 * and stream progress events back to the renderer.
 * Extracted for testability — Electron is injected.
 */

import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { startDownloadsWatcher, cloudSyncFolder } from './watcher.js';
import type { WatchEvent } from './watcher.js';
import { pushArchive } from './cloudSync.js';
import type { OAuthToken, SyncResult } from '@ai-history-migrator/core';

export interface WebContentsLike {
  send(channel: string, ...args: unknown[]): void;
}

export interface ImportProgressData {
  service: string;
  status: 'received' | 'importing' | 'downloading' | 'done' | 'error' | 'syncing' | 'synced' | 'sync-error' | 'browser-download-required';
  filePath?: string;
  counts?: { added: number; updated: number; unchanged: number; skipped: number };
  message?: string;
  syncResult?: SyncResult;
  downloadProgress?: { filename: string; index: number; total: number };
  downloadUrls?: Array<{ filename: string; url: string; category: string }>;
}

export interface ImportDeps {
  getWebContents: () => WebContentsLike | undefined;
  importExport: (
    filePath: string,
    archivePath: string,
    onDownloadProgress?: (p: { filename: string; index: number; total: number }) => void,
  ) => Promise<{ added: number; updated: number; unchanged: number; skipped: number }>;
  getCloudToken: () => { provider: 'google' | 'onedrive' | 'dropbox'; token: OAuthToken } | null;
}

/** Poll until the file size stops changing. Handles browser still-writing race. */
async function waitUntilFileStable(filePath: string): Promise<void> {
  let lastSize = -1;
  for (let i = 0; i < 20; i++) {
    const info = await stat(filePath).catch(() => null);
    if (!info) return;
    if (info.size === lastSize) return;
    lastSize = info.size;
    await new Promise<void>((r) => setTimeout(r, 300));
  }
}

async function runFileImport(
  filePath: string,
  service: string,
  archivePath: string,
  deps: ImportDeps,
): Promise<void> {
  const wc = deps.getWebContents();
  await waitUntilFileStable(filePath);
  wc?.send('import:progress', { service, status: 'received', filePath });
  wc?.send('import:progress', { service, status: 'importing' });
  try {
    const counts = await deps.importExport(filePath, archivePath, (p) => {
      wc?.send('import:progress', {
        service,
        status: 'downloading',
        downloadProgress: p,
      });
    });
    wc?.send('import:progress', { service, status: 'done', counts });
    const cloudInfo = deps.getCloudToken();
    if (cloudInfo) {
      wc?.send('import:progress', { service, status: 'syncing' });
      try {
        const syncResult = await pushArchive(cloudInfo.provider, cloudInfo.token, archivePath);
        wc?.send('import:progress', { service, status: 'synced', syncResult });
      } catch (syncErr) {
        wc?.send('import:progress', {
          service,
          status: 'sync-error',
          message: syncErr instanceof Error ? syncErr.message : String(syncErr),
        });
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);

    // For manifest files that fail with HTTP 403, the download URLs require Claude
    // authentication. Re-parse the manifest from disk and surface the URLs so the
    // user can open them in their browser (which has session cookies).
    const name = basename(filePath);
    const isManifest = name.startsWith('manifest-') && name.endsWith('.json');
    if (isManifest && message.includes('HTTP 403')) {
      try {
        const raw = await readFile(filePath, 'utf8');
        const parsed = JSON.parse(raw) as {
          data_files?: Array<{ filename: string; export_url: string; category: string }>;
        };
        if (Array.isArray(parsed.data_files)) {
          wc?.send('import:progress', {
            service,
            status: 'browser-download-required',
            downloadUrls: parsed.data_files.map((f) => ({
              filename: f.filename,
              url: f.export_url,
              category: f.category,
            })),
          });
          return;
        }
      } catch { /* fall through to generic error */ }
    }

    wc?.send('import:progress', { service, status: 'error', message });
  }
}

export function createImportHandlers(deps: ImportDeps) {
  let stopWatcher: (() => void) | null = null;

  async function handleStart(archivePath: string, serviceIds: string[]): Promise<void> {
    if (stopWatcher) { stopWatcher(); stopWatcher = null; }

    const cloudInfo = deps.getCloudToken();
    const extraDirs: string[] = [];
    if (cloudInfo) {
      const folder = cloudSyncFolder(cloudInfo.provider);
      if (folder) extraDirs.push(folder);
    }

    stopWatcher = startDownloadsWatcher(async (event: WatchEvent) => {
      if (!serviceIds.includes(event.service)) return;
      await runFileImport(event.filePath, event.service, archivePath, deps);
    }, extraDirs);
  }

  function handleStop(): void {
    if (stopWatcher) { stopWatcher(); stopWatcher = null; }
  }

  async function handleImportFile(filePath: string, service: string, archivePath: string): Promise<void> {
    await runFileImport(filePath, service, archivePath, deps);
  }

  return { handleStart, handleStop, handleImportFile };
}
