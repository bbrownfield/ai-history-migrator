import React from 'react'
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import Stage1Choose from '../../src/renderer/components/stages/Stage1Choose'
import { useStore } from '../../src/renderer/state/store'
import { all } from '../../src/renderer/services/index'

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

describe('Stage1Choose', () => {
  it('renders all registered services as checkbox options (sources) and radio options (dest)', () => {
    render(<Stage1Choose />)
    const services = all()
    const checkboxes = screen.getAllByRole('checkbox')
    const radios = screen.getAllByRole('radio')
    expect(checkboxes).toHaveLength(services.length)
    expect(radios).toHaveLength(services.length)
    for (const service of services) {
      // Each service name appears at least twice (checkbox label + radio label)
      const matches = screen.getAllByText(service.name)
      expect(matches.length).toBeGreaterThanOrEqual(2)
    }
  })

  it('selecting a dest radio removes that service from sources', () => {
    // Start with chatgpt as a source
    useStore.setState({ chosenSources: ['chatgpt'], chosenDest: null })
    render(<Stage1Choose />)
    // Select chatgpt as dest via its radio
    const radios = screen.getAllByRole('radio')
    const chatgptRadio = radios.find((r) => (r as HTMLInputElement).value === 'chatgpt')!
    fireEvent.click(chatgptRadio)
    // chatgpt should no longer be in sources
    expect(useStore.getState().chosenSources).not.toContain('chatgpt')
    expect(useStore.getState().chosenDest).toBe('chatgpt')
  })

  it('checking a source checkbox for the current dest clears the dest', () => {
    // Start with chatgpt as dest, no sources
    useStore.setState({ chosenSources: [], chosenDest: 'chatgpt' })
    render(<Stage1Choose />)
    // Check chatgpt as a source
    const checkboxes = screen.getAllByRole('checkbox')
    const chatgptCheckbox = checkboxes[0] // first service is chatgpt
    fireEvent.click(chatgptCheckbox)
    // chosenDest should be cleared
    expect(useStore.getState().chosenDest).toBeNull()
    expect(useStore.getState().chosenSources).toContain('chatgpt')
  })

  it('"Continue" is disabled when no sources are selected', () => {
    useStore.setState({ chosenSources: [], chosenDest: 'claude' })
    render(<Stage1Choose />)
    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(true)
  })

  it('"Continue" is disabled when no dest is selected', () => {
    useStore.setState({ chosenSources: ['chatgpt'], chosenDest: null })
    render(<Stage1Choose />)
    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(true)
  })

  it('"Continue" is enabled with a valid selection (sources and dest with no overlap)', () => {
    useStore.setState({ chosenSources: ['chatgpt'], chosenDest: 'claude' })
    render(<Stage1Choose />)
    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    expect((continueBtn as HTMLButtonElement).disabled).toBe(false)
  })

  it('clicking "Continue" sets stage 1 done and activeStage to 2', () => {
    useStore.setState({ chosenSources: ['chatgpt'], chosenDest: 'claude' })
    render(<Stage1Choose />)
    const continueBtn = screen.getByRole('button', { name: 'Continue' })
    fireEvent.click(continueBtn)
    expect(useStore.getState().stageStatuses[1]).toBe('done')
    expect(useStore.getState().activeStage).toBe(2)
  })

  it('in read-only mode (stage 1 done) shows choices as text, not inputs', () => {
    useStore.setState({
      stageStatuses: {
        1: 'done',
        2: 'waiting',
        3: 'waiting',
        4: 'waiting',
        5: 'waiting',
        6: 'waiting',
      },
      chosenSources: ['chatgpt'],
      chosenDest: 'claude',
    })
    render(<Stage1Choose />)
    // No checkboxes or radios in read-only mode
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
    // Shows chosen service names as text
    expect(screen.getByText('ChatGPT')).toBeTruthy()
    expect(screen.getByText('Claude')).toBeTruthy()
    // Shows Edit button
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy()
  })

  it('clicking "Edit" in read-only mode resets stage 1 to waiting and clears stages 2–6', () => {
    useStore.setState({
      stageStatuses: {
        1: 'done',
        2: 'done',
        3: 'done',
        4: 'done',
        5: 'done',
        6: 'done',
      },
      chosenSources: ['chatgpt'],
      chosenDest: 'claude',
    })
    render(<Stage1Choose />)
    const editBtn = screen.getByRole('button', { name: 'Edit' })
    fireEvent.click(editBtn)
    const state = useStore.getState()
    expect(state.stageStatuses[1]).toBe('waiting')
    expect(state.stageStatuses[2]).toBe('waiting')
    expect(state.stageStatuses[3]).toBe('waiting')
    expect(state.stageStatuses[4]).toBe('waiting')
    expect(state.stageStatuses[5]).toBe('waiting')
    expect(state.stageStatuses[6]).toBe('waiting')
  })
})
