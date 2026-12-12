import { lower } from './bytes';
import { warn } from './errors';
import { rt } from './runtime';

const HTML_CHARSETS =
  'ISO-8859-1 ISO8859-1 ISO-8859-15 ISO8859-15 utf-8 cp1252 Windows-1252 1252 BIG5 950 GB2312 936 BIG5-HKSCS Shift_JIS SJIS 932 SJIS-win CP932 EUCJP EUC-JP eucJP-win KOI8-R koi8-ru koi8r cp1251 Windows-1251 win-1251 iso8859-5 iso-8859-5 cp866 866 ibm866 MacRoman'.split(
    ' '
  );

/** How htmlspecialchars' determine_charset classifies an encoding name for the tables this grader provides. */
export function htmlCharset(name: string, functionName: string): 'utf8' | 'latin1' | 'multibyte' | 'other' {
  name ||= rt().iniSettings.get('default_charset') || '';
  if (name === '') return 'utf8';
  const known = HTML_CHARSETS.find((candidate) => lower(candidate) === lower(name));
  if (known === undefined) {
    warn(`${functionName}(): Charset "${name}" is not supported, assuming UTF-8`);
    return 'utf8';
  }
  // oxlint-disable-next-line unicorn/text-encoding-identifier-case -- PHP names the charset `utf-8`.
  if (known === 'utf-8') return 'utf8';
  if (/^ISO-?8859-1$/.test(known)) return 'latin1';
  return /^(BIG5|950|GB2312|936|Shift_JIS|SJIS|932|CP932|EUC-?JP|eucJP-win)/.test(known) ? 'multibyte' : 'other';
}
