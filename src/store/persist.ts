// Autosave to IndexedDB. Only sanitized, non-sensitive project configuration is stored:
// secret values never exist on nodes, and anything that looks like a credential is
// stripped before writing.

import { get as idbGet, set as idbSet } from 'idb-keyval';
import type { Project } from '../model/types';
import { projectSchema } from '../engine/import';
import { sanitizeProject } from '../engine/secrets';
import { useStore } from './project';

const KEY = 'ccf-studio:project:v1';

export async function loadSaved(): Promise<Project | null> {
  try {
    const raw = await idbGet(KEY);
    if (!raw) return null;
    const res = projectSchema.safeParse(raw);
    return res.success ? (res.data as Project) : null;
  } catch {
    return null;
  }
}

export function startAutosave() {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last: Project | null = null;
  return useStore.subscribe((state) => {
    if (state.project === last) return;
    last = state.project;
    if (timer) clearTimeout(timer);
    useStore.getState().setSaveState('saving');
    timer = setTimeout(async () => {
      try {
        const { project, removed } = sanitizeProject(state.project);
        await idbSet(KEY, project);
        useStore.getState().setSaveState('saved');
        if (removed) useStore.getState().addLog('warn', `Autosave removed ${removed} value(s) that looked like credentials.`);
      } catch (e) {
        useStore.getState().setSaveState('error');
        useStore.getState().addLog('error', `Autosave failed: ${(e as Error).message}`);
      }
    }, 600);
  });
}
