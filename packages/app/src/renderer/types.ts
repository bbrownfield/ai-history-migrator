export interface ImportProgressData {
  service: string;
  status: 'received' | 'importing' | 'done' | 'error';
  filePath?: string;
  counts?: { added: number; updated: number; unchanged: number; skipped: number };
  message?: string;
}
