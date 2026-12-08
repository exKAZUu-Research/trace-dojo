import type { SqlInterpreter } from '../../sql/execute';
import { browserReadyInterpreters } from '../browserReadyInterpreters';
import { type Interpreter, traceWith } from '../interpreter';
import { type InterpreterRequest, type InterpreterResponse, transferredErrorOf } from './protocol';

// The entry of the Web Worker that `createInterpreterRunner` drives.

globalThis.addEventListener('message', (event: MessageEvent<InterpreterRequest>) => {
  void handle(event.data);
});

async function handle(request: InterpreterRequest): Promise<void> {
  if (request.kind === 'sql') {
    await handleSql(request);
    return;
  }
  let interpreter: Interpreter | undefined;
  try {
    ({ interpreter } = await browserReadyInterpreters[request.language]());
    respond({ type: 'started' });
    respond({
      type: 'finished',
      result:
        request.kind === 'trace'
          ? traceWith(interpreter, request.program, request.displayProgram, request.input)
          : interpreter.execute(request.source, request.input),
    });
  } catch (error) {
    respond({
      type: 'failed',
      error: transferredErrorOf(error),
      loaded: interpreter !== undefined,
    });
  }
}

async function handleSql(request: Extract<InterpreterRequest, { kind: 'sql' }>): Promise<void> {
  let interpreter: SqlInterpreter | undefined;
  try {
    // Imported on demand like the other languages: a static import would put tree-sitter's top-level await before the
    // message listener, so a request posted while the worker loads would arrive with no listener and be lost.
    const { loadSqlInterpreter } = await import('../../sql/dialects');
    interpreter = await loadSqlInterpreter(request.dialect);
    respond({ type: 'started' });
    const prepared = interpreter.prepare(request.query);
    respond({ type: 'finished', result: request.setups.map((setup) => prepared.run(setup, request.options)) });
  } catch (error) {
    respond({ type: 'failed', error: transferredErrorOf(error), loaded: interpreter !== undefined });
  }
}

function respond(response: InterpreterResponse): void {
  globalThis.postMessage(response);
}
