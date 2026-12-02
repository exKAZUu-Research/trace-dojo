// oxlint-disable unicorn/no-null -- PHP's null is a value of the language, which JavaScript's null represents.
import { compareSync, encodeBase64, hashSync } from 'bcryptjs';

import { ExecutionLimitError } from '../interpreter/limits';
import { bytesToString, dec, enc, lower } from './bytes';
import { autoloadClass, findDeclaredClass } from './classes';
import { setIniZone } from './dateSupport';
import { knownZoneId } from './dateZone';
import { deprecated, notice, throwError, warn } from './errors';
import { defineAlias, defineConstant, defineFunction } from './native';
import { toInt, toStr } from './operators';
import { rt, type Runtime, SCRIPT_PATH } from './runtime';
import { UnsupportedFeatureError } from './unsupported';
import { PhpArray, PhpObject, type Value } from './values';

// Settings -----------------------------------------------------------------------------------------------------------

interface Setting {
  initial: string;
  /** Applies a new value, returning false when PHP rejects it. */
  apply?: (runtime: Runtime, value: string) => boolean;
}

/** Reads an integer setting as PHP's `ZEND_STRTOL` does: its leading digits, or 0. */
function leadingInt(value: string): number {
  return Number.parseInt(/^\s*[+-]?\d+/.exec(value)?.[0] ?? '0', 10);
}

/** The settings programs change, with their values in PHP's CLI without a php.ini. */
const SETTINGS = new Map<string, Setting>([
  [
    'precision',
    {
      initial: '14',
      apply: (runtime, value) => {
        runtime.precision = leadingInt(value);
        return true;
      },
    },
  ],
  [
    'serialize_precision',
    {
      initial: '-1',
      apply: (runtime, value) => {
        runtime.serializePrecision = leadingInt(value);
        return true;
      },
    },
  ],
  [
    'display_errors',
    {
      initial: '1',
      apply: (runtime, value) => {
        const lower = value.toLowerCase();
        if (lower === 'stderr') runtime.displayErrors = 'stderr';
        else
          runtime.displayErrors =
            ['on', 'yes', 'true', 'stdout'].includes(lower) || leadingInt(value) !== 0 ? 'stdout' : 'off';
        return true;
      },
    },
  ],
  [
    'error_reporting',
    {
      initial: '30719',
      apply: (runtime, value) => {
        runtime.errorReporting = BigInt(leadingInt(value));
        return true;
      },
    },
  ],
  ['memory_limit', { initial: '128M', apply: (_, value) => checkMemoryLimit(value) }],
  ['max_execution_time', { initial: '0' }],
  ['date.timezone', { initial: 'UTC', apply: (runtime, value) => applyTimezone(runtime, value) }],
  // oxlint-disable-next-line unicorn/text-encoding-identifier-case -- PHP reports this canonical encoding name.
  ['default_charset', { initial: 'UTF-8' }],
]);

/** Settings PHP has whose effects this grader does not reproduce, which it rejects instead of ignoring. */
const UNMODELED_SETTINGS = new Set([
  'zend.assertions',
  'assert.active',
  'assert.exception',
  'assert.warning',
  'assert.bail',
  'assert.callback',
  'html_errors',
  'log_errors',
  'error_log',
  'error_prepend_string',
  'error_append_string',
  'output_buffering',
  'output_handler',
  'implicit_flush',
  'short_open_tag',
  'include_path',
  'auto_detect_line_endings',
  'arg_separator.output',
  'unserialize_callback_func',
  'unserialize_max_depth',
  'zend.enable_gc',
  'pcre.backtrack_limit',
  'pcre.recursion_limit',
  'pcre.jit',
  'mbstring.language',
  'mbstring.internal_encoding',
  'mbstring.substitute_character',
  'session.save_path',
  'session.name',
  'upload_max_filesize',
  'post_max_size',
  'max_input_time',
  'default_socket_timeout',
  'user_agent',
  'allow_url_fopen',
  'register_argc_argv',
]);

function settingNamed(name: string): Setting | undefined {
  if (UNMODELED_SETTINGS.has(name)) throw new UnsupportedFeatureError(`実行環境の設定（${name}）`);
  return SETTINGS.get(name);
}

function currentValue(runtime: Runtime, name: string, setting: Setting): string {
  return runtime.iniSettings.get(name) ?? setting.initial;
}

const BYTES_IN_USE = 2_097_152;

function checkMemoryLimit(value: string): boolean {
  const match = /^\s*([+-]?\d+)\s*([gkm]?)\s*$/i.exec(value);
  if (!match) {
    if (/^\s*[+-]?\d/.test(value)) throw new UnsupportedFeatureError(`memory_limit の値（${value}）`);
    warn(
      `Invalid "memory_limit" setting. Invalid quantity "${value}": no valid leading digits, interpreting as "0" for backwards compatibility`
    );
    warn(`Failed to set memory limit to 0 bytes (Current memory usage is ${BYTES_IN_USE} bytes)`);
    return false;
  }
  const bytes = Number(match[1]) * 1024 ** ' kmg'.indexOf(match[2].toLowerCase() || ' ');
  if (bytes >= 0 && bytes < BYTES_IN_USE) {
    warn(`Failed to set memory limit to ${bytes} bytes (Current memory usage is ${BYTES_IN_USE} bytes)`);
    return false;
  }
  return true;
}

function applyTimezone(runtime: Runtime, value: string): boolean {
  if (!knownZoneId(value)) {
    const current = runtime.iniSettings.get('date.timezone') ?? 'UTC';
    warn(`ini_set(): Invalid date.timezone value '${value}', using '${current}' instead`);
    return false;
  }
  setIniZone(value);
  return true;
}

defineFunction('ini_get(string $option): string|false', ({ args }) => {
  const name = args[0] as string;
  const setting = settingNamed(name);
  return setting ? currentValue(rt(), name, setting) : false;
});

defineFunction('ini_set(string $option, string|int|float|bool|null $value): string|false', ({ args }) => {
  const runtime = rt();
  const name = args[0] as string;
  const setting = settingNamed(name);
  if (!setting) return false;
  const value = args[1] === null ? '' : toStr(args[1]);
  const previous = currentValue(runtime, name, setting);
  if (setting.apply && !setting.apply(runtime, value)) return false;
  runtime.iniSettings.set(name, value);
  return previous;
});
defineAlias('ini_alter', 'ini_set');

defineFunction('ini_restore(string $option): void', ({ args }) => {
  const runtime = rt();
  const name = args[0] as string;
  const setting = settingNamed(name);
  if (setting && runtime.iniSettings.has(name)) {
    setting.apply?.(runtime, setting.initial);
    runtime.iniSettings.delete(name);
  }
  return null;
});

defineFunction('set_time_limit(int $seconds): bool', ({ args }) => {
  rt().iniSettings.set('max_execution_time', String(args[0] as bigint));
  return true;
});

defineFunction('register_shutdown_function(callable $callback, mixed ...$args): void', ({ args }) => {
  rt().shutdownFunctions.push({ callback: args[0], args: args.slice(1) });
  return null;
});

defineFunction('register_tick_function(callable $callback, mixed ...$args): bool', ({ args }) => {
  rt().tickFunctions.push({ callback: args[0], args: args.slice(1) });
  return true;
});

defineFunction('unregister_tick_function(callable $callback): void', ({ args }) => {
  const runtime = rt();
  const index = runtime.tickFunctions.findIndex(({ callback }) => sameCallable(callback, args[0]));
  if (index === -1) return null;
  if (runtime.tickFunctions[index]?.calling)
    throwError('Error', 'Registered tick function cannot be unregistered while it is being executed');
  const [removed] = runtime.tickFunctions.splice(index, 1);
  runtime.release([removed.callback, ...removed.args], true, true);
  return null;
});

// Autoloading and aliases -------------------------------------------------------------------------------------------

defineFunction(
  'spl_autoload_register(?callable $callback = null, bool $throw = true, bool $prepend = false): bool',
  ({ args }) => {
    const callback = args[0] ?? null;
    if (args[1] === false)
      notice(
        'spl_autoload_register(): Argument #2 ($do_throw) has been ignored, spl_autoload_register() will always throw'
      );
    if (callback === null) throw new UnsupportedFeatureError('ファイルを読み込む既定のオートローダー（spl_autoload）');
    if (sameCallable(callback, 'spl_autoload_call'))
      throwError(
        'ValueError',
        'spl_autoload_register(): Argument #1 ($callback) must not be the spl_autoload_call() function'
      );
    const loaders = rt().autoloaders;
    if (loaders.some((loader) => sameCallable(loader, callback))) return true;
    if (args[2] === true) {
      loaders.unshift(callback);
      for (const position of rt().autoloadPositions) position.index++;
    } else loaders.push(callback);
    return true;
  }
);

defineFunction('spl_autoload_unregister(callable $callback): bool', ({ args }) => {
  const runtime = rt();
  if (sameCallable(args[0], 'spl_autoload_call')) {
    deprecated(
      'spl_autoload_unregister(): Using spl_autoload_call() as a callback for spl_autoload_unregister() is deprecated, to remove all registered autoloaders, call spl_autoload_unregister() for all values returned from spl_autoload_functions()'
    );
    const removed = runtime.autoloaders.splice(0);
    for (const position of runtime.autoloadPositions) position.index = -1;
    runtime.release(removed, true, true);
    return true;
  }
  const index = runtime.autoloaders.findIndex((loader) => sameCallable(loader, args[0]));
  if (index === -1) return false;
  const [removed] = runtime.autoloaders.splice(index, 1);
  for (const position of runtime.autoloadPositions) if (index <= position.index) position.index--;
  runtime.releaseCallResult(removed);
  return true;
});

defineFunction('spl_autoload_functions(): array', () => PhpArray.list(rt().autoloaders));

defineFunction('spl_autoload_call(string $class): void', ({ args }) => {
  autoloadClass(args[0] as string);
  return null;
});

/** Whether two callables name the same function, as PHP compares autoloaders. */
function sameCallable(left: Value, right: Value): boolean {
  const a = callableParts(left);
  const b = callableParts(right);
  if (!a || !b) return left === right;
  if (!sameCallableName(a[1], b[1])) return false;
  const method = a[1];
  if (typeof method !== 'string') return sameCallableName(a[0], b[0]);
  const target = (value: Value | undefined): Value | object | undefined => {
    const cls =
      typeof value === 'string'
        ? rt().classes.get(lower(value.replace(/^\\/, '')))
        : value instanceof PhpObject
          ? value.cls
          : undefined;
    return cls && (typeof value === 'string' || cls.findMethod(lower(method))?.isStatic) ? cls : value;
  };
  const x = target(a[0]);
  const y = target(b[0]);
  return typeof x === 'string' && typeof y === 'string' ? sameCallableName(x, y) : x === y;
}

function callableParts(value: Value): [Value | undefined, Value | undefined] | undefined {
  if (value instanceof PhpArray) return [value.get(0n), value.get(1n)];
  if (typeof value !== 'string') return undefined;
  const separator = value.indexOf('::');
  return separator === -1 ? ['', value] : [value.slice(0, separator), value.slice(separator + 2)];
}

function sameCallableName(x: Value | undefined, y: Value | undefined): boolean {
  return typeof x === 'string' && typeof y === 'string'
    ? lower(x.replace(/^\\/, '')) === lower(y.replace(/^\\/, ''))
    : x === y;
}

defineFunction('class_alias(string $class, string $alias, bool $autoload = true): bool', ({ args }) => {
  const runtime = rt();
  const [name, alias] = args as [string, string];
  const cls = findDeclaredClass(name, args[2] !== false);
  if (!cls) {
    warn(`Class "${name}" not found`);
    return false;
  }
  const key = lower(alias.replace(/^\\/, ''));
  const existing = runtime.classes.get(key);
  if (existing) {
    const previously = existing.decl ? ` (previously declared in ${SCRIPT_PATH}:${existing.declaredRow + 1})` : '';
    warn(`Cannot redeclare class ${alias}${previously}`);
    return false;
  }
  runtime.classes.set(key, cls);
  return true;
});

// Machine information ------------------------------------------------------------------------------------------------

// The grader stands for a typical Linux server, as values that depend on the machine have no right answer.
defineConstant('PHP_OS', 'Linux');
defineConstant('PHP_OS_FAMILY', 'Linux');

const UNAME = new Map([
  ['s', 'Linux'],
  ['n', 'localhost'],
  ['r', '6.8.0'],
  ['v', '#1 SMP PREEMPT_DYNAMIC'],
  ['m', 'x86_64'],
]);

defineFunction('php_uname(string $mode = "a"): string', ({ args }) => {
  const mode = (args[0] as string | undefined) ?? 'a';
  if (mode.length !== 1) throwError('ValueError', 'php_uname(): Argument #1 ($mode) must be a single character');
  if (mode === 'a') return [...UNAME.values()].join(' ');
  const value = UNAME.get(mode);
  if (value === undefined)
    throwError('ValueError', 'php_uname(): Argument #1 ($mode) must be one of "a", "m", "n", "r", "s", or "v"');
  return value;
});

defineFunction('getmypid(): int|false', () => 4242n);

/** About the memory PHP reports for a small script, growing with the array elements and properties allocated. */
function memoryUsage(real: boolean): bigint {
  if (real) return BigInt(BYTES_IN_USE);
  return BigInt(393_216 + rt().allocatedSlots * 32);
}

defineFunction('memory_get_usage(bool $real_usage = false): int', ({ args }) => memoryUsage(args[0] === true));
defineFunction('memory_get_peak_usage(bool $real_usage = false): int', ({ args }) => memoryUsage(args[0] === true));

// Unique and random values -------------------------------------------------------------------------------------------

/** The time `uniqid` last used, in microseconds, which the next call must pass as PHP waits for the clock to. */
const lastUniqueTimes = new WeakMap<Runtime, number>();

defineFunction('uniqid(string $prefix = "", bool $more_entropy = false): string', ({ args }) => {
  const runtime = rt();
  const now = Math.floor((performance.timeOrigin + performance.now()) * 1000);
  const time = Math.max(now, (lastUniqueTimes.get(runtime) ?? 0) + 1);
  lastUniqueTimes.set(runtime, time);
  const seconds = Math.floor(time / 1_000_000).toString(16);
  const micros = (time % 1_000_000).toString(16);
  const id = `${(args[0] as string | undefined) ?? ''}${seconds.padStart(8, '0')}${micros.padStart(5, '0')}`;
  return args[1] === true ? `${id}${(Math.random() * 10).toFixed(8)}` : id;
});

defineFunction('random_bytes(int $length): string', ({ args }) => {
  const length = Number(args[0] as bigint);
  if (length < 1) throwError('ValueError', 'random_bytes(): Argument #1 ($length) must be greater than 0');
  rt().ensureStringFits(length);
  rt().spend(Math.ceil(length / 64));
  return bytesToString(randomBytes(length));
});

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  // getRandomValues fills at most 65,536 bytes at a time.
  for (let start = 0; start < length; start += 65_536) crypto.getRandomValues(bytes.subarray(start, start + 65_536));
  return bytes;
}

// Passwords ----------------------------------------------------------------------------------------------------------

defineConstant('PASSWORD_DEFAULT', '2y');
defineConstant('PASSWORD_BCRYPT', '2y');
defineConstant('PASSWORD_BCRYPT_DEFAULT_COST', 12n);

const DEFAULT_COST = 12;
const BCRYPT_HASH = /^\$2y\$(\d\d)\$[./A-Za-z0-9]{53}$/;

/**
 * The total bcrypt work (the sum of 2^cost) a run may do. bcrypt is slow by design, and bcryptjs takes about 0.2
 * seconds or more for PHP's default cost 12, so its time does not count against the time limit, and this bounds it
 * instead.
 */
const MAX_BCRYPT_WORK = 6 * 2 ** DEFAULT_COST;
const bcryptWork = new WeakMap<Runtime, number>();

function runBcrypt<T>(cost: number, work: () => T): T {
  const runtime = rt();
  const total = (bcryptWork.get(runtime) ?? 0) + 2 ** cost;
  if (total > MAX_BCRYPT_WORK) throw new ExecutionLimitError('time');
  bcryptWork.set(runtime, total);
  runtime.spend();
  return runtime.budget.excludingTime(work);
}

/** The password as bcryptjs takes it: text whose UTF-8 encoding is the password's bytes. */
function passwordText(password: string): string {
  const text = dec(password);
  if (enc(text) !== password) throw new UnsupportedFeatureError('UTF-8 として正しくないバイト列のパスワード');
  return text;
}

function isBcrypt(algo: unknown): boolean {
  return algo === null || algo === '2y' || algo === 1n;
}

defineFunction('password_hash(string $password, string|int|null $algo, array $options = []): string', ({ args }) => {
  const password = args[0] as string;
  const algo = args[1];
  if (!isBcrypt(algo)) {
    if (algo === 'argon2i' || algo === 'argon2id')
      throw new UnsupportedFeatureError(`パスワードのハッシュ方式（${algo}）`);
    throwError('ValueError', 'password_hash(): Argument #2 ($algo) must be a valid password hashing algorithm');
  }
  const options = (args[2] as PhpArray | undefined) ?? new PhpArray();
  const costOption = options.get('cost');
  const convertedCost = costOption === undefined ? BigInt(DEFAULT_COST) : toInt(costOption);
  if (convertedCost < 4n || convertedCost > 31n)
    throwError('ValueError', `Invalid bcrypt cost parameter specified: ${convertedCost}`);
  const cost = Number(convertedCost);
  if (options.get('salt') !== undefined)
    warn('password_hash(): The "salt" option has been ignored, since providing a custom salt is no longer supported');
  if (password.includes('\0')) throwError('ValueError', 'Bcrypt password must not contain null character');
  const salt = `$2y$${String(cost).padStart(2, '0')}$${encodeBase64([...randomBytes(16)], 16)}`;
  return runBcrypt(cost, () => hashSync(passwordText(password), salt));
});

defineFunction('password_verify(string $password, string $hash): bool', ({ args }) => {
  const [password, hash] = args as [string, string];
  const match = /^\$2[aby]\$(\d\d)\$[./A-Za-z0-9]{53}$/.exec(hash);
  if (!match) {
    if (/^\$(1|5|6|argon2id?|2x)\$/.test(hash)) throw new UnsupportedFeatureError('bcrypt 以外のパスワードのハッシュ');
    return false;
  }
  const cost = Number(match[1]);
  if (cost < 4 || cost > 31) return false;
  return runBcrypt(cost, () => compareSync(passwordText(password), hash));
});

defineFunction('password_get_info(string $hash): array', ({ args }) => {
  if (/^\$argon2id?\$/.test(args[0] as string)) throw new UnsupportedFeatureError('bcrypt 以外のパスワードのハッシュ');
  const match = BCRYPT_HASH.exec(args[0] as string);
  const info = new PhpArray();
  const options = new PhpArray();
  if (match) options.set('cost', BigInt(match[1]));
  info.set('algo', match ? '2y' : null);
  info.set('algoName', match ? 'bcrypt' : 'unknown');
  info.set('options', options);
  return info;
});

defineFunction('password_needs_rehash(string $hash, string|int|null $algo, array $options = []): bool', ({ args }) => {
  const match = BCRYPT_HASH.exec(args[0] as string);
  if (!isBcrypt(args[1]) || !match) return true;
  const cost = (args[2] as PhpArray | undefined)?.get('cost');
  return Number(match[1]) !== (cost === undefined ? DEFAULT_COST : Number(toInt(cost)));
});
