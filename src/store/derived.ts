import { createContext, useContext, useMemo } from 'react';
import { generate, type GenerationResult } from '../engine/generate';
import { validate } from '../engine/validate';
import type { Issue } from '../model/types';
import { useStore } from './project';

export interface Derived {
  gen: GenerationResult | null;
  issues: Issue[];
  error: string | null;
  byNode: Map<string, Issue[]>;
}

const empty: Derived = { gen: null, issues: [], error: null, byNode: new Map() };
export const DerivedContext = createContext<Derived>(empty);

/** Live generation + validation; computed once in <App> whenever the project changes. */
export function useComputeDerived(): Derived {
  const project = useStore((s) => s.project);
  return useMemo(() => {
    try {
      const gen = generate(project);
      const issues = validate(project, gen);
      const byNode = new Map<string, Issue[]>();
      for (const i of issues) if (i.nodeId) byNode.set(i.nodeId, [...(byNode.get(i.nodeId) ?? []), i]);
      return { gen, issues, error: null, byNode };
    } catch (e) {
      return { ...empty, error: (e as Error).message };
    }
  }, [project]);
}

export const useDerived = () => useContext(DerivedContext);
