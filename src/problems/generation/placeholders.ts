import { Random } from '../../app/utils/random';

/** Replaces a template's `<min-max>` placeholders with the numbers the seed draws for them. */
export function fillPlaceholders(template: string, seed: string): string {
  const random = new Random(placeholderSeed(seed));
  return template.replaceAll(/<(\d+)-(\d+)>/g, (_, min: string, max: string) =>
    random.getInteger(Number(min), Number(max)).toString()
  );
}

/** The seed of a source's `<min-max>` placeholders, kept apart from the seed that samples its ranges. */
export function placeholderSeed(seed: string): string {
  return `${seed}:numbers`;
}
