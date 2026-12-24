import { indentUnit, StreamLanguage } from '@codemirror/language';
import { dart } from '@codemirror/legacy-modes/mode/clike';

import { isDartTurtle } from './dartTurtleReceiver';
import { turtleEditor } from './turtleEditor';
import { turtleMethodHints } from './turtleMethodHints';

// The mode's own word list would also complete inside strings and comments, which `turtleEditor` leaves alone.
const { autocomplete: _, ...languageData } = dart.languageData ?? {};
const language = StreamLanguage.define({ ...dart, languageData });
/** The Dart names of the turtle's methods, whose shared descriptions are in Japanese. */
const dartNames: Partial<Record<string, string>> = {
  前に進む: 'forward',
  後に戻る: 'backward',
  右を向く: 'turnRight',
  左を向く: 'turnLeft',
  前に進めるか: 'canMoveForward',
  前のマスが塗られているか: 'isFrontPainted',
};
const methods = turtleMethodHints.flatMap(([name, result, info]) => {
  const label = dartNames[name];
  if (!label) return [];
  return { label, type: 'method', detail: `${label}()${result === 'boolean' ? ' bool' : ''} ${name}`, info };
});

const editor = turtleEditor({
  language,
  keywords: [
    'import',
    'as',
    'show',
    'void',
    'return',
    'var',
    'final',
    'const',
    'late',
    'class',
    'extends',
    'implements',
    'static',
    'get',
    'set',
    'required',
    'this',
    'super',
    'if',
    'else',
    'for',
    'in',
    'while',
    'do',
    'switch',
    'case',
    'default',
    'break',
    'continue',
    'try',
    'on',
    'catch',
    'throw',
    'rethrow',
    'true',
    'false',
    'null',
    'int',
    'String',
    'bool',
    'List',
    'Exception',
  ],
  methods,
  declaration: (construction) => `final \${亀} = ${construction};`,
  isTurtle: isDartTurtle,
  isProgramName: (nodeName) => /^(?:variable|type)Name/.test(nodeName),
});

// dart format indents with two spaces, and CodeMirror takes the first of the indent units it is given.
export const dartEditor = { ...editor, extensions: [indentUnit.of('  '), editor.extensions] };
