import type { CourseLanguage } from '../../src/problems/courses/manifest';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import type { ProblemRunner } from '../../src/problems/problemRunner';

export interface ProblemJob {
  template: string;
  seed: string;
  language: CourseLanguage;
}

export function runProblemJob(runner: ProblemRunner, job: ProblemJob): ReturnType<typeof instantiateTemplate> {
  return instantiateTemplate(runner, job.template, job.seed, job.language);
}
