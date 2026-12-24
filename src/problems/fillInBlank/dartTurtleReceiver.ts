const INDEX = String.raw`\[(?:[^[\]\n]|\[[^[\]\n]*\])*\]`;
/** A variable or field with an optional index, such as `t`, `m.t` or `turtles[i]`. */
const REFERENCE = String.raw`(?<!\w)([A-Za-z_]\w*)(${INDEX})?`;
const RECEIVER = new RegExp(`${REFERENCE}[!?]?$`);
const REFERENCE_VALUE = new RegExp(String.raw`^(?:\w+[!?]?\.)*${REFERENCE}!?\s*(?:$|[;,)\]])`);
const NOT_TYPE =
  'final|var|const|late|static|required|return|in|else|case|throw|on|is|as|class|extends|implements|import|get|set';
/** `final x = value`, `final x in values`, or a type and a name, as in a field, a parameter or a typed variable. */
const DECLARATION = new RegExp(
  String.raw`(?<![\w.])(?:(?:final|var)\s+(?=\w+\s*(?:=|in\b))|(?!(?:${NOT_TYPE})\b)([A-Za-z_]\w*(?:<[\w<>?, ]*>)?)\??\s+(?:get\s+)?)([A-Za-z_]\w*)\b(?!\s*\()(?:\s*=\s*([^\n]*)|\s+in\s+([^\n]*))?`,
  'g'
);

type Kind = 'turtle' | 'collection';

interface Declaration {
  name: string;
  type?: string;
  value?: string;
  iterable?: string;
}

/** Whether the receiver that ends `before` names a turtle, or indexes a list of turtles, that `source` declares. */
export function isDartTurtle(before: string, source: string): boolean {
  const receiver = RECEIVER.exec(before);
  if (!receiver) return false;
  const kinds = turtleNames(declarationsIn(source));
  const { 1: name, 2: index, index: start } = receiver;
  const expected = index ? 'collection' : 'turtle';
  // A local can share its name with a field of another class, as `final t = MyTurtle()` does, so the last declaration decides.
  const declaration =
    before[start - 1] === '.' ? undefined : declarationsIn(before).findLast((candidate) => candidate.name === name);
  return declaration ? kindOf(declaration, kinds) === expected : !!kinds.get(name)?.has(expected);
}

function declarationsIn(source: string): Declaration[] {
  const code = source.replaceAll(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, (text) =>
    text.replaceAll(/[^\n]/g, ' ')
  );
  return [...code.matchAll(DECLARATION)].map(([, type, name, value, iterable]) => ({ name, type, value, iterable }));
}

/** The names bound to turtles or to lists of them, found by following each declaration to the names it copies. */
function turtleNames(declarations: readonly Declaration[]): Map<string, Set<Kind>> {
  const names = new Map<string, Set<Kind>>();
  let grows = true;
  while (grows) {
    grows = false;
    for (const declaration of declarations) {
      const kind = kindOf(declaration, names);
      const kinds = names.get(declaration.name) ?? new Set();
      if (!kind || kinds.has(kind)) continue;
      names.set(declaration.name, kinds.add(kind));
      grows = true;
    }
  }
  return names;
}

function kindOf({ type, value, iterable }: Declaration, names: Map<string, Set<Kind>>): Kind | undefined {
  if (type) return type === 'Turtle' ? 'turtle' : /^List<Turtle\??>$/.test(type) ? 'collection' : undefined;
  if (iterable !== undefined) return kindOfValue(iterable, names) === 'collection' ? 'turtle' : undefined;
  return value === undefined ? undefined : kindOfValue(value, names);
}

function kindOfValue(value: string, names: Map<string, Set<Kind>>): Kind | undefined {
  if (value.startsWith('Turtle(')) return 'turtle';
  if (/^<Turtle\??>\[/.test(value)) return 'collection';
  if (value.startsWith('[')) return kindOfValue(value.slice(1), names) === 'turtle' ? 'collection' : undefined;
  const [, name, index] = REFERENCE_VALUE.exec(value) ?? [];
  const kinds = name ? names.get(name) : undefined;
  if (index) return kinds?.has('collection') ? 'turtle' : undefined;
  return kinds?.has('turtle') ? 'turtle' : kinds?.has('collection') ? 'collection' : undefined;
}
