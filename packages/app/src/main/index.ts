import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { join } from 'path'
import * as net from 'net'
import Store from 'electron-store'
import { createStateHandlers } from './stateHandlers'
import { handleOpenExternal } from './shellHandlers'
import { createImportHandlers } from './importHandlers'
import { startOAuthFlow, exchangeGoogleCode, exchangeOneDriveCode, exchangeDropboxCode } from './oauth'
import { pushArchive } from './cloudSync'
import { importExport as coreImportExport, ArchiveStore, createDrive } from '@ai-history-migrator/core'
import type { OAuthToken } from '@ai-history-migrator/core'
import { handlePackageBuild } from './packageBuildHandler.js'
import { verifyCode, checkCloud } from './verifyHandlers.js'
import { initUpdater, isUpdateConfigured } from './updater.js'
import { google } from 'googleapis'

function createWindow(): BrowserWindow {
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
  return mainWindow
}

const store = new Store()
const stateHandlers = createStateHandlers(store as import('./stateHandlers').StateStore)

function getStoredCloudToken(): { provider: 'google' | 'onedrive' | 'dropbox'; token: OAuthToken } | null {
  for (const provider of ['google', 'onedrive', 'dropbox'] as const) {
    const token = store.get(`cloud.${provider}.token`, null) as OAuthToken | null
    if (token) return { provider, token }
  }
  return null
}

const importHandlers = createImportHandlers({
  getWebContents: () => BrowserWindow.getAllWindows()[0]?.webContents,
  importExport: async (filePath: string, archivePath: string, onDownloadProgress?) => {
    const archiveStore = ArchiveStore.open(archivePath)
    const report = await coreImportExport(filePath, archiveStore, undefined, undefined, onDownloadProgress)
    return {
      added: report.added,
      updated: report.updated,
      unchanged: report.unchanged,
      skipped: report.skipped,
    }
  },
  getCloudToken: getStoredCloudToken,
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

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => resolve(port))
    })
    srv.on('error', reject)
  })
}

ipcMain.handle('cloud:connect', async (_event, provider: string) => {
  const port = await findFreePort()
  const redirectUri = `http://localhost:${port}/callback`

  let authUrl: string
  let token: OAuthToken

  if (provider === 'onedrive') {
    const clientId = process.env['ONEDRIVE_CLIENT_ID'] ?? ''
    authUrl = `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=${encodeURIComponent(clientId)}&scope=${encodeURIComponent('Files.ReadWrite.AppFolder offline_access')}&response_type=code&redirect_uri=${encodeURIComponent(redirectUri)}`
    const code = await startOAuthFlow(authUrl, port)
    token = await exchangeOneDriveCode(code, redirectUri)
  } else if (provider === 'dropbox') {
    const appKey = process.env['DROPBOX_APP_KEY'] ?? ''
    authUrl = `https://www.dropbox.com/oauth2/authorize?client_id=${encodeURIComponent(appKey)}&response_type=code&redirect_uri=${encodeURIComponent(redirectUri)}&token_access_type=offline`
    const code = await startOAuthFlow(authUrl, port)
    token = await exchangeDropboxCode(code, redirectUri)
  } else {
    // Google (default)
    const oauth2Client = new google.auth.OAuth2(
      process.env['GOOGLE_CLIENT_ID'],
      process.env['GOOGLE_CLIENT_SECRET'],
      redirectUri,
    )
    authUrl = oauth2Client.generateAuthUrl({
      scope: [
        'https://www.googleapis.com/auth/drive.file',
        'https://www.googleapis.com/auth/userinfo.email',
      ],
      access_type: 'offline',
    })
    const code = await startOAuthFlow(authUrl, port)
    token = await exchangeGoogleCode(code, redirectUri)
  }

  store.set(`cloud.${provider}.token`, token)

  const drive = createDrive(provider as 'google' | 'onedrive' | 'dropbox', token)
  const accountName = await drive.getAccountName()
  const quota = await drive.getQuota()

  store.set(`cloud.${provider}.account`, accountName)

  return { accountName, quota }
})

ipcMain.handle('cloud:status', (_event, provider: string) => {
  const token = store.get(`cloud.${provider}.token`, null) as OAuthToken | null
  const account = store.get(`cloud.${provider}.account`, null) as string | null
  if (!token) return null
  return { token, account }
})

ipcMain.handle('cloud:sync', async (_event, provider: string, archivePath: string) => {
  const token = store.get(`cloud.${provider}.token`, null) as OAuthToken | null
  if (!token) throw new Error(`No token stored for provider ${provider}`)
  return await pushArchive(provider as 'google' | 'onedrive' | 'dropbox', token, archivePath)
})

ipcMain.handle('cloud:disconnect', (_event, provider: string) => {
  store.delete(`cloud.${provider}.token`)
  store.delete(`cloud.${provider}.account`)
})

// --- AI summary API key settings ---

const AI_PROVIDERS = ['anthropic', 'openai', 'google'] as const
type AiProvider = typeof AI_PROVIDERS[number]

ipcMain.handle('settings:get', () => {
  const result: Record<string, { keySet: boolean; lastFour: string | null; consented: boolean }> = {}
  for (const provider of AI_PROVIDERS) {
    const key = store.get(`ai.${provider}.key`, null) as string | null
    const consented = store.get(`ai.${provider}.consented`, false) as boolean
    result[provider] = {
      keySet: key !== null && key.length > 0,
      lastFour: key !== null && key.length > 0 ? key.slice(-4) : null,
      consented,
    }
  }
  return result
})

ipcMain.handle('settings:set', (_event, provider: string, key: string) => {
  store.set(`ai.${provider}.key`, key)
})

ipcMain.handle('settings:clear', (_event, provider: string) => {
  store.delete(`ai.${provider}.key`)
  store.delete(`ai.${provider}.consented`)
})

ipcMain.handle('settings:consent', (_event, provider: string, consented: boolean) => {
  store.set(`ai.${provider}.consented`, consented)
})

ipcMain.handle('package:build', async (_event, archivePath: string, dest: string) => {
  return handlePackageBuild(archivePath, dest, {
    getAiKey: (p) => store.get(`ai.${p}.key`) as string | undefined,
    getAiConsent: (p) => (store.get(`ai.${p}.consented`) as boolean | undefined) ?? false,
    getCloudToken: getStoredCloudToken,
  })
})

ipcMain.handle('verify:code', (_event, expected: string, response: string) => {
  return verifyCode(expected, response)
})

ipcMain.handle('verify:check-cloud', (_event, outputPath: string) => {
  return checkCloud(outputPath, getStoredCloudToken())
})

ipcMain.handle('shell:open-path', async (_event, filePath: string) => {
  await shell.openPath(filePath)
})

ipcMain.handle('shell:show-item-in-folder', (_event, filePath: string) => {
  shell.showItemInFolder(filePath)
})

ipcMain.handle('app:defaultArchivePath', async () => {
  const { mkdir } = await import('node:fs/promises')
  const p = join(app.getPath('documents'), 'AI History Archive')
  await mkdir(p, { recursive: true })
  return p
})

ipcMain.handle('dialog:open-file', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [
      { name: 'Exports', extensions: ['zip', 'json'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  })
  return result.canceled ? null : result.filePaths[0] ?? null
})

ipcMain.handle('import:file', (_event, filePath: string, service: string, archivePath: string) => {
  return importHandlers.handleImportFile(filePath, service, archivePath)
})

ipcMain.handle('update:install', () => {
  const { autoUpdater } = require('electron-updater')
  autoUpdater.quitAndInstall()
})

app.whenReady().then(() => {
  const win = createWindow()
  if (isUpdateConfigured()) initUpdater(win)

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
