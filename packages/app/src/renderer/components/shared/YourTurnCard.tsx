import React from 'react'

interface YourTurnCardProps {
  title: string;
  description?: string;
  children: React.ReactNode;
}

export default function YourTurnCard({ title, description, children }: YourTurnCardProps): React.JSX.Element {
  return (
    <div className="bg-amber-50 border border-amber-300 rounded-lg p-6">
      <h2 className="text-xl font-semibold text-amber-900 mb-2">{title}</h2>
      {description && (
        <p className="text-amber-800 mb-4">{description}</p>
      )}
      {children}
    </div>
  )
}
