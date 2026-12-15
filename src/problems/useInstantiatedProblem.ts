'use client';

import { useEffect } from 'react';
import { useImmer } from 'use-immer';

import { getBrowserProblemRunner } from './browserProblemRunner';
import type { CourseLanguage } from './courses/manifest';
import { type InstantiatedProblem, instantiateTemplate } from './instantiateTemplate';

export interface ProblemTemplate {
  language: CourseLanguage;
  programTemplate: string;
  seed: string;
}

export type ProblemInstantiation =
  /** No template was given. */
  | { status: 'absent' }
  | { status: 'loading' }
  | { status: 'ready'; problem: InstantiatedProblem }
  /** The interpreter could not be loaded or could not trace the program. */
  | { status: 'failed' };

export function useInstantiatedProblem(template: ProblemTemplate | undefined): ProblemInstantiation {
  const language = template?.language;
  const programTemplate = template?.programTemplate;
  const seed = template?.seed;
  const key = JSON.stringify([language, programTemplate, seed]);
  const [settled, setSettled] = useImmer<{ key: string; problem?: InstantiatedProblem } | undefined>(undefined);
  useEffect(() => {
    if (language === undefined || programTemplate === undefined || seed === undefined) return;
    let cancelled = false;
    void (async () => {
      let problem: InstantiatedProblem | undefined;
      try {
        problem = await instantiateTemplate(getBrowserProblemRunner(), programTemplate, seed, language);
      } catch (error) {
        console.error(error);
      }
      if (!cancelled) setSettled({ key, problem });
    })();
    return () => {
      cancelled = true;
    };
  }, [key, language, programTemplate, seed, setSettled]);

  if (!template) return { status: 'absent' };
  if (settled?.key !== key) return { status: 'loading' };
  return settled.problem ? { status: 'ready', problem: settled.problem } : { status: 'failed' };
}
