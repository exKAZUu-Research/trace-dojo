import type { BrowserReadyLanguage } from '../interpreter/browserReadyInterpreters';
import type { TraceItemVariable, TraceScalar } from './trace';

export function formatTraceValue(
  value: TraceItemVariable[string] | TraceScalar,
  programmingLanguageId: BrowserReadyLanguage
): string {
  if (programmingLanguageId === 'c' && value === null) return 'NULL';
  if (['go', 'ruby'].includes(programmingLanguageId) && value === null) return 'nil';
  if (programmingLanguageId !== 'python' && programmingLanguageId !== 'haskell') return String(value);
  // The Haskell interpreter records `Nothing` in a trace as null.
  if (value === null) return programmingLanguageId === 'python' ? 'None' : 'Nothing';
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  return String(value);
}
