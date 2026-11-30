import { define, throwUnavailable } from './nativeSupport';

define('Stopwatch._now', (runtime) => runtime.events.elapsedNanoseconds());

/**
 * Locales whose short time zone names are the OS's abbreviations of their regions' zones, as JST, PST, CET or AEDT;
 * other locales give only offsets or names of their own language, as de-DE's MEZ for CET.
 */
const TIME_ZONE_NAME_LOCALES = ['en-US', 'ja-JP', 'en-GB', 'en-AU', 'en-IN'];

// The local time zone is the host's, as the VM's is the machine's.
define('DateTime._getCurrentMicros', (runtime) => runtime.events.currentMicroseconds());
define('DateTime._timeZoneOffsetInSecondsForClampedSeconds', (_runtime, _self, [seconds]) =>
  BigInt(-new Date(Number(seconds) * 1000).getTimezoneOffset() * 60)
);
define('DateTime._timeZoneNameForClampedSeconds', (runtime, _self, [seconds]) => {
  const date = new Date(Number(seconds) * 1000);
  const names = TIME_ZONE_NAME_LOCALES.map(
    (locale) =>
      new Intl.DateTimeFormat(locale, { timeZoneName: 'short' })
        .formatToParts(date)
        .find((part) => part.type === 'timeZoneName')?.value ?? ''
  );
  // The OS names a zone by its abbreviation, which Intl gives only in the zone's own locales, and otherwise as an
  // offset such as GMT+8, where the OS may name it HKT or +08; so a zone none of them names cannot be told.
  const abbreviation = names.find((name) => /^[A-Za-z]+$/u.test(name));
  return abbreviation ?? throwUnavailable(runtime, '略称の分からないタイムゾーンでの DateTime の timeZoneName');
});
