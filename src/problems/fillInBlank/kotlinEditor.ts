import { StreamLanguage } from '@codemirror/language';
import { kotlin } from '@codemirror/legacy-modes/mode/clike';

import { isKotlinTurtle } from './kotlinTurtleReceiver';
import { turtleEditor } from './turtleEditor';
import { turtleMethodHints } from './turtleMethodHints';

// The mode's own word list would also complete inside strings and comments, which `turtleEditor` leaves alone.
const { autocomplete: _, ...languageData } = kotlin.languageData ?? {};
const language = StreamLanguage.define({ ...kotlin, languageData });
const methods = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${label}(): ${result === 'boolean' ? 'Boolean' : 'Unit'}`,
  info,
}));

export const kotlinEditor = turtleEditor({
  language,
  keywords: [
    'package',
    'import',
    'as',
    'const',
    'lateinit',
    'val',
    'var',
    'Int',
    'Boolean',
    'String',
    'IntArray',
    'Exception',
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
    'internal',
    'protected',
    'get',
    'set',
    'field',
    'try',
    'catch',
    'finally',
    'throw',
  ],
  methods,
  declaration: (construction) => `val \${亀} = ${construction}`,
  isTurtle: isKotlinTurtle,
  // The mode marks a soft keyword such as `inner` as a keyword even where it names a function.
  isProgramName: (nodeName) => /^(?:variableName|keyword)/.test(nodeName),
});
