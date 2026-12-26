import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DishRaw, EvalIntent, RestaurantRaw, UserCoordinates } from './types.ts';

function resolveDataPath(relativePath: string): string {
  const cwdCandidate = path.join(process.cwd(), relativePath);
  if (fs.existsSync(cwdCandidate)) return cwdCandidate;
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(moduleDir, '..', relativePath);
}

const RESTAURANTS_PATH = resolveDataPath('public/assets/aistudio/restaurants_4b5456c2.json');
const DISHES_PATH = resolveDataPath('public/assets/aistudio/dishes_c83e1dea.json');
const INTENTS_PATH = resolveDataPath('public/assets/aistudio/intents_9135aee9.json');

export const CITY_COORDINATES: Record<string, UserCoordinates> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
};

export const CITY_DEFAULT_ADDRESSES: Record<string, string> = {
  Bengaluru: '42 Indiranagar 100ft Rd, Bengaluru 560038',
  Mumbai: '18 Bandra West Linking Rd, Mumbai 400050',
  Delhi: '11 Connaught Place Outer Circle, New Delhi 110001',
  Hyderabad: '27 Jubilee Hills Rd 36, Hyderabad 500033',
  Pune: '9 Koregaon Park Lane 6, Pune 411001',
  Chennai: '14 Besant Nagar 2nd Ave, Chennai 600090',
};

function readJson<T>(filePath: string): T {
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as T;
}

export const restaurants: RestaurantRaw[] = readJson<RestaurantRaw[]>(RESTAURANTS_PATH);
export const dishes: DishRaw[] = readJson<DishRaw[]>(DISHES_PATH);
export const sampleIntents: EvalIntent[] = readJson<EvalIntent[]>(INTENTS_PATH);

export const restaurantsById = new Map<string, RestaurantRaw>();
export const dishesById = new Map<string, DishRaw>();
export const dishesByRestaurantId = new Map<string, DishRaw[]>();

for (const r of restaurants) {
  restaurantsById.set(r.id, r);
  dishesByRestaurantId.set(r.id, []);
}

for (const d of dishes) {
  dishesById.set(d.id, d);
  const bucket = dishesByRestaurantId.get(d.restaurant_id);
  if (bucket) {
    bucket.push(d);
  }
}

export function normalizeCity(city?: string | null): string {
  if (!city) return 'Bengaluru';
  const cleaned = city.trim().toLowerCase();
  if (cleaned === 'bangalore' || cleaned === 'bengaluru' || cleaned === 'blr') return 'Bengaluru';
  if (cleaned === 'mumbai' || cleaned === 'bombay' || cleaned === 'bom') return 'Mumbai';
  if (cleaned === 'delhi' || cleaned === 'new delhi' || cleaned === 'del') return 'Delhi';
  if (cleaned === 'hyderabad' || cleaned === 'hyd') return 'Hyderabad';
  if (cleaned === 'pune' || cleaned === 'pnq') return 'Pune';
  if (cleaned === 'chennai' || cleaned === 'madras' || cleaned === 'maa') return 'Chennai';
  const exact = Object.keys(CITY_COORDINATES).find((k) => k.toLowerCase() === cleaned);
  return exact ?? city.trim();
}

export function getCityCoordinates(city: string): UserCoordinates {
  const norm = normalizeCity(city);
  return CITY_COORDINATES[norm] ?? CITY_COORDINATES.Bengaluru;
}

export function getDefaultAddressForCity(city: string): string {
  const norm = normalizeCity(city);
  return CITY_DEFAULT_ADDRESSES[norm] ?? `12 Central Ave, ${norm}`;
}

export function haversineDistanceKm(a: UserCoordinates, b: UserCoordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const h = s1 * s1 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * s2 * s2;
  const km = 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  return Math.round(km * 10) / 10;
}

/**
 * Computes delivery ETA as prep time + distance-based urban travel time.
 * Travel formula: base 5 min pickup/dispatch + 3.2 min/km city speed (~19 km/h avg).
 */
export function computeEtaMinutes(prepMinutes: number, distanceKm: number): number {
  const travelMinutes = Math.round(5 + Math.max(0.5, distanceKm) * 3.2);
  return Math.max(12, Math.round(prepMinutes + travelMinutes));
}

export function getRestaurantStats(restaurantId: string): {
  avgPrepMinutes: number;
  minPrice: number;
  maxPrice: number;
} {
  const list = dishesByRestaurantId.get(restaurantId) ?? [];
  if (list.length === 0) {
    return { avgPrepMinutes: 15, minPrice: 0, maxPrice: 0 };
  }
  let prepSum = 0;
  let minPrice = Infinity;
  let maxPrice = -Infinity;
  for (const d of list) {
    prepSum += d.prep_minutes;
    if (d.price < minPrice) minPrice = d.price;
    if (d.price > maxPrice) maxPrice = d.price;
  }
  return {
    avgPrepMinutes: Math.round(prepSum / list.length),
    minPrice,
    maxPrice,
  };
}

export const ALL_CITIES = Array.from(new Set(restaurants.map((r) => r.city))).sort();
export const ALL_CUISINES = Array.from(new Set(restaurants.map((r) => r.cuisine))).sort();
