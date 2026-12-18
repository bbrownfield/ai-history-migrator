import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import UpdateBanner from '../../src/renderer/components/UpdateBanner'

// Captured callbacks from window.api mock
let onAvailableCb: ((data: { version: string }) => void) | null = null
let onProgressCb: ((data: { percent: number }) => void) | null = null
let onReadyCb: (() => void) | null = null

function makeApiMock() {
  return {
    onUpdateAvailable: vi.fn((cb: (data: { version: string }) => void) => {
      onAvailableCb = cb
      return () => { onAvailableCb = null }
    }),
    onUpdateProgress: vi.fn((cb: (data: { percent: number }) => void) => {
      onProgressCb = cb
      return () => { onProgressCb = null }
    }),
    onUpdateReady: vi.fn((cb: () => void) => {
      onReadyCb = cb
      return () => { onReadyCb = null }
    }),
    installUpdate: vi.fn().mockResolvedValue(undefined),
  }
}

beforeEach(() => {
  onAvailableCb = null
  onProgressCb = null
  onReadyCb = null
  Object.defineProperty(window, 'api', {
    value: makeApiMock(),
    writable: true,
    configurable: true,
  })
})

afterEach(() => {
  cleanup()
})

describe('UpdateBanner', () => {
  it('renders nothing when no update events have been received', () => {
    const { container } = render(<UpdateBanner />)
    expect(container.firstChild).toBeNull()
  })

  it('shows downloading message when update:available is received', async () => {
    render(<UpdateBanner />)
    await act(async () => {
      onAvailableCb?.({ version: '2.0.0' })
    })
    expect(screen.getByText(/Version 2\.0\.0 available/)).toBeTruthy()
  })

  it('shows download progress percent when update:progress is received', async () => {
    render(<UpdateBanner />)
    await act(async () => {
      onAvailableCb?.({ version: '2.0.0' })
    })
    await act(async () => {
      onProgressCb?.({ percent: 55 })
    })
    expect(screen.getByText(/55%/)).toBeTruthy()
  })

  it('shows "Restart now" button when update:ready is received', async () => {
    render(<UpdateBanner />)
    await act(async () => {
      onAvailableCb?.({ version: '2.0.0' })
    })
    await act(async () => {
      onReadyCb?.()
    })
    expect(screen.getByText('Restart now')).toBeTruthy()
  })

  it('clicking "Restart now" calls installUpdate', async () => {
    render(<UpdateBanner />)
    await act(async () => {
      onAvailableCb?.({ version: '2.0.0' })
    })
    await act(async () => {
      onReadyCb?.()
    })
    await act(async () => {
      fireEvent.click(screen.getByText('Restart now'))
    })
    expect(window.api.installUpdate).toHaveBeenCalledTimes(1)
  })

  it('dismiss button hides the banner', async () => {
    const { container } = render(<UpdateBanner />)
    await act(async () => {
      onAvailableCb?.({ version: '2.0.0' })
    })
    expect(container.firstChild).not.toBeNull()

    await act(async () => {
      fireEvent.click(screen.getByLabelText('Dismiss update banner'))
    })
    expect(container.firstChild).toBeNull()
  })
})
