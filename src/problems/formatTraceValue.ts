import type { BrowserReadyLanguage } from '../interpreter/browserReadyInterpreters';
import type { TraceItemVariable, TraceScalar } from './trace';

export function formatTraceValue(
  value: TraceItemVariable[string] | TraceScalar,
  programmingLanguageId: BrowserReadyLanguage
): string {
  if (programmingLanguageId !== 'python' && programmingLanguageId !== 'haskell') return String(value);
  // Haskell traces show `Nothing` as null, as Java shows a missing reference.
  if (value === null) return programmingLanguageId === 'python' ? 'None' : 'Nothing';
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  return String(value);
}
