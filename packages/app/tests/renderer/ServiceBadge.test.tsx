import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import ServiceBadge from '../../src/renderer/components/ServiceBadge'
// Import to trigger service registrations
import '../../src/renderer/services/index'

afterEach(() => { cleanup() })

describe('ServiceBadge', () => {
  it('renders one img per valid service ID', () => {
    const { container } = render(<ServiceBadge serviceIds={['chatgpt', 'claude', 'gemini']} />)
    const imgs = container.querySelectorAll('img')
    expect(imgs).toHaveLength(3)
  })

  it('unknown ID renders nothing (no img)', () => {
    const { container } = render(<ServiceBadge serviceIds={['unknown-service']} />)
    const imgs = container.querySelectorAll('img')
    expect(imgs).toHaveLength(0)
  })

  it('empty array renders no imgs', () => {
    const { container } = render(<ServiceBadge serviceIds={[]} />)
    const imgs = container.querySelectorAll('img')
    expect(imgs).toHaveLength(0)
  })

  it('renders correct alt text for known services', () => {
    const { container } = render(<ServiceBadge serviceIds={['chatgpt']} />)
    const img = container.querySelector('img') as HTMLImageElement
    expect(img.alt).toBe('ChatGPT')
  })

  it('skips unknown IDs mixed with valid ones', () => {
    const { container } = render(<ServiceBadge serviceIds={['chatgpt', 'unknown', 'gemini']} />)
    const imgs = container.querySelectorAll('img')
    expect(imgs).toHaveLength(2)
  })
})
