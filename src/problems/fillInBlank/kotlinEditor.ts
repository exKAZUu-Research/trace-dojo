import { StreamLanguage } from '@codemirror/language';
import { kotlin } from '@codemirror/legacy-modes/mode/clike';

import { isKotlinTurtle } from './kotlinTurtleReceiver';
import { turtleEditor } from './turtleEditor';
import { turtleMethodHints } from './turtleMethodHints';

const language = StreamLanguage.define(kotlin);
const methods = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${label}(): ${result === 'boolean' ? 'Boolean' : 'Unit'}`,
  info,
}));

export const kotlinEditor = turtleEditor({
  language,
  keywords: [
    'val',
    'var',
    'Int',
    'Boolean',
    'String',
    'true',
    'false',
    'null',
    'fun',
    'return',
    'if',
    'else',
    'when',
    'while',
    'for',
    'in',
    'until',
    'downTo',
    'step',
    'break',
    'continue',
    'class',
    'object',
    'companion',
    'init',
    'constructor',
    'this',
    'super',
    'open',
    'override',
    'abstract',
    'interface',
    'private',
    'protected',
    'get',
    'set',
    'try',
    'catch',
    'finally',
    'throw',
  ],
  methods,
  declaration: (construction) => `val \${亀} = ${construction}`,
  isTurtle: isKotlinTurtle,
  isProgramName: (nodeName) => nodeName.startsWith('variableName'),
});
