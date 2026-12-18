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
  status: 'received' | 'importing' | 'done' | 'error' | 'syncing' | 'synced' | 'sync-error';
  filePath?: string;
  counts?: { added: number; updated: number; unchanged: number; skipped: number };
  message?: string;
  syncResult?: SyncResult;
}

export interface ImportDeps {
  getWebContents: () => WebContentsLike | undefined;
  importExport: (filePath: string, archivePath: string) => Promise<{
    added: number;
    updated: number;
    unchanged: number;
    skipped: number;
  }>;
  getCloudToken: () => { provider: 'google' | 'onedrive' | 'dropbox'; token: OAuthToken } | null;
}

export function createImportHandlers(deps: ImportDeps) {
  let stopWatcher: (() => void) | null = null;

  async function handleStart(archivePath: string, serviceIds: string[]): Promise<void> {
    // Stop any existing watcher
    if (stopWatcher) {
      stopWatcher();
      stopWatcher = null;
    }

    const cloudInfo = deps.getCloudToken();
    const extraDirs: string[] = [];
    if (cloudInfo) {
      const folder = cloudSyncFolder(cloudInfo.provider);
      if (folder) extraDirs.push(folder);
    }

    stopWatcher = startDownloadsWatcher(async (event: WatchEvent) => {
      if (!serviceIds.includes(event.service)) return;

      const wc = deps.getWebContents();

      const receivedData: ImportProgressData = {
        service: event.service,
        status: 'received',
        filePath: event.filePath,
      };
      wc?.send('import:progress', receivedData);

      const importingData: ImportProgressData = {
        service: event.service,
        status: 'importing',
      };
      wc?.send('import:progress', importingData);

      try {
        const counts = await deps.importExport(event.filePath, archivePath);
        const doneData: ImportProgressData = {
          service: event.service,
          status: 'done',
          counts,
        };
        wc?.send('import:progress', doneData);

        // Trigger cloud sync if a provider is connected
        const cloudInfo = deps.getCloudToken();
        if (cloudInfo) {
          const syncingData: ImportProgressData = {
            service: event.service,
            status: 'syncing',
          };
          wc?.send('import:progress', syncingData);

          try {
            const syncResult = await pushArchive(cloudInfo.provider, cloudInfo.token, archivePath);
            const syncedData: ImportProgressData = {
              service: event.service,
              status: 'synced',
              syncResult,
            };
            wc?.send('import:progress', syncedData);
          } catch (syncErr) {
            const syncErrorData: ImportProgressData = {
              service: event.service,
              status: 'sync-error',
              message: syncErr instanceof Error ? syncErr.message : String(syncErr),
            };
            wc?.send('import:progress', syncErrorData);
          }
        }
      } catch (err) {
        const errorData: ImportProgressData = {
          service: event.service,
          status: 'error',
          message: err instanceof Error ? err.message : String(err),
        };
        wc?.send('import:progress', errorData);
      }
    }, extraDirs);
  }

  function handleStop(): void {
    if (stopWatcher) {
      stopWatcher();
      stopWatcher = null;
    }
  }

  return { handleStart, handleStop };
}
