import type { BrowserReadyLanguage } from '../interpreter/browserReadyInterpreters';
import type { TraceItemVariable, TraceScalar } from './trace';

export function formatTraceValue(
  value: TraceItemVariable[string] | TraceScalar,
  programmingLanguageId: BrowserReadyLanguage
): string {
  if (programmingLanguageId === 'ruby' && value === null) return 'nil';
  if (programmingLanguageId !== 'python') return String(value);
  if (value === null) return 'None';
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  return String(value);
}
