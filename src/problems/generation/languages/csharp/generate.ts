import type { Node } from '@willbooster/web-tree-sitter';

import { withCSharpSyntaxTree } from '../../../../csharp/parse';
import { interpreter } from '../../../../interpreter/languages/csharp';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { Candidate, GenerationInput } from '../../types';
import { advancedCandidates } from './advanced';
import { basicCandidates } from './basics';
import { candidate } from './candidates';

const movements = ['前に進む', '後に戻る', '右を向く', '左を向く'];

export function generateCSharpExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('csharp', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) => {
      const selectors = new Set(rules.filter((rule) => rule.context === undefined).map((rule) => rule.selector));
      const pairs = rules.some((rule) => rule.context === 'argumentList');
      return withCSharpSyntaxTree(source, (root) => {
        const candidates = basicCandidates(root, selectors, input.format === 'fillInBlank', pairs);
        candidates.push(...advancedCandidates(root, selectors, pairs));
        if (selectors.has('call'))
          candidates.push(...root.descendantsOfType('invocation_expression').flatMap(movementCalls));
        return candidates;
      });
    },
    acceptsRepairFailure: () => false,
  });
}

function movementCalls(call: Node): Candidate[] {
  const method = call.childForFieldName('function')?.childForFieldName('name');
  if (!method || !movements.includes(method.text) || call.childForFieldName('arguments')?.namedChildCount !== 0)
    return [];
  return [candidate(method, movements)];
}
