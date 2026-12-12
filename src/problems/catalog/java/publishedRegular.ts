import { mainItemsFor, type Problem } from '../../courses/manifest';

export function publishedRegularFor<Key extends string>(problems: Record<Key, Problem>) {
  const { regular } = mainItemsFor(problems);
  return (key: Key) => regular(key, { id: key });
}
