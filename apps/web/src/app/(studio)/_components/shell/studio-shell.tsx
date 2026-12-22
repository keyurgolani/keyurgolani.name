'use client';

// Owner Studio reads YAML as it runs, so yaml comes with its shell (#9).
import '@portfolio/schema/yaml-provided';
import { OwnerDockView } from '../dock/owner-dock-view';
import { useOwnerStudio, type StudioShellProps } from './use-owner-studio';

// The Owner Studio shell (#8; Studio v1.1): useOwnerStudio's state and actions, in the dock shell.

export function StudioShell(props: StudioShellProps) {
  const studio = useOwnerStudio(props);
  return <OwnerDockView studio={studio} />;
}
