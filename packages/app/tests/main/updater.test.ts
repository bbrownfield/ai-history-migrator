import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

// Use vi.hoisted so the object is available when the vi.mock factory runs
const mockAutoUpdater = vi.hoisted(() => ({
  autoDownload: false,
  autoInstallOnAppQuit: true,
  logger: undefined as unknown,
  on: vi.fn(),
  checkForUpdates: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('electron-updater', () => ({
  autoUpdater: mockAutoUpdater,
}))

// Mock electron (BrowserWindow is only used as a type here)
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => '/tmp') },
}))

// Import after mocks are set up
import { isUpdateConfigured, initUpdater } from '../../src/main/updater'

// Helper: create a temp dir with an app-update.yml having the given owner value
function makeTempConfig(owner: string): { dir: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'updater-test-'))
  const content = `provider: github\nowner: ${owner}\nrepo: ai-history-migrator\n`
  fs.writeFileSync(path.join(dir, 'app-update.yml'), content, 'utf8')
  return {
    dir,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  }
}

describe('isUpdateConfigured', () => {
  let originalResourcesPath: string | undefined

  beforeEach(() => {
    originalResourcesPath = process.resourcesPath
  })

  afterEach(() => {
    if (originalResourcesPath === undefined) {
      delete (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
    } else {
      process.resourcesPath = originalResourcesPath
    }
  })

  it('returns false when app-update.yml is absent', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'updater-test-empty-'))
    try {
      process.resourcesPath = dir
      expect(isUpdateConfigured()).toBe(false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('returns false when file has owner: placeholder-owner', () => {
    const { dir, cleanup } = makeTempConfig('placeholder-owner')
    try {
      process.resourcesPath = dir
      expect(isUpdateConfigured()).toBe(false)
    } finally {
      cleanup()
    }
  })

  it('returns true when file has a real owner', () => {
    const { dir, cleanup } = makeTempConfig('real-github-user')
    try {
      process.resourcesPath = dir
      expect(isUpdateConfigured()).toBe(true)
    } finally {
      cleanup()
    }
  })
})

describe('initUpdater', () => {
  beforeEach(() => {
    mockAutoUpdater.on.mockClear()
    mockAutoUpdater.checkForUpdates.mockClear()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function makeFakeWindow() {
    return {
      webContents: {
        send: vi.fn(),
      },
    }
  }

  it('registers update-available listener on autoUpdater', () => {
    const win = makeFakeWindow()
    initUpdater(win as never)
    const registeredEvents = mockAutoUpdater.on.mock.calls.map((c) => c[0])
    expect(registeredEvents).toContain('update-available')
  })

  it('registers download-progress listener on autoUpdater', () => {
    const win = makeFakeWindow()
    initUpdater(win as never)
    const registeredEvents = mockAutoUpdater.on.mock.calls.map((c) => c[0])
    expect(registeredEvents).toContain('download-progress')
  })

  it('registers update-downloaded listener on autoUpdater', () => {
    const win = makeFakeWindow()
    initUpdater(win as never)
    const registeredEvents = mockAutoUpdater.on.mock.calls.map((c) => c[0])
    expect(registeredEvents).toContain('update-downloaded')
  })

  it('update-available listener sends update:available IPC with version', () => {
    const win = makeFakeWindow()
    initUpdater(win as never)
    const call = mockAutoUpdater.on.mock.calls.find((c) => c[0] === 'update-available')
    expect(call).toBeDefined()
    // Simulate the event firing
    const handler = call![1] as (info: { version: string }) => void
    handler({ version: '1.2.3' })
    expect(win.webContents.send).toHaveBeenCalledWith('update:available', { version: '1.2.3' })
  })

  it('download-progress listener sends update:progress IPC with rounded percent', () => {
    const win = makeFakeWindow()
    initUpdater(win as never)
    const call = mockAutoUpdater.on.mock.calls.find((c) => c[0] === 'download-progress')
    expect(call).toBeDefined()
    const handler = call![1] as (progress: { percent: number }) => void
    handler({ percent: 42.7 })
    expect(win.webContents.send).toHaveBeenCalledWith('update:progress', { percent: 43 })
  })

  it('update-downloaded listener sends update:ready IPC', () => {
    const win = makeFakeWindow()
    initUpdater(win as never)
    const call = mockAutoUpdater.on.mock.calls.find((c) => c[0] === 'update-downloaded')
    expect(call).toBeDefined()
    const handler = call![1] as () => void
    handler()
    expect(win.webContents.send).toHaveBeenCalledWith('update:ready')
  })

  it('calls checkForUpdates after 10 seconds', () => {
    const win = makeFakeWindow()
    initUpdater(win as never)
    expect(mockAutoUpdater.checkForUpdates).not.toHaveBeenCalled()
    vi.advanceTimersByTime(10_000)
    expect(mockAutoUpdater.checkForUpdates).toHaveBeenCalledTimes(1)
  })
})
