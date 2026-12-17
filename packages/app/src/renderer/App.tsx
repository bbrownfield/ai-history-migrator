import React from 'react'

export default function App(): React.JSX.Element {
  return (
    <div className="flex flex-col h-screen bg-white">
      <div
        className="drag-region flex items-center px-4 bg-gray-100 border-b border-gray-200"
        style={{ height: '40px', WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <span className="text-sm font-medium text-gray-700 select-none">
          AI History Migrator
        </span>
      </div>
      <div className="flex-1 flex items-center justify-center">
        <p className="text-gray-500 text-base">Dashboard coming in Task 2.</p>
      </div>
    </div>
  )
}
