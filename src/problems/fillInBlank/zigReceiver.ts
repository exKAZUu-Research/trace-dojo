const NAME = String.raw`[A-Za-z_]\w*`;
const DECLARATION = String.raw`(?<!\w)(?:const|var)\s+`;
/** The parts of `std` that the courses teach. */
const STANDARD_MEMBERS: Record<string, string[]> = {
  std: ['math', 'mem'],
  'std.math': ['clamp', 'pow'],
  'std.mem': ['eql'],
};

interface Container {
  /** The type of each field and container-level variable, and the type that each function returns. */
  members: Map<string, string>;
}

/**
 * The type or the member names of the expression that ends `before`, whose dot the learner has just typed, as far as the
 * forms of the course's programs tell it. `code` is the whole program without its comments and strings.
 */
export function receiverMembers(before: string, code: string): 'Turtle' | 'TurtleType' | string[] {
  const receiver = receiverOf(before);
  if (receiver === 'Turtle') return 'TurtleType';
  if (Object.hasOwn(STANDARD_MEMBERS, receiver)) return STANDARD_MEMBERS[receiver];
  if (receiver === 'error') return errorNames(code);
  const containers = containersOf(code);
  const type = typeOf(receiver, before, containers);
  if (type === 'Turtle') return type;
  if (type?.startsWith('[')) return ['len'];
  return [...(membersOf(type, containers)?.keys() ?? [])];
}

/** The type of an expression at the end of `before`, without `?`, `*` and an error set. */
function typeOf(expression: string, before: string, containers: Map<string, Container>): string | undefined {
  const text = expression.replace(/^\s*(?:try\s+|&)?/, '').replace(/(?:\.[?*]|\s)+$/, '');
  const fallback = /^.*\sorelse\s(.*)$/s.exec(text)?.[1];
  if (fallback) return typeOf(fallback, before, containers);
  if (/[)\]}]$/.test(text)) return bracketedType(text, before, containers);
  const [, owner, name] = new RegExp(`^(?:(.*)\\.)?(${NAME})$`, 's').exec(text) ?? [];
  if (!name) return;
  if (!owner) {
    if (name === 'Turtle' || containers.has(name)) return name;
    return variableType(name, before, containers) ?? containers.get('')?.members.get(name);
  }
  const type = typeOf(owner, before, containers);
  return type === 'Turtle' && name === 'init' ? type : membersOf(type, containers)?.get(name);
}

/** The type of an expression that ends with a bracket: a value in parentheses, a call, an element or an initializer. */
function bracketedType(text: string, before: string, containers: Map<string, Container>): string | undefined {
  const open = openingIndex(text);
  const head = text.slice(0, open);
  if (text.endsWith('}')) return plainType(head);
  if (!head) return typeOf(text.slice(1, -1), before, containers);
  const type = typeOf(head, before, containers);
  return text.endsWith(')') || text.slice(open).includes('..') ? type : elementOf(type);
}

/** The type that the latest declaration, capture or parameter in the function around the end of `before` gives a name. */
function variableType(name: string, before: string, containers: Map<string, Container>): string | undefined {
  const start = Math.max(0, before.search(/\bfn\s(?!.*\bfn\s)/s));
  const scope = before.slice(start);
  const latest = [
    ...scope.matchAll(
      new RegExp(
        `${DECLARATION}${name}\\s*(?::([^=;]*))?=([^;]*);|\\|([^|\\n]*(?<!\\w)${name}(?!\\w)[^|\\n]*)\\||(?<=[(,]\\s*)${name}\\s*:([^,)]*)`,
        'g'
      )
    ),
  ].at(-1);
  if (!latest) return;
  const [, annotation, value, captures, parameter] = latest;
  const earlier = before.slice(0, start + latest.index);
  if (captures === undefined) {
    const type = annotation ?? parameter;
    if (type?.trimStart().startsWith('struct')) return `struct ${name}`;
    return type === undefined ? typeOf(value, earlier, containers) : plainType(type);
  }
  const tag = new RegExp(`\\.(${NAME})\\s*=>\\s*$`).exec(earlier)?.[1];
  if (tag) {
    const subject = [...earlier.matchAll(/\bswitch\s*\(([^{]*)\)\s*\{/g)].at(-1)?.[1];
    return membersOf(subject && typeOf(subject, earlier, containers), containers)?.get(tag);
  }
  const header = earlier.trimEnd();
  if (!header.endsWith(')')) return;
  const open = openingIndex(header);
  const operands = header.slice(open + 1, -1);
  if (!/\bfor\s*$/.test(header.slice(0, open))) return typeOf(operands, earlier, containers);
  const position = captures.split(',').findIndex((capture) => capture.replace('*', '').trim() === name);
  return elementOf(typeOf(operands.split(',')[position] ?? '', earlier, containers));
}

/** The structs and unions of a program by their names, and the program itself, whose functions they can call, as `''`. */
function containersOf(code: string): Map<string, Container> {
  const containers = new Map([['', containerOf(code)]]);
  for (const { 0: header, 1: name, index } of code.matchAll(
    new RegExp(`${DECLARATION}(${NAME})\\s*=\\s*(?:struct|union)\\s*(?:\\([^)]*\\)\\s*)?\\{`, 'g')
  ))
    containers.set(name, containerOf(code.slice(index + header.length)));
  // A parameter can declare the struct it takes, which has no name.
  for (const { 0: header, 1: name, index } of code.matchAll(new RegExp(`(${NAME})\\s*:\\s*struct\\s*\\{`, 'g')))
    containers.set(`struct ${name}`, containerOf(code.slice(index + header.length)));
  return containers;
}

/** The members of a value of a type; the program itself is the type of no value. */
function membersOf(type: string | undefined, containers: Map<string, Container>): Map<string, string> | undefined {
  return type ? containers.get(type)?.members : undefined;
}

function errorNames(code: string): string[] {
  const sets = [...code.matchAll(/\berror\s*(?:\{([^}]*)\}|\.(\w+))/g)].map(([, set, name]) => set ?? name);
  return [...new Set(sets.join(' ').match(/\w+/g))];
}

/** Reads the declarations at the start of `text`, up to the brace that closes their container. */
function containerOf(text: string): Container {
  let outer = '';
  let depth = 0;
  for (const character of text) {
    if (')}'.includes(character) && --depth < 0) break;
    if (depth === 0) outer += character;
    if ('({'.includes(character)) depth++;
  }
  const members = new Map<string, string>();
  for (const [, field, type] of outer.matchAll(new RegExp(`(?<![\\w.])(${NAME})\\s*:([^,=;(){}]*)`, 'g')))
    members.set(field, plainType(type));
  for (const [, name, type] of outer.matchAll(new RegExp(`\\bfn\\s+(${NAME})\\s*\\(\\)([^{;]*)`, 'g')))
    members.set(name, plainType(type));
  return { members };
}

function elementOf(type: string | undefined): string | undefined {
  return type?.startsWith('[') ? plainType(type.slice(type.indexOf(']') + 1)) : undefined;
}

function plainType(type: string): string {
  return type
    .replace(/^.*!/s, '')
    .replace(/^(?:[?*\s]|const\s)+/, '')
    .trimEnd();
}

/** The expression before the final dot: a name, a call or an element, and what it is selected from. */
function receiverOf(before: string): string {
  const end = before.length - 1;
  let start = end;
  for (;;) {
    const text = before.slice(0, start);
    if (/[)\]}]$/.test(text)) start = openingIndex(text);
    else {
      const name = new RegExp(`(?:\\.[?*])|(?:\\.?${NAME})$`).exec(text)?.[0];
      if (!name || !text.endsWith(name)) return before.slice(start, end);
      start -= name.length;
      if (!name.startsWith('.')) return before.slice(start, end);
    }
  }
}

/** Where the bracket that closes at the end of the text opens. */
function openingIndex(text: string): number {
  let depth = 0;
  for (let index = text.length - 1; index > 0; index--) {
    if (')]}'.includes(text[index])) depth++;
    else if ('([{'.includes(text[index]) && --depth === 0) return index;
  }
  return 0;
}
