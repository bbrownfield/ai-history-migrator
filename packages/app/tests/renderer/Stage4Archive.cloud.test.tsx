import React from 'react'
import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import Stage4Archive from '../../src/renderer/components/stages/Stage4Archive'
import { useStore } from '../../src/renderer/state/store'

function resetStore(): void {
  useStore.setState({
    stageStatuses: {
      1: 'waiting',
      2: 'waiting',
      3: 'waiting',
      4: 'waiting',
      5: 'waiting',
      6: 'waiting',
    },
    activeStage: 4,
    chosenSources: [],
    chosenDest: null,
    archivePath: null,
    cloudProvider: null,
    cloudAccountName: null,
  })
}

afterEach(() => {
  cleanup()
  resetStore()
  vi.restoreAllMocks()
})

type ConnectCloudResult = { accountName: string; quota: { used: number; total: number } }

function makeApi(connectCloudImpl?: () => Promise<ConnectCloudResult>) {
  return {
    loadState: vi.fn(),
    saveState: vi.fn(),
    openExternal: vi.fn(),
    startWatching: vi.fn().mockResolvedValue(undefined),
    stopWatching: vi.fn().mockResolvedValue(undefined),
    onImportProgress: vi.fn().mockReturnValue(() => {}),
    openDirectory: vi.fn().mockResolvedValue(null),
    connectCloud: connectCloudImpl ?? vi.fn().mockResolvedValue({ accountName: 'user@example.com', quota: { used: 100, total: 1000 } }),
    disconnectCloud: vi.fn().mockResolvedValue(undefined),
  }
}

function setupApi(connectCloudImpl?: () => Promise<ConnectCloudResult>): ReturnType<typeof makeApi> {
  const api = makeApi(connectCloudImpl)
  Object.defineProperty(window, 'api', {
    value: api,
    writable: true,
    configurable: true,
  })
  return api
}

function getCards(): HTMLElement[] {
  return screen.getAllByRole('radio')
}

function getCloudCard(): HTMLElement {
  const cards = getCards()
  return cards.find((c) => c.textContent?.includes('Cloud drive'))!
}

function getBothCard(): HTMLElement {
  const cards = getCards()
  return cards.find(
    (c) => c.textContent?.includes('Both') && !c.textContent?.includes('Cloud drive')
  )!
}

describe('Stage4Archive — cloud options', () => {
  it('"Cloud drive" card is now selectable (clicking it selects it, aria-checked true)', () => {
    setupApi()
    render(<Stage4Archive />)

    const cloudCard = getCloudCard()
    expect(cloudCard.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(cloudCard)

    expect(cloudCard.getAttribute('aria-checked')).toBe('true')
  })

  it('"Both" card is now selectable', () => {
    setupApi()
    render(<Stage4Archive />)

    const bothCard = getBothCard()
    expect(bothCard.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(bothCard)

    expect(bothCard.getAttribute('aria-checked')).toBe('true')
  })

  it('Selecting "Cloud drive" shows provider picker (Google Drive, OneDrive, Dropbox)', () => {
    setupApi()
    render(<Stage4Archive />)

    fireEvent.click(getCloudCard())

    expect(screen.getByRole('button', { name: 'Google Drive' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'OneDrive' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Dropbox' })).toBeTruthy()
  })

  it('Selecting a provider then clicking "Connect" calls window.api.connectCloud with google', async () => {
    const api = setupApi()
    render(<Stage4Archive />)

    fireEvent.click(getCloudCard())
    fireEvent.click(screen.getByRole('button', { name: 'Google Drive' }))

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    })

    expect(api.connectCloud).toHaveBeenCalledWith('google')
  })

  it('Selecting OneDrive then clicking Connect calls connectCloud with onedrive', async () => {
    const api = setupApi()
    render(<Stage4Archive />)

    fireEvent.click(getCloudCard())
    fireEvent.click(screen.getByRole('button', { name: 'OneDrive' }))

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    })

    expect(api.connectCloud).toHaveBeenCalledWith('onedrive')
  })

  it('Selecting Dropbox then clicking Connect calls connectCloud with dropbox', async () => {
    const api = setupApi()
    render(<Stage4Archive />)

    fireEvent.click(getCloudCard())
    fireEvent.click(screen.getByRole('button', { name: 'Dropbox' }))

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    })

    expect(api.connectCloud).toHaveBeenCalledWith('dropbox')
  })

  it('Shows spinner ("Opening browser…") while connectCloud is pending', async () => {
    let resolveConnect!: (val: ConnectCloudResult) => void
    const pendingPromise = new Promise<ConnectCloudResult>((res) => { resolveConnect = res })

    setupApi(() => pendingPromise)
    render(<Stage4Archive />)

    fireEvent.click(getCloudCard())
    fireEvent.click(screen.getByRole('button', { name: 'Google Drive' }))

    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    })

    expect(screen.getByText('Opening browser…')).toBeTruthy()

    // cleanup pending promise
    await act(async () => {
      resolveConnect({ accountName: 'a@b.com', quota: { used: 0, total: 1000 } })
      await pendingPromise
    })
  })

  it('On success: shows account name, hides provider picker', async () => {
    setupApi(() => Promise.resolve({ accountName: 'alice@gmail.com', quota: { used: 50, total: 100 } }))
    render(<Stage4Archive />)

    fireEvent.click(getCloudCard())
    fireEvent.click(screen.getByRole('button', { name: 'Google Drive' }))

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    })

    expect(screen.getByText('alice@gmail.com')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Google Drive' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'OneDrive' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Dropbox' })).toBeNull()
  })

  it('On error: shows error message and "Try again" button', async () => {
    setupApi(() => Promise.reject(new Error('OAuth timed out')))
    render(<Stage4Archive />)

    fireEvent.click(getCloudCard())
    fireEvent.click(screen.getByRole('button', { name: 'Google Drive' }))

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    })

    expect(screen.getByText('OAuth timed out')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('"Try again" resets to provider picker', async () => {
    setupApi(() => Promise.reject(new Error('failed')))
    render(<Stage4Archive />)

    fireEvent.click(getCloudCard())
    fireEvent.click(screen.getByRole('button', { name: 'Google Drive' }))

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    })

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(screen.getByRole('button', { name: 'Google Drive' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'OneDrive' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Dropbox' })).toBeTruthy()
  })

  it('Continue disabled when "Cloud drive" selected but not connected', () => {
    setupApi()
    render(<Stage4Archive />)

    fireEvent.click(getCloudCard())

    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(true)
  })

  it('Continue enabled when "Cloud drive" selected and connected', async () => {
    setupApi(() => Promise.resolve({ accountName: 'a@b.com', quota: { used: 0, total: 1000 } }))
    render(<Stage4Archive />)

    fireEvent.click(getCloudCard())
    fireEvent.click(screen.getByRole('button', { name: 'Google Drive' }))

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    })

    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(false)
  })

  it('"Both" shows local picker AND cloud picker', () => {
    setupApi()
    render(<Stage4Archive />)

    fireEvent.click(getBothCard())

    expect(screen.getByRole('button', { name: 'Choose folder' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Google Drive' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'OneDrive' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Dropbox' })).toBeTruthy()
  })

  it('"Both" Continue disabled if only cloud connected (no local path)', async () => {
    setupApi(() => Promise.resolve({ accountName: 'a@b.com', quota: { used: 0, total: 1000 } }))
    render(<Stage4Archive />)

    fireEvent.click(getBothCard())
    fireEvent.click(screen.getByRole('button', { name: 'Google Drive' }))

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    })

    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(true)
  })

  it('"Both" Continue disabled if only local path (no cloud)', async () => {
    const api = setupApi()
    api.openDirectory = vi.fn().mockResolvedValue('/home/user/archive')
    render(<Stage4Archive />)

    fireEvent.click(getBothCard())

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Choose folder' }))
    })

    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(true)
  })

  it('"Both" Continue enabled when both local path and cloud connected', async () => {
    const api = setupApi(() => Promise.resolve({ accountName: 'a@b.com', quota: { used: 0, total: 1000 } }))
    api.openDirectory = vi.fn().mockResolvedValue('/home/user/archive')
    render(<Stage4Archive />)

    fireEvent.click(getBothCard())

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Choose folder' }))
    })

    fireEvent.click(screen.getByRole('button', { name: 'Google Drive' }))

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    })

    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(false)
  })
})
