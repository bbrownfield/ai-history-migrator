import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { createDrive, parseCheckCode } from '@ai-history-migrator/core';
import type { OAuthToken, PackageManifest } from '@ai-history-migrator/core';

export async function verifyCode(
  expected: string,
  response: string,
): Promise<{ verified: boolean }> {
  return { verified: parseCheckCode(response, expected) };
}

export async function checkCloud(
  outputPath: string,
  cloudInfo: { provider: 'google' | 'onedrive' | 'dropbox'; token: OAuthToken } | null,
): Promise<{ verified: boolean; missing: string[] }> {
  if (!cloudInfo) return { verified: false, missing: [] };

  const manifestPath = join(outputPath, 'manifest.json');
  if (!existsSync(manifestPath)) return { verified: false, missing: [] };

  let manifest: PackageManifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PackageManifest;
  } catch {
    return { verified: false, missing: [] };
  }

  try {
    const drive = createDrive(cloudInfo.provider, cloudInfo.token);
    const remoteFiles = await drive.listFiles('ai-history-migrator');
    const remoteNames = new Set(remoteFiles.map((f) => f.remotePath.split('/').pop() ?? ''));
    const missing = manifest.files.filter((f) => !remoteNames.has(f));
    return { verified: missing.length === 0, missing };
  } catch {
    return { verified: false, missing: [] };
  }
}
