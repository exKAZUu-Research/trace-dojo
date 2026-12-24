const NAME = String.raw`@{0,2}[\p{L}_][\p{L}_\d]*`;
const START = String.raw`(?<![\p{L}_\d@])`;
/** The end of an expression that is a call's argument list or an element of an array, without nested brackets. */
const ARGUMENTS = String.raw`\(([^()]*(?:\([^()]*\)[^()]*)*)\)`;
const INDEX = String.raw`\[[^[\]\n]*\]`;
const RECEIVER = new RegExp(`(?<![\\p{L}_\\d@.])(${NAME})(${INDEX})?$`, 'u');
const REFERENCE = new RegExp(`^(${NAME})(${INDEX})?$`, 'u');
const CALL = new RegExp(`^(?:[\\p{L}_\\d]+\\.)?([\\p{L}_][\\p{L}_\\d]*)${ARGUMENTS}$`, 'u');

type Kind = 'turtle' | 'collection';
interface Binding {
  name: string;
  value: string;
  /** What the name holds when the value is a turtle or a collection of turtles. */
  kindOf: (value: Kind) => Kind | undefined;
}

/** Whether the receiver that ends `before` names a turtle, or indexes a collection of turtles, anywhere in `code`. */
export function isRubyTurtle(before: string, code: string): boolean {
  const receiver = RECEIVER.exec(before)?.[0];
  return !!receiver && kindOfValue(receiver, turtleNames(code), makersOf(code)) === 'turtle';
}

/** The names bound to turtles or to collections of them, found by following each binding to the names it copies. */
function turtleNames(code: string): Map<string, Kind> {
  const bindings = [...assignments(code), ...additions(code), ...loopVariables(code), ...parameters(code)];
  const makers = makersOf(code);
  const names = new Map<string, Kind>();
  for (let count = -1; count < names.size;) {
    count = names.size;
    for (const { name, value, kindOf } of bindings) {
      const kind = kindOfValue(value, names, makers);
      const bound = kind && kindOf(kind);
      if (bound && !names.has(name)) names.set(name, bound);
    }
  }
  return names;
}

/** `a = value` and `a, b = value, value`. */
function assignments(code: string): Binding[] {
  const pattern = new RegExp(`^[ \\t]*(${NAME}(?:\\s*,\\s*${NAME})*)[ \\t]*=(?![=~>])[ \\t]*(.+)$`, 'gmu');
  return [...code.matchAll(pattern)].flatMap(([, left, right]) => {
    const names = splitList(left);
    const values = names.length > 1 ? splitList(right) : [right.trim()];
    return names.map((name, index) => ({ name, value: values[index] ?? '', kindOf: (kind: Kind) => kind }));
  });
}

/** `turtles << value` and `turtles.push(value)`. */
function additions(code: string): Binding[] {
  const pattern = new RegExp(`${START}(${NAME})(?:[ \\t]*<<[ \\t]*(.+)|\\.push${ARGUMENTS})`, 'gu');
  return [...code.matchAll(pattern)].map(([, name, appended, pushed]) => ({
    name,
    value: (appended ?? pushed).trim(),
    kindOf: (kind) => (kind === 'turtle' ? 'collection' : undefined),
  }));
}

/** `turtles.each do |t|` and `turtles.each_with_index { |t, i| … }`. */
function loopVariables(code: string): Binding[] {
  const pattern = new RegExp(
    `${START}(${NAME})\\.(?:each|each_with_index|reverse_each)\\s*(?:do|\\{)\\s*\\|\\s*(${NAME})`,
    'gu'
  );
  return [...code.matchAll(pattern)].map(([, value, name]) => ({
    name,
    value,
    kindOf: (kind) => (kind === 'collection' ? 'turtle' : undefined),
  }));
}

/** Each parameter takes the arguments of the calls to its method, and `new` calls the `initialize` of its class. */
function parameters(code: string): Binding[] {
  const definitions = [
    ...code.matchAll(new RegExp(`\\bdef\\s+(?:self\\.)?([\\p{L}_][\\p{L}_\\d]*)${ARGUMENTS}`, 'gu')),
  ];
  return definitions.flatMap(({ 1: method, 2: list, index }) => {
    const className = [...code.slice(0, index).matchAll(/^\s*class\s+([\p{L}_\d]+)/gmu)].at(-1)?.[1];
    const callee = method === 'initialize' ? `${className}\\.new` : method;
    const calls = code.matchAll(new RegExp(`(?<!\\bdef\\s+(?:self\\.)?)(?<![\\p{L}_\\d])${callee}${ARGUMENTS}`, 'gu'));
    const names = splitList(list).map((parameter) => /^[\p{L}_\d]*/u.exec(parameter)![0]);
    return [...calls].flatMap(([, given]) =>
      splitList(given).flatMap((value, position) =>
        names[position] ? [{ name: names[position], value, kindOf: (kind: Kind) => kind }] : []
      )
    );
  });
}

/** The methods whose last line makes a turtle or names one that the method made. */
function makersOf(code: string): Set<string> {
  const makers = new Set<string>();
  const pattern = /^([ \t]*)def\s+(?:self\.)?([\p{L}_][\p{L}_\d]*)(.*)\n([\s\S]*?)^\1end\b/gmu;
  for (const { 2: method, 4: body } of code.matchAll(pattern)) {
    const last = body.trimEnd().split('\n').at(-1)!.trim();
    const made = REFERENCE.test(last) && new RegExp(`${START}${last}\\s*=\\s*Turtle\\.new\\b`, 'u').test(body);
    if (made || last.startsWith('Turtle.new')) makers.add(method);
  }
  return makers;
}

function kindOfValue(value: string, names: ReadonlyMap<string, Kind>, makers: ReadonlySet<string>): Kind | undefined {
  if (/^Turtle\.new\b/.test(value)) return 'turtle';
  if (value.startsWith('['))
    return kindOfValue(splitList(value.slice(1, -1))[0] ?? '', names, makers) === 'turtle' ? 'collection' : undefined;
  const maker = CALL.exec(value)?.[1];
  if (maker) return makers.has(maker) ? 'turtle' : undefined;
  const [, name, index] = REFERENCE.exec(value) ?? [];
  const kind = name === undefined ? undefined : names.get(name);
  if (!index) return kind;
  return kind === 'collection' ? 'turtle' : undefined;
}

/** The parts of a comma-separated list, leaving the commas inside brackets alone. */
function splitList(text: string): string[] {
  return (text.match(/(?:[^,()[\]]|\([^()]*\)|\[[^[\]]*\])+/g) ?? []).map((part) => part.trim());
}
