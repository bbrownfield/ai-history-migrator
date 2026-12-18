import React from 'react'
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react'
import Stage5Wire from '../../src/renderer/components/stages/Stage5Wire'
import { useStore } from '../../src/renderer/state/store'

const CHECKLIST = [
  { id: 'create-space', text: 'Create a new Project in Claude.', verify: 'manual' as const, status: 'waiting' as const },
  { id: 'upload-files', text: 'Upload the files to the Project.', verify: 'manual' as const, status: 'waiting' as const },
]

const DEFAULT_RESULT = {
  outputPath: '/archive/packages/claude',
  checklist: CHECKLIST,
}

function resetStore(): void {
  useStore.setState({
    stageStatuses: {
      1: 'done',
      2: 'done',
      3: 'done',
      4: 'done',
      5: 'waiting',
      6: 'waiting',
    },
    activeStage: 5,
    chosenSources: ['chatgpt'],
    chosenDest: 'claude',
    archivePath: '/archive',
  })
}

function makeApi(buildPackageImpl?: () => Promise<typeof DEFAULT_RESULT>) {
  return {
    loadState: vi.fn(),
    saveState: vi.fn(),
    openExternal: vi.fn().mockResolvedValue(undefined),
    startWatching: vi.fn().mockResolvedValue(undefined),
    stopWatching: vi.fn().mockResolvedValue(undefined),
    onImportProgress: vi.fn().mockReturnValue(() => {}),
    openDirectory: vi.fn().mockResolvedValue(null),
    buildPackage: buildPackageImpl ?? vi.fn().mockResolvedValue(DEFAULT_RESULT),
    openOutputFolder: vi.fn().mockResolvedValue(undefined),
    openPath: vi.fn().mockResolvedValue(undefined),
  }
}

function setupApi(buildPackageImpl?: () => Promise<typeof DEFAULT_RESULT>): ReturnType<typeof makeApi> {
  const api = makeApi(buildPackageImpl)
  Object.defineProperty(window, 'api', {
    value: api,
    writable: true,
    configurable: true,
  })
  return api
}

beforeEach(() => {
  resetStore()
})

afterEach(() => {
  cleanup()
  resetStore()
  vi.restoreAllMocks()
})

describe('Stage5Wire', () => {
  it('shows spinner while buildPackage is pending', async () => {
    // Never resolves during this test
    let resolvePromise!: (v: typeof DEFAULT_RESULT) => void
    const pending = new Promise<typeof DEFAULT_RESULT>((resolve) => {
      resolvePromise = resolve
    })
    setupApi(() => pending)

    render(<Stage5Wire />)

    expect(screen.getByText('Preparing your files…')).toBeTruthy()

    // cleanup
    resolvePromise(DEFAULT_RESULT)
  })

  it('renders checklist items after buildPackage resolves', async () => {
    setupApi()

    render(<Stage5Wire />)

    await waitFor(() => {
      expect(screen.getByText('Create a new Project in Claude.')).toBeTruthy()
      expect(screen.getByText('Upload the files to the Project.')).toBeTruthy()
    })
  })

  it('Continue is disabled until all items are checked', async () => {
    setupApi()

    render(<Stage5Wire />)

    await waitFor(() => {
      expect(screen.getByText('Create a new Project in Claude.')).toBeTruthy()
    })

    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(true)
  })

  it('Checking all items enables Continue', async () => {
    setupApi()

    render(<Stage5Wire />)

    await waitFor(() => {
      expect(screen.getByText('Create a new Project in Claude.')).toBeTruthy()
    })

    const checkboxes = screen.getAllByRole('checkbox')
    for (const cb of checkboxes) {
      fireEvent.click(cb)
    }

    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(false)
  })

  it('Clicking Continue sets stage 5 done and advances to stage 6', async () => {
    setupApi()

    render(<Stage5Wire />)

    await waitFor(() => {
      expect(screen.getByText('Create a new Project in Claude.')).toBeTruthy()
    })

    const checkboxes = screen.getAllByRole('checkbox')
    for (const cb of checkboxes) {
      fireEvent.click(cb)
    }

    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    fireEvent.click(continueBtn)

    const state = useStore.getState()
    expect(state.stageStatuses[5]).toBe('done')
    expect(state.activeStage).toBe(6)
  })

  it('"Open output folder" button calls openOutputFolder with the returned path', async () => {
    const api = setupApi()

    render(<Stage5Wire />)

    await waitFor(() => {
      expect(screen.getByText('Open output folder')).toBeTruthy()
    })

    fireEvent.click(screen.getByText('Open output folder'))

    expect(api.openOutputFolder).toHaveBeenCalledWith('/archive/packages/claude')
  })

  it('"Open setup checklist" button calls openPath with the checklist path', async () => {
    const api = setupApi()

    render(<Stage5Wire />)

    await waitFor(() => {
      expect(screen.getByText('Open setup checklist')).toBeTruthy()
    })

    fireEvent.click(screen.getByText('Open setup checklist'))

    expect(api.openPath).toHaveBeenCalledWith('/archive/packages/claude/setup-checklist.md')
  })

  it('shows error message when buildPackage rejects', async () => {
    setupApi(() => Promise.reject(new Error('build failed')))

    render(<Stage5Wire />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeTruthy()
      expect(screen.getByText('build failed')).toBeTruthy()
    })
  })

  it('"Retry" button re-triggers buildPackage', async () => {
    let callCount = 0
    const buildPackageFn = vi.fn().mockImplementation(() => {
      callCount++
      if (callCount === 1) return Promise.reject(new Error('first fail'))
      return Promise.resolve(DEFAULT_RESULT)
    })
    const api = makeApi()
    api.buildPackage = buildPackageFn
    Object.defineProperty(window, 'api', {
      value: api,
      writable: true,
      configurable: true,
    })

    render(<Stage5Wire />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
    })

    expect(buildPackageFn).toHaveBeenCalledTimes(1)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    })

    expect(buildPackageFn).toHaveBeenCalledTimes(2)

    await waitFor(() => {
      expect(screen.getByText('Create a new Project in Claude.')).toBeTruthy()
    })
  })

  it('In read-only mode (stage 5 done), shows items read-only without active checkboxes', () => {
    // Set stage 5 to done and pre-populate the checklist by rendering in done state
    useStore.setState({
      stageStatuses: {
        1: 'done',
        2: 'done',
        3: 'done',
        4: 'done',
        5: 'done',
        6: 'waiting',
      },
      activeStage: 5,
      chosenSources: ['chatgpt'],
      chosenDest: 'claude',
      archivePath: '/archive',
    })

    setupApi()
    render(<Stage5Wire />)

    // In read-only mode, no Continue button and no Retry button
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()

    // The YourTurnCard title should still be visible
    expect(screen.getByText('Wire up your destination')).toBeTruthy()
  })
})
