/**
 * Import IPC handlers: start/stop the downloads watcher, run importExport,
 * and stream progress events back to the renderer.
 * Extracted for testability — Electron is injected.
 */

import { startDownloadsWatcher } from './watcher.js';
import type { WatchEvent } from './watcher.js';

export interface WebContentsLike {
  send(channel: string, ...args: unknown[]): void;
}

export interface ImportProgressData {
  service: string;
  status: 'received' | 'importing' | 'done' | 'error';
  filePath?: string;
  counts?: { added: number; updated: number; unchanged: number; skipped: number };
  message?: string;
}

export interface ImportDeps {
  getWebContents: () => WebContentsLike | undefined;
  importExport: (filePath: string, archivePath: string) => Promise<{
    added: number;
    updated: number;
    unchanged: number;
    skipped: number;
  }>;
}

export function createImportHandlers(deps: ImportDeps) {
  let stopWatcher: (() => void) | null = null;

  async function handleStart(archivePath: string, serviceIds: string[]): Promise<void> {
    // Stop any existing watcher
    if (stopWatcher) {
      stopWatcher();
      stopWatcher = null;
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
      } catch (err) {
        const errorData: ImportProgressData = {
          service: event.service,
          status: 'error',
          message: err instanceof Error ? err.message : String(err),
        };
        wc?.send('import:progress', errorData);
      }
    });
  }

  function handleStop(): void {
    if (stopWatcher) {
      stopWatcher();
      stopWatcher = null;
    }
  }

  return { handleStart, handleStop };
}
