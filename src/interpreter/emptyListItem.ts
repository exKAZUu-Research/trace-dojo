export function emptyListItem<T extends { readonly type: string }>(children: readonly T[]): T | undefined {
  return children.find(
    (child, index) =>
      child.type === ',' &&
      (children[index - 1]?.type === '(' || children[index - 1]?.type === ',' || children[index + 1]?.type === ')')
  );
}
