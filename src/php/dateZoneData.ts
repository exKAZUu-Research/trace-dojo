import moment from 'moment-timezone';
import { TzDatabase } from 'timezonecomplete';

import { epochDays, SECONDS_PER_DAY } from './dateCalendar';
import { rt } from './runtime';

export interface ZoneData {
  offset: number;
  dst: boolean;
  abbreviation: string;
  transition: number;
}

// Bun preserves the JSON import attribute in external Node bundles only on a dynamic import.
const { default: tzdata } = await import('tzdata/timezone-data.json', { with: { type: 'json' } });
let database: TzDatabase | undefined;
const years = new Map<string, ZoneData[]>();
const recurrenceStart = 2100;
// moment-timezone's packed data ends with the transitions of 2499.
const firstYearWithoutData = 2500;
const recurrenceCutoff = epochDays(recurrenceStart, 1, 1) * SECONDS_PER_DAY * 1000;
const recurringFuture =
  Object.values(tzdata.rules).every((rules) =>
    rules.every((rule) =>
      rule.slice(0, 2).every((value) => !Number.isFinite(Number(value)) || Number(value) < recurrenceStart)
    )
  ) &&
  Object.values(tzdata.zones).every(
    (zone) =>
      typeof zone === 'string' || zone.every((entry) => entry[3] === null || Number(entry[3]) < recurrenceCutoff)
  );

/** Whether the bundled transition data has rules for a zone identifier. */
export function hasZoneData(id: string): boolean {
  return moment.tz.zone(id) !== null;
}

/** The UTC offset the bundled data gives a zone at an instant, for zones `Intl` does not know. */
export function dataOffset(id: string, seconds: number): number | undefined {
  const zone = moment.tz.zone(id);
  return zone ? Math.round(-zone.utcOffset(seconds * 1000) * 60) : undefined;
}

export function zoneData(id: string, seconds: number): ZoneData | undefined {
  const upper = id.toUpperCase();
  if (upper === 'UTC' || upper === 'GMT')
    return { offset: 0, dst: false, abbreviation: upper, transition: Number.NEGATIVE_INFINITY };
  const year = new Date(seconds * 1000).getUTCFullYear();
  if (!Number.isFinite(year) || year < 1801) return undefined;
  if (year >= firstYearWithoutData) {
    if (!recurringFuture) return undefined;
    // With no remaining finite rules, Gregorian weekdays and recurring rules repeat every 400 years.
    const mappedYear = recurrenceStart + ((year - recurrenceStart) % 400);
    const shift = (epochDays(year, 1, 1) - epochDays(mappedYear, 1, 1)) * SECONDS_PER_DAY;
    const mapped = zoneData(id, seconds - shift);
    return (
      mapped && {
        ...mapped,
        transition: Number.isFinite(mapped.transition) ? mapped.transition + shift : mapped.transition,
      }
    );
  }
  return entriesForYear(id, year)?.findLast((entry) => entry.transition <= seconds);
}

// code-gauge-allow functionCognitiveComplexity -- Builds and bounds one cache entry while filtering redundant transitions.
function entriesForYear(id: string, year: number): ZoneData[] | undefined {
  const key = `${id.toLowerCase()}:${year}`;
  let entries = years.get(key);
  if (!entries) {
    rt().spend(2048);
    const db = timeZones();
    const zone = moment.tz.zone(id);
    if (!zone) return undefined;
    entries = [];
    const start = epochDays(year - 1, 1, 1) * SECONDS_PER_DAY * 1000;
    const end = epochDays(year + 1, 1, 1) * SECONDS_PER_DAY * 1000;
    for (const time of transitionTimes(zone, db, year, start, end)) {
      const offset = Math.round(-zone.utcOffset(time) * 60);
      const dst = offset !== db.standardOffset(zone.name, time).seconds();
      const abbreviation = zone.abbr(time);
      const previous = entries.at(-1);
      if (previous && previous.offset === offset && previous.dst === dst && previous.abbreviation === abbreviation)
        continue;
      entries.push({ offset, dst, abbreviation, transition: previous ? time / 1000 : Number.NEGATIVE_INFINITY });
    }
    if (years.size >= 128) {
      const oldest = years.keys().next().value;
      if (oldest !== undefined) years.delete(oldest);
    }
    years.set(key, entries);
  }
  return entries;
}

function transitionTimes(zone: moment.MomentZone, db: TzDatabase, year: number, start: number, end: number): number[] {
  let low = 0;
  let high = zone.untils.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (zone.untils[middle] <= start) low = middle + 1;
    else high = middle;
  }
  const transitions = new Set([start]);
  for (let index = low; index < zone.untils.length && zone.untils[index] < end; index++)
    transitions.add(zone.untils[index]);
  // A standard-offset change can change the DST flag without changing the total offset or abbreviation.
  for (const transition of db.getTransitionsTotalOffsets(zone.name, year - 1, year))
    if (transition.at >= start && transition.at < end) transitions.add(transition.at);
  return [...transitions].toSorted((a, b) => a - b);
}

function timeZones(): TzDatabase {
  if (!database) {
    TzDatabase.init(tzdata);
    database = TzDatabase.instance();
  }
  return database;
}
