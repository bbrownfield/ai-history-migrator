import type { ImportProgressData } from './types';

type ApiKeyStatus = { keySet: boolean; lastFour: string | null; consented: boolean };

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
      checklist: Array<{
        id: string;
        text: string;
        verify: 'auto' | 'code' | 'manual';
        expectedCode?: string;
        archiveId?: string;
        status: 'waiting';
      }>;
      syncResult?: { uploaded: number; skipped: number; errors: string[] };
      syncError?: string;
      summaryWarning?: string;
    }>;
    openOutputFolder: (path: string) => Promise<void>;
    platform: string;
    closeWindow: () => Promise<void>;
    minimizeWindow: () => Promise<void>;
    connectCloud: (provider: string) => Promise<{ accountName: string; quota: { used: number; total: number } }>;
    cloudStatus: (provider: string) => Promise<{ token: unknown; account: string | null } | null>;
    cloudSync: (provider: string, archivePath: string) => Promise<{ uploaded: number; skipped: number; errors: string[] }>;
    disconnectCloud: (provider: string) => Promise<void>;
    getApiKeySettings: () => Promise<Record<string, ApiKeyStatus>>;
    setApiKey: (provider: string, key: string) => Promise<void>;
    clearApiKey: (provider: string) => Promise<void>;
    setConsent: (provider: string, consented: boolean) => Promise<void>;
    verifyCode: (expected: string, response: string) => Promise<{ verified: boolean }>;
    checkCloud: (outputPath: string) => Promise<{ verified: boolean; missing: string[] }>;
    openPath: (filePath: string) => Promise<void>;
    showItemInFolder: (filePath: string) => Promise<void>;
    onUpdateAvailable: (cb: (data: { version: string }) => void) => () => void;
    onUpdateProgress: (cb: (data: { percent: number }) => void) => () => void;
    onUpdateReady: (cb: () => void) => () => void;
    installUpdate: () => Promise<void>;
    getDefaultArchivePath: () => Promise<string>;
    openFile: () => Promise<string | null>;
    importFile: (filePath: string, service: string, archivePath: string) => Promise<void>;
  };
}
