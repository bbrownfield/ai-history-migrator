import React, { useState } from 'react'
import { useStore } from '../../state/store'
import { get } from '../../services/index'
import YourTurnCard from '../shared/YourTurnCard'
import ActionButton from '../shared/ActionButton'

export default function Stage2Export(): React.JSX.Element {
  const chosenSources = useStore((s) => s.chosenSources)
  const setStageStatus = useStore((s) => s.setStageStatus)
  const setActiveStage = useStore((s) => s.setActiveStage)
  // Local state: set of service IDs whose export button has been clicked
  const [waiting, setWaiting] = useState<Set<string>>(new Set())

  if (chosenSources.length === 0) {
    return (
      <div className="flex-1 p-8">
        <p className="text-gray-500 mb-4">No sources selected.</p>
        <button
          type="button"
          onClick={() => setActiveStage(1)}
          className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50"
        >
          ← Go back to Stage 1
        </button>
      </div>
    )
  }

  function handleOpen(serviceId: string, exportUrl: string): void {
    window.api.openExternal(exportUrl)
    setWaiting((prev) => {
      const next = new Set(prev)
      next.add(serviceId)
      return next
    })
  }

  function handleContinue(): void {
    setStageStatus(2, 'done')
    setActiveStage(3)
  }

  const allRequested = chosenSources.every((id) => waiting.has(id))

  return (
    <div className="flex-1 p-8">
      <YourTurnCard
        title="Request your exports"
        description="Open each service's export page, sign in, and press Export. We'll detect the file when it arrives."
      >
        <div className="space-y-4 mt-4">
          {chosenSources.map((serviceId) => {
            const service = get(serviceId)
            if (!service) return null
            const isWaiting = waiting.has(serviceId)

            return (
              <div key={serviceId} className="flex items-center gap-4 p-4 bg-white border border-amber-200 rounded-lg">
                <div className="flex-1">
                  <p className="font-semibold text-gray-800">{service.name}</p>
                  <p className="text-sm text-gray-500">
                    Sign in and press Export — we'll detect the file when it arrives.
                  </p>
                </div>
                <div className="flex-shrink-0">
                  {isWaiting ? (
                    <div className="flex items-center gap-2 text-amber-700">
                      <svg
                        className="animate-spin h-4 w-4"
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                        />
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                        />
                      </svg>
                      <span>Export requested</span>
                    </div>
                  ) : (
                    <ActionButton
                      variant="amber"
                      onClick={() => handleOpen(serviceId, service.exportUrl)}
                    >
                      Open {service.name} export page
                    </ActionButton>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </YourTurnCard>

      <div className="mt-6">
        <button
          type="button"
          onClick={handleContinue}
          disabled={!allRequested}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Continue
        </button>
        {!allRequested && (
          <p className="mt-2 text-xs text-gray-500">Open each service's export page first.</p>
        )}
      </div>
    </div>
  )
}
