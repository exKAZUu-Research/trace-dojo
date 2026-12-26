import { clinicFunction } from './modules/clinicArgs';
import { callValue } from './objects';
import type { Runtime } from './runtime';
import { currentRuntime } from './runtimeContext';
import { None } from './types';
import type { PyValue } from './values';

const PARAMS = ['file', 'mode', 'buffering', 'encoding', 'errors', 'newline', 'closefd', 'opener'];
const DEFAULTS: PyValue[] = [None, 'r', -1n, None, None, None, true, None];

const implementations = new WeakMap<Runtime, PyValue>();

/** Keeps the Python function of the `io` module that {@link openFunction} runs, once a program first needs it. */
export function setOpenImplementation(runtime: Runtime, implementation: PyValue): void {
  implementations.set(runtime, implementation);
}

/** `open`, one function in `builtins` and `io`. */
export const openFunction: PyValue = clinicFunction(
  { name: 'open', params: PARAMS, positionalOnly: 0, required: 1 },
  (bound) => {
    const runtime = currentRuntime();
    if (!implementations.has(runtime)) runtime.importModule('io');
    return callValue(
      implementations.get(runtime) as PyValue,
      DEFAULTS.map((value, index) => bound[index] ?? value)
    );
  }
);
