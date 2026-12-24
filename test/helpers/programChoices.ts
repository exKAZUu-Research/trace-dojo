import { instantiateNumbers } from '../../src/problems/instantiateTemplate';

/** Every program a template can become, one for each choice of its random numbers. */
export function programChoices(template: string): string[] {
  const programs: string[] = [];
  for (let draw = 0; ; draw++) {
    const program = instantiateNumbers(template, '', draw);
    if (program === undefined) return programs;
    programs.push(program);
  }
}
