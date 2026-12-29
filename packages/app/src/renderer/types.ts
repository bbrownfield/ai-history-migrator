export interface ImportProgressData {
  service: string;
  status: 'received' | 'importing' | 'downloading' | 'done' | 'error' | 'syncing' | 'synced' | 'sync-error';
  filePath?: string;
  counts?: { added: number; updated: number; unchanged: number; skipped: number };
  message?: string;
  syncResult?: { uploaded: number; skipped: number; errors: string[] };
  downloadProgress?: { filename: string; index: number; total: number };
}
