/**
 * The first warning a PHP run printed. PHP runs on after reading a variable without a value or an index out of range,
 * mistakes that stop a program in the other languages, so generation and grading treat a warning as an error.
 */
export function findPhpWarning(stdout: string): string | undefined {
  return /^(?:Warning|Deprecated): .+$/m.exec(stdout)?.[0];
}
