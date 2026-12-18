import React from 'react'
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'
import Stage6Verify from '../../src/renderer/components/stages/Stage6Verify'
import { useStore } from '../../src/renderer/state/store'
import type { VerificationStep } from '../../src/renderer/state/types'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const STEP_MANUAL: VerificationStep = {
  id: 'create-space',
  text: 'Create a new Project in Claude.',
  verify: 'manual',
  status: 'waiting',
}

const STEP_CODE: VerificationStep = {
  id: 'check-archive',
  text: 'Ask the Project: "What is my migration check code?"',
  verify: 'code',
  expectedCode: 'MIG-ABC123',
  status: 'waiting',
}

const STEP_AUTO: VerificationStep = {
  id: 'cloud-sync',
  text: 'Archive written to cloud drive.',
  verify: 'auto',
  status: 'waiting',
}

function makeApi(overrides: Partial<typeof window.api> = {}) {
  return {
    loadState: vi.fn(),
    saveState: vi.fn(),
    openExternal: vi.fn().mockResolvedValue(undefined),
    startWatching: vi.fn().mockResolvedValue(undefined),
    stopWatching: vi.fn().mockResolvedValue(undefined),
    onImportProgress: vi.fn().mockReturnValue(() => {}),
    openDirectory: vi.fn().mockResolvedValue(null),
    buildPackage: vi.fn().mockResolvedValue({ outputPath: '/tmp', checklist: [] }),
    openOutputFolder: vi.fn().mockResolvedValue(undefined),
    verifyCode: vi.fn().mockResolvedValue({ verified: false }),
    checkCloud: vi.fn().mockResolvedValue({ verified: false, missing: [] }),
    openPath: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

function setupApi(overrides: Partial<typeof window.api> = {}) {
  Object.defineProperty(window, 'api', {
    value: makeApi(overrides),
    writable: true,
    configurable: true,
  })
  return window.api as ReturnType<typeof makeApi>
}

function resetStore() {
  useStore.setState({
    stageStatuses: { 1: 'done', 2: 'done', 3: 'done', 4: 'done', 5: 'done', 6: 'waiting' },
    activeStage: 6,
    chosenSources: ['chatgpt'],
    chosenDest: 'claude',
    archivePath: '/archive',
    verificationSteps: [],
    outputPath: '/archive/packages/claude',
  })
}

beforeEach(() => {
  resetStore()
  setupApi()
})

afterEach(() => {
  cleanup()
  resetStore()
  vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

describe('Stage6Verify — empty', () => {
  it('shows "Complete stage 5 first." when verificationSteps is empty', () => {
    render(<Stage6Verify />)
    expect(screen.getByText('Complete stage 5 first.')).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------
// Manual steps
// ---------------------------------------------------------------------------

describe('Stage6Verify — manual steps', () => {
  it('renders the step text', () => {
    useStore.setState({ verificationSteps: [STEP_MANUAL] })
    render(<Stage6Verify />)
    expect(screen.getByText(STEP_MANUAL.text)).toBeTruthy()
  })

  it('renders a checkbox for a manual step', () => {
    useStore.setState({ verificationSteps: [STEP_MANUAL] })
    render(<Stage6Verify />)
    expect(screen.getByRole('checkbox')).toBeTruthy()
  })

  it('checking the checkbox calls setStepVerified', () => {
    useStore.setState({ verificationSteps: [STEP_MANUAL] })
    render(<Stage6Verify />)
    fireEvent.click(screen.getByRole('checkbox'))
    expect(useStore.getState().verificationSteps[0]!.status).toBe('verified')
  })

  it('verified manual step shows "Re-verify" link, not checkbox', () => {
    useStore.setState({
      verificationSteps: [{ ...STEP_MANUAL, status: 'verified' }],
    })
    render(<Stage6Verify />)
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.getByText('Re-verify')).toBeTruthy()
  })

  it('clicking Re-verify resets the step to waiting', () => {
    useStore.setState({
      verificationSteps: [{ ...STEP_MANUAL, status: 'verified' }],
    })
    render(<Stage6Verify />)
    fireEvent.click(screen.getByText('Re-verify'))
    expect(useStore.getState().verificationSteps[0]!.status).toBe('waiting')
  })
})

// ---------------------------------------------------------------------------
// Code steps
// ---------------------------------------------------------------------------

describe('Stage6Verify — code steps', () => {
  it('renders a paste area for a code step', () => {
    useStore.setState({ verificationSteps: [STEP_CODE] })
    render(<Stage6Verify />)
    expect(screen.getByLabelText('Paste AI response')).toBeTruthy()
  })

  it('Verify button is disabled when textarea is empty', () => {
    useStore.setState({ verificationSteps: [STEP_CODE] })
    render(<Stage6Verify />)
    const btn = screen.getByRole('button', { name: 'Verify' }) as HTMLButtonElement
    expect(btn.disabled).toBe(true)
  })

  it('Verify button is enabled once text is entered', () => {
    useStore.setState({ verificationSteps: [STEP_CODE] })
    render(<Stage6Verify />)
    fireEvent.change(screen.getByLabelText('Paste AI response'), {
      target: { value: 'Your code is MIG-ABC123.' },
    })
    const btn = screen.getByRole('button', { name: 'Verify' }) as HTMLButtonElement
    expect(btn.disabled).toBe(false)
  })

  it('correct code → step becomes verified', async () => {
    setupApi({ verifyCode: vi.fn().mockResolvedValue({ verified: true }) })
    useStore.setState({ verificationSteps: [STEP_CODE] })
    render(<Stage6Verify />)
    fireEvent.change(screen.getByLabelText('Paste AI response'), {
      target: { value: 'Your code is MIG-ABC123.' },
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    })
    expect(useStore.getState().verificationSteps[0]!.status).toBe('verified')
    expect(screen.getByText('Verified ✓')).toBeTruthy()
  })

  it('wrong code → error message shown', async () => {
    setupApi({ verifyCode: vi.fn().mockResolvedValue({ verified: false }) })
    useStore.setState({ verificationSteps: [STEP_CODE] })
    render(<Stage6Verify />)
    fireEvent.change(screen.getByLabelText('Paste AI response'), {
      target: { value: 'No code here.' },
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    })
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText('Code not found — try again')).toBeTruthy()
    expect(useStore.getState().verificationSteps[0]!.status).toBe('waiting')
  })

  it('verified code step shows "Verified ✓" and "Re-verify" link', () => {
    useStore.setState({
      verificationSteps: [{ ...STEP_CODE, status: 'verified' }],
    })
    render(<Stage6Verify />)
    expect(screen.getByText('Verified ✓')).toBeTruthy()
    expect(screen.getByText('Re-verify')).toBeTruthy()
  })

  it('Re-verify on code step resets status to waiting', () => {
    useStore.setState({
      verificationSteps: [{ ...STEP_CODE, status: 'verified' }],
    })
    render(<Stage6Verify />)
    fireEvent.click(screen.getByText('Re-verify'))
    expect(useStore.getState().verificationSteps[0]!.status).toBe('waiting')
    expect(screen.getByLabelText('Paste AI response')).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------
// Auto steps
// ---------------------------------------------------------------------------

describe('Stage6Verify — auto steps', () => {
  it('calls checkCloud on mount for auto steps', async () => {
    const checkCloud = vi.fn().mockResolvedValue({ verified: false, missing: [] })
    setupApi({ checkCloud })
    useStore.setState({ verificationSteps: [STEP_AUTO] })

    await act(async () => {
      render(<Stage6Verify />)
    })

    expect(checkCloud).toHaveBeenCalledWith('/archive/packages/claude')
  })

  it('auto step verified → setStepVerified called', async () => {
    setupApi({ checkCloud: vi.fn().mockResolvedValue({ verified: true, missing: [] }) })
    useStore.setState({ verificationSteps: [STEP_AUTO] })

    await act(async () => {
      render(<Stage6Verify />)
    })

    await waitFor(() => {
      expect(useStore.getState().verificationSteps[0]!.status).toBe('verified')
    })
  })

  it('auto step failure shows error and Retry button', async () => {
    setupApi({ checkCloud: vi.fn().mockResolvedValue({ verified: false, missing: ['file.md'] }) })
    useStore.setState({ verificationSteps: [STEP_AUTO] })

    await act(async () => {
      render(<Stage6Verify />)
    })

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeTruthy()
    })
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------
// Stage auto-advance
// ---------------------------------------------------------------------------

describe('Stage6Verify — stage auto-advance', () => {
  it('stage 6 moves to "verified" when all steps are verified', async () => {
    useStore.setState({
      verificationSteps: [
        { ...STEP_MANUAL, status: 'verified' },
        { ...STEP_CODE, status: 'verified' },
      ],
    })

    await act(async () => {
      render(<Stage6Verify />)
    })

    await waitFor(() => {
      expect(useStore.getState().stageStatuses[6]).toBe('verified')
    })
  })

  it('shows "All steps verified" banner when all steps are verified', async () => {
    useStore.setState({
      verificationSteps: [{ ...STEP_MANUAL, status: 'verified' }],
    })

    await act(async () => {
      render(<Stage6Verify />)
    })

    await waitFor(() => {
      expect(screen.getByText('All steps verified ✓')).toBeTruthy()
    })
  })

  it('stage 6 stays waiting when some steps are unverified', async () => {
    useStore.setState({
      verificationSteps: [STEP_MANUAL, { ...STEP_CODE, status: 'verified' }],
    })

    await act(async () => {
      render(<Stage6Verify />)
    })

    expect(useStore.getState().stageStatuses[6]).toBe('waiting')
  })
})
