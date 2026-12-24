import { InterpreterStoppedError } from '../../interpreter/worker/interpreterRunner';
import { getBrowserProblemRunner } from '../browserProblemRunner';
import type { ExecuteSql } from './run';

export const executeSqlInBrowser: ExecuteSql = async (dialect, setups, query, options) => {
  try {
    return await getBrowserProblemRunner().executeSql(dialect, setups, query, options);
  } catch (error) {
    // The runner stops SQL that the interpreter's own limits fail to stop, which is as endless to learners.
    if (error instanceof InterpreterStoppedError && error.reason === 'timeout')
      return setups.map(() => ({ kind: 'limitExceeded', part: 'query', limit: 'time' }));
    throw error;
  }
};
