import type { Problem } from '../../courses/manifest';

const variants = [1, 2, 3] as const;
type PracticeVariants<Family extends string> = Record<`${Family}V${(typeof variants)[number]}`, Problem>;

export function practiceVariants<Family extends string>(
  family: Family,
  title: string,
  program: (variant: number) => string
): PracticeVariants<Family> {
  return Object.fromEntries(
    variants.map((variant) => [`${family}V${variant}`, { title: `${title} ${variant}`, program: program(variant) }])
  ) as PracticeVariants<Family>;
}
