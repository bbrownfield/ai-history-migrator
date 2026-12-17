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
  })
}

afterEach(() => {
  cleanup()
  resetStore()
  vi.restoreAllMocks()
})

function makeApi(openDirectoryImpl?: () => Promise<string | null>) {
  return {
    loadState: vi.fn(),
    saveState: vi.fn(),
    openExternal: vi.fn(),
    startWatching: vi.fn().mockResolvedValue(undefined),
    stopWatching: vi.fn().mockResolvedValue(undefined),
    onImportProgress: vi.fn().mockReturnValue(() => {}),
    openDirectory: openDirectoryImpl ?? vi.fn().mockResolvedValue(null),
  }
}

function setupApi(openDirectoryImpl?: () => Promise<string | null>): ReturnType<typeof makeApi> {
  const api = makeApi(openDirectoryImpl)
  Object.defineProperty(window, 'api', {
    value: api,
    writable: true,
    configurable: true,
  })
  return api
}

describe('Stage4Archive', () => {
  it('renders three option cards', () => {
    setupApi()
    render(<Stage4Archive />)

    expect(screen.getByText('This computer only')).toBeTruthy()
    expect(screen.getByText('Cloud drive')).toBeTruthy()
    expect(screen.getByText('Both')).toBeTruthy()
  })

  it('Cloud drive and Both cards are disabled (aria-disabled)', () => {
    setupApi()
    render(<Stage4Archive />)

    const cards = screen.getAllByRole('radio')
    expect(cards).toHaveLength(3)

    const cloudCard = cards.find(
      (c) => c.textContent?.includes('Cloud drive')
    )
    const bothCard = cards.find(
      (c) => c.textContent?.includes('Both') && !c.textContent?.includes('Cloud drive')
    )

    expect(cloudCard?.getAttribute('aria-disabled')).toBe('true')
    expect(bothCard?.getAttribute('aria-disabled')).toBe('true')
  })

  it('"This computer only" can be selected (clicking selects it)', () => {
    setupApi()
    render(<Stage4Archive />)

    const cards = screen.getAllByRole('radio')
    const localCard = cards.find((c) => c.textContent?.includes('This computer only'))
    expect(localCard).toBeTruthy()

    expect(localCard?.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(localCard!)

    expect(localCard?.getAttribute('aria-checked')).toBe('true')
  })

  it('After selecting "This computer only", a "Choose folder" button appears', () => {
    setupApi()
    render(<Stage4Archive />)

    const cards = screen.getAllByRole('radio')
    const localCard = cards.find((c) => c.textContent?.includes('This computer only'))!
    fireEvent.click(localCard)

    expect(screen.getByRole('button', { name: 'Choose folder' })).toBeTruthy()
  })

  it('Clicking "Choose folder" calls window.api.openDirectory()', async () => {
    const api = setupApi()
    render(<Stage4Archive />)

    const cards = screen.getAllByRole('radio')
    const localCard = cards.find((c) => c.textContent?.includes('This computer only'))!
    fireEvent.click(localCard)

    const chooseBtn = screen.getByRole('button', { name: 'Choose folder' })
    await act(async () => {
      fireEvent.click(chooseBtn)
    })

    expect(api.openDirectory).toHaveBeenCalled()
  })

  it('When openDirectory returns a path, the path is shown and stored', async () => {
    setupApi(() => Promise.resolve('/home/user/archive'))
    render(<Stage4Archive />)

    const cards = screen.getAllByRole('radio')
    const localCard = cards.find((c) => c.textContent?.includes('This computer only'))!
    fireEvent.click(localCard)

    const chooseBtn = screen.getByRole('button', { name: 'Choose folder' })
    await act(async () => {
      fireEvent.click(chooseBtn)
    })

    expect(screen.getByText('/home/user/archive')).toBeTruthy()
    expect(useStore.getState().archivePath).toBe('/home/user/archive')
  })

  it('When openDirectory returns null (cancelled), archivePath stays null', async () => {
    setupApi(() => Promise.resolve(null))
    render(<Stage4Archive />)

    const cards = screen.getAllByRole('radio')
    const localCard = cards.find((c) => c.textContent?.includes('This computer only'))!
    fireEvent.click(localCard)

    const chooseBtn = screen.getByRole('button', { name: 'Choose folder' })
    await act(async () => {
      fireEvent.click(chooseBtn)
    })

    expect(useStore.getState().archivePath).toBeNull()
    expect(screen.getByText('No folder chosen')).toBeTruthy()
  })

  it('Continue is disabled when no option selected', () => {
    setupApi()
    render(<Stage4Archive />)

    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(true)
  })

  it('Continue is disabled when option selected but no path chosen', () => {
    setupApi()
    render(<Stage4Archive />)

    const cards = screen.getAllByRole('radio')
    const localCard = cards.find((c) => c.textContent?.includes('This computer only'))!
    fireEvent.click(localCard)

    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(true)
  })

  it('Continue is enabled when option selected AND path chosen; clicking advances to stage 5', async () => {
    setupApi(() => Promise.resolve('/home/user/archive'))
    render(<Stage4Archive />)

    const cards = screen.getAllByRole('radio')
    const localCard = cards.find((c) => c.textContent?.includes('This computer only'))!
    fireEvent.click(localCard)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Choose folder' }))
    })

    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(continueBtn)

    const state = useStore.getState()
    expect(state.stageStatuses[4]).toBe('done')
    expect(state.activeStage).toBe(5)
  })

  it('In read-only mode (stage 4 done), shows path as text and Edit button', () => {
    useStore.setState({
      stageStatuses: {
        1: 'done',
        2: 'done',
        3: 'done',
        4: 'done',
        5: 'waiting',
        6: 'waiting',
      },
      archivePath: '/home/user/my-archive',
    })

    setupApi()
    render(<Stage4Archive />)

    expect(screen.getByText('/home/user/my-archive')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
  })

  it('Edit button resets stage 4 to waiting and clears stages 5-6', () => {
    useStore.setState({
      stageStatuses: {
        1: 'done',
        2: 'done',
        3: 'done',
        4: 'done',
        5: 'done',
        6: 'done',
      },
      archivePath: '/home/user/archive',
    })

    setupApi()
    render(<Stage4Archive />)

    const editBtn = screen.getByRole('button', { name: 'Edit' })
    fireEvent.click(editBtn)

    const state = useStore.getState()
    expect(state.stageStatuses[4]).toBe('waiting')
    expect(state.stageStatuses[5]).toBe('waiting')
    expect(state.stageStatuses[6]).toBe('waiting')
  })
})
