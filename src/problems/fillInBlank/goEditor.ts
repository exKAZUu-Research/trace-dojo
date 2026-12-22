/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import { type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { indentUnit, StreamLanguage, syntaxTree } from '@codemirror/language';
import { go } from '@codemirror/legacy-modes/mode/go';
import type { EditorState } from '@codemirror/state';

import { completionSite, hasIncompletePlaceholdersIn, turtleCreation } from './turtleEditor';
import { turtleMethodHints } from './turtleMethodHints';

const language = StreamLanguage.define(go);
const methods: Completion[] = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${label}()${result === 'boolean' ? ' bool' : ''}`,
  info,
}));
const keywords = [
  'package',
  'import',
  'func',
  'return',
  'var',
  'const',
  'type',
  'struct',
  'interface',
  'if',
  'else',
  'for',
  'range',
  'switch',
  'case',
  'default',
  'fallthrough',
  'break',
  'continue',
  'defer',
  'true',
  'false',
  'nil',
  'int',
  'string',
  'bool',
  'error',
  'len',
  'append',
  'panic',
  'recover',
].map((label) => ({ label, type: 'keyword' }));
const turtle = { label: 'NewTurtle', detail: '亀を作る', type: 'function' };
const turtleType = { label: 'Turtle', type: 'type' };

export const goEditor = {
  // gofmt indents with tabs.
  extensions: [language, language.data.of({ autocomplete: complete }), indentUnit.of('\t')],
  hasIncompletePlaceholders: (source: string): boolean => hasIncompletePlaceholdersIn(language, source),
};

function complete(context: CompletionContext): CompletionResult | null {
  const site = completionSite(context);
  if (!site) return null;
  const { from, to, before, call } = site;
  if (!before.endsWith('.')) {
    if (!site.typed && !context.explicit) return null;
    const construction = turtleCreation(site, turtle, '${亀} := #');
    return { from, to, options: [...keywords, construction, turtleType] };
  }
  const [, owner, receiver] = /(?:([\p{L}_][\p{L}_\d]*)\.)?([\p{L}_][\p{L}_\d]*)\.$/u.exec(before) ?? [];
  if (!receiver) return null;
  const types = new Types(codeBefore(context.state, before.length), context.state.doc.toString());
  const type = owner === undefined ? types.of(receiver) : types.field(types.of(owner), receiver);
  if (type !== '*Turtle') return null;
  return { from, to, options: methods.map((method) => ({ ...method, apply: method.label + call })) };
}

/** The document before `end` with comments and strings blanked out, so that only code declares a turtle. */
function codeBefore(state: EditorState, end: number): string {
  const characters = state.sliceDoc(0, end).split('');
  syntaxTree(state).iterate({
    to: end,
    enter({ name, from, to }) {
      if (/string|comment/iu.test(name)) characters.fill(' ', from, Math.min(to, end));
    },
  });
  return characters.join('');
}

const word = String.raw`[\p{L}_][\p{L}_\d]*`;
const identifier = new RegExp(`^${word}$`, 'u');

/**
 * The types of names, as far as the text shows them: `t *Turtle`, `t := NewTurtle(...)`, `w := &Walker{...}`,
 * `w := NewWalker(...)`, `t = u`, `t := ts[i]`, `t := w.t` and `for _, t := range ts` give one, and any other value
 * (a call, a multiple assignment) none. A name's latest binding in the function that the code ends in counts, or
 * else its latest one in the file. Blocks inside a function are not told apart: no problem declares a name again
 * inside a nested block.
 */
class Types {
  constructor(
    /** The code before the cursor, without comments and strings. */
    private readonly code: string,
    /** The whole document, whose struct declarations may follow the cursor. */
    private readonly source: string
  ) {}

  of(name: string, end = this.code.length): string | undefined {
    const code = this.code.slice(0, end);
    const bindings = new RegExp(
      String.raw`(?<![\p{L}_\d.])((?:${word}[ \t]*,[ \t]*)*)${name}((?:[ \t]*,[ \t]*${word})*)(?:[ \t]*(?::=|=(?!=))[ \t]*([^\n;]*)|[ \t]+((?:\[\]|\.\.\.|\*)*${word}))`,
      'gu'
    );
    const functionStart = code.lastIndexOf('\nfunc ') + 1;
    const latest =
      [...code.slice(functionStart).matchAll(bindings)].map((match) => ({ match, start: functionStart })).at(-1) ??
      [...code.matchAll(bindings)].map((match) => ({ match, start: 0 })).at(-1);
    if (!latest) return;
    const [, before = '', after = '', values = '', type] = latest.match;
    if (type) return type.replace(/^\.\.\./u, '[]');
    const start = latest.start + latest.match.index;
    const position = before.split(',').length - 1;
    const count = position + after.split(',').length;
    const ranged = /^range[ \t]+(\S+)/u.exec(values)?.[1];
    // `for i, t := range ts` gives `t` an element of `ts`, and `i` an index.
    if (ranged) return position === 1 ? elementOf(this.valueType(ranged, name, start)) : undefined;
    const parts = topLevelParts(values);
    if (parts.length === count) return this.valueType(parts[position]?.trim() ?? '', name, start);
  }

  /** The type of the field `name` of `owner`, declared in its struct or promoted from a struct it embeds. */
  field(owner: string | undefined, name: string, depth = 0): string | undefined {
    const struct = owner?.replace(/^\*/u, '');
    if (!struct || !identifier.test(struct) || depth > 3) return;
    const body =
      new RegExp(String.raw`\btype[ \t]+${struct}[ \t]+struct[ \t]*\{([^}]*)\}`, 'u').exec(this.source)?.[1] ?? '';
    const declared = new RegExp(String.raw`^[ \t]*${name}[ \t]+(\S+)`, 'mu').exec(body)?.[1];
    if (declared) return declared;
    for (const [, embedded] of body.matchAll(new RegExp(String.raw`^[ \t]*\*?(${word})[ \t]*$`, 'gmu'))) {
      const promoted = this.field(embedded, name, depth + 1);
      if (promoted) return promoted;
    }
  }

  private valueType(value: string, name: string, end: number): string | undefined {
    if (identifier.test(value)) return value === name ? undefined : this.of(value, end);
    if (value.startsWith('NewTurtle(')) return '*Turtle';
    const [, address, composite] = new RegExp(String.raw`^(&?)((?:\[\])*\*?${word})\{`, 'u').exec(value) ?? [];
    if (composite) return `${address ? '*' : ''}${composite}`;
    const made = new RegExp(String.raw`^make\(((?:\[\])+\*?${word})`, 'u').exec(value)?.[1];
    if (made) return made;
    const constructed = new RegExp(String.raw`^New(${word})\(`, 'u').exec(value)?.[1];
    if (constructed) return `*${constructed}`;
    const [, indexed] = new RegExp(String.raw`^(${word})\[`, 'u').exec(value) ?? [];
    if (indexed) return elementOf(this.of(indexed, end));
    const [, owner = '', field = ''] = new RegExp(`^(${word})\\.(${word})(?![\\p{L}_\\d(])`, 'u').exec(value) ?? [];
    if (field) return this.field(this.of(owner, end), field);
  }
}

/** `text` split at the commas outside brackets. */
function topLevelParts(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let partStart = 0;
  for (let index = 0; index < text.length; index++) {
    const character = text[index] ?? '';
    if ('([{'.includes(character)) depth++;
    else if (')]}'.includes(character)) depth--;
    else if (character === ',' && depth === 0) {
      parts.push(text.slice(partStart, index));
      partStart = index + 1;
    }
  }
  parts.push(text.slice(partStart));
  return parts;
}

function elementOf(type: string | undefined): string | undefined {
  return type?.startsWith('[]') ? type.slice(2) : undefined;
}
