import { defineLecture, type LectureManifest, mainItemsFor, type Problem } from '../../../courses/manifest';

interface Chapter<Key extends string> {
  id: string;
  title: string;
  regular: Key[];
  fillInBlank: Key[];
  bugFix: Key[];
  basic: [Key, Key, Key];
  applied: [Key, Key, Key, Key];
  advanced: [Key, Key, Key];
}

export function chapter<Key extends string>(
  problems: Record<Key, Problem>,
  { id, title, regular, fillInBlank, bugFix, basic, applied, advanced }: Chapter<NoInfer<Key>>
): LectureManifest<Key> {
  const items = mainItemsFor(problems);
  const challenges = [...basic, ...applied, ...advanced];
  return defineLecture({
    id,
    title,
    problems,
    main: [
      ...regular.map((key) => items.regular(key)),
      ...fillInBlank.map((key) => items.fillInBlank(key)),
      ...bugFix.map((key) => items.bugFix(key)),
    ],
    challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
  });
}
