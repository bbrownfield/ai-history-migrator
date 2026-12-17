import React from 'react'

interface ActionButtonProps {
  onClick: () => void;
  disabled?: boolean;
  variant?: 'default' | 'amber';
  children: React.ReactNode;
}

export default function ActionButton({
  onClick,
  disabled = false,
  variant = 'default',
  children,
}: ActionButtonProps): React.JSX.Element {
  const base = 'font-bold rounded px-4 py-2 transition-colors'
  const variants = {
    default: disabled
      ? 'bg-blue-300 text-white cursor-not-allowed pointer-events-none'
      : 'bg-blue-600 hover:bg-blue-700 text-white',
    amber: disabled
      ? 'bg-amber-300 text-white cursor-not-allowed pointer-events-none'
      : 'bg-amber-500 hover:bg-amber-600 text-white',
  }

  return (
    <button
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className={`${base} ${variants[variant]}`}
    >
      {children}
    </button>
  )
}
