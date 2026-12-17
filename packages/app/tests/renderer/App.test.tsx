import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import App from '../../src/renderer/App'

afterEach(() => { cleanup() })

describe('App', () => {
  it('renders without throwing', () => {
    expect(() => render(<App />)).not.toThrow()
  })

  it('renders the stage panel alongside the sidebar', () => {
    render(<App />)
    // Sidebar is present (stage name visible)
    expect(screen.getByText('Choose services')).toBeTruthy()
    // StagePanel renders stage 1 content by default
    expect(screen.getByText('Choose your services')).toBeTruthy()
  })

  it('header element has the drag class', () => {
    const { container } = render(<App />)
    const header = container.querySelector('.drag-region')
    expect(header).not.toBeNull()
  })
})
