export function program(body: string, headers: string[] = [], declarations = ''): string {
  const includes = headers.map((header) => `#include <${header}>`).join('\n');
  const main = `int main() {
  ${body.replaceAll('\n', '\n  ')}
}`;
  return [includes, declarations, main].filter(Boolean).join('\n\n');
}
