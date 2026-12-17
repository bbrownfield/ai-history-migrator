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
});
