import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChecklistStep } from './checklists.js';

export function writeChecklistDoc(steps: ChecklistStep[], outDir: string): void {
  const lines: string[] = [
    '# Migration setup checklist',
    '',
    'Follow these steps in your destination AI, then verify each one in the app.',
    '',
  ];

  for (const [i, step] of steps.entries()) {
    const n = i + 1;
    if (step.verify === 'manual') {
      lines.push(`- [ ] ${n}. ${step.text}`);
    } else {
      lines.push(`${n}. ${step.text}`);
    }
    if (step.verify === 'code') {
      lines.push('   > Come back to the app and paste the AI\'s response to verify this step.');
    }
    lines.push('');
  }

  writeFileSync(join(outDir, 'setup-checklist.md'), lines.join('\n'), 'utf8');
}
