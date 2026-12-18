import React, { useEffect, useState } from 'react'

type BannerState = 'hidden' | 'downloading' | 'ready'

export default function UpdateBanner(): React.JSX.Element | null {
  const [state, setState] = useState<BannerState>('hidden')
  const [version, setVersion] = useState<string>('')
  const [percent, setPercent] = useState<number>(0)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    if (!window.api?.onUpdateAvailable) return

    const offAvailable = window.api.onUpdateAvailable((data) => {
      setVersion(data.version)
      setState('downloading')
    })

    const offProgress = window.api.onUpdateProgress((data) => {
      setPercent(data.percent)
    })

    const offReady = window.api.onUpdateReady(() => {
      setState('ready')
    })

    return () => {
      offAvailable()
      offProgress()
      offReady()
    }
  }, [])

  if (dismissed || state === 'hidden') return null

  return (
    <div
      className="fixed bottom-0 left-0 right-0 z-50 bg-blue-600 text-white px-4 py-2 flex items-center justify-between"
      role="status"
      aria-live="polite"
    >
      <span className="text-sm">
        {state === 'downloading' && (
          <>
            Version {version} available — downloading{percent > 0 ? ` (${percent}%)` : '…'}
          </>
        )}
        {state === 'ready' && 'Update ready to install.'}
      </span>
      <div className="flex items-center gap-3">
        {state === 'ready' && (
          <button
            onClick={() => { void window.api.installUpdate() }}
            className="text-sm font-medium underline hover:no-underline"
          >
            Restart now
          </button>
        )}
        <button
          onClick={() => setDismissed(true)}
          className="text-sm opacity-80 hover:opacity-100"
          aria-label="Dismiss update banner"
        >
          ×
        </button>
      </div>
    </div>
  )
}
