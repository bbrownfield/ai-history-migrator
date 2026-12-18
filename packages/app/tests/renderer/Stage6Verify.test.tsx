import React from 'react'
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import Stage6Verify from '../../src/renderer/components/stages/Stage6Verify'
import { useStore } from '../../src/renderer/state/store'

const STEPS_MANUAL = [
  { id: 'create-space', text: 'Create a new Project in Claude.', verify: 'manual' as const, status: 'waiting' as const },
  { id: 'upload-files', text: 'Upload the files to the Project.', verify: 'manual' as const, status: 'waiting' as const },
]

const STEPS_MIXED = [
  { id: 'create-space', text: 'Create a new Project in Claude.', verify: 'manual' as const, status: 'waiting' as const },
  { id: 'auto-step', text: 'Auto-verified step.', verify: 'auto' as const, status: 'waiting' as const },
]

function resetStore(): void {
  useStore.setState({
    stageStatuses: {
      1: 'done',
      2: 'done',
      3: 'done',
      4: 'done',
      5: 'done',
      6: 'waiting',
    },
    activeStage: 6,
    chosenSources: ['chatgpt'],
    chosenDest: 'claude',
    archivePath: '/archive',
    verificationSteps: [],
    outputPath: null,
  })
}

beforeEach(() => {
  resetStore()
})

afterEach(() => {
  cleanup()
  resetStore()
})

describe('Stage6Verify', () => {
  it('shows "Complete stage 5 first" when verificationSteps is empty', () => {
    render(<Stage6Verify />)
    expect(screen.getByText('Complete stage 5 first.')).toBeTruthy()
  })

  it('renders one row per step when verificationSteps is populated', () => {
    useStore.setState({ verificationSteps: STEPS_MANUAL })
    render(<Stage6Verify />)
    expect(screen.getByText('Create a new Project in Claude.')).toBeTruthy()
    expect(screen.getByText('Upload the files to the Project.')).toBeTruthy()
  })

  it('manual steps show a green checkmark', () => {
    useStore.setState({ verificationSteps: STEPS_MANUAL })
    render(<Stage6Verify />)
    const checkmarks = screen.getAllByLabelText('done')
    expect(checkmarks).toHaveLength(2)
  })

  it('auto steps show "Verification coming in Plan 4" label', () => {
    useStore.setState({ verificationSteps: STEPS_MIXED })
    render(<Stage6Verify />)
    expect(screen.getByText('Verification coming in Plan 4')).toBeTruthy()
  })

  it('Done button is present and enabled when steps exist', () => {
    useStore.setState({ verificationSteps: STEPS_MANUAL })
    render(<Stage6Verify />)
    const doneBtn = screen.getByRole('button', { name: 'Done' })
    expect(doneBtn).toBeTruthy()
    expect((doneBtn as HTMLButtonElement).disabled).toBe(false)
  })

  it('clicking Done marks stage 6 done', () => {
    useStore.setState({ verificationSteps: STEPS_MANUAL })
    render(<Stage6Verify />)
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(useStore.getState().stageStatuses[6]).toBe('done')
  })

  it('after stage 6 is done, shows a completion summary', () => {
    useStore.setState({ verificationSteps: STEPS_MANUAL, stageStatuses: {
      1: 'done', 2: 'done', 3: 'done', 4: 'done', 5: 'done', 6: 'done',
    }})
    render(<Stage6Verify />)
    expect(screen.getByText('All done!')).toBeTruthy()
  })
})
