import { traceProgram } from '../../src/interpreter/program';

const wideTargets = `(${'a,'.repeat(140_000)})`;

const messages = [`${wideTargets} = ()`, `del ${wideTargets}`].map((statement) => {
  const program = `${statement}\n    pass`;
  try {
    traceProgram('python', program, program);
    return 'accepted';
  } catch (error) {
    return String(error);
  }
});
console.log(JSON.stringify(messages));
