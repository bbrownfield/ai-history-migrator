import React from 'react';
import { get } from '../services/index';

interface ServiceBadgeProps {
  serviceIds: string[];
}

export default function ServiceBadge({ serviceIds }: ServiceBadgeProps): React.JSX.Element {
  const definitions = serviceIds.map(id => get(id)).filter(Boolean);

  if (definitions.length === 0) {
    return <></>;
  }

  return (
    <div className="flex gap-1 mt-1">
      {definitions.map(def => (
        <img
          key={def!.id}
          src={def!.logoUrl}
          alt={def!.name}
          title={def!.name}
          className="w-4 h-4"
        />
      ))}
    </div>
  );
}
