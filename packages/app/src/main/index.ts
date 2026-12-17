import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { join } from 'path'
import { mkdirSync } from 'fs'
import Store from 'electron-store'
import { createStateHandlers } from './stateHandlers'
import { handleOpenExternal } from './shellHandlers'
import { createImportHandlers } from './importHandlers'
import { importExport as coreImportExport, ArchiveStore, writePackage } from '@ai-history-migrator/core'
import type { ServiceId } from '@ai-history-migrator/core'

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

const store = new Store()
const stateHandlers = createStateHandlers(store as import('./stateHandlers').StateStore)

const importHandlers = createImportHandlers({
  getWebContents: () => BrowserWindow.getAllWindows()[0]?.webContents,
  importExport: async (filePath: string, archivePath: string) => {
    const archiveStore = new ArchiveStore(archivePath)
    const report = await coreImportExport(filePath, archiveStore)
    return {
      added: report.added,
      updated: report.updated,
      unchanged: report.unchanged,
      skipped: report.skipped,
    }
  },
})

ipcMain.handle('state:load', () => stateHandlers.load())
ipcMain.handle('state:save', (_event, state) => { stateHandlers.save(state) })
ipcMain.handle('open-external', (_event, url: string) => { handleOpenExternal(shell, url) })
ipcMain.handle('import:start', (_event, archivePath: string, serviceIds: string[]) => {
  return importHandlers.handleStart(archivePath, serviceIds)
})
ipcMain.handle('import:stop', () => { importHandlers.handleStop() })
ipcMain.handle('dialog:open-directory', async () => {
  const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
  return result.canceled ? null : result.filePaths[0] ?? null
})

ipcMain.handle('win:close', () => { BrowserWindow.getFocusedWindow()?.close() })
ipcMain.handle('win:minimize', () => { BrowserWindow.getFocusedWindow()?.minimize() })

ipcMain.handle('package:build', async (_event, archivePath: string, dest: string) => {
  const outDir = join(archivePath, 'packages', dest)
  mkdirSync(outDir, { recursive: true })
  const archiveStore = new ArchiveStore(archivePath)
  const manifest = await writePackage(archiveStore, {
    destination: dest as ServiceId,
    outDir,
  })
  return {
    outputPath: outDir,
    checklist: manifest.checklist.map((step) => ({
      id: step.id,
      text: step.text,
      autoVerified: step.verify !== 'manual',
    })),
  }
})

app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
