import React from 'react'
import { useStore } from '../state/store'
import Stage1Choose from './stages/Stage1Choose'

export default function StagePanel(): React.JSX.Element {
  const activeStage = useStore((s) => s.activeStage)

  if (activeStage === 1) {
    return <Stage1Choose />
  }

  return (
    <div className="flex-1 flex items-center justify-center p-8">
      <p className="text-gray-500 text-base">Stage {activeStage} coming soon.</p>
    </div>
  )
}
