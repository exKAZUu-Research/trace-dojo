const NAME = String.raw`[\p{L}_][\p{L}_\d]*`;
const INDEX = String.raw`\[(?:[^[\]\n]|\[[^[\]\n]*\])*\]`;
/** A variable or property with an optional index, such as `t`, `this.t` or `turtles[i]`. */
const REFERENCE = String.raw`(?<![\p{L}_\d])(${NAME})(${INDEX})?\??`;
const RECEIVER = new RegExp(`${REFERENCE}$`, 'u');
const REFERENCE_VALUE = new RegExp(String.raw`^(?:${NAME}\??\.)*${REFERENCE}\s*(?:$|[;,)/])`, 'u');
const TYPED = new RegExp(String.raw`(${NAME})\s*:\s*((?:Array|List|MutableList)<)?Turtle(?![\p{L}_\d])`, 'gu');
const BOUND = new RegExp(String.raw`(?<![\p{L}_\d])(${NAME})\s*(?:=(?!=)|\bin\b)\s*([^\n]*)`, 'gu');

type Kind = 'turtle' | 'collection';

/** Whether the receiver that ends `before` names a turtle, or indexes a collection of turtles, that `source` declares anywhere. */
export function isKotlinTurtle(before: string, source: string): boolean {
  const receiver = RECEIVER.exec(before);
  if (!receiver) return false;
  const names = turtleNames(source);
  const { 1: name, 2: index, index: start } = receiver;
  // A plain name can be a local beside a property of the same name, as `val t = MyTurtle()` is, so its last declaration decides.
  if (!index && before[start - 1] !== '.') {
    const declaration = new RegExp(
      String.raw`(?<![\p{L}_\d.])${name}\s*(?:[:=]\s*(\p{Lu}[\p{L}_\d]*)|=(?!=)|\bin\s+([^\n]*))`,
      'gu'
    );
    const [, className, iterable] = [...before.matchAll(declaration)].at(-1) ?? [];
    if (iterable) return kindOfValue(iterable, names) === 'collection';
    if (className && className !== 'Turtle') return false;
  }
  return kindOfReference(receiver, names) === 'turtle';
}

/** The names bound to turtles or to collections of them, found by following each binding to the names it copies. */
function turtleNames(source: string): Map<string, Set<Kind>> {
  const names = new Map<string, Set<Kind>>();
  const add = (name: string, kind: Kind | undefined): boolean => {
    const kinds = names.get(name) ?? new Set();
    if (!kind || kinds.has(kind)) return false;
    names.set(name, kinds.add(kind));
    return true;
  };
  for (const [, name, collection] of source.matchAll(TYPED)) add(name, collection ? 'collection' : 'turtle');
  const bindings = [...source.matchAll(BOUND)];
  let grows = true;
  while (grows) {
    grows = false;
    for (const [text, name, value] of bindings) {
      const kind = kindOfValue(value, names);
      const isLoopVariable = !text.slice(name.length).trimStart().startsWith('=');
      if (add(name, isLoopVariable ? (kind === 'collection' ? 'turtle' : undefined) : kind)) grows = true;
    }
  }
  return names;
}

function kindOfValue(value: string, names: Map<string, Set<Kind>>): Kind | undefined {
  if (/^Turtle\s*\(/.test(value)) return 'turtle';
  if (/^[a-z]\w*<Turtle>|^Array\s*\(.*\bTurtle\s*\(/.test(value)) return 'collection';
  const elements = /^(?:arrayOf|listOf|mutableListOf)\s*\((.*)/.exec(value)?.[1];
  if (elements !== undefined) return kindOfValue(elements, names) === 'turtle' ? 'collection' : undefined;
  const reference = REFERENCE_VALUE.exec(value);
  return reference ? kindOfReference(reference, names) : undefined;
}

function kindOfReference([, name, index]: RegExpExecArray, names: Map<string, Set<Kind>>): Kind | undefined {
  const kinds = names.get(name);
  if (index) return kinds?.has('collection') ? 'turtle' : undefined;
  return kinds?.has('turtle') ? 'turtle' : kinds?.has('collection') ? 'collection' : undefined;
}
