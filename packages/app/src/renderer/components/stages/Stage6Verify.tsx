import React, { useEffect, useRef, useState } from 'react'
import { useStore } from '../../state/store'
import CheckCodeInput from './CheckCodeInput'

type AutoStatus = 'checking' | 'verified' | 'failed'

export default function Stage6Verify(): React.JSX.Element {
  const verificationSteps = useStore((s) => s.verificationSteps)
  const outputPath = useStore((s) => s.outputPath)
  const stageStatus = useStore((s) => s.stageStatuses[6])
  const setStageStatus = useStore((s) => s.setStageStatus)
  const setStepVerified = useStore((s) => s.setStepVerified)
  const resetStep = useStore((s) => s.resetStep)

  const [autoStatus, setAutoStatus] = useState<Record<string, AutoStatus>>({})
  const ranAutoCheck = useRef(false)

  // Auto-check 'auto' steps on mount
  useEffect(() => {
    if (ranAutoCheck.current || !outputPath) return
    ranAutoCheck.current = true
    for (const step of verificationSteps) {
      if (step.verify === 'auto' && step.status === 'waiting') {
        const id = step.id
        setAutoStatus((prev) => ({ ...prev, [id]: 'checking' }))
        window.api.checkCloud(outputPath)
          .then((result) => {
            if (result.verified) {
              setStepVerified(id)
              setAutoStatus((prev) => ({ ...prev, [id]: 'verified' }))
            } else {
              setAutoStatus((prev) => ({ ...prev, [id]: 'failed' }))
            }
          })
          .catch(() => {
            setAutoStatus((prev) => ({ ...prev, [id]: 'failed' }))
          })
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Advance stage to 'verified' once every step is done
  useEffect(() => {
    if (
      verificationSteps.length > 0 &&
      verificationSteps.every((s) => s.status === 'verified') &&
      stageStatus !== 'verified'
    ) {
      setStageStatus(6, 'verified')
    }
  }, [verificationSteps, stageStatus, setStageStatus])

  if (verificationSteps.length === 0) {
    return (
      <div className="flex-1 p-8">
        <p className="text-gray-500 text-base">Complete stage 5 first.</p>
      </div>
    )
  }

  const allVerified = verificationSteps.every((s) => s.status === 'verified')

  function retryAutoStep(id: string): void {
    if (!outputPath) return
    setAutoStatus((prev) => ({ ...prev, [id]: 'checking' }))
    window.api.checkCloud(outputPath)
      .then((result) => {
        if (result.verified) {
          setStepVerified(id)
          setAutoStatus((prev) => ({ ...prev, [id]: 'verified' }))
        } else {
          setAutoStatus((prev) => ({ ...prev, [id]: 'failed' }))
        }
      })
      .catch(() => {
        setAutoStatus((prev) => ({ ...prev, [id]: 'failed' }))
      })
  }

  return (
    <div className="flex-1 p-8">
      <h2 className="text-xl font-semibold text-gray-900 mb-2">Verify</h2>
      <p className="text-sm text-gray-500 mb-6">
        Follow the setup checklist in your destination AI, then verify each step here.
      </p>

      {allVerified && (
        <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-lg flex items-center justify-between" role="status">
          <p className="text-green-700 font-medium">All steps verified ✓</p>
          <button
            type="button"
            onClick={() => window.api.closeWindow()}
            className="px-4 py-2 text-sm font-medium text-white bg-green-600 rounded-md hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-green-500"
          >
            Done — close app
          </button>
        </div>
      )}

      <div className="space-y-6">
        {verificationSteps.map((step) => {
          const isVerified = step.status === 'verified'

          return (
            <div key={step.id} className="flex items-start gap-3">
              <div className="mt-0.5 flex-shrink-0">
                {isVerified ? (
                  <span
                    className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-100 text-amber-700 text-xs font-bold"
                    aria-label="verified"
                  >
                    ✓
                  </span>
                ) : (
                  <span
                    className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-gray-100 text-gray-400 text-xs"
                    aria-hidden="true"
                  >
                    ○
                  </span>
                )}
              </div>

              <div className="flex-1 min-w-0">
                <p className={`text-sm ${isVerified ? 'text-gray-400' : 'text-gray-700'}`}>
                  {step.text}
                </p>

                {/* Manual step */}
                {step.verify === 'manual' && (
                  <div className="mt-2">
                    {isVerified ? (
                      <button
                        type="button"
                        onClick={() => resetStep(step.id)}
                        className="text-xs text-gray-400 underline hover:text-gray-600 focus:outline-none"
                      >
                        Re-verify
                      </button>
                    ) : (
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={false}
                          onChange={() => setStepVerified(step.id)}
                          className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                          aria-label={`Mark done: ${step.text}`}
                        />
                        <span className="text-xs text-gray-500">Mark as done</span>
                      </label>
                    )}
                  </div>
                )}

                {/* Code step */}
                {step.verify === 'code' && step.expectedCode && (
                  <CheckCodeInput
                    stepId={step.id}
                    expected={step.expectedCode}
                    verified={isVerified}
                    onVerified={() => setStepVerified(step.id)}
                    onReset={() => resetStep(step.id)}
                  />
                )}

                {/* Auto step */}
                {step.verify === 'auto' && (
                  <div className="mt-2">
                    {autoStatus[step.id] === 'checking' && (
                      <span className="text-xs text-gray-500" aria-live="polite">Checking…</span>
                    )}
                    {autoStatus[step.id] === 'failed' && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-red-600" role="alert">Verification failed</span>
                        <button
                          type="button"
                          onClick={() => retryAutoStep(step.id)}
                          className="text-xs text-blue-600 underline hover:text-blue-800 focus:outline-none"
                        >
                          Retry
                        </button>
                      </div>
                    )}
                    {isVerified && (
                      <button
                        type="button"
                        onClick={() => resetStep(step.id)}
                        className="text-xs text-gray-400 underline hover:text-gray-600 focus:outline-none"
                      >
                        Re-verify
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
