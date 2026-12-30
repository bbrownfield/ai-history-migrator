import { contextBridge, ipcRenderer } from 'electron';
import type { ImportProgressData } from '../main/importHandlers';

contextBridge.exposeInMainWorld('api', {
  loadState: () => ipcRenderer.invoke('state:load'),
  saveState: (state: unknown) => ipcRenderer.invoke('state:save', state),
  openExternal: (url: string) => ipcRenderer.invoke('open-external', url),
  startWatching: (archivePath: string, serviceIds: string[]) =>
    ipcRenderer.invoke('import:start', archivePath, serviceIds),
  stopWatching: () => ipcRenderer.invoke('import:stop'),
  onImportProgress: (cb: (data: ImportProgressData) => void) => {
    ipcRenderer.on('import:progress', (_event, data) => cb(data));
    return () => ipcRenderer.removeAllListeners('import:progress');
  },
  openDirectory: () => ipcRenderer.invoke('dialog:open-directory'),
  buildPackage: (archivePath: string, dest: string) =>
    ipcRenderer.invoke('package:build', archivePath, dest),
  openOutputFolder: (path: string) =>
    ipcRenderer.invoke('open-external', 'file://' + path),
  platform: process.platform,
  closeWindow: () => ipcRenderer.invoke('win:close'),
  minimizeWindow: () => ipcRenderer.invoke('win:minimize'),
  connectCloud: (provider: string) => ipcRenderer.invoke('cloud:connect', provider),
  cloudStatus: (provider: string) => ipcRenderer.invoke('cloud:status', provider),
  cloudSync: (provider: string, archivePath: string) =>
    ipcRenderer.invoke('cloud:sync', provider, archivePath),
  disconnectCloud: (provider: string) => ipcRenderer.invoke('cloud:disconnect', provider),
  getApiKeySettings: () => ipcRenderer.invoke('settings:get'),
  setApiKey: (provider: string, key: string) => ipcRenderer.invoke('settings:set', provider, key),
  clearApiKey: (provider: string) => ipcRenderer.invoke('settings:clear', provider),
  setConsent: (provider: string, consented: boolean) => ipcRenderer.invoke('settings:consent', provider, consented),
  verifyCode: (expected: string, response: string) => ipcRenderer.invoke('verify:code', expected, response),
  checkCloud: (outputPath: string) => ipcRenderer.invoke('verify:check-cloud', outputPath),
  openPath: (filePath: string) => ipcRenderer.invoke('shell:open-path', filePath),
  showItemInFolder: (filePath: string) => ipcRenderer.invoke('shell:show-item-in-folder', filePath),
  onUpdateAvailable: (cb: (data: { version: string }) => void) => {
    ipcRenderer.on('update:available', (_e, d) => cb(d));
    return () => ipcRenderer.removeAllListeners('update:available');
  },
  onUpdateProgress: (cb: (data: { percent: number }) => void) => {
    ipcRenderer.on('update:progress', (_e, d) => cb(d));
    return () => ipcRenderer.removeAllListeners('update:progress');
  },
  onUpdateReady: (cb: () => void) => {
    ipcRenderer.on('update:ready', () => cb());
    return () => ipcRenderer.removeAllListeners('update:ready');
  },
  installUpdate: () => ipcRenderer.invoke('update:install'),
  getDefaultArchivePath: () => ipcRenderer.invoke('app:defaultArchivePath'),
  openFile: () => ipcRenderer.invoke('dialog:open-file'),
  importFile: (filePath: string, service: string, archivePath: string) =>
    ipcRenderer.invoke('import:file', filePath, service, archivePath),
});
