import { removeAnnotations, type TraceAnnotation, traceAnnotationsIn } from '../../interpreter/traceAnnotations';

const javaNonCodePattern =
  /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|"""(?:\\[\s\S]|(?!""")[^\\])*?(?:"""|$)|"(?:\\[\s\S]|[^"\\\r\n])*(?:"|$)|'(?:\\[\s\S]|[^'\\\r\n])*(?:'|$)/g;

export function hasIncompleteJavaPlaceholders(source: string): boolean {
  return javaPlaceholderRanges(source).length > 0;
}

export function javaPlaceholderRanges(source: string): { from: number; to: number }[] {
  return [...maskJavaNonCode(source).matchAll(/【[1-9]\d*】/g)].map((match) => ({
    from: match.index,
    to: match.index + match[0].length,
  }));
}

export interface JavaNonCodeSpan {
  from: number;
  to: number;
  closed: boolean;
}

export function analyzeJavaNonCode(source: string): { masked: string; spans: JavaNonCodeSpan[] } {
  const spans: JavaNonCodeSpan[] = [];
  const masked = source.replaceAll(javaNonCodePattern, (literal, offset: number) => {
    spans.push({ from: offset, to: offset + literal.length, closed: isClosedJavaNonCode(literal) });
    return literal.replaceAll(/[^\r\n]/g, ' ');
  });
  return { masked, spans };
}

export function isOffsetInJavaNonCode(spans: readonly JavaNonCodeSpan[], pos: number): boolean {
  let low = 0;
  let high = spans.length - 1;
  let candidate = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (spans[mid].from < pos) {
      candidate = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  if (candidate === -1) return false;
  const span = spans[candidate];
  return pos < span.to || (!span.closed && pos === span.to);
}

export function maskJavaNonCode(source: string): string {
  // Preserve offsets and line breaks so declarations can be edited in the original source.
  return source.replaceAll(javaNonCodePattern, (literal) => literal.replaceAll(/[^\r\n]/g, ' '));
}

function isClosedJavaNonCode(literal: string): boolean {
  if (literal.startsWith('//')) return false;
  if (literal.startsWith('/*')) return literal.length >= 4 && literal.endsWith('*/');
  if (literal.startsWith('"""')) return /^"""(?:\\[\s\S]|(?!""")[^\\])*?"""$/.test(literal);
  if (literal.startsWith('"')) return /^"(?:\\[\s\S]|[^"\\\r\n])*"$/.test(literal);
  return /^'(?:\\[\s\S]|[^'\\\r\n])*'$/.test(literal);
}

/** The program without its `// atomic` annotations and the blanks before them, keeping every row in place. */
export function stripJavaTraceAnnotations(source: string): string {
  return removeAnnotations(source, findJavaTraceAnnotations(source));
}

/** The `// atomic` annotations of a program, skipping look-alikes in literals and other comments. */
export function findJavaTraceAnnotations(source: string): TraceAnnotation[] {
  return traceAnnotationsIn(
    [...source.matchAll(javaNonCodePattern)]
      .filter((match) => match[0].startsWith('//'))
      .map((match) => ({ index: match.index, text: match[0] }))
  );
}
