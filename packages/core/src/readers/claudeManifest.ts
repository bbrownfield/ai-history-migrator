import { createWriteStream } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import type { ExportFiles } from '../types.js';

interface ManifestFile {
  batch_index: number;
  export_url: string;
  category: string;
  part: number;
  filename: string;
}

interface ClaudeManifest {
  version: string;
  created_at: string;
  total_files: number;
  data_files: ManifestFile[];
}

const MANIFEST_PATTERN = /^manifest-[0-9a-f-]+-\d+-[0-9a-f]+-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.json$/i;

/** Returns true if the export looks like a Claude download manifest. */
export function isClaudeManifest(files: ExportFiles): boolean {
  const list = files.list();
  if (list.length !== 1) return false;
  const name = list[0] ?? '';
  return MANIFEST_PATTERN.test(name) || (name.startsWith('manifest-') && name.endsWith('.json'));
}

function parseManifest(raw: string): ClaudeManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Claude manifest is not valid JSON.');
  }
  if (
    typeof parsed !== 'object' || parsed === null ||
    !Array.isArray((parsed as Record<string, unknown>).data_files)
  ) {
    throw new Error('File does not look like a Claude export manifest (missing data_files array).');
  }
  return parsed as ClaudeManifest;
}

export interface DownloadProgress {
  filename: string;
  index: number;
  total: number;
}

export type FetchFn = (url: string) => Promise<{ ok: boolean; status: number; body: NodeJS.ReadableStream | null }>;

/** Downloads all files listed in a Claude manifest into destDir.
 *  Returns the local path of the conversations zip (the primary import input). */
export async function downloadManifestFiles(
  manifestContent: string,
  destDir: string,
  onProgress?: (p: DownloadProgress) => void,
  fetchFn?: FetchFn,
): Promise<{ conversationsZip: string; allFiles: string[] }> {
  const manifest = parseManifest(manifestContent);

  await mkdir(destDir, { recursive: true });

  // Save the manifest itself alongside the downloaded files.
  await writeFile(join(destDir, 'manifest.json'), manifestContent, 'utf8');

  const allFiles: string[] = [];
  let conversationsZip: string | null = null;

  for (const file of manifest.data_files) {
    const dest = join(destDir, file.filename);
    onProgress?.({ filename: file.filename, index: file.batch_index, total: manifest.total_files });

    const response = await (fetchFn ?? defaultFetch)(file.export_url);
    if (!response.ok) {
      if (response.status === 410 || response.status === 404) {
        throw new Error(
          `The download link for "${file.filename}" has expired or already been used. ` +
          'Claude export links are single-use and expire after 24 hours. ' +
          'Please request a new export from Claude and import the new manifest.',
        );
      }
      throw new Error(
        `Failed to download "${file.filename}" from Claude (HTTP ${response.status}). ` +
        'Check your internet connection and try again.',
      );
    }
    if (!response.body) throw new Error(`No response body for "${file.filename}".`);

    await pipeline(Readable.from(response.body as AsyncIterable<Uint8Array>), createWriteStream(dest));
    allFiles.push(dest);

    if (file.category === 'conversations') {
      conversationsZip = dest;
    }
  }

  if (!conversationsZip) {
    throw new Error(
      'The Claude manifest does not include a "conversations" file. ' +
      'The export may be incomplete — please request a new export from Claude.',
    );
  }

  return { conversationsZip, allFiles };
}

async function defaultFetch(url: string): Promise<{ ok: boolean; status: number; body: NodeJS.ReadableStream | null }> {
  const response = await fetch(url);
  return {
    ok: response.ok,
    status: response.status,
    body: response.body ? Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]) : null,
  };
}
