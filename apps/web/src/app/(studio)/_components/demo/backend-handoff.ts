import type * as BrowserBackend from '~/lib/demo/browser-backend';
import { chunkHandoff } from './chunk-handoff';

/**
 * Demo Studio's browser backend, from Studio's entry, which asks for it with
 * the demo shell, to the shell's effect, which takes it (#9).
 */
export const backendHandoff = chunkHandoff<typeof BrowserBackend>();
