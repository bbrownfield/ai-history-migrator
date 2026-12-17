import React from 'react'
import { all } from '../../services/index'
import { useStore } from '../../state/store'

export default function Stage1Choose(): React.JSX.Element {
  const stageStatus = useStore((s) => s.stageStatuses[1])
  const chosenSources = useStore((s) => s.chosenSources)
  const chosenDest = useStore((s) => s.chosenDest)
  const setChosenSources = useStore((s) => s.setChosenSources)
  const setChosenDest = useStore((s) => s.setChosenDest)
  const setStageStatus = useStore((s) => s.setStageStatus)
  const setActiveStage = useStore((s) => s.setActiveStage)

  const services = all()

  const isReadOnly = stageStatus === 'done'

  function handleSourceChange(id: string, checked: boolean): void {
    if (checked) {
      // If this service is currently the dest, clear dest
      if (chosenDest === id) {
        setChosenDest(null)
      }
      setChosenSources([...chosenSources, id])
    } else {
      setChosenSources(chosenSources.filter((s) => s !== id))
    }
  }

  function handleDestChange(id: string): void {
    // Remove this service from sources if it's there
    if (chosenSources.includes(id)) {
      setChosenSources(chosenSources.filter((s) => s !== id))
    }
    setChosenDest(id)
  }

  function handleContinue(): void {
    setStageStatus(1, 'done')
    setActiveStage(2)
  }

  function handleEdit(): void {
    setStageStatus(1, 'waiting')
    setStageStatus(2, 'waiting')
    setStageStatus(3, 'waiting')
    setStageStatus(4, 'waiting')
    setStageStatus(5, 'waiting')
    setStageStatus(6, 'waiting')
  }

  const canContinue = chosenSources.length > 0 && chosenDest !== null

  if (isReadOnly) {
    const sourceNames = services
      .filter((s) => chosenSources.includes(s.id))
      .map((s) => s.name)
    const destService = services.find((s) => s.id === chosenDest)

    return (
      <div className="flex-1 p-8">
        <h1 className="text-xl font-semibold text-gray-900 mb-6">Choose your services</h1>
        <div className="space-y-4 mb-6">
          <div>
            <p className="text-sm font-medium text-gray-700 mb-1">Where is your history?</p>
            <p className="text-gray-900">{sourceNames.join(', ')}</p>
          </div>
          <div>
            <p className="text-sm font-medium text-gray-700 mb-1">Where are you moving to?</p>
            <p className="text-gray-900">{destService?.name ?? '—'}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleEdit}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          Edit
        </button>
      </div>
    )
  }

  return (
    <div className="flex-1 p-8">
      <h1 className="text-xl font-semibold text-gray-900 mb-6">Choose your services</h1>

      <section className="mb-8">
        <h2 className="text-base font-medium text-gray-800 mb-3">Where is your history?</h2>
        <div className="space-y-2">
          {services.map((service) => (
            <label
              key={service.id}
              className="flex items-center gap-3 cursor-pointer"
            >
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                checked={chosenSources.includes(service.id)}
                onChange={(e) => handleSourceChange(service.id, e.target.checked)}
              />
              <span className="text-sm text-gray-900">{service.name}</span>
            </label>
          ))}
        </div>
      </section>

      <section className="mb-8">
        <h2 className="text-base font-medium text-gray-800 mb-3">Where are you moving to?</h2>
        <div className="space-y-2">
          {services.map((service) => (
            <label
              key={service.id}
              className="flex items-center gap-3 cursor-pointer"
            >
              <input
                type="radio"
                name="dest"
                className="h-4 w-4 border-gray-300 text-blue-600 focus:ring-blue-500"
                value={service.id}
                checked={chosenDest === service.id}
                onChange={() => handleDestChange(service.id)}
              />
              <span className="text-sm text-gray-900">{service.name}</span>
            </label>
          ))}
        </div>
      </section>

      <button
        type="button"
        onClick={handleContinue}
        disabled={!canContinue}
        className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Continue
      </button>
    </div>
  )
}
