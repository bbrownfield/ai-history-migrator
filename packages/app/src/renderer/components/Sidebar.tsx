import React from 'react';
import { useStore } from '../state/store';
import type { StageStatus } from '../state/types';
import StatusCircle from './StatusCircle';
import ServiceBadge from './ServiceBadge';

const STAGE_NAMES: Record<number, string> = {
  1: 'Choose services',
  2: 'Request exports',
  3: 'Collect & import',
  4: 'Archive location',
  5: 'Wire up destination',
  6: 'Verify',
};

const STAGES = [1, 2, 3, 4, 5, 6] as const;

function isClickable(status: StageStatus): boolean {
  return status === 'done' || status === 'verified';
}

export default function Sidebar(): React.JSX.Element {
  const stageStatuses = useStore(s => s.stageStatuses);
  const activeStage = useStore(s => s.activeStage);
  const chosenSources = useStore(s => s.chosenSources);
  const chosenDest = useStore(s => s.chosenDest);

  const badgeIds = [...chosenSources, ...(chosenDest ? [chosenDest] : [])];

  function handleRowClick(stage: 1 | 2 | 3 | 4 | 5 | 6): void {
    if (isClickable(stageStatuses[stage])) {
      useStore.setState({ activeStage: stage });
    }
  }

  return (
    <div
      className="flex-shrink-0 h-full border-r border-gray-200 bg-gray-50 py-4 px-3 flex flex-col gap-1"
      style={{ width: '220px' }}
    >
      {STAGES.map(stage => {
        const status = stageStatuses[stage];
        const isActive = activeStage === stage;
        const clickable = isClickable(status);

        return (
          <div
            key={stage}
            onClick={() => handleRowClick(stage)}
            className={[
              'flex flex-col px-2 py-2 rounded',
              clickable ? 'cursor-pointer hover:bg-gray-100' : 'cursor-default',
              isActive ? 'bg-blue-50 border-l-2 border-blue-500' : '',
            ].join(' ')}
          >
            <div className="flex items-center gap-2">
              <StatusCircle stage={stage} status={status} />
              <span className="text-sm text-gray-800 font-medium">{STAGE_NAMES[stage]}</span>
            </div>
            {stage === 1 && badgeIds.length > 0 && (
              <div className="ml-9">
                <ServiceBadge serviceIds={badgeIds} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
