'use client';

import { useEffect } from 'react';
import { track } from '@/lib/telemetry/client';
import type { FeatureName } from '@/lib/telemetry/features';

/** Counts one view of a page while telemetry is opted in (no-op otherwise). */
export function usePageView(feature: FeatureName) {
  useEffect(() => {
    track(feature);
  }, [feature]);
}
