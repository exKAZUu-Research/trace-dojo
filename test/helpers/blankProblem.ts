import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { blankPrograms } from '../fixtures/blankPrograms';
import { getProgramTemplate, nodeRunner } from './nodeProblems';

export async function instantiateProblem(id: string, seed: string): ReturnType<typeof instantiateTemplate> {
  return await instantiateTemplate(nodeRunner, 'java', blankPrograms[id]?.trim() ?? getProgramTemplate(id), seed);
}
