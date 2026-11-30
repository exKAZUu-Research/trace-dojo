import { define, throwUnavailable } from './nativeSupport';

define('Stopwatch._now', (runtime) => runtime.events.elapsedNanoseconds());

/**
 * Locales whose short name for a zone of their own region is the OS's abbreviation for it, as JST, EST, CET, IST or
 * AEDT: a locale names another region's zone by an offset or by a name of its own usage (en-IN's GST for Dubai, where
 * the OS says +04), and a locale of another language by a name of that language (de-DE's MEZ for CET). Asked of every
 * zone of their regions, only Adak (HAST for HST), Eucla, Lord Howe, Chatham and the Azores get a name the OS does not
 * give, which Intl cannot tell apart from the right ones.
 */
const TIME_ZONE_NAME_LOCALES = [
  'ja-JP',
  'en-US',
  'en-CA',
  'en-MX',
  'en-GB',
  'en-IE',
  'en-PT',
  'en-ES',
  'en-FR',
  'en-BE',
  'en-NL',
  'en-DE',
  'en-CH',
  'en-AT',
  'en-IT',
  'en-DK',
  'en-SE',
  'en-FI',
  'en-GR',
  'en-NG',
  'en-KE',
  'en-ZA',
  'en-IN',
  'en-HK',
  'en-AU',
  'en-NZ',
];

/** The zones of a locale's region, or none where the host's Intl cannot tell them. */
function regionZones(locale: string): readonly string[] {
  const value = new Intl.Locale(locale) as Intl.Locale & { getTimeZones?: () => string[]; timeZones?: string[] };
  return value.getTimeZones?.() ?? value.timeZones ?? [];
}

/** The locale whose short names are the OS's for the zone: en-US's for UTC, which no region holds. */
function abbreviatingLocale(zone: string): string | undefined {
  if (/^(?:Etc\/)?UTC$/u.test(zone)) return 'en-US';
  return TIME_ZONE_NAME_LOCALES.find((locale) => regionZones(locale).includes(zone));
}

// The local time zone is the host's, as the VM's is the machine's.
define('DateTime._getCurrentMicros', (runtime) => runtime.events.currentMicroseconds());
define('DateTime._timeZoneOffsetInSecondsForClampedSeconds', (_runtime, _self, [seconds]) =>
  BigInt(-new Date(Number(seconds) * 1000).getTimezoneOffset() * 60)
);
define('DateTime._timeZoneNameForClampedSeconds', (runtime, _self, [seconds]) => {
  const locale = abbreviatingLocale(new Intl.DateTimeFormat().resolvedOptions().timeZone);
  const name = locale
    ? new Intl.DateTimeFormat(locale, { timeZoneName: 'short' })
        .formatToParts(new Date(Number(seconds) * 1000))
        .find((part) => part.type === 'timeZoneName')?.value
    : undefined;
  // Where the locale has no abbreviation for the zone at that time, it gives an offset such as GMT+10, where the OS may
  // name the zone JDT or +04; so the name is not known.
  if (name && /^[A-Za-z]+$/u.test(name)) return name;
  return throwUnavailable(runtime, '略称の分からないタイムゾーンでの DateTime の timeZoneName');
});
