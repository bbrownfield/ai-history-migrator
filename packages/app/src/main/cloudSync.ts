import { createDrive } from '@ai-history-migrator/core';
import type { OAuthToken, SyncResult } from '@ai-history-migrator/core';
import { readdirSync, statSync, existsSync } from 'fs';
import { join } from 'path';

export async function pushArchive(
  provider: 'google' | 'onedrive' | 'dropbox',
  token: OAuthToken,
  archivePath: string,
): Promise<SyncResult> {
  const drive = createDrive(provider, token);
  const result: SyncResult = { uploaded: 0, skipped: 0, errors: [] };

  // Collect local files: all .md in conversations/ + archive.db
  const localFiles: Array<{ localPath: string; remoteName: string; size: number }> = [];

  const conversationsDir = join(archivePath, 'conversations');
  if (existsSync(conversationsDir)) {
    for (const entry of readdirSync(conversationsDir)) {
      if (entry.endsWith('.md')) {
        const localPath = join(conversationsDir, entry);
        const { size } = statSync(localPath);
        localFiles.push({ localPath, remoteName: entry, size });
      }
    }
  }

  const dbPath = join(archivePath, 'archive.db');
  if (existsSync(dbPath)) {
    const { size } = statSync(dbPath);
    localFiles.push({ localPath: dbPath, remoteName: 'archive.db', size });
  }

  // Get current remote state
  let remoteFiles: Awaited<ReturnType<typeof drive.listFiles>>;
  try {
    remoteFiles = await drive.listFiles('ai-history-migrator');
  } catch (err) {
    result.errors.push(`Failed to list remote files: ${String(err)}`);
    return result;
  }

  const remoteByName = new Map(remoteFiles.map((f) => [f.remotePath, f]));

  // Upload each local file, skipping if same size exists remotely
  for (const { localPath, remoteName, size } of localFiles) {
    const remote = remoteByName.get(remoteName);
    if (remote && remote.size === size) {
      result.skipped++;
      continue;
    }

    try {
      await drive.uploadFile(localPath, remoteName);
      result.uploaded++;
    } catch (err) {
      result.errors.push(`Failed to upload ${remoteName}: ${String(err)}`);
    }
  }

  return result;
}
