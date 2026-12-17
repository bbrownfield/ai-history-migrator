import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import StatusCircle from '../../src/renderer/components/StatusCircle'

afterEach(() => { cleanup() })

describe('StatusCircle', () => {
  it('renders a gray circle for waiting', () => {
    const { container } = render(<StatusCircle stage={1} status="waiting" />)
    const div = container.firstElementChild as HTMLElement
    expect(div.className).toContain('bg-gray-300')
    expect(div.textContent).toContain('1')
  })

  it('renders a spinning ring for in-progress', () => {
    const { container } = render(<StatusCircle stage={2} status="in-progress" />)
    const spinner = container.querySelector('.animate-spin')
    expect(spinner).not.toBeNull()
    expect(container.textContent).toContain('2')
  })

  it('renders a checkmark for done', () => {
    const { container } = render(<StatusCircle stage={3} status="done" />)
    const div = container.firstElementChild as HTMLElement
    expect(div.className).toContain('bg-green-500')
    expect(div.textContent).toContain('✓')
  })

  it('renders a star badge for verified', () => {
    const { container } = render(<StatusCircle stage={4} status="verified" />)
    const div = container.firstElementChild as HTMLElement
    expect(div.className).toContain('bg-amber-400')
    expect(div.textContent).toContain('★')
  })
})
