import { TzDatabase } from 'timezonecomplete';
import tzdata from 'tzdata/timezone-data.json';

import { epochDays, SECONDS_PER_DAY } from './dateCalendar';
import { rt } from './runtime';

export interface ZoneData {
  offset: number;
  dst: boolean;
  abbreviation: string;
  transition: number;
}

let database: TzDatabase | undefined;
let names: Map<string, string> | undefined;
const years = new Map<string, ZoneData[]>();
const recurrenceStart = 2100;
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

export function zoneData(id: string, seconds: number): ZoneData | undefined {
  const upper = id.toUpperCase();
  if (upper === 'UTC' || upper === 'GMT')
    return { offset: 0, dst: false, abbreviation: upper, transition: Number.NEGATIVE_INFINITY };
  const year = new Date(seconds * 1000).getUTCFullYear();
  if (!Number.isFinite(year) || year < 1801) return undefined;
  if (year > 2500) {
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
    const name = names?.get(id.toLowerCase());
    if (!name) return undefined;
    entries = [];
    for (const transition of db.getTransitionsTotalOffsets(name, year - 1, year)) {
      const time = transition.at;
      const offset = db.totalOffset(name, time).seconds();
      const dst = offset !== db.standardOffset(name, time).seconds();
      const raw = db.abbreviation(name, time);
      const abbreviation = /^UTC[+-]/.test(raw) ? numericAbbreviation(offset) : raw;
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

function timeZones(): TzDatabase {
  if (!database) {
    TzDatabase.init(tzdata);
    database = TzDatabase.instance();
    names = new Map(database.zoneNames().map((name) => [name.toLowerCase(), name]));
  }
  return database;
}

function numericAbbreviation(offset: number): string {
  const sign = offset < 0 ? '-' : '+';
  const absolute = Math.abs(offset);
  const hours = String(Math.floor(absolute / 3600)).padStart(2, '0');
  const minutes = Math.floor((absolute % 3600) / 60);
  const seconds = absolute % 60;
  return `${sign}${hours}${minutes || seconds ? String(minutes).padStart(2, '0') : ''}${seconds ? String(seconds).padStart(2, '0') : ''}`;
}
