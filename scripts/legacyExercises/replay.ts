import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { z } from 'zod';

import { snapshotOf } from '../../src/problems/generation/snapshot';

// Legacy Tree-sitter resolves WASM relative to cwd, so the calling command starts this worker inside the deployment checkout.
const load = (path: string): Promise<Record<string, unknown>> => import(resolve('src/problems', path));
const { javaChallengeDefinitions } = await load('javaChallenges/definitions.ts');
const { instantiateJavaChallenge } = await load('javaChallenges/instantiate.ts');
const instantiateProblem = await loadSeededProblem();

if (
  !javaChallengeDefinitions ||
  typeof javaChallengeDefinitions !== 'object' ||
  typeof instantiateJavaChallenge !== 'function' ||
  typeof instantiateProblem !== 'function'
)
  throw new Error('Unsupported legacy challenge API');
const requests = z
  .array(
    z.object({
      id: z.number(),
      problemFormat: z.enum(['fillInBlank', 'bugFix']),
      problemId: z.string(),
      seed: z.string(),
    })
  )
  .parse(await Bun.stdin.json());
const replies = await Promise.all(
  requests.map(async ({ problemId, problemFormat, seed }) => {
    try {
      if (Object.hasOwn(javaChallengeDefinitions, problemId))
        return snapshotOf(instantiateJavaChallenge(problemId, problemFormat));
      if (problemFormat !== 'fillInBlank') return;
      const problem = await instantiateProblem(problemId, seed);
      if (problem?.blankAnswers?.length) return snapshotOf(problem);
    } catch {
      /* An unreplayable row stays untouched and is reported by ID in the parent. */
    }
    return;
  })
);
console.log(JSON.stringify(replies));

async function loadSeededProblem(): Promise<unknown> {
  if (existsSync(resolve('src/problems/instantiateProblem.ts'))) {
    const legacy = await load('instantiateProblem.ts');
    return legacy.instantiateProblem;
  }
  const { instantiateTemplate } = await load('instantiateTemplate.ts');
  const { getProblemProgram } = await load('problemData.ts');
  const runner = await load('../interpreter/program.ts');
  if (typeof instantiateTemplate !== 'function' || typeof getProblemProgram !== 'function') return;
  return (id: string, seed: string) => instantiateTemplate(runner, getProblemProgram(id), seed);
}
