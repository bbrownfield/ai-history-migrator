import React from 'react'
import { useStore } from '../state/store'
import Stage1Choose from './stages/Stage1Choose'
import Stage2Export from './stages/Stage2Export'
import Stage3Collect from './stages/Stage3Collect'
import Stage4Archive from './stages/Stage4Archive'
import Stage5Wire from './stages/Stage5Wire'
import Stage6Verify from './stages/Stage6Verify'

export default function StagePanel(): React.JSX.Element {
  const activeStage = useStore((s) => s.activeStage)

  if (activeStage === 1) {
    return <Stage1Choose />
  }

  if (activeStage === 2) {
    return <Stage2Export />
  }

  if (activeStage === 3) {
    return <Stage3Collect />
  }

  if (activeStage === 4) {
    return <Stage4Archive />
  }

  if (activeStage === 5) {
    return <Stage5Wire />
  }

  if (activeStage === 6) {
    return <Stage6Verify />
  }

  return (
    <div className="flex-1 flex items-center justify-center p-8">
      <p className="text-gray-500 text-base">Stage {activeStage} coming soon.</p>
    </div>
  )
}
