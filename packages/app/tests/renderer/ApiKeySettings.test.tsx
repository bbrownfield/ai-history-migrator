import React from 'react'
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import ApiKeySettings from '../../src/renderer/components/settings/ApiKeySettings'

type ApiKeyStatus = { keySet: boolean; lastFour: string | null; consented: boolean }

function makeDefaultStatuses(): Record<string, ApiKeyStatus> {
  return {
    anthropic: { keySet: false, lastFour: null, consented: false },
    openai: { keySet: false, lastFour: null, consented: false },
    google: { keySet: false, lastFour: null, consented: false },
  }
}

function setupApi(overrides: Partial<typeof window.api> = {}): void {
  const api = {
    loadState: vi.fn(),
    saveState: vi.fn(),
    openExternal: vi.fn(),
    startWatching: vi.fn().mockResolvedValue(undefined),
    stopWatching: vi.fn().mockResolvedValue(undefined),
    onImportProgress: vi.fn().mockReturnValue(() => {}),
    openDirectory: vi.fn().mockResolvedValue(null),
    buildPackage: vi.fn().mockResolvedValue({ outputPath: '', checklist: [] }),
    openOutputFolder: vi.fn().mockResolvedValue(undefined),
    platform: 'linux',
    closeWindow: vi.fn().mockResolvedValue(undefined),
    minimizeWindow: vi.fn().mockResolvedValue(undefined),
    connectCloud: vi.fn().mockResolvedValue({ accountName: 'test', quota: { used: 0, total: 100 } }),
    cloudStatus: vi.fn().mockResolvedValue(null),
    cloudSync: vi.fn().mockResolvedValue({ uploaded: 0, skipped: 0, errors: [] }),
    disconnectCloud: vi.fn().mockResolvedValue(undefined),
    getApiKeySettings: vi.fn().mockResolvedValue(makeDefaultStatuses()),
    setApiKey: vi.fn().mockResolvedValue(undefined),
    clearApiKey: vi.fn().mockResolvedValue(undefined),
    setConsent: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
  Object.defineProperty(window, 'api', { value: api, writable: true, configurable: true })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ApiKeySettings', () => {
  it('renders three provider rows (Anthropic, OpenAI, Google)', async () => {
    setupApi()
    await act(async () => {
      render(<ApiKeySettings />)
    })

    expect(screen.getByText('Anthropic')).toBeTruthy()
    expect(screen.getByText('OpenAI')).toBeTruthy()
    expect(screen.getByText('Google')).toBeTruthy()
  })

  it('each row shows "Not set" initially', async () => {
    setupApi()
    await act(async () => {
      render(<ApiKeySettings />)
    })

    const notSetElements = screen.getAllByText('Not set')
    expect(notSetElements).toHaveLength(3)
  })

  it('typing in input and clicking Save calls setApiKey with correct provider and key value', async () => {
    setupApi()
    await act(async () => {
      render(<ApiKeySettings />)
    })

    const inputs = screen.getAllByPlaceholderText('Paste your API key here')
    // First input is Anthropic
    fireEvent.change(inputs[0], { target: { value: 'sk-ant-test1234' } })

    await act(async () => {
      const saveButtons = screen.getAllByText('Save')
      fireEvent.click(saveButtons[0])
    })

    expect((window.api.setApiKey as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith('anthropic', 'sk-ant-test1234')
  })

  it('after Save, if not consented, ConsentScreen is shown', async () => {
    setupApi()
    await act(async () => {
      render(<ApiKeySettings />)
    })

    const inputs = screen.getAllByPlaceholderText('Paste your API key here')
    fireEvent.change(inputs[0], { target: { value: 'sk-ant-test1234' } })

    await act(async () => {
      const saveButtons = screen.getAllByText('Save')
      fireEvent.click(saveButtons[0])
    })

    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText('Enable AI summaries')).toBeTruthy()
  })

  it('ConsentScreen "I agree" calls setConsent(provider, true) and hides the consent screen', async () => {
    setupApi()
    await act(async () => {
      render(<ApiKeySettings />)
    })

    const inputs = screen.getAllByPlaceholderText('Paste your API key here')
    fireEvent.change(inputs[0], { target: { value: 'sk-ant-test1234' } })

    await act(async () => {
      fireEvent.click(screen.getAllByText('Save')[0])
    })

    // ConsentScreen should be visible
    expect(screen.getByRole('dialog')).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByText('I agree — enable summaries'))
    })

    expect((window.api.setConsent as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith('anthropic', true)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('ConsentScreen "Cancel" calls clearApiKey(provider) and hides the consent screen', async () => {
    setupApi()
    await act(async () => {
      render(<ApiKeySettings />)
    })

    const inputs = screen.getAllByPlaceholderText('Paste your API key here')
    fireEvent.change(inputs[0], { target: { value: 'sk-ant-test1234' } })

    await act(async () => {
      fireEvent.click(screen.getAllByText('Save')[0])
    })

    expect(screen.getByRole('dialog')).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByText('Cancel'))
    })

    expect((window.api.clearApiKey as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith('anthropic')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('if already consented, Save shows "Saved ✓" directly without ConsentScreen', async () => {
    // Mock getApiKeySettings to return consented: true for anthropic
    const consentedStatuses = {
      anthropic: { keySet: true, lastFour: '1234', consented: true },
      openai: { keySet: false, lastFour: null, consented: false },
      google: { keySet: false, lastFour: null, consented: false },
    }
    setupApi({ getApiKeySettings: vi.fn().mockResolvedValue(consentedStatuses) })

    await act(async () => {
      render(<ApiKeySettings />)
    })

    const inputs = screen.getAllByPlaceholderText('Paste your API key here')
    fireEvent.change(inputs[0], { target: { value: 'sk-ant-newkey5678' } })

    await act(async () => {
      fireEvent.click(screen.getAllByText('Save')[0])
    })

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('Saved ✓')).toBeTruthy()
  })

  it('Remove button calls clearApiKey and re-fetches settings', async () => {
    const statuses = {
      anthropic: { keySet: true, lastFour: 'abcd', consented: true },
      openai: { keySet: false, lastFour: null, consented: false },
      google: { keySet: false, lastFour: null, consented: false },
    }
    setupApi({ getApiKeySettings: vi.fn().mockResolvedValue(statuses) })

    await act(async () => {
      render(<ApiKeySettings />)
    })

    const removeBtn = screen.getByText('Remove')
    await act(async () => {
      fireEvent.click(removeBtn)
    })

    expect((window.api.clearApiKey as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith('anthropic')
    expect((window.api.getApiKeySettings as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(2) // once on mount, once after remove
  })

  it('Remove button not shown when key is not set', async () => {
    setupApi()
    await act(async () => {
      render(<ApiKeySettings />)
    })

    expect(screen.queryByText('Remove')).toBeNull()
  })

  it('shows "Active ✓" and last-four when keySet: true and consented: true', async () => {
    const statuses = {
      anthropic: { keySet: true, lastFour: 'wxyz', consented: true },
      openai: { keySet: false, lastFour: null, consented: false },
      google: { keySet: false, lastFour: null, consented: false },
    }
    setupApi({ getApiKeySettings: vi.fn().mockResolvedValue(statuses) })

    await act(async () => {
      render(<ApiKeySettings />)
    })

    expect(screen.getByText(/Active ✓/)).toBeTruthy()
    expect(screen.getByText(/wxyz/)).toBeTruthy()
  })

  it('shows "Key saved — consent required" when keySet: true and consented: false', async () => {
    const statuses = {
      anthropic: { keySet: true, lastFour: 'abcd', consented: false },
      openai: { keySet: false, lastFour: null, consented: false },
      google: { keySet: false, lastFour: null, consented: false },
    }
    setupApi({ getApiKeySettings: vi.fn().mockResolvedValue(statuses) })

    await act(async () => {
      render(<ApiKeySettings />)
    })

    expect(screen.getByText('Key saved — consent required')).toBeTruthy()
  })
})
