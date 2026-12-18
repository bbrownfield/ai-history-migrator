import React from 'react'
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import Stage3Collect from '../../src/renderer/components/stages/Stage3Collect'
import { useStore } from '../../src/renderer/state/store'
import type { ImportProgressData } from '../../src/renderer/types'

type ProgressCallback = (data: ImportProgressData) => void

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
    activeStage: 3,
    chosenSources: [],
    chosenDest: null,
    archivePath: '/tmp/archive',
    cloudProvider: null,
    cloudAccountName: null,
  })
}

afterEach(() => {
  cleanup()
  resetStore()
  vi.restoreAllMocks()
})

function makeApi(onImportProgressImpl?: (cb: ProgressCallback) => () => void) {
  return {
    loadState: vi.fn(),
    saveState: vi.fn(),
    openExternal: vi.fn(),
    startWatching: vi.fn().mockResolvedValue(undefined),
    stopWatching: vi.fn().mockResolvedValue(undefined),
    onImportProgress: onImportProgressImpl ?? vi.fn().mockReturnValue(() => {}),
  }
}

describe('Stage3Collect', () => {
  it('renders one row per chosen source', () => {
    useStore.setState({ chosenSources: ['chatgpt', 'claude'] })
    Object.defineProperty(window, 'api', {
      value: makeApi(),
      writable: true,
      configurable: true,
    })

    render(<Stage3Collect />)

    expect(screen.getByText('ChatGPT')).toBeTruthy()
    expect(screen.getByText('Claude')).toBeTruthy()
  })

  it('each row starts in waiting state', () => {
    useStore.setState({ chosenSources: ['chatgpt', 'gemini'] })
    Object.defineProperty(window, 'api', {
      value: makeApi(),
      writable: true,
      configurable: true,
    })

    render(<Stage3Collect />)

    const waitingTexts = screen.getAllByText('Waiting for export…')
    expect(waitingTexts).toHaveLength(2)
  })

  it('row updates to done when onImportProgress fires with done status', async () => {
    useStore.setState({ chosenSources: ['chatgpt'] })

    let capturedCb: ProgressCallback | null = null
    const api = makeApi((cb) => {
      capturedCb = cb
      return () => {}
    })

    Object.defineProperty(window, 'api', {
      value: api,
      writable: true,
      configurable: true,
    })

    render(<Stage3Collect />)

    // Simulate receiving done progress
    act(() => {
      capturedCb?.({
        service: 'chatgpt',
        status: 'done',
        counts: { added: 42, updated: 3, unchanged: 10, skipped: 0 },
      })
    })

    expect(screen.getByText('Imported: 42 added, 3 updated')).toBeTruthy()
  })

  it('row shows spinner when status is importing', async () => {
    useStore.setState({ chosenSources: ['chatgpt'] })

    let capturedCb: ProgressCallback | null = null
    const api = makeApi((cb) => {
      capturedCb = cb
      return () => {}
    })

    Object.defineProperty(window, 'api', {
      value: api,
      writable: true,
      configurable: true,
    })

    render(<Stage3Collect />)

    act(() => {
      capturedCb?.({ service: 'chatgpt', status: 'importing' })
    })

    expect(screen.getByText('Importing…')).toBeTruthy()
  })

  it('Continue is disabled until all sources are done', async () => {
    useStore.setState({ chosenSources: ['chatgpt', 'claude'] })

    let capturedCb: ProgressCallback | null = null
    const api = makeApi((cb) => {
      capturedCb = cb
      return () => {}
    })

    Object.defineProperty(window, 'api', {
      value: api,
      writable: true,
      configurable: true,
    })

    render(<Stage3Collect />)

    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(true)

    // Only one done
    act(() => {
      capturedCb?.({
        service: 'chatgpt',
        status: 'done',
        counts: { added: 1, updated: 0, unchanged: 0, skipped: 0 },
      })
    })

    expect((continueBtn as HTMLButtonElement).disabled).toBe(true)

    // Both done
    act(() => {
      capturedCb?.({
        service: 'claude',
        status: 'done',
        counts: { added: 2, updated: 0, unchanged: 0, skipped: 0 },
      })
    })

    expect((continueBtn as HTMLButtonElement).disabled).toBe(false)
  })

  it('Continue enabled when all done; clicking it marks stage 3 done and advances', async () => {
    useStore.setState({ chosenSources: ['chatgpt'] })

    let capturedCb: ProgressCallback | null = null
    const api = makeApi((cb) => {
      capturedCb = cb
      return () => {}
    })

    Object.defineProperty(window, 'api', {
      value: api,
      writable: true,
      configurable: true,
    })

    render(<Stage3Collect />)

    act(() => {
      capturedCb?.({
        service: 'chatgpt',
        status: 'done',
        counts: { added: 5, updated: 0, unchanged: 0, skipped: 0 },
      })
    })

    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(continueBtn)

    const state = useStore.getState()
    expect(state.stageStatuses[3]).toBe('done')
    expect(state.activeStage).toBe(4)
  })

  it('calls startWatching on mount with archivePath and chosenSources', () => {
    useStore.setState({ chosenSources: ['chatgpt', 'gemini'], archivePath: '/tmp/my-archive' })

    const api = makeApi()
    Object.defineProperty(window, 'api', {
      value: api,
      writable: true,
      configurable: true,
    })

    render(<Stage3Collect />)

    expect(api.startWatching).toHaveBeenCalledWith('/tmp/my-archive', ['chatgpt', 'gemini'])
  })

  it('calls stopWatching on unmount', () => {
    useStore.setState({ chosenSources: ['chatgpt'] })

    const api = makeApi()
    Object.defineProperty(window, 'api', {
      value: api,
      writable: true,
      configurable: true,
    })

    const { unmount } = render(<Stage3Collect />)
    unmount()

    expect(api.stopWatching).toHaveBeenCalled()
  })

  it('shows read-only summary when stage 3 is already done', () => {
    useStore.setState({
      chosenSources: ['chatgpt'],
      stageStatuses: {
        1: 'done',
        2: 'done',
        3: 'done',
        4: 'waiting',
        5: 'waiting',
        6: 'waiting',
      },
    })

    const api = makeApi()
    Object.defineProperty(window, 'api', {
      value: api,
      writable: true,
      configurable: true,
    })

    render(<Stage3Collect />)

    expect(screen.getByText('All exports imported.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
    // Should not start watching when already done
    expect(api.startWatching).not.toHaveBeenCalled()
  })

  it('sync row not shown when cloudProvider is null', async () => {
    useStore.setState({ chosenSources: ['chatgpt'], cloudProvider: null })

    let capturedCb: ProgressCallback | null = null
    const api = makeApi((cb) => {
      capturedCb = cb
      return () => {}
    })

    Object.defineProperty(window, 'api', {
      value: api,
      writable: true,
      configurable: true,
    })

    render(<Stage3Collect />)

    // Simulate import done then syncing
    act(() => {
      capturedCb?.({
        service: 'chatgpt',
        status: 'done',
        counts: { added: 5, updated: 0, unchanged: 0, skipped: 0 },
      })
    })

    act(() => {
      capturedCb?.({ service: 'chatgpt', status: 'syncing' })
    })

    expect(screen.queryByText(/Syncing to/)).toBeNull()
  })

  it('sync row appears with spinner when cloudProvider is set and status is syncing', async () => {
    useStore.setState({ chosenSources: ['chatgpt'], cloudProvider: 'google' })

    let capturedCb: ProgressCallback | null = null
    const api = makeApi((cb) => {
      capturedCb = cb
      return () => {}
    })

    Object.defineProperty(window, 'api', {
      value: api,
      writable: true,
      configurable: true,
    })

    render(<Stage3Collect />)

    act(() => {
      capturedCb?.({
        service: 'chatgpt',
        status: 'done',
        counts: { added: 3, updated: 0, unchanged: 0, skipped: 0 },
      })
    })

    act(() => {
      capturedCb?.({ service: 'chatgpt', status: 'syncing' })
    })

    expect(screen.getByText('Syncing to Google Drive…')).toBeTruthy()
  })

  it('sync row updates to Synced when synced event received', async () => {
    useStore.setState({ chosenSources: ['chatgpt'], cloudProvider: 'google' })

    let capturedCb: ProgressCallback | null = null
    const api = makeApi((cb) => {
      capturedCb = cb
      return () => {}
    })

    Object.defineProperty(window, 'api', {
      value: api,
      writable: true,
      configurable: true,
    })

    render(<Stage3Collect />)

    act(() => {
      capturedCb?.({
        service: 'chatgpt',
        status: 'synced',
        syncResult: { uploaded: 7, skipped: 2, errors: [] },
      })
    })

    expect(screen.getByText('Synced (7 uploaded, 2 skipped)')).toBeTruthy()
  })

  it('sync row shows error message when sync-error event received', async () => {
    useStore.setState({ chosenSources: ['chatgpt'], cloudProvider: 'google' })

    let capturedCb: ProgressCallback | null = null
    const api = makeApi((cb) => {
      capturedCb = cb
      return () => {}
    })

    Object.defineProperty(window, 'api', {
      value: api,
      writable: true,
      configurable: true,
    })

    render(<Stage3Collect />)

    act(() => {
      capturedCb?.({ service: 'chatgpt', status: 'sync-error', message: 'Token expired' })
    })

    expect(screen.getByText('Sync failed: Token expired')).toBeTruthy()
  })
})
