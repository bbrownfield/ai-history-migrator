import type { ImportProgressData } from './types';

interface Window {
  api: {
    loadState: () => Promise<unknown>;
    saveState: (state: unknown) => Promise<void>;
    openExternal: (url: string) => Promise<void>;
    startWatching: (archivePath: string, serviceIds: string[]) => Promise<void>;
    stopWatching: () => Promise<void>;
    onImportProgress: (cb: (data: ImportProgressData) => void) => () => void;
    openDirectory: () => Promise<string | null>;
  };
}
