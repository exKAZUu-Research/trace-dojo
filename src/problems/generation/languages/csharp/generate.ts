import { withCSharpSyntaxTree } from '../../../../csharp/parse';
import { interpreter } from '../../../../interpreter/languages/csharp';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';

const movements = ['前に進む', '後に戻る', '右を向く', '左を向く'];

export function generateCSharpExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('csharp', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) => {
      if (!rules.some(({ selector }) => selector === 'call')) return [];
      return withCSharpSyntaxTree(source, (root) =>
        root.descendantsOfType('invocation_expression').flatMap((call) => {
          const method = call.childForFieldName('function')?.childForFieldName('name');
          if (!method || !movements.includes(method.text) || call.childForFieldName('arguments')?.namedChildCount !== 0)
            return [];
          return [{ start: method.startIndex, end: method.endIndex, replacements: movements }];
        })
      );
    },
    acceptsRepairFailure: () => false,
  });
}
