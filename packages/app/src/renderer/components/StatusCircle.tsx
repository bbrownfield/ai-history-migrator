import React from 'react';
import type { StageStatus } from '../state/types';

interface StatusCircleProps {
  stage: number;
  status: StageStatus;
}

export default function StatusCircle({ stage, status }: StatusCircleProps): React.JSX.Element {
  if (status === 'waiting') {
    return (
      <div className="flex-shrink-0 w-7 h-7 rounded-full bg-gray-300 flex items-center justify-center">
        <span className="text-white text-xs font-semibold">{stage}</span>
      </div>
    );
  }

  if (status === 'in-progress') {
    return (
      <div className="flex-shrink-0 w-7 h-7 relative flex items-center justify-center">
        <div className="absolute inset-0 rounded-full border-2 border-blue-200"></div>
        <div className="absolute inset-0 rounded-full border-2 border-t-blue-500 animate-spin"></div>
        <span className="text-gray-700 text-xs font-semibold">{stage}</span>
      </div>
    );
  }

  if (status === 'done') {
    return (
      <div className="flex-shrink-0 w-7 h-7 rounded-full bg-green-500 flex items-center justify-center">
        <span className="text-white text-sm font-bold">✓</span>
      </div>
    );
  }

  // verified
  return (
    <div className="flex-shrink-0 w-7 h-7 rounded-full bg-amber-400 flex items-center justify-center">
      <span className="text-white text-sm font-bold">★</span>
    </div>
  );
}
