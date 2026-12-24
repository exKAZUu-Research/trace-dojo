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
  isTurtle: (before) => {
    const name = /[\p{L}_][\p{L}_\d]*$/u.exec(before)?.[0];
    return !!name && new RegExp(`(?<![\\p{L}_\\d])${name}\\s*=\\s*Turtle\\s*\\(`, 'u').test(before);
  },
  isProgramName: (nodeName) => nodeName === 'VariableName',
});
