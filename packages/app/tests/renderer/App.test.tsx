import React from 'react'
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, act } from '@testing-library/react'
import App from '../../src/renderer/App'
import { useStore } from '../../src/renderer/state/store'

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
})
