'use client';

import { OwnerDockView } from '../dock/owner-dock-view';
import { ClassicOwnerView } from './classic-owner-view';
import { useOwnerStudio, type StudioShellProps } from './use-owner-studio';

// The Owner Studio shell (#8): useOwnerStudio's state and actions, in the view the page asks for.
// Studio v1.1's dock shell shows behind the branch's ?shell=dock until it's the only one.

export function StudioShell({
  shell = 'classic',
  ...props
}: StudioShellProps & {
  /** Which view renders Owner Studio: the classic tasks, or v1.1's dock shell. */
  readonly shell?: 'classic' | 'dock';
}) {
  const studio = useOwnerStudio(props);
  return shell === 'dock' ? (
    <OwnerDockView studio={studio} />
  ) : (
    <ClassicOwnerView studio={studio} />
  );
}
