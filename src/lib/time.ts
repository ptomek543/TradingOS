import { intervalSeconds, type Interval } from "./market/types";

export const DEFAULT_TIME_ZONE = "America/New_York";

export const TIME_ZONES: { value: string; label: string }[] = [
  { value: "America/New_York", label: "New York" },
  { value: "America/Chicago", label: "Chicago" },
  { value: "America/Los_Angeles", label: "Los Angeles" },
  { value: "UTC", label: "UTC" },
  { value: "Europe/London", label: "London" },
  { value: "Europe/Warsaw", label: "Warsaw" },
  { value: "Asia/Tokyo", label: "Tokyo" },
  { value: "local", label: "This computer's time zone" },
];

const resolve = (tz: string) => (tz === "local" ? Intl.DateTimeFormat().resolvedOptions().timeZone : tz);

const partsFormatters = new Map<string, Intl.DateTimeFormat>();
const offsets = new Map<string, number>();

/** Seconds to add to a UTC time to get the wall-clock time in `tz` (handles daylight saving). */
export function tzOffset(t: number, tz: string): number {
  const zone = resolve(tz);
  if (zone === "UTC") return 0;
  // Offsets only change on the hour, so cache per hour.
  const key = `${zone}|${Math.floor(t / 3600)}`;
  const hit = offsets.get(key);
  if (hit !== undefined) return hit;
  let f = partsFormatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    partsFormatters.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(t * 1000)).map((x) => [x.type, Number(x.value)]));
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000;
  const off = wall - Math.floor(t);
  if (offsets.size > 50_000) offsets.clear();
  offsets.set(key, off);
  return off;
}

/**
 * Time as handed to the chart. The chart library only shows UTC, so bars are
 * shifted by the zone's offset and the axis reads as wall-clock time there
 * (the approach the library recommends). Daily and longer bars aren't
 * shifted: they're dated by session, not by clock time.
 */
export function chartTime(t: number, interval: Interval, tz: string): number {
  return intervalSeconds(interval) >= 86400 ? t : t + tzOffset(t, tz);
}

const displayFormatters = new Map<string, Intl.DateTimeFormat>();

/** Date and time (`ms` since epoch) in `tz`, for labels outside the chart. */
export function formatDateTime(ms: number, tz: string, withDate = true): string {
  const zone = resolve(tz);
  const key = `${zone}|${withDate}`;
  let f = displayFormatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(undefined, {
      timeZone: zone,
      hourCycle: "h23",
      ...(withDate ? { year: "numeric", month: "short", day: "numeric" } : {}),
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    displayFormatters.set(key, f);
  }
  return f.format(new Date(ms));
}

export const timeZoneLabel = (tz: string) => TIME_ZONES.find((z) => z.value === tz)?.label ?? tz;
