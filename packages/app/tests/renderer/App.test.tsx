import React from 'react'
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react'
import App from '../../src/renderer/App'
import { useStore } from '../../src/renderer/state/store'

// Mock ApiKeySettings to avoid needing window.api.getApiKeySettings in every test
vi.mock('../../src/renderer/components/settings/ApiKeySettings', () => ({
  default: () => <div data-testid="api-key-settings">API Key Settings</div>,
}))

afterEach(() => {
  cleanup()
  useStore.setState({
    stageStatuses: { 1: 'waiting', 2: 'waiting', 3: 'waiting', 4: 'waiting', 5: 'waiting', 6: 'waiting' },
    activeStage: 1,
    chosenSources: [],
    chosenDest: null,
    archivePath: null,
    checklist: [],
    outputPath: null,
  })
})

beforeEach(() => {
  // Mock window.api — loadState returns null so this is a fresh start
  Object.defineProperty(window, 'api', {
    value: {
      loadState: vi.fn().mockResolvedValue(null),
      saveState: vi.fn().mockResolvedValue(undefined),
      platform: 'linux',
      closeWindow: vi.fn().mockResolvedValue(undefined),
      minimizeWindow: vi.fn().mockResolvedValue(undefined),
    },
    writable: true,
    configurable: true,
  })
})

describe('App', () => {
  it('renders without throwing', async () => {
    await act(async () => {
      render(<App />)
    })
  })

  it('renders the stage panel alongside the sidebar after loading', async () => {
    await act(async () => {
      render(<App />)
    })
    // Sidebar is present (stage name visible)
    expect(screen.getByText('Choose services')).toBeTruthy()
    // StagePanel renders stage 1 content by default
    expect(screen.getByText('Choose your services')).toBeTruthy()
  })

  it('header element has the drag class', async () => {
    let container!: HTMLElement
    await act(async () => {
      ;({ container } = render(<App />))
    })
    const header = container.querySelector('.drag-region')
    expect(header).not.toBeNull()
  })

  it('shows window controls on non-darwin platform', async () => {
    await act(async () => {
      render(<App />)
    })
    expect(screen.getByLabelText('Close')).toBeTruthy()
    expect(screen.getByLabelText('Minimise')).toBeTruthy()
  })

  it('does not show window controls on darwin platform', async () => {
    Object.defineProperty(window, 'api', {
      value: {
        loadState: vi.fn().mockResolvedValue(null),
        saveState: vi.fn().mockResolvedValue(undefined),
        platform: 'darwin',
        closeWindow: vi.fn().mockResolvedValue(undefined),
        minimizeWindow: vi.fn().mockResolvedValue(undefined),
      },
      writable: true,
      configurable: true,
    })
    await act(async () => {
      render(<App />)
    })
    expect(screen.queryByLabelText('Close')).toBeNull()
    expect(screen.queryByLabelText('Minimise')).toBeNull()
  })

  it('renders a settings gear icon in the header', async () => {
    await act(async () => {
      render(<App />)
    })
    expect(screen.getByLabelText('Settings')).toBeTruthy()
  })

  it('clicking the gear icon opens the settings panel', async () => {
    await act(async () => {
      render(<App />)
    })
    // Settings panel content should not be visible before clicking (panel is translated off-screen)
    const panel = screen.getByLabelText('Settings panel')
    expect(panel.className).toContain('translate-x-full')

    await act(async () => {
      fireEvent.click(screen.getByLabelText('Settings'))
    })
    expect(panel.className).toContain('translate-x-0')
    expect(screen.getByTestId('api-key-settings')).toBeTruthy()
  })

  it('clicking × in the settings panel closes it', async () => {
    await act(async () => {
      render(<App />)
    })
    // Open panel
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Settings'))
    })
    const panel = screen.getByLabelText('Settings panel')
    expect(panel.className).toContain('translate-x-0')

    // Close panel
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Close settings'))
    })
    expect(panel.className).toContain('translate-x-full')
  })
})
