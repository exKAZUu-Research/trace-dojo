/**
 * The first warning a PHP run printed. PHP runs on after reading a variable without a value or an index out of range,
 * mistakes that stop a program in the other languages, so generation and grading treat a warning as an error. The
 * location that PHP adds to its own messages tells them from a line the program prints itself.
 */
export function findPhpWarning(stdout: string): string | undefined {
  return /^(?:Warning|Deprecated): .+? in \S+ on line \d+$/ms.exec(stdout)?.[0];
}
