import { FileSystemError, type FileSystemErrorCode, type OpenMode, resolvePath } from '../interpreter/programIo';
import type { Redirect, Word } from './ast';
import { DescriptorTable, nullFile, type OpenFile } from './descriptors';
import { descriptorOfPath } from './fileTests';
import type { Shell } from './shell';

/** The bytes a pipe holds on Linux, up to which Bash passes a here-document through one. */
const PIPE_CAPACITY = 65_536;

/** A redirection that failed, whose message Bash prints before skipping the command with status 1. */
export class RedirectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RedirectionError';
  }
}

const FILE_SYSTEM_MESSAGES: Record<FileSystemErrorCode, string> = {
  ENOENT: 'No such file or directory',
  EEXIST: 'File exists',
  EISDIR: 'Is a directory',
  ENOTDIR: 'Not a directory',
  ENOTEMPTY: 'Directory not empty',
  EINVAL: 'Invalid argument',
};

/** The message Bash prints for a failed file operation on `path`, as `strerror` words it. */
export function fileSystemMessage(error: FileSystemError): string {
  return FILE_SYSTEM_MESSAGES[error.code];
}

/**
 * Applies redirections to the shell's descriptors in order, as Bash does after expanding a command's words, throwing
 * a `RedirectionError` at the first that fails. Adds to `changed` each descriptor that the command's end restores:
 * all but those a `{name}` redirection opens, which Bash leaves open.
 */
export function applyRedirects(shell: Shell, redirects: readonly Redirect[], changed: number[] = []): void {
  for (const redirect of redirects) applyRedirect(shell, redirect, changed);
}

function applyRedirect(shell: Shell, redirect: Redirect, changed: number[]): void {
  if (redirect.kind === 'close') {
    // A close lasts for the command only, as Bash undoes it, whether it names the descriptor or a `{name}` does.
    const fd = redirect.fdVariable ? descriptorOfVariable(shell, redirect.fdVariable) : redirect.fd;
    changed.push(fd);
    shell.fds.close(fd);
    return;
  }
  const target = openRedirectTarget(shell, redirect);
  const file = target === 'close' ? target : target.file;
  if (redirect.fdVariable) {
    // A target that expands to `-` closes the descriptor the variable names for the command, as a written `-` does.
    if (file === 'close') {
      const fd = descriptorOfVariable(shell, redirect.fdVariable);
      changed.push(fd);
      shell.fds.close(fd);
    } else openDescriptorVariable(shell, redirect.fdVariable, file);
  } else {
    const sendsStandardError = target !== 'close' && target.withStandardError;
    for (const fd of sendsStandardError ? [redirect.fd, 2] : [redirect.fd]) {
      changed.push(fd);
      if (file === 'close') shell.fds.close(fd);
      else shell.fds.set(fd, file);
    }
  }
  // A move's source closes; Bash reopens it at the command's end when the destination is a standard descriptor or one
  // a `{name}` allocates, though not another numbered one.
  const movedFrom = target === 'close' ? undefined : target.movedFrom;
  if (movedFrom !== undefined) {
    if (redirect.fdVariable !== undefined || redirect.fd <= 2) changed.push(movedFrom);
    shell.fds.close(movedFrom);
  }
}

/**
 * What Bash 5.3 opens for the text of a here-document or here-string: `/dev/null` for none (neither pipe nor file), a pipe for text that fits
 * in one, and an unnamed file otherwise.
 */
function hereDocumentFile(shell: Shell, text: string): OpenFile {
  const input = shell.runtime.io.textReader(text);
  if (text === '') return { input };
  return { input, type: new TextEncoder().encode(text).length <= PIPE_CAPACITY ? 'pipe' : 'file' };
}

/** Opens `file` on a new descriptor that `{name}` names, which stays after the command, so it is not recorded. */
function openDescriptorVariable(shell: Shell, name: string, file: OpenFile): void {
  const fd = shell.fds.allocate();
  if (!shell.assignVariable(name, String(fd))) throw new RedirectionError(`${name}: cannot assign fd to variable`);
  shell.fds.set(fd, file);
}

// code-gauge-allow functionCognitiveComplexity -- One case per redirection operator, as Bash's `do_redirection_internal` has.
/**
 * Opens what a redirection names, telling whether standard error goes there too, as `&>file`, `&>>file`, and
 * `>&file` with a word that names no descriptor send it.
 */
function openRedirectTarget(
  shell: Shell,
  redirect: Exclude<Redirect, { kind: 'close' }>
): { file: OpenFile; withStandardError: boolean; movedFrom?: number } | 'close' {
  switch (redirect.kind) {
    case 'text': {
      const expanded = shell.expander.expandString(redirect.body);
      const text = redirect.appendsNewline ? `${expanded}\n` : expanded;
      return { file: hereDocumentFile(shell, text), withStandardError: false };
    }
    case 'file': {
      const path = expandTarget(shell, redirect.target);
      const withStandardError = redirect.operator === '&>' || redirect.operator === '&>>';
      return { file: openPath(shell, path, redirect.operator), withStandardError };
    }
    case 'duplicate': {
      const target = expandTarget(shell, redirect.target);
      if (target === '-') return 'close';
      const copy = /^(\d+)(-?)$/.exec(target);
      if (copy) {
        const source = Number(copy[1]);
        const file = shell.fds.get(source);
        // Bash names the descriptor word as written, as `$r`, not its value, without the `-` that moves it.
        const written = copy[2] === '-' ? redirect.target.text.replace(/-$/, '') : redirect.target.text;
        if (!file) throw new RedirectionError(`${written}: Bad file descriptor`);
        // `N>&M-` moves the descriptor: the source closes as well, which the command's end restores.
        const movedFrom = copy[2] === '-' && source !== redirect.fd ? source : undefined;
        return { file, withStandardError: false, movedFrom };
      }
      if (redirect.operator === '>&' && !redirect.hasDescriptor && !redirect.fdVariable) {
        return { file: openPath(shell, target, '>'), withStandardError: true };
      }
      throw new RedirectionError(`${redirect.target.text}: ambiguous redirect`);
    }
  }
}

function expandTarget(shell: Shell, word: Word): string {
  const fields = shell.expander.expandWords([word]);
  if (fields.length !== 1) throw new RedirectionError(`${word.text}: ambiguous redirect`);
  return fields[0];
}

const MODES: Record<Extract<Redirect, { kind: 'file' }>['operator'], OpenMode | 'read'> = {
  '<': 'read',
  '<>': { create: 'always', truncate: false, append: false },
  '>': { create: 'always', truncate: true, append: false },
  '>|': { create: 'always', truncate: true, append: false },
  '&>': { create: 'always', truncate: true, append: false },
  '>>': { create: 'always', truncate: false, append: true },
  '&>>': { create: 'always', truncate: false, append: true },
};

/** Opens a path for a redirection, where `/dev/null`, `/dev/std*`, and `/dev/fd/N` name devices and descriptors. */
// code-gauge-allow functionNcss -- Resolves devices, descriptor paths, noclobber, and the read, write, and read-write modes of one redirection.
export function openPath(
  shell: Shell,
  path: string,
  operator: Extract<Redirect, { kind: 'file' }>['operator']
): OpenFile {
  const { io } = shell.runtime;
  if (path === '') throw new RedirectionError(': No such file or directory');
  const absolute = shell.absolutePath(path);
  const device = resolvePath(absolute);
  if (device === '/dev/null') {
    // It is open only for the access the operator asks for, as other files are.
    const { input, output } = nullFile(io.textReader(''));
    if (operator === '<') return { input };
    return operator === '<>' ? { input, output } : { output };
  }
  const descriptor = descriptorOfPath(device);
  if (descriptor !== undefined) {
    const file = shell.fds.get(descriptor);
    if (!file) throw new RedirectionError(`${path}: No such file or directory`);
    return file;
  }
  if (device.startsWith('/dev/')) shell.rejectDevice(device);
  const mode = MODES[operator];
  try {
    if (mode === 'read') return { input: io.openReader(absolute), path: absolute };
    const clobbers = operator === '>' || operator === '&>';
    if (clobbers && shell.options.noclobber && io.files.kindOf(absolute) === 'file') {
      throw new RedirectionError(`${path}: cannot overwrite existing file`);
    }
    const handle = io.files.open(absolute, mode);
    if (operator !== '<>') return { output: handle, path: absolute };
    const input = io.openReader(absolute);
    return {
      input,
      path: absolute,
      output: {
        write: (text) => {
          handle.writeAt(input.position, text);
          input.position += text.length;
        },
      },
    };
  } catch (error) {
    if (error instanceof FileSystemError) throw new RedirectionError(`${path}: ${fileSystemMessage(error)}`);
    throw error;
  }
}

function descriptorOfVariable(shell: Shell, name: string): number {
  const value = shell.readNamed(name);
  if (value === undefined || !/^\d+$/.test(value)) throw new RedirectionError(`${name}: ambiguous redirect`);
  return Number(value);
}

/** The descriptors a run starts with: standard input, output, and error. */
export function initialDescriptors(shell: Pick<Shell, 'runtime'>): DescriptorTable {
  const { io } = shell.runtime;
  return new DescriptorTable([
    [0, { input: io.stdin.reader }],
    [1, { output: io.stdout }],
    [2, { output: io.stderr }],
  ]);
}
