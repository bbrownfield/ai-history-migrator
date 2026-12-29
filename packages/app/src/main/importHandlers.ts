/**
 * Import IPC handlers: start/stop the downloads watcher, run importExport,
 * and stream progress events back to the renderer.
 * Extracted for testability — Electron is injected.
 */

import { startDownloadsWatcher, cloudSyncFolder } from './watcher.js';
import type { WatchEvent } from './watcher.js';
import { pushArchive } from './cloudSync.js';
import type { OAuthToken, SyncResult } from '@ai-history-migrator/core';

export interface WebContentsLike {
  send(channel: string, ...args: unknown[]): void;
}

export interface ImportProgressData {
  service: string;
  status: 'received' | 'importing' | 'downloading' | 'done' | 'error' | 'syncing' | 'synced' | 'sync-error';
  filePath?: string;
  counts?: { added: number; updated: number; unchanged: number; skipped: number };
  message?: string;
  syncResult?: SyncResult;
  downloadProgress?: { filename: string; index: number; total: number };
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

async function runFileImport(
  filePath: string,
  service: string,
  archivePath: string,
  deps: ImportDeps,
): Promise<void> {
  const wc = deps.getWebContents();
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
    wc?.send('import:progress', {
      service,
      status: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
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
