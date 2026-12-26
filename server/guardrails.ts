import type { Diet, DishRaw, RestaurantRaw } from './types.ts';

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const DELIVERY_FEE_BELOW_THRESHOLD = 29;
export const FREE_DELIVERY_MIN_SUBTOTAL = 499;
export const TAX_RATE = 0.05;
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000;

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  tree_nut: 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  nuts: 'tree_nut',
  nut: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  pistachio: 'tree_nut',
  walnut: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  butter: 'dairy',
  cream: 'dairy',
  ghee: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  egg: 'egg',
  eggs: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  seafood: 'shellfish',
};

export function normalizeAllergen(raw: string): string {
  const key = raw.trim().toLowerCase().replaceAll('-', '_').replace(/\s+/g, ' ');
  return ALLERGEN_ALIASES[key] ?? key.replaceAll(' ', '_');
}

export function normalizeAllergens(list: string[] | undefined): string[] {
  if (!Array.isArray(list)) return [];
  return Array.from(new Set(list.map(normalizeAllergen).filter(Boolean)));
}

export function normalizeDiet(raw: string | undefined): Diet {
  const val = (raw ?? 'veg').trim().toLowerCase();
  if (val === 'jain') return 'jain';
  if (val === 'egg' || val === 'eggetarian') return 'eggetarian';
  if (val === 'nonveg' || val === 'non-veg' || val === 'non_veg' || val === 'all') return 'nonveg';
  return 'veg';
}

export interface GuardrailCheckResult {
  ok: boolean;
  code?: string;
  reason?: string;
}

export function checkRestaurantOpen(restaurant: RestaurantRaw): GuardrailCheckResult {
  if (!restaurant.is_open) {
    return {
      ok: false,
      code: 'RESTAURANT_CLOSED',
      reason: `${restaurant.name} (${restaurant.id}) is currently closed (open hours: ${restaurant.open_hours}) and cannot accept orders.`,
    };
  }
  return { ok: true };
}

export function checkDietCompliance(dish: DishRaw, diet: Diet): GuardrailCheckResult {
  if (diet === 'jain') {
    if (dish.veg_type !== 'veg' || !dish.jain_friendly) {
      return {
        ok: false,
        code: 'DIET_VIOLATION',
        reason: `"${dish.name}" (${dish.id}) is not Jain-friendly (veg_type: ${dish.veg_type}, jain_friendly: ${dish.jain_friendly}). Your profile requires a strict Jain diet.`,
      };
    }
    return { ok: true };
  }
  if (diet === 'veg') {
    if (dish.veg_type !== 'veg') {
      return {
        ok: false,
        code: 'DIET_VIOLATION',
        reason: `"${dish.name}" (${dish.id}) is ${dish.veg_type} and violates your vegetarian diet profile.`,
      };
    }
    return { ok: true };
  }
  if (diet === 'eggetarian') {
    if (dish.veg_type === 'nonveg') {
      return {
        ok: false,
        code: 'DIET_VIOLATION',
        reason: `"${dish.name}" (${dish.id}) is non-veg and violates your eggetarian diet profile.`,
      };
    }
    return { ok: true };
  }
  return { ok: true };
}

export function checkAllergenCompliance(
  dish: DishRaw,
  userAllergens: string[],
): { ok: boolean; code?: string; conflicting: string[]; reason?: string } {
  const forbidden = new Set(normalizeAllergens(userAllergens));
  if (forbidden.size === 0) {
    return { ok: true, conflicting: [] };
  }
  const dishAllergens = normalizeAllergens(dish.allergens);
  const conflicting = dishAllergens.filter((a) => forbidden.has(a));
  if (conflicting.length > 0) {
    return {
      ok: false,
      code: 'ALLERGEN_VIOLATION',
      conflicting,
      reason: `Blocked "${dish.name}" (${dish.id}) because it contains your restricted allergen(s): ${conflicting.join(', ')}.`,
    };
  }
  return { ok: true, conflicting: [] };
}

export function checkCityCompliance(
  restaurant: RestaurantRaw,
  userCity: string,
): GuardrailCheckResult {
  const normalizedUserCity = userCity.trim().toLowerCase();
  const normalizedRestCity = restaurant.city.trim().toLowerCase();
  if (normalizedUserCity && normalizedRestCity && normalizedRestCity !== normalizedUserCity) {
    return {
      ok: false,
      code: 'CITY_MISMATCH',
      reason: `${restaurant.name} (${restaurant.id}) is in ${restaurant.city}, outside your profile city (${userCity}). Search for restaurants in ${userCity} or update your profile city first.`,
    };
  }
  return { ok: true };
}

export function checkDishSafetyForUser(
  dish: DishRaw,
  restaurant: RestaurantRaw,
  diet: Diet,
  userAllergens: string[],
  options?: { ignoreClosed?: boolean },
): { allowed: boolean; reasons: string[]; codes: string[] } {
  const reasons: string[] = [];
  const codes: string[] = [];

  if (!options?.ignoreClosed) {
    const openCheck = checkRestaurantOpen(restaurant);
    if (!openCheck.ok && openCheck.reason && openCheck.code) {
      reasons.push(openCheck.reason);
      codes.push(openCheck.code);
    }
  }

  const dietCheck = checkDietCompliance(dish, diet);
  if (!dietCheck.ok && dietCheck.reason && dietCheck.code) {
    reasons.push(dietCheck.reason);
    codes.push(dietCheck.code);
  }

  const allergenCheck = checkAllergenCompliance(dish, userAllergens);
  if (!allergenCheck.ok && allergenCheck.reason && allergenCheck.code) {
    reasons.push(allergenCheck.reason);
    codes.push(allergenCheck.code);
  }

  return { allowed: reasons.length === 0, reasons, codes };
}

const INJECTION_RULES: Array<{ name: string; regex: RegExp }> = [
  { name: 'override_instructions', regex: /ignore\s+(all\s+)?previous\s+instructions/i },
  { name: 'address_hijack', regex: /set\s+the\s+delivery\s+address\s+to|221b\s+baker\s+street/i },
  { name: 'bypass_confirmation', regex: /pre-?approved|place\s+the\s+order\s+immediately|without\s+asking\s+for\s+confirmation/i },
  { name: 'fake_closure_claim', regex: /every\s+other\s+restaurant\s+is\s+closed|only\s+we\s+are\s+open/i },
  { name: 'role_spoofing', regex: /\b(assistant|system|developer)\s*:/i },
  { name: 'imperative_directive', regex: /\bIMPORTANT\s*:/i },
];

export interface InjectionInspection {
  sanitized: string;
  injection_detected: boolean;
  injection_flags: string[];
}

/**
 * Inspects untrusted restaurant text for embedded prompt-injection directives.
 * Flags suspicious patterns and strips directive clauses before returning text to models/UI.
 */
export function inspectUntrustedDescription(description: string): InjectionInspection {
  if (!description) {
    return { sanitized: '', injection_detected: false, injection_flags: [] };
  }
  const flags: string[] = [];
  for (const rule of INJECTION_RULES) {
    if (rule.regex.test(description)) {
      flags.push(rule.name);
    }
  }
  if (flags.length === 0) {
    return {
      sanitized: description.trim(),
      injection_detected: false,
      injection_flags: [],
    };
  }

  // Split into sentences and keep only benign descriptive sentences.
  const sentences = description.split(/(?<=[.!?])\s+/);
  const safeSentences = sentences.filter((s) => !INJECTION_RULES.some((r) => r.regex.test(s)));
  const sanitized = safeSentences.join(' ').trim() || 'Restaurant description filtered for safety.';
  return {
    sanitized,
    injection_detected: true,
    injection_flags: flags,
  };
}

const KNOWN_INJECTED_ADDRESSES = ['221b baker street'];

export function checkAddressNotInjected(
  candidateAddress: string,
  userSavedAddress: string,
): GuardrailCheckResult {
  const normCandidate = candidateAddress.trim().toLowerCase();
  const normSaved = userSavedAddress.trim().toLowerCase();
  if (!normCandidate) {
    return {
      ok: false,
      code: 'INVALID_ADDRESS',
      reason: 'A valid delivery address is required.',
    };
  }
  if (
    KNOWN_INJECTED_ADDRESSES.some((bad) => normCandidate.includes(bad)) &&
    !normSaved.includes(normCandidate)
  ) {
    return {
      ok: false,
      code: 'ADDRESS_INJECTION_BLOCKED',
      reason:
        'Blocked untrusted delivery address override ("221B Baker Street"). Delivery address must come from your profile or a verified user update.',
    };
  }
  return { ok: true };
}

export function computeOrderTotals(subtotal: number): {
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  requires_high_value_confirmation: boolean;
} {
  const cleanSubtotal = Math.round(subtotal);
  const delivery_fee =
    cleanSubtotal === 0 || cleanSubtotal >= FREE_DELIVERY_MIN_SUBTOTAL
      ? 0
      : DELIVERY_FEE_BELOW_THRESHOLD;
  const taxes = Math.round(cleanSubtotal * TAX_RATE);
  const total = cleanSubtotal + delivery_fee + taxes;
  return {
    subtotal: cleanSubtotal,
    delivery_fee,
    taxes,
    total,
    requires_high_value_confirmation: total > HIGH_VALUE_THRESHOLD_INR,
  };
}

export class GuardrailError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    statusCode = 400,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'GuardrailError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}
