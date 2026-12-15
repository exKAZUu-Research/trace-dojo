import { Random } from '../../app/utils/random';

/**
 * Replaces a template's `<min-max>` placeholders with the numbers `numberSeed` draws for them. Draw 0 takes the drawn
 * numbers; each later draw steps them through another combination, and none is left once `draw` exceeds them all.
 */
export function fillPlaceholders(template: string, numberSeed: string, draw = 0): string | undefined {
  const random = new Random(numberSeed);
  let remaining = draw;
  const source = template.replaceAll(/<(\d+)-(\d+)>/g, (_, min: string, max: string) => {
    const start = Number(min);
    const width = Number(max) - start;
    const first = random.getInteger(start, Number(max));
    if (width <= 1) return first.toString();
    // Each placeholder consumes one mixed-radix digit, starting at its seeded value.
    const offset = remaining % width;
    remaining = Math.floor(remaining / width);
    return (start + ((first - start + offset) % width)).toString();
  });
  return remaining > 0 ? undefined : source;
}

/** The seed of a source's `<min-max>` placeholders, kept apart from the seed that samples its ranges. */
export function placeholderSeed(seed: string): string {
  return `${seed}:numbers`;
}
