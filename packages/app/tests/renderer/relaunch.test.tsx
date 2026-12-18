import React from 'react'
import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react'
import App from '../../src/renderer/App'
import { useStore } from '../../src/renderer/state/store'

// Mock ApiKeySettings to avoid needing window.api.getApiKeySettings in every test
vi.mock('../../src/renderer/components/settings/ApiKeySettings', () => ({
  default: () => <div data-testid="api-key-settings">API Key Settings</div>,
}))

afterEach(async () => {
  await act(async () => {
    cleanup()
  })
  useStore.setState({
    stageStatuses: { 1: 'waiting', 2: 'waiting', 3: 'waiting', 4: 'waiting', 5: 'waiting', 6: 'waiting' },
    activeStage: 1,
    chosenSources: [],
    chosenDest: null,
    archivePath: null,
    verificationSteps: [],
    outputPath: null,
  })
})

function makeApiMock(persistedState: unknown) {
  return {
    loadState: vi.fn().mockResolvedValue(persistedState),
    saveState: vi.fn().mockResolvedValue(undefined),
    platform: 'linux',
    closeWindow: vi.fn().mockResolvedValue(undefined),
    minimizeWindow: vi.fn().mockResolvedValue(undefined),
    openExternal: vi.fn().mockResolvedValue(undefined),
    openDirectory: vi.fn().mockResolvedValue(null),
    startWatching: vi.fn().mockResolvedValue(undefined),
    stopWatching: vi.fn().mockResolvedValue(undefined),
    onImportProgress: vi.fn().mockReturnValue(() => {}),
    buildPackage: vi.fn().mockResolvedValue({ outputPath: '/tmp', checklist: [] }),
    openOutputFolder: vi.fn().mockResolvedValue(undefined),
  }
}

const stateAtStage3 = {
  stageStatuses: { 1: 'done', 2: 'done', 3: 'in-progress', 4: 'waiting', 5: 'waiting', 6: 'waiting' },
  activeStage: 3,
  chosenSources: ['chatgpt'],
  chosenDest: 'claude',
  archivePath: null,
  verificationSteps: [],
  outputPath: null,
}

function setApi(persistedState: unknown) {
  Object.defineProperty(window, 'api', {
    value: makeApiMock(persistedState),
    writable: true,
    configurable: true,
  })
}

describe('re-launch UX', () => {
  it('shows normal dashboard (no welcome screen) when activeStage is 1', async () => {
    setApi(null)
    await act(async () => {
      render(<App />)
    })
    expect(screen.queryByText('Welcome back')).toBeNull()
    expect(screen.getByText('Choose your services')).toBeTruthy()
  })

  it('shows "Welcome back" screen when activeStage > 1 in persisted state', async () => {
    setApi(stateAtStage3)
    await act(async () => {
      render(<App />)
    })
    expect(screen.getByText('Welcome back')).toBeTruthy()
    // Dashboard stage panels should not be visible
    expect(screen.queryByText('Choose your services')).toBeNull()
  })

  it('shows the stage name on the welcome screen', async () => {
    setApi(stateAtStage3)
    await act(async () => {
      render(<App />)
    })
    // Stage 3 is "Collect & import"
    expect(screen.getByText(/Collect & import/)).toBeTruthy()
  })

  it('"Continue" button dismisses the welcome screen and shows the dashboard', async () => {
    setApi(stateAtStage3)
    await act(async () => {
      render(<App />)
    })
    expect(screen.getByText('Welcome back')).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByText('Continue'))
    })

    await waitFor(() => {
      expect(screen.queryByText('Welcome back')).toBeNull()
    })
    // The sidebar should now be visible
    expect(screen.getByText('Choose services')).toBeTruthy()
  })

  it('"Start over" button calls resetDashboard and shows stage 1 dashboard', async () => {
    const mockApi = makeApiMock(stateAtStage3)
    Object.defineProperty(window, 'api', {
      value: mockApi,
      writable: true,
      configurable: true,
    })
    await act(async () => {
      render(<App />)
    })
    expect(screen.getByText('Welcome back')).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByText('Start over'))
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(screen.queryByText('Welcome back')).toBeNull()
    })
    // Store is reset to stage 1
    expect(useStore.getState().activeStage).toBe(1)
    // saveState was called to persist the reset
    expect(mockApi.saveState).toHaveBeenCalled()
    // Dashboard at stage 1 is shown
    expect(screen.getByText('Choose your services')).toBeTruthy()
  })

  it('"Start over" copy includes "Your archive is kept"', async () => {
    setApi(stateAtStage3)
    await act(async () => {
      render(<App />)
    })
    expect(screen.getByText(/Your archive is kept/)).toBeTruthy()
  })
})
