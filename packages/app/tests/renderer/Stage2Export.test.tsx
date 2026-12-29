import React from 'react'
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import Stage2Export from '../../src/renderer/components/stages/Stage2Export'
import { useStore } from '../../src/renderer/state/store'
import { handleOpenExternal } from '../../src/main/shellHandlers'

// Mock window.api.openExternal
const mockOpenExternal = vi.fn()

beforeEach(() => {
  mockOpenExternal.mockReset()
  Object.defineProperty(window, 'api', {
    value: { openExternal: mockOpenExternal },
    writable: true,
    configurable: true,
  })
})

afterEach(() => {
  cleanup()
  useStore.setState({
    stageStatuses: {
      1: 'waiting',
      2: 'waiting',
      3: 'waiting',
      4: 'waiting',
      5: 'waiting',
      6: 'waiting',
    },
    activeStage: 1,
    chosenSources: [],
    chosenDest: null,
    archivePath: null,
  })
})

describe('Stage2Export', () => {
  it('renders one ActionButton per chosen source service plus a disabled Continue button', () => {
    useStore.setState({ chosenSources: ['chatgpt', 'claude'] })
    render(<Stage2Export />)
    const buttons = screen.getAllByRole('button')
    // 2 service buttons + 1 Continue button (disabled until both clicked)
    expect(buttons).toHaveLength(3)
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('button label includes the service name', () => {
    useStore.setState({ chosenSources: ['chatgpt', 'claude', 'gemini'] })
    render(<Stage2Export />)
    expect(screen.getByRole('button', { name: 'Open ChatGPT export page' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Open Claude export page' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Open Gemini export page' })).toBeTruthy()
  })

  it('clicking a button calls window.api.openExternal with the correct URL', () => {
    useStore.setState({ chosenSources: ['chatgpt'] })
    render(<Stage2Export />)
    const btn = screen.getByRole('button', { name: 'Open ChatGPT export page' })
    fireEvent.click(btn)
    expect(mockOpenExternal).toHaveBeenCalledOnce()
    expect(mockOpenExternal).toHaveBeenCalledWith('https://chatgpt.com')
  })

  it('after clicking, the button is replaced by "Export requested" text and Continue enables', () => {
    useStore.setState({ chosenSources: ['chatgpt'] })
    render(<Stage2Export />)
    const btn = screen.getByRole('button', { name: 'Open ChatGPT export page' })
    fireEvent.click(btn)
    expect(screen.queryByRole('button', { name: 'Open ChatGPT export page' })).toBeNull()
    expect(screen.getByText('Export requested')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('renders fallback message when chosenSources is empty', () => {
    useStore.setState({ chosenSources: [] })
    render(<Stage2Export />)
    expect(screen.getByText('No sources selected. Go back to stage 1.')).toBeTruthy()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })
})

describe('handleOpenExternal (IPC handler logic)', () => {
  it('calls shell.openExternal for https:// URLs', () => {
    const mockShell = { openExternal: vi.fn() }
    handleOpenExternal(mockShell, 'https://chatgpt.com')
    expect(mockShell.openExternal).toHaveBeenCalledWith('https://chatgpt.com')
  })

  it('does NOT call shell.openExternal for http:// URLs', () => {
    const mockShell = { openExternal: vi.fn() }
    handleOpenExternal(mockShell, 'http://chatgpt.com')
    expect(mockShell.openExternal).not.toHaveBeenCalled()
  })

  it('does NOT call shell.openExternal for non-string values', () => {
    const mockShell = { openExternal: vi.fn() }
    handleOpenExternal(mockShell, null)
    handleOpenExternal(mockShell, 42)
    expect(mockShell.openExternal).not.toHaveBeenCalled()
  })

  it('does NOT call shell.openExternal for file:// URLs', () => {
    const mockShell = { openExternal: vi.fn() }
    handleOpenExternal(mockShell, 'file:///some/path')
    expect(mockShell.openExternal).not.toHaveBeenCalled()
  })
})
