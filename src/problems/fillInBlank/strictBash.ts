/**
 * A program that also reports reading a variable without a value. Bash otherwise reads one as 0 in a calculation, so an
 * unknown name would be accepted wherever 0 is right. The option shares the first line to keep the line numbers.
 */
export function strictBash(program: string): string {
  return `set -u; ${program}`;
}
