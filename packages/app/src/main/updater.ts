import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { autoUpdater } from 'electron-updater'
import type { BrowserWindow } from 'electron'

const PLACEHOLDER_OWNER = 'placeholder-owner'

/**
 * Reads <resources>/app-update.yml and returns false if the file is absent
 * or if the owner is still the placeholder value.
 */
export function isUpdateConfigured(): boolean {
  try {
    const resourcesPath = process.resourcesPath ?? join(__dirname, '..', '..', '..')
    const configPath = join(resourcesPath, 'app-update.yml')
    const contents = readFileSync(configPath, 'utf8')
    // Simple line-by-line search for `owner: placeholder-owner`
    const ownerMatch = contents.match(/^\s*owner\s*:\s*(.+)$/m)
    if (!ownerMatch) return false
    const owner = ownerMatch[1].trim().replace(/^['"]|['"]$/g, '')
    return owner !== PLACEHOLDER_OWNER && owner.length > 0
  } catch {
    // File absent or unreadable — not configured
    return false
  }
}

/**
 * Wires electron-updater events and schedules a check after a 10-second delay.
 * Call only after `isUpdateConfigured()` returns true.
 */
export function initUpdater(win: BrowserWindow): void {
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.logger = null // suppress verbose logs

  autoUpdater.on('update-available', (info) => {
    win.webContents.send('update:available', { version: info.version })
  })

  autoUpdater.on('download-progress', (progress) => {
    win.webContents.send('update:progress', { percent: Math.round(progress.percent) })
  })

  autoUpdater.on('update-downloaded', () => {
    win.webContents.send('update:ready')
  })

  // Check after a short delay so the window is fully loaded
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch(() => {
      // Network unavailable, no releases, or placeholder config — all ignored silently
    })
  }, 10_000)
}
