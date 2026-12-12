// oxlint-disable unicorn/no-null -- PHP's null is a value of the language, which JavaScript's null represents.
// code-gauge-allow-file fileNcss -- File and directory functions share the same virtual filesystem and stream helpers.
import picomatch from 'picomatch/posix.js';

import { FileSystemError, resolvePath } from '../interpreter/programIo';
import { enc } from './bytes';
import { valueName } from './conversions';
import { throwError, warn } from './errors';
import { openPath } from './libStream';
import { defineConstant, defineFunction } from './native';
import { toStr } from './operators';
import { PhpThrow, rt } from './runtime';
import {
  changeDirectory,
  currentDirectory,
  directoryStream,
  fileSystemFailure,
  fileText,
  hostPath,
  isStream,
  newStreamResource,
  openStream,
  type Stream,
  takeResourceId,
} from './streams';
import { UnsupportedFeatureError } from './unsupported';
import { PhpArray, PhpObject, type Value } from './values';

const s = (value: Value): string => value as string;

defineConstant('FILE_USE_INCLUDE_PATH', 1n);
defineConstant('FILE_IGNORE_NEW_LINES', 2n);
defineConstant('FILE_SKIP_EMPTY_LINES', 4n);
defineConstant('FILE_APPEND', 8n);
defineConstant('FILE_NO_DEFAULT_CONTEXT', 16n);
defineConstant('SCANDIR_SORT_ASCENDING', 0n);
defineConstant('SCANDIR_SORT_DESCENDING', 1n);
defineConstant('SCANDIR_SORT_NONE', 2n);
// The values of glibc, which PHP on Linux takes these from.
defineConstant('GLOB_ERR', 1n);
defineConstant('GLOB_MARK', 2n);
defineConstant('GLOB_NOSORT', 4n);
defineConstant('GLOB_NOCHECK', 16n);
defineConstant('GLOB_NOESCAPE', 64n);
defineConstant('GLOB_BRACE', 1024n);
defineConstant('GLOB_ONLYDIR', 8192n);
defineConstant('GLOB_AVAILABLE_FLAGS', 9303n);

/** Opens a stream for a function that reads or writes a whole file, which takes a resource id as PHP's does. */
function withStream<T>(
  functionName: string,
  path: string,
  mode: string,
  use: (stream: Stream) => T,
  beforeOpen?: () => void
): T | false {
  const stream = openPath(functionName, path, mode, beforeOpen);
  if (!stream) return false;
  takeResourceId();
  return use(stream);
}

// Whole files --------------------------------------------------------------------------------------------------------

defineFunction(
  'file_get_contents(string $filename, bool $use_include_path = false, $context = null, int $offset = 0, ?int $length = null): string|false',
  ({ args }) => {
    const offset = args[3] === undefined ? 0 : Number(args[3] as bigint);
    const length = args[4] === undefined || args[4] === null ? undefined : Number(args[4] as bigint);
    if (length !== undefined && length < 0) {
      throwError('ValueError', 'file_get_contents(): Argument #5 ($length) must be greater than or equal to 0');
    }
    return withStream('file_get_contents', s(args[0]), 'rb', (stream) => {
      if (!seekTo(stream, offset)) return false;
      return length === undefined ? stream.readRest() : stream.read(length);
    });
  }
);

/** Moves to the offset `file_get_contents` starts reading at, counted from the end when negative. */
function seekTo(stream: Stream, offset: number): boolean {
  if (offset === 0) return true;
  const position = offset < 0 ? stream.length + offset : offset;
  if (position < 0 || !stream.isSeekable) {
    warn(`file_get_contents(): Failed to seek to position ${offset} in the stream`);
    return false;
  }
  stream.seek(position);
  return true;
}

defineFunction('file(string $filename, int $flags = 0, $context = null): array|false', ({ args }) => {
  const flags = args[1] === undefined ? 0n : (args[1] as bigint);
  // FILE_USE_INCLUDE_PATH | FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES | FILE_NO_DEFAULT_CONTEXT
  if ((flags & ~23n) !== 0n) throwError('ValueError', 'file(): Argument #2 ($flags) must be a valid flag value');
  const content = withStream('file', s(args[0]), 'rb', (stream) => stream.readRest());
  if (content === false) return false;
  return PhpArray.list(fileLines(content, (flags & 2n) === 0n, (flags & 4n) !== 0n));
});

/** The lines of a file as `file` splits them, with their line breaks or without them and their `\r`. */
function fileLines(content: string, keepNewLines: boolean, skipEmpty: boolean): string[] {
  const lines: string[] = [];
  let start = 0;
  for (let end = content.indexOf('\n'); end !== -1; end = content.indexOf('\n', start)) {
    rt().spend();
    if (keepNewLines) lines.push(content.slice(start, end + 1));
    else {
      const lineEnd = end > 0 && content[end - 1] === '\r' ? end - 1 : end;
      if (!skipEmpty || lineEnd > start) lines.push(content.slice(start, lineEnd));
    }
    start = end + 1;
  }
  if (start < content.length) lines.push(content.slice(start));
  return lines;
}

defineFunction(
  'file_put_contents(string $filename, mixed $data, int $flags = 0, $context = null): int|false',
  ({ args }) => {
    const flags = args[2] === undefined ? 0n : (args[2] as bigint);
    // PHP converts the data only once the destination has opened and been truncated, writing what it converted before
    // an exception, so a failed open leaves a source stream unread and a stream on the destination itself reads
    // nothing; only a write the virtual file system cannot represent leaves the file as it was.
    let contents: Contents | undefined;
    const locked = (flags & 2n) !== 0n;
    const append = (flags & 8n) !== 0n;
    if (locked && /^php:\/\//i.test(s(args[0]))) {
      warn('file_put_contents(): Exclusive locks may only be set for regular files');
      return false;
    }
    return withStream(
      'file_put_contents',
      s(args[0]),
      append ? 'ab' : locked ? 'cb' : 'wb',
      (stream) => {
        try {
          if (locked && !stream.lock('exclusive', false)) {
            warn('file_put_contents(): Exclusive locks may only be set for regular files');
            return false;
          }
          if (locked && !append) stream.truncate(0);
          contents ??= contentsOf(args[1]);
          if (contents.text !== '') stream.write(contents.text);
          if (contents.error) throw contents.error;
          return BigInt(contents.text.length);
        } finally {
          stream.close();
        }
      },
      () => {
        contents = contentsOf(args[1]);
        fileText(contents.text);
      }
    );
  }
);

/** The bytes `file_put_contents` writes, and the exception that stopped converting the data after them, if any. */
interface Contents {
  text: string;
  error?: PhpThrow;
}

/**
 * The bytes `file_put_contents` writes for its data: a string, the strings of an array, or what a stream has left.
 * After an array element throws, PHP converts the remaining elements while the exception is pending, which skips
 * their `__toString` calls, so objects other than resources among them contribute nothing.
 */
function contentsOf(data: Value): Contents {
  if (isStream(data)) return { text: openStream(data, 'file_put_contents', '$data').readRest() };
  if (!(data instanceof PhpArray)) {
    try {
      return { text: toStr(data) };
    } catch (error) {
      return { text: '', error: phpThrowOf(error) };
    }
  }
  let text = '';
  let error: PhpThrow | undefined;
  const runtime = rt();
  for (const value of data.iterValues()) {
    let part = '';
    if (!error || !(value instanceof PhpObject && !value.isResource)) {
      try {
        part = toStr(value);
      } catch (error_) {
        error = phpThrowOf(error_);
      }
    }
    runtime.ensureStringFits(text.length + part.length);
    runtime.spend(Math.ceil((part.length + 1) / 64));
    text += part;
  }
  return { text, error };
}

function phpThrowOf(error: unknown): PhpThrow {
  if (error instanceof PhpThrow) return error;
  throw error;
}

defineFunction('readfile(string $filename, bool $use_include_path = false, $context = null): int|false', ({ args }) =>
  withStream('readfile', s(args[0]), 'rb', (stream) => {
    const content = stream.readRest();
    rt().echo(content);
    return BigInt(content.length);
  })
);

defineFunction('copy(string $from, string $to, $context = null): bool', ({ args }) => {
  const from = s(args[0]);
  const to = s(args[1]);
  if (from === '') throwError('ValueError', 'Path must not be empty');
  const files = rt().io.files;
  if (files.kindOf(hostPath(from)) === 'directory') {
    warn('copy(): The first argument to copy() function cannot be a directory');
    return false;
  }
  if (to !== '' && files.isSameFile(hostPath(from), hostPath(to))) return false;
  const source = withStream('copy', from, 'rb', (stream) => stream.readRest());
  if (source === false) return false;
  return withStream('copy', to, 'wb', (stream) => {
    if (source !== '') stream.write(source);
    return true;
  });
});

// Entries ------------------------------------------------------------------------------------------------------------

/** What a path names, or `undefined` when it names nothing or cannot name a file. */
function kindOf(path: string): 'file' | 'directory' | undefined {
  if (path === '' || path.includes('\0')) return undefined;
  return rt().io.files.kindOf(hostPath(path));
}

function nonemptyPath(path: string): string {
  if (path === '') throw new FileSystemError('ENOENT', path);
  return hostPath(path);
}

defineFunction('file_exists(string $filename): bool', ({ args }) => kindOf(s(args[0])) !== undefined);
defineFunction('is_file(string $filename): bool', ({ args }) => kindOf(s(args[0])) === 'file');
defineFunction('is_dir(string $filename): bool', ({ args }) => kindOf(s(args[0])) === 'directory');
defineFunction('is_readable(string $filename): bool', ({ args }) => kindOf(s(args[0])) !== undefined);
defineFunction('is_writable(string $filename): bool', ({ args }) => kindOf(s(args[0])) !== undefined);
defineFunction('is_writeable(string $filename): bool', ({ args }) => kindOf(s(args[0])) !== undefined);

defineFunction('filesize(string $filename): int|false', ({ args }) => {
  const path = s(args[0]);
  const kind = kindOf(path);
  if (kind === undefined) {
    if (path !== '') warn(`filesize(): stat failed for ${path}`);
    return false;
  }
  // Linux reports the size of a directory as the size of its first block.
  if (kind === 'directory') return 4096n;
  return BigInt(enc(rt().io.files.readFile(hostPath(path))).length);
});

defineFunction('touch(string $filename, ?int $mtime = null, ?int $atime = null): bool', ({ args }) => {
  const path = s(args[0]);
  if (path === '') return false;
  // Modification times are not modeled, so touching an existing file or directory changes nothing.
  if (kindOf(path) !== undefined) return true;
  const failure = fileSystemFailure(() => {
    rt().io.files.open(hostPath(path), { create: 'always', truncate: false, append: true });
  });
  if (failure) warn(`touch(): Unable to create file ${path} because ${failure}`);
  return failure === undefined;
});

defineFunction('unlink(string $filename, $context = null): bool', ({ args }) => {
  const path = s(args[0]);
  const failure = fileSystemFailure(() => rt().io.files.remove(nonemptyPath(path), 'file'));
  if (failure) warn(`unlink(${path}): ${failure}`);
  return failure === undefined;
});

defineFunction('rename(string $from, string $to, $context = null): bool', ({ args }) => {
  const from = s(args[0]);
  const to = s(args[1]);
  const failure = fileSystemFailure(() => {
    const source = nonemptyPath(from);
    const destination = nonemptyPath(to);
    rt().io.files.rename(source, destination);
    const oldPath = resolvePath(source);
    const cwd = currentDirectory();
    if (cwd === oldPath || cwd.startsWith(`${oldPath}/`))
      changeDirectory(`${resolvePath(destination)}${cwd.slice(oldPath.length)}`);
  });
  if (failure) warn(`rename(${from},${to}): ${failure}`);
  return failure === undefined;
});

// Directories --------------------------------------------------------------------------------------------------------

defineFunction(
  'mkdir(string $directory, int $permissions = 0777, bool $recursive = false, $context = null): bool',
  ({ args }) => {
    const input = s(args[0]);
    if (input === '' && args[2] === true) {
      warn('mkdir(): Invalid path');
      return false;
    }
    const files = rt().io.files;
    const failure = fileSystemFailure(() => {
      const path = nonemptyPath(input);
      if (args[2] === true && files.kindOf(path) !== undefined) throw new FileSystemError('EEXIST', path);
      files.createDirectory(path, args[2] === true);
    });
    if (failure) warn(`mkdir(): ${failure}`);
    return failure === undefined;
  }
);

defineFunction('rmdir(string $directory, $context = null): bool', ({ args }) => {
  const path = s(args[0]);
  const failure = fileSystemFailure(() => rt().io.files.remove(nonemptyPath(path), 'directory'));
  if (failure) warn(`rmdir(${path}): ${failure}`);
  return failure === undefined;
});

/** The entries of a directory with `.` and `..`, sorted by their bytes as PHP's `scandir` sorts them. */
function directoryEntries(functionName: string, path: string): string[] | undefined {
  let names: string[] = [];
  const failure = fileSystemFailure(() => {
    names = rt().io.files.list(nonemptyPath(path));
  });
  if (failure) {
    warn(`${functionName}(${path}): Failed to open directory: ${failure}`);
    return undefined;
  }
  return ['.', '..', ...names.map((name) => enc(name))].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

defineFunction(
  'scandir(string $directory, int $sorting_order = SCANDIR_SORT_ASCENDING, $context = null): array|false',
  ({ args }) => {
    const path = s(args[0]);
    if (path === '') throwError('ValueError', 'scandir(): Argument #1 ($directory) must not be empty');
    const names = directoryEntries('scandir', path);
    if (!names) {
      const failure = fileSystemFailure(() => rt().io.files.list(hostPath(path))) as string;
      warn(`scandir(): (errno ${ERRNO[failure] ?? 0}): ${failure}`);
      return false;
    }
    takeResourceId();
    return PhpArray.list(args[1] === 1n ? names.toReversed() : names);
  }
);

const ERRNO: Record<string, number> = { 'No such file or directory': 2, 'Not a directory': 20 };

defineFunction('opendir(string $directory, $context = null)', ({ args }) => {
  const path = s(args[0]);
  if (path === '') return false;
  const names = directoryEntries('opendir', path);
  if (!names) return false;
  const stream = directoryStream(names);
  const handle = newStreamResource(stream);
  lastDirectories.set(rt(), handle);
  return handle;
});

/** The directory handle `opendir` opened last, which the directory functions use when given none. */
const lastDirectories = new WeakMap<object, PhpObject>();

function directoryOf(value: Value, functionName: string): { names: string[]; index: number } {
  if (value !== undefined && value !== null && !isStream(value)) {
    throwError(
      'TypeError',
      `${functionName}(): Argument #1 ($dir_handle) must be of type resource or null, ${valueName(value)} given`
    );
  }
  const handle = value ?? lastDirectories.get(rt());
  if (!handle)
    throwError('TypeError', `${functionName}(): Argument #1 ($dir_handle) must be a valid Directory resource`);
  const { directory } = openStream(handle, functionName, '$dir_handle');
  if (!directory) {
    throwError('TypeError', `${functionName}(): Argument #1 ($dir_handle) must be a valid Directory resource`);
  }
  return directory;
}

defineFunction('readdir($dir_handle = null): string|false', ({ args }) => {
  const directory = directoryOf(args[0], 'readdir');
  return directory.names[directory.index++] ?? false;
});
defineFunction('rewinddir($dir_handle = null): void', ({ args }) => {
  directoryOf(args[0], 'rewinddir').index = 0;
  return null;
});
defineFunction('closedir($dir_handle = null): void', ({ args }) => {
  directoryOf(args[0], 'closedir');
  const handle = (args[0] ?? lastDirectories.get(rt())) as PhpObject;
  openStream(handle, 'closedir', '$dir_handle').isClosed = true;
  return null;
});

defineFunction('getcwd(): string|false', () => enc(currentDirectory()));
defineFunction('chdir(string $directory): bool', ({ args }) => {
  const input = s(args[0]);
  const path = input === '' ? '' : hostPath(input);
  const kind = input === '' ? undefined : rt().io.files.kindOf(path);
  if (kind !== 'directory') {
    const message = kind === 'file' ? 'Not a directory' : 'No such file or directory';
    warn(`chdir(): ${message} (errno ${ERRNO[message]})`);
    return false;
  }
  changeDirectory(path);
  return true;
});
defineFunction('realpath(string $path): string|false', ({ args }) => {
  const path = hostPath(s(args[0]) || '.');
  if (rt().io.files.kindOf(path) === undefined) return false;
  return enc(resolvePath(path));
});

// code-gauge-allow functionCognitiveComplexity -- Applies each of the glob flags in the order glibc does.
defineFunction('glob(string $pattern, int $flags = 0): array|false', ({ args }) => {
  const flags = args[1] === undefined ? 0n : (args[1] as bigint);
  const pattern = s(args[0]);
  const escapes = (flags & 64n) === 0n;
  const patterns = (flags & 1024n) === 0n ? [pattern] : expandBraces(pattern, escapes);
  let paths: string[] = [];
  for (const each of patterns) {
    const matches = globMatches(each, escapes);
    if (matches.length === 0 && (flags & 16n) !== 0n) matches.push(each);
    paths.push(...matches);
  }
  if ((flags & 8192n) !== 0n) paths = paths.filter((path) => kindOf(path) === 'directory');
  if ((flags & 2n) !== 0n)
    paths = paths.map((path) => (kindOf(path) === 'directory' && !path.endsWith('/') ? `${path}/` : path));
  if ((flags & 4n) === 0n && (flags & 1024n) === 0n) paths.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return PhpArray.list(paths);
});

/** The patterns that GLOB_BRACE makes of a pattern, in the order glibc tries them. */
// code-gauge-allow functionNcss -- Expands nested braces lazily in the order PHP uses.
function* expandBraces(pattern: string, escapes: boolean): Generator<string> {
  const pending = [pattern];
  const runtime = rt();
  while (pending.length > 0) {
    const current = pending.pop() as string;
    runtime.spend(1 + current.length);
    let open = 0;
    while (open < current.length && current[open] !== '{') open += escapes && current[open] === '\\' ? 2 : 1;
    if (open >= current.length) open = -1;
    let depth = 0;
    const boundaries: number[] = [open];
    let close = -1;
    for (let index = open; open !== -1 && index < current.length; index++) {
      if (escapes && current[index] === '\\') index++;
      else if (current[index] === '{') depth++;
      else if (current[index] === '}' && --depth === 0) {
        close = index;
        break;
      } else if (current[index] === ',' && depth === 1) boundaries.push(index);
    }
    if (close < 0) {
      yield current;
      continue;
    }
    const prefix = current.slice(0, open);
    const suffix = current.slice(close + 1);
    let end = close;
    for (let i = boundaries.length - 1; i >= 0; i--) {
      const start = boundaries[i];
      runtime.spend(1 + prefix.length + end - start + suffix.length);
      pending.push(prefix + current.slice(start + 1, end) + suffix);
      end = start;
    }
  }
}

/** The paths that a pattern matches, walking the directories that its names match one at a time. */
// code-gauge-allow functionCognitiveComplexity -- Walks components while preserving slash and escaping semantics.
function globMatches(pattern: string, escapes: boolean): string[] {
  if (escapes)
    pattern = pattern.replaceAll(
      /(\\+)\//g,
      (_, slashes: string) => `${slashes.slice(0, slashes.length & 1 ? -1 : undefined)}/`
    );
  const names = pattern.split('/').filter((name) => name !== '');
  let prefixes = [pattern.startsWith('/') ? '/' : ''];
  for (const name of names) {
    const regex = /[*?[]/.test(name) ? globRegex(name, escapes) : undefined;
    const literal = escapes ? name.replaceAll(/\\(.)/g, '$1') : name;
    const next = prefixes.flatMap((prefix) =>
      regex
        ? matchingEntries(prefix, regex, literal.startsWith('.')).map((entry) => prefix + entry)
        : [prefix + literal]
    );
    prefixes = next.map((path) => (path.endsWith('/') ? path : `${path}/`));
  }
  const matches = prefixes
    .map((path) => (path === '/' ? path : path.slice(0, -1)))
    .filter((path) => path !== '' && kindOf(path) !== undefined);
  return pattern.endsWith('/')
    ? matches.filter((path) => kindOf(path) === 'directory').map((path) => (path.endsWith('/') ? path : `${path}/`))
    : matches;
}

/** The names in a directory that a pattern's name matches, where only a name starting with `.` matches hidden ones. */
function matchingEntries(directory: string, regex: RegExp, matchesHidden: boolean): string[] {
  const path = directory === '' ? '.' : directory;
  if (kindOf(path) !== 'directory') return [];
  return ['.', '..', ...rt().io.files.list(hostPath(path))]
    .map((entry) => enc(entry))
    .filter((entry) => (matchesHidden || !entry.startsWith('.')) && regex.test(entry));
}

// code-gauge-allow functionCognitiveComplexity -- Parses ordinary glob tokens and delegates POSIX classes to the matcher.
// code-gauge-allow functionNcss -- Keeps the token conversion and its error handling together.
function globRegex(name: string, escapes: boolean): RegExp {
  if (name.includes('[:')) {
    const classes = [...name.matchAll(/\[:([^:]*):\]/g)];
    if (
      classes.some(
        (match) =>
          !/^(?:alnum|alpha|ascii|blank|cntrl|digit|graph|lower|print|punct|space|upper|word|xdigit)$/.test(
            match[1] ?? ''
          )
      )
    )
      throw new UnsupportedFeatureError('glob の POSIX 文字クラス');
    return picomatch.makeRe(escapes ? name : name.replaceAll('\\', String.raw`\\`), {
      posix: true,
      dot: true,
      noext: true,
      nobrace: true,
      noglobstar: true,
      nonegate: true,
    });
  }
  let source = '';
  for (let index = 0; index < name.length; index++) {
    const char = name[index] as string;
    if (char === '*') source += '[^]*';
    else if (char === '?') source += '[^]';
    else if (char === '[') {
      const end = name.indexOf(']', index + 2);
      if (end === -1) source += String.raw`\[`;
      else {
        const body = name
          .slice(index + 1, end)
          .replace(/^!/, '^')
          .replaceAll('\\', String.raw`\\`);
        source += `[${body}]`;
        index = end;
      }
    } else if (char === '\\' && escapes && index + 1 < name.length) {
      source += escapeRegex(name[++index] as string);
    } else source += escapeRegex(char);
  }
  try {
    return new RegExp(`^${source}$`);
  } catch {
    throw new UnsupportedFeatureError('glob の正しくない文字クラス（[z-a] など）');
  }
}

function escapeRegex(char: string): string {
  return char.replaceAll(/[$()*+.?[\\\]^{|}/-]/g, String.raw`\$&`);
}

// Paths, which these functions handle as strings without touching any file ------------------------------------------

defineFunction('basename(string $path, string $suffix = ""): string', ({ args }) =>
  basenameOf(s(args[0]), args[1] === undefined ? '' : s(args[1]))
);

export function basenameOf(fullPath: string, suffix = ''): string {
  let path = fullPath.replace(/\/+$/, '');
  path = path.slice(path.lastIndexOf('/') + 1);
  if (suffix !== '' && path.endsWith(suffix) && path !== suffix) path = path.slice(0, -suffix.length);
  return path;
}

defineFunction('dirname(string $path, int $levels = 1): string', ({ args }) => {
  const levels = (args[1] as bigint | undefined) ?? 1n;
  if (levels < 1n) throwError('ValueError', 'dirname(): Argument #2 ($levels) must be greater than or equal to 1');
  return dirnameOf(s(args[0]), levels);
});

defineConstant('PATHINFO_DIRNAME', 1n);
defineConstant('PATHINFO_BASENAME', 2n);
defineConstant('PATHINFO_EXTENSION', 4n);
defineConstant('PATHINFO_FILENAME', 8n);
defineConstant('PATHINFO_ALL', 15n);

defineFunction('pathinfo(string $path, int $flags = PATHINFO_ALL): array|string', ({ args }) => {
  const path = s(args[0]);
  const flags = args[1] === undefined ? 15n : (args[1] as bigint);
  const parts = new PhpArray();
  if ((flags & 1n) !== 0n) {
    const directory = dirnameOf(path);
    if (directory !== '') parts.set('dirname', directory);
  }
  const base = basenameOf(path);
  if ((flags & 2n) !== 0n) parts.set('basename', base);
  const dot = base.lastIndexOf('.');
  if ((flags & 4n) !== 0n && dot !== -1) parts.set('extension', base.slice(dot + 1));
  if ((flags & 8n) !== 0n) parts.set('filename', dot === -1 ? base : base.slice(0, dot));
  if (flags === 15n) return parts;
  return parts.size > 0 ? (parts.iterValues().next().value as Value) : '';
});

export function dirnameOf(path: string, levels = 1n): string {
  if (path === '') return '';
  let end = path.length;
  for (let level = 0n; level < levels; level++) {
    rt().spend();
    while (end > 0 && path[end - 1] === '/') end--;
    if (end === 0) return path.startsWith('/') ? '/' : '.';
    end = path.lastIndexOf('/', end - 1);
    if (end === -1) return '.';
  }
  while (end > 0 && path[end - 1] === '/') end--;
  return end === 0 ? '/' : path.slice(0, end);
}
