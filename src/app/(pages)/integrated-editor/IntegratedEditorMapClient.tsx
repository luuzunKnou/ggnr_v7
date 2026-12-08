'use client';

import { Suspense } from 'react';
import { IntegratedEditorProvider } from './IntegratedEditorContext';
import { IntegratedEditorShell } from './_components/IntegratedEditorShell';

export default function IntegratedEditorMapClient({
  projectName,
  defaultCenter,
  embedded,
}: {
  projectName: string;
  defaultCenter?: { lon: number; lat: number } | null;
  embedded?: boolean;
}) {
  return (
    <IntegratedEditorProvider>
      <Suspense fallback={<div className={`${embedded ? 'h-full' : 'h-screen'} w-full bg-muted/40`} aria-busy="true" />}>
        <IntegratedEditorShell projectName={projectName} defaultCenter={defaultCenter} embedded={embedded} />
      </Suspense>
    </IntegratedEditorProvider>
  );
}
