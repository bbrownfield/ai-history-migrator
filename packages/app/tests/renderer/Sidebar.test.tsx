import React from 'react'
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import Sidebar from '../../src/renderer/components/Sidebar'
import { useStore } from '../../src/renderer/state/store'

afterEach(() => {
  cleanup()
  // Reset store to initial state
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

describe('Sidebar', () => {
  it('renders six rows with correct stage names', () => {
    render(<Sidebar />)
    expect(screen.getByText('Choose services')).toBeTruthy()
    expect(screen.getByText('Request exports')).toBeTruthy()
    expect(screen.getByText('Collect & import')).toBeTruthy()
    expect(screen.getByText('Archive location')).toBeTruthy()
    expect(screen.getByText('Wire up destination')).toBeTruthy()
    expect(screen.getByText('Verify')).toBeTruthy()
  })

  it('stage 1 row does not render ServiceBadge when no sources or dest chosen', () => {
    const { container } = render(<Sidebar />)
    const imgs = container.querySelectorAll('img')
    expect(imgs).toHaveLength(0)
  })

  it('stage 1 row renders ServiceBadge when sources are chosen', () => {
    useStore.setState({ chosenSources: ['chatgpt', 'claude'] })
    const { container } = render(<Sidebar />)
    const imgs = container.querySelectorAll('img')
    // Known valid service IDs → 2 imgs
    expect(imgs).toHaveLength(2)
  })

  it('stage 1 row renders ServiceBadge including dest when chosen', () => {
    useStore.setState({ chosenSources: ['chatgpt'], chosenDest: 'claude' })
    const { container } = render(<Sidebar />)
    const imgs = container.querySelectorAll('img')
    expect(imgs).toHaveLength(2)
  })

  it('clicking a done stage updates activeStage in store', () => {
    useStore.setState({
      stageStatuses: {
        1: 'done',
        2: 'waiting',
        3: 'waiting',
        4: 'waiting',
        5: 'waiting',
        6: 'waiting',
      },
      activeStage: 2,
    })
    render(<Sidebar />)
    // Click stage 1 row (which is done)
    fireEvent.click(screen.getByText('Choose services'))
    expect(useStore.getState().activeStage).toBe(1)
  })

  it('clicking a waiting stage does NOT change activeStage', () => {
    useStore.setState({ activeStage: 1 })
    render(<Sidebar />)
    // Stage 2 is waiting; clicking it should not change activeStage
    fireEvent.click(screen.getByText('Request exports'))
    expect(useStore.getState().activeStage).toBe(1)
  })

  it('clicking a verified stage updates activeStage in store', () => {
    useStore.setState({
      stageStatuses: {
        1: 'verified',
        2: 'waiting',
        3: 'waiting',
        4: 'waiting',
        5: 'waiting',
        6: 'waiting',
      },
      activeStage: 2,
    })
    render(<Sidebar />)
    fireEvent.click(screen.getByText('Choose services'))
    expect(useStore.getState().activeStage).toBe(1)
  })

  it('clicking an in-progress stage does NOT change activeStage', () => {
    useStore.setState({
      stageStatuses: {
        1: 'in-progress',
        2: 'waiting',
        3: 'waiting',
        4: 'waiting',
        5: 'waiting',
        6: 'waiting',
      },
      activeStage: 2,
    })
    render(<Sidebar />)
    fireEvent.click(screen.getByText('Choose services'))
    expect(useStore.getState().activeStage).toBe(2)
  })

  it('active stage row has the blue accent class; non-active rows do not', () => {
    useStore.setState({ activeStage: 2 })
    const { container } = render(<Sidebar />)
    const rows = container.querySelectorAll('[class*="border-blue-500"]')
    // Only one row should have the blue accent
    expect(rows).toHaveLength(1)
    // That row should contain the stage 2 name
    expect(rows[0].textContent).toContain('Request exports')
    // Stage 1 row should not have the blue accent
    const stage1Text = screen.getByText('Choose services')
    const stage1Row = stage1Text.closest('[class]')
    expect(stage1Row?.className ?? '').not.toContain('border-blue-500')
  })
})
