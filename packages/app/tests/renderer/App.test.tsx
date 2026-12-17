import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import App from '../../src/renderer/App'

afterEach(() => { cleanup() })

describe('App', () => {
  it('renders without throwing', () => {
    expect(() => render(<App />)).not.toThrow()
  })

  it('shows placeholder text', () => {
    render(<App />)
    expect(screen.getByText('Stage panel coming in Task 3.')).toBeTruthy()
  })

  it('header element has the drag class', () => {
    const { container } = render(<App />)
    const header = container.querySelector('.drag-region')
    expect(header).not.toBeNull()
  })
})
