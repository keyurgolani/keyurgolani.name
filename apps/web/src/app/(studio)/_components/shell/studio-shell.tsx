'use client';

import { ClassicOwnerView } from './classic-owner-view';
import { useOwnerStudio, type StudioShellProps } from './use-owner-studio';

// The Owner Studio shell (#8): useOwnerStudio's state and actions, in the view this build shows.

export function StudioShell(props: StudioShellProps) {
  const studio = useOwnerStudio(props);
  return <ClassicOwnerView studio={studio} />;
}
