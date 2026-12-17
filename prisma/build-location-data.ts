/**
 * Turns the raw India Post "All India Pincode Directory" CSV into the compact
 * prisma/data/india-pincodes.csv that `pnpm run sync:locations` loads.
 * Does not touch the database.
 *
 *   pnpm run build:location-data <path-to-raw.csv>
 *
 * Only needed to refresh the pincodes from a newer directory file. Expected
 * columns: OfficeName, Pincode, OfficeType, District, StateName, Latitude,
 * Longitude. The raw file has one row per post office, so each pincode is
 * reduced to one city and one point. Raw coordinates contain typos and shared
 * placeholders; pincodes left with no usable point get an estimate from
 * neighbouring pincodes and isApproximate = true.
 *
 * Source: Department of Posts, Government of India, data.gov.in (GODL-India).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { haversineKm } from '../src/common/utils/haversine.util.js';
import { generateSlug } from '../src/common/utils/slug.util.js';
import { parseCsv } from '../src/modules/bulk-upload/csv-parser.util.js';
import {
  DISTRICT_CITY_NAMES,
  PINCODE_PREFIX_CITIES,
  STATES,
} from './data/location-names.js';

type Point = { lat: number; lng: number };
type OfficeType = 'HO' | 'PO' | 'BO';
type Office = {
  pincode: string;
  stateCode: string;
  district: string;
  type: OfficeType;
  point: Point | null;
};
type LocatedOffice = Office & { point: Point };

const OUTPUT = join(process.cwd(), 'prisma/data/india-pincodes.csv');
/** Head office, (sub) post office, village branch office. */
const OFFICE_WEIGHTS: Record<OfficeType, number> = { HO: 12, PO: 4, BO: 1 };
/** A coordinate shared by this many pincodes is a division-level placeholder. */
const PLACEHOLDER_MIN = 5;
const HO_PLACEHOLDER_MIN = 50;
/** Points closer than this to their area centre are never treated as typos. */
const MIN_OUTLIER_KM = 20;
const MAX_DISAGREEMENT_KM = 50;
const MIN_PEERS = 4;
/**
 * Compact city areas where many offices wrote degrees-minutes-seconds as a
 * decimal (Kolkata: 22 deg 34' 34" entered as 22.3434). Not applied everywhere:
 * in wide rural areas it could move correct points.
 */
const DMS_AREAS = new Set(['700']);
const DMS_MIN_ERROR_KM = 15;

function toPoint(latitude: string, longitude: string): Point | null {
  const a = Number.parseFloat(latitude);
  const b = Number.parseFloat(longitude);
  const inIndia = (lat: number, lng: number) =>
    lat >= 6 && lat <= 37.5 && lng >= 68 && lng <= 97.5;
  if (inIndia(a, b)) return { lat: a, lng: b };
  // Some offices have the two columns swapped.
  if (inIndia(b, a)) return { lat: b, lng: a };
  return null;
}

function median(values: number[]): number {
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function centre(points: Point[]): Point {
  return {
    lat: median(points.map((p) => p.lat)),
    lng: median(points.map((p) => p.lng)),
  };
}

function distance(a: Point, b: Point): number {
  return haversineKm(a.lat, a.lng, b.lat, b.lng);
}

function mostCommon(values: string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort(
    (x, y) => y[1] - x[1] || x[0].localeCompare(y[0]),
  )[0][0];
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}

function titleCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/(^|[\s(.-])([a-z])/g, (_, before: string, letter: string) => {
      return before + letter.toUpperCase();
    })
    .replace(/ And /g, ' and ');
}

function cityName(stateCode: string, district: string, pincode: string) {
  const byPrefix = PINCODE_PREFIX_CITIES.find(
    (entry) => entry.state === stateCode && pincode.startsWith(entry.prefix),
  );
  return (
    byPrefix?.city ??
    DISTRICT_CITY_NAMES[`${stateCode}:${district}`] ??
    titleCase(district)
  );
}

function readOffices(path: string): Office[] {
  const rows = parseCsv(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  const offices: Office[] = [];
  for (const row of rows) {
    const pincode = row.Pincode?.trim() ?? '';
    const stateName = row.StateName?.trim().toUpperCase() ?? '';
    const district = row.District?.trim().toUpperCase() ?? '';
    // 9xxxxx is the Army Postal Service, plus test rows in the raw file.
    if (pincode.startsWith('9')) continue;
    if (!/^[1-8]\d{5}$/.test(pincode) || !district) {
      throw new Error(`Unexpected row: ${JSON.stringify(row)}`);
    }
    const state = STATES[stateName];
    if (!state) throw new Error(`Unknown state "${stateName}"`);
    const type = row.OfficeType?.trim();
    if (type !== 'HO' && type !== 'PO' && type !== 'BO') {
      throw new Error(`Unknown office type "${type}"`);
    }
    offices.push({
      pincode,
      type,
      stateCode: state.code,
      district,
      point: toPoint(row.Latitude ?? '', row.Longitude ?? ''),
    });
  }
  return offices;
}

/** Reads 22.3434 as 22 degrees 34 minutes 34 seconds. */
function dmsToDecimal(value: number): number {
  const degrees = Math.floor(value);
  const digits = Math.round((value - degrees) * 10000);
  return degrees + Math.floor(digits / 100) / 60 + (digits % 100) / 3600;
}

/** Re-reads a point as DMS when that brings a far-off office back to the area. */
function fixDms(office: LocatedOffice, middle: Point): LocatedOffice {
  const { point } = office;
  const reread = {
    lat: dmsToDecimal(point.lat),
    lng: dmsToDecimal(point.lng),
  };
  const error = distance(point, middle);
  return error > DMS_MIN_ERROR_KM && distance(reread, middle) < error / 2
    ? { ...office, point: reread }
    : office;
}

/**
 * The office position the other offices of the pincode agree with most. Head
 * offices sit in the town centre, so they outweigh village branch offices.
 * Distances are capped so one wildly wrong point cannot dominate.
 */
function bestPoint(offices: LocatedOffice[]): Point {
  let best = offices[0].point;
  let bestCost = Infinity;
  for (const candidate of offices) {
    const cost = offices.reduce(
      (sum, other) =>
        sum +
        OFFICE_WEIGHTS[other.type] *
          Math.min(distance(candidate.point, other.point), MAX_DISAGREEMENT_KM),
      0,
    );
    if (cost < bestCost) {
      best = candidate.point;
      bestCost = cost;
    }
  }
  return best;
}

/**
 * Removes pincodes whose point is far from the other pincodes sharing their
 * first four digits (then three, when there are too few): those are typos that
 * had no second office to contradict them.
 */
function dropStrays(exact: Map<string, Point>): number {
  const groups = [4, 3].map((digits) => ({
    digits,
    byPrefix: groupBy([...exact], ([pincode]) => pincode.slice(0, digits)),
  }));
  const strays = [...exact].filter(([pincode, point]) => {
    for (const { digits, byPrefix } of groups) {
      const peers = (byPrefix.get(pincode.slice(0, digits)) ?? [])
        .filter(([other]) => other !== pincode)
        .map(([, peer]) => peer);
      if (peers.length < MIN_PEERS) continue;
      const middle = centre(peers);
      const typicalKm = median(peers.map((peer) => distance(peer, middle)));
      return distance(point, middle) > Math.max(MIN_OUTLIER_KM, typicalKm * 3);
    }
    return false;
  });
  for (const [pincode] of strays) exact.delete(pincode);
  return strays.length;
}

/** Pincodes with the same first three digits belong to one sorting area. */
const areaKey = (pincode: string) => pincode.slice(0, 3);

function build(offices: Office[]): string[] {
  // Placeholders show up as one exact latitude or longitude reused by many
  // pincodes. Rounded values (3 decimals or fewer) repeat naturally.
  const pincodesByValue = new Map<string, Set<string>>();
  const valueKeys = ({ lat, lng }: Point) =>
    [`lat${lat}`, `lng${lng}`].filter((key) => /\.\d{4,}$/.test(key));
  for (const { point, pincode } of offices) {
    if (!point) continue;
    for (const key of [...valueKeys(point), `${point.lat},${point.lng}`]) {
      const pincodes = pincodesByValue.get(key) ?? new Set<string>();
      pincodesByValue.set(key, pincodes.add(pincode));
    }
  }

  // Small offices are often given their head office's point, so a shared
  // point is only trusted on the head office itself.
  const located = offices.filter((office): office is LocatedOffice => {
    if (!office.point) return false;
    const { point } = office;
    const shared = Math.max(
      ...[...valueKeys(point), `${point.lat},${point.lng}`].map(
        (key) => pincodesByValue.get(key)?.size ?? 0,
      ),
    );
    return (
      shared < (office.type === 'HO' ? HO_PLACEHOLDER_MIN : PLACEHOLDER_MIN)
    );
  });

  const trusted = new Map<string, LocatedOffice[]>();
  for (const [area, raw] of groupBy(located, (o) => areaKey(o.pincode))) {
    const rawMiddle = centre(raw.map((o) => o.point));
    const group = DMS_AREAS.has(area)
      ? raw.map((office) => fixDms(office, rawMiddle))
      : raw;
    const middle = centre(group.map((o) => o.point));
    const distances = group.map((o) => distance(o.point, middle));
    const maxKm = Math.max(MIN_OUTLIER_KM, median(distances) * 3);
    const near = group.filter((_, index) => distances[index] <= maxKm);
    for (const [pincode, list] of groupBy(near, (o) => o.pincode)) {
      trusted.set(pincode, list);
    }
  }

  const exact = new Map<string, Point>();
  for (const [pincode, list] of trusted) exact.set(pincode, bestPoint(list));
  // Each pass cleans the neighbours used by the next one.
  while (dropStrays(exact) > 0);

  /** Centre of the closest pincodes by number: same 5 digits, then 4, 3, 2. */
  const estimate = (pincode: string): Point => {
    for (let digits = 5; digits >= 2; digits--) {
      const prefix = pincode.slice(0, digits);
      const points = [...exact]
        .filter(([other]) => other.startsWith(prefix))
        .map(([, point]) => point);
      if (points.length > 0) return centre(points);
    }
    throw new Error(`No coordinates near pincode ${pincode}`);
  };

  const lines: string[] = [];
  const byPincode = [...groupBy(offices, (o) => o.pincode)].sort((x, y) =>
    x[0].localeCompare(y[0]),
  );
  for (const [pincode, group] of byPincode) {
    const [stateCode, district] = mostCommon(
      group.map((o) => `${o.stateCode}:${o.district}`),
    ).split(':');
    const known = exact.get(pincode);
    const point = known ?? estimate(pincode);
    const city = cityName(stateCode, district, pincode);
    const fields = [
      pincode,
      stateCode,
      generateSlug(city),
      city,
      titleCase(district),
      point.lat.toFixed(5),
      point.lng.toFixed(5),
      String(!known),
    ];
    if (fields.some((field) => /[",\n]/.test(field))) {
      throw new Error(`Field needs CSV quoting: ${fields.join(' | ')}`);
    }
    lines.push(fields.join(','));
  }
  console.log(
    `${offices.length} offices -> ${lines.length} pincodes (${lines.length - exact.size} approximate)`,
  );
  return lines;
}

// pnpm may pass its own "--" separator through.
const input = process.argv.slice(2).find((arg) => arg !== '--');
if (!input) {
  console.error('Usage: pnpm run build:location-data <path-to-raw.csv>');
  process.exit(1);
}
const header =
  'pincode,stateCode,cityKey,city,district,latitude,longitude,isApproximate';
writeFileSync(OUTPUT, [header, ...build(readOffices(input))].join('\n') + '\n');
console.log(`Wrote ${OUTPUT}`);
