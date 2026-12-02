import { rejectControlVariable } from './capabilities';
import { compareCollated } from './collation';
import { hasExtendedGlob, hasPatternCharacters, matchesPattern } from './pattern';
import type { Shell } from './shell';

/**
 * The paths in the run's file system that a pattern matches, in the locale's collation order, as Bash's pathname
 * expansion finds them: each `/`-separated part matches the names in one directory, names starting with `.` match
 * only a part starting with `.` unless `dotglob` is on, a trailing `/` matches only directories, and with `globstar`
 * a `**` part matches any number of directories.
 *
 * @param pattern The field as a pattern, where a backslash quotes the character after it.
 */
export function expandPathname(shell: Shell, pattern: string): string[] {
  rejectControlVariable(shell.store.readScalar('GLOBIGNORE'), 'GLOBIGNORE', 'パス名展開');
  rejectControlVariable(shell.store.readScalar('GLOBSORT'), 'GLOBSORT', 'パス名展開の並び順');
  const absolute = pattern.startsWith('/');
  const parts = patternParts(shell, pattern);
  if (absolute) parts.shift();
  let paths: string[] = [absolute ? '/' : ''];
  for (const [index, part] of parts.entries()) {
    const isLast = index === parts.length - 1;
    if (part === '' && isLast) {
      // The directory a `**` part stands for itself already ends with `/`, and the working directory, an empty
      // path, is no match.
      paths = paths
        .filter((path) => path !== '' && kindOf(shell, path) === 'directory')
        .map((path) => (path.endsWith('/') ? path : `${path}/`));
      break;
    }
    if (part === '') {
      paths = paths.map((path) => `${path}/`);
      continue;
    }
    paths = paths.flatMap((path) => expandPart(shell, path, part, isLast));
    if (paths.length === 0) return [];
  }
  return paths.toSorted(compareCollated);
}

/**
 * The `/`-separated parts of a pattern, where Bash reads successive `**` parts as one, listing each path once; at the
 * start of the pattern also across repeated slashes.
 */
function patternParts(shell: Shell, pattern: string): string[] {
  const parts = pattern.split('/');
  if (!shell.options.globstar) return parts;
  const kept: string[] = [];
  for (const part of parts) {
    const leading = kept[0] === '**' && kept.slice(1).every((keptPart) => keptPart === '');
    if (part === '**' && (kept.at(-1) === '**' || leading)) kept.length = leading ? 1 : kept.length;
    else kept.push(part);
  }
  return kept;
}

function expandPart(shell: Shell, directory: string, part: string, isLast: boolean): string[] {
  const join = (name: string): string => joinPath(directory, name);
  if (!isPatternPart(shell, part)) {
    const path = join(part.replaceAll(/\\(.)/g, '$1'));
    return isLast ? (kindOf(shell, path) ? [path] : []) : kindOf(shell, path) === 'directory' ? [path] : [];
  }
  if (part === '**' && shell.options.globstar) return descendants(shell, directory, isLast).map(join);
  const names = listNames(shell, directory).filter((name) => matchesName(shell, part, name));
  const paths = names.map(join);
  return isLast ? paths : paths.filter((path) => kindOf(shell, path) === 'directory');
}

function isPatternPart(shell: Shell, part: string): boolean {
  const step = shell.runtime.step;
  return hasPatternCharacters(part, step) || (shell.options.extglob && hasExtendedGlob(part, step));
}

function matchesName(shell: Shell, part: string, name: string): boolean {
  if (name.startsWith('.') && !shell.options.dotglob && !namesLeadingDot(part, shell.options.extglob)) return false;
  return matchesPattern(part, name, shell.runtime.step, {
    extmatch: shell.options.extglob,
    fold: shell.options.nocaseglob,
  });
}

/**
 * Whether a pattern part spells out a leading `.`, which a name starting with `.` needs to match: it starts with one,
 * or, as Bash's `extglob_skipname` checks, it starts with an extended group other than `!(...)` one of whose
 * alternatives does, or with a `?(...)` or `*(...)` group, which may match nothing, followed by a part that does.
 */
function namesLeadingDot(part: string, extglob: boolean): boolean {
  if (/^(\\)?\./.test(part)) return true;
  if (!extglob || !/^[*+?@]\(/.test(part)) return false;
  const group = readGroup(part.slice(2));
  if (!group) return false;
  if (group.alternatives.some((alternative) => namesLeadingDot(alternative, extglob))) return true;
  return '?*'.includes(part[0]) && namesLeadingDot(part.slice(2 + group.length), extglob);
}

/**
 * The `|`-separated alternatives of a group whose text after its `(` is `text`, and the length through its `)`, or
 * `undefined` when it is not closed.
 */
function readGroup(text: string): { alternatives: string[]; length: number } | undefined {
  const alternatives: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    const c = text[index];
    if (c === '\\') index++;
    else if (c === '(') depth++;
    else if (c === '|' && depth === 0) {
      alternatives.push(text.slice(start, index));
      start = index + 1;
    } else if (c === ')') {
      if (depth === 0) return { alternatives: [...alternatives, text.slice(start, index)], length: index + 1 };
      depth--;
    }
  }
  return undefined;
}

/**
 * What `**` matches under `globstar`: the directory itself (as an empty path) and every directory below it, or as the
 * last part also every file below it, as paths relative to the directory; a last `**` leaves out the working
 * directory, though not a named one.
 */
function descendants(shell: Shell, directory: string, isLast: boolean): string[] {
  const found: string[] = isLast && directory === '' ? [] : [''];
  const pending: string[] = [''];
  for (let relative = pending.pop(); relative !== undefined; relative = pending.pop()) {
    for (const name of listNames(shell, joinPath(directory, relative))) {
      if (name.startsWith('.') && !shell.options.dotglob) continue;
      const path = joinPath(relative, name);
      if (kindOf(shell, joinPath(directory, path)) === 'directory') {
        found.push(path);
        pending.push(path);
      } else if (isLast) found.push(path);
    }
  }
  return found;
}

/** A path under a directory, where an empty directory is the working directory and an empty name the directory. */
function joinPath(directory: string, name: string): string {
  if (directory === '') return name;
  if (name === '') return directory.endsWith('/') ? directory : `${directory}/`;
  return directory.endsWith('/') ? `${directory}${name}` : `${directory}/${name}`;
}

function listNames(shell: Shell, directory: string): string[] {
  const path = shell.absolutePath(directory === '' ? '.' : directory);
  if (shell.runtime.io.files.kindOf(path) !== 'directory') return [];
  return shell.runtime.io.files.list(path);
}

function kindOf(shell: Shell, path: string): 'file' | 'directory' | undefined {
  return shell.runtime.io.files.kindOf(shell.absolutePath(path === '' ? '.' : path));
}
