import fs from 'fs';
import path from 'path';
import os from 'node:os';

export interface WatchEvent {
  service: string;
  filePath: string;
}

interface ServicePattern {
  service: string;
  pattern: RegExp;
}

const SERVICE_PATTERNS: ServicePattern[] = [
  // Claude manifest (new multi-file format): manifest-{uuid}-{timestamp}-{hash}-{date}.json
  { service: 'claude', pattern: /^manifest-[0-9a-f-]+-\d+-[0-9a-f]+-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.json$/i },
  // Claude legacy zip (old single-file format)
  { service: 'claude', pattern: /^conversations-\d+\.zip$/ },
  { service: 'chatgpt', pattern: /^conversations.*\.zip$|^chatgpt.*\.zip$/i },
  { service: 'gemini', pattern: /^takeout-.*\.zip$/i },
];

function detectService(filename: string): string | null {
  for (const { service, pattern } of SERVICE_PATTERNS) {
    if (pattern.test(filename)) {
      return service;
    }
  }
  return null;
}

export function startDownloadsWatcher(
  onFile: (event: WatchEvent) => void,
  extraDirs?: string[],
  downloadsDir?: string,
): () => void {
  const resolvedDownloadsDir = downloadsDir ?? path.join(os.homedir(), 'Downloads');
  const allDirs = [resolvedDownloadsDir, ...(extraDirs ?? [])];
  const seen = new Set<string>();
  const watchers: fs.FSWatcher[] = [];

  function tryEmit(dir: string, filename: string): void {
    const filePath = path.join(dir, filename);
    if (seen.has(filePath)) return;
    if (!fs.existsSync(filePath)) return;
    const service = detectService(filename);
    if (!service) return;
    seen.add(filePath);
    onFile({ service, filePath });
  }

  for (const dir of allDirs) {
    if (!fs.existsSync(dir)) continue;

    // Emit for files already present before watching starts.
    try {
      for (const filename of fs.readdirSync(dir)) {
        tryEmit(dir, filename);
      }
    } catch { /* ignore read errors on the dir */ }

    const watcher = fs.watch(dir, (eventType, filename) => {
      if (eventType !== 'rename' || !filename) return;
      tryEmit(dir, filename);
    });

    watchers.push(watcher);
  }

  return () => {
    for (const watcher of watchers) {
      watcher.close();
    }
  };
}

export function cloudSyncFolder(provider: 'google' | 'onedrive' | 'dropbox'): string | null {
  const home = os.homedir();
  if (provider === 'google') {
    return [
      path.join(home, 'Google Drive', 'My Drive'),
      path.join(home, 'Google Drive'),
      path.join(home, 'Drive'),
    ].find(p => fs.existsSync(p)) ?? null;
  }
  if (provider === 'onedrive') {
    return [
      path.join(home, 'OneDrive'),
    ].find(p => fs.existsSync(p)) ?? null;
  }
  if (provider === 'dropbox') {
    return [
      path.join(home, 'Dropbox'),
    ].find(p => fs.existsSync(p)) ?? null;
  }
  return null;
}
