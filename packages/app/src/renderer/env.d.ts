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
    buildPackage: (archivePath: string, dest: string) => Promise<{
      outputPath: string;
      checklist: Array<{ id: string; text: string; autoVerified: boolean }>;
    }>;
    openOutputFolder: (path: string) => Promise<void>;
    platform: string;
    closeWindow: () => Promise<void>;
    minimizeWindow: () => Promise<void>;
  };
}
