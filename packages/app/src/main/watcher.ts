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
  // Claude pattern must come before ChatGPT's broad conversations.* pattern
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
): () => void {
  const downloadsDir = path.join(os.homedir(), 'Downloads');
  const allDirs = [downloadsDir, ...(extraDirs ?? [])];
  const seen = new Set<string>();
  const watchers: fs.FSWatcher[] = [];

  for (const dir of allDirs) {
    if (!fs.existsSync(dir)) continue;

    const watcher = fs.watch(dir, (eventType, filename) => {
      if (eventType !== 'rename' || !filename) return;

      const filePath = path.join(dir, filename);

      if (seen.has(filePath)) return;
      if (!fs.existsSync(filePath)) return;

      const service = detectService(filename);
      if (!service) return;

      seen.add(filePath);
      onFile({ service, filePath });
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
