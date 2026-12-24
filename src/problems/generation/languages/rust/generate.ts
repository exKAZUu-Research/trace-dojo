import { interpreter } from '../../../../interpreter/languages/rust';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectRustCandidates } from './collectCandidates';
import { hasCompilerWarning } from './compilerWarnings';

export function generateRustExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('rust', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) => {
      const candidates = collectRustCandidates(
        source,
        rules.map((rule) => rule.selector)
      );
      if (input.format === 'fillInBlank') return candidates;
      return candidates.map(({ start, end, replacements }) => ({
        start,
        end,
        replacements: replacements.filter(
          (replacement) => !hasCompilerWarning(source.slice(0, start) + replacement + source.slice(end))
        ),
      }));
    },
    // Rust rejects a mismatched type or a use after a move before the program runs, so a repair that only restores
    // compilation would teach the compiler's rules rather than the lecture's.
    acceptsRepairFailure: () => false,
    requiresEffectiveBlank: true,
  });
}
