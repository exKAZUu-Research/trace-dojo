import { pythonLanguage as language } from '@codemirror/lang-python';

import { turtleEditor } from './turtleEditor';
import { turtleMethodHints } from './turtleMethodHints';

const methods = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${label}() -> ${result === 'boolean' ? 'bool' : 'None'}`,
  info: info.replaceAll('true', 'True'),
}));

export const pythonEditor = turtleEditor({
  language,
  keywords: [
    'True',
    'False',
    'None',
    'and',
    'or',
    'not',
    'if',
    'elif',
    'else',
    'while',
    'for',
    'in',
    'range',
    'break',
    'continue',
    'def',
    'return',
    'class',
    'self',
    'match',
    'case',
    'try',
    'except',
    'raise',
  ],
  methods,
  declaration: (construction) => `\${亀} = ${construction}`,
  isProgramName: (nodeName) => nodeName === 'VariableName',
});
