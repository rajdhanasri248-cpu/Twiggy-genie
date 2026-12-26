export interface DishNutrition {
  calories: number;
  protein_g: number;
  portion_label: string;
  estimated: true;
}

interface BaseNutrition {
  calories: number;
  protein_g: number;
}

/**
 * Standard per-serving estimates aligned with ICMR-NIN / IFCT Indian food
 * composition tables and typical restaurant portion sizes (Regular serving).
 * The raw dataset omits lab-measured nutrition fields, so these are consistent
 * estimates rather than vendor-tested values.
 */
const BASE_NUTRITION: Record<string, BaseNutrition> = {
  'aloo paratha': { calories: 320, protein_g: 8 },
  'bhel puri': { calories: 220, protein_g: 5 },
  'butter chicken': { calories: 490, protein_g: 32 },
  'chettinad chicken': { calories: 430, protein_g: 34 },
  'chicken kathi roll': { calories: 380, protein_g: 22 },
  'chilli paneer': { calories: 340, protein_g: 17 },
  'chocolate brownie': { calories: 350, protein_g: 5 },
  'chole bhature': { calories: 560, protein_g: 15 },
  'crab masala': { calories: 310, protein_g: 28 },
  'dabeli': { calories: 250, protein_g: 5 },
  'dal makhani': { calories: 380, protein_g: 14 },
  'egg biryani': { calories: 480, protein_g: 19 },
  'egg fried rice': { calories: 390, protein_g: 13 },
  'fish fry': { calories: 320, protein_g: 26 },
  'fruit custard': { calories: 210, protein_g: 5 },
  'grilled chicken bowl': { calories: 410, protein_g: 38 },
  'gulab jamun': { calories: 290, protein_g: 5 },
  'hyderabadi chicken biryani': { calories: 560, protein_g: 28 },
  'idli sambar': { calories: 260, protein_g: 9 },
  'jeera rice': { calories: 290, protein_g: 6 },
  'kadai paneer': { calories: 410, protein_g: 18 },
  'kung pao chicken': { calories: 390, protein_g: 28 },
  'lemon rice': { calories: 310, protein_g: 6 },
  'masala dosa': { calories: 340, protein_g: 7 },
  'medu vada': { calories: 270, protein_g: 8 },
  'millet khichdi': { calories: 290, protein_g: 11 },
  'mutton biryani': { calories: 620, protein_g: 31 },
  'mysore masala dosa': { calories: 380, protein_g: 8 },
  'paneer biryani': { calories: 510, protein_g: 20 },
  'paneer butter masala': { calories: 440, protein_g: 17 },
  'paneer tikka salad': { calories: 310, protein_g: 21 },
  'pani puri': { calories: 180, protein_g: 4 },
  'pav bhaji': { calories: 410, protein_g: 10 },
  'peanut chikki': { calories: 240, protein_g: 9 },
  'prawn curry': { calories: 290, protein_g: 26 },
  'quinoa salad': { calories: 260, protein_g: 10 },
  'rasmalai': { calories: 250, protein_g: 8 },
  'rava upma': { calories: 270, protein_g: 7 },
  'rogan josh': { calories: 470, protein_g: 30 },
  'schezwan fried rice': { calories: 380, protein_g: 9 },
  'sprouts chaat': { calories: 190, protein_g: 11 },
  'vada pav': { calories: 290, protein_g: 7 },
  'veg dum biryani': { calories: 440, protein_g: 11 },
  'veg hakka noodles': { calories: 370, protein_g: 9 },
  'veg manchurian': { calories: 310, protein_g: 7 },
  'veg thali': { calories: 540, protein_g: 16 },
  'veg thali (coastal)': { calories: 560, protein_g: 17 },
};

const PORTION_MULTIPLIERS: Record<string, { multiplier: number; label: string }> = {
  regular: { multiplier: 1.0, label: 'Regular' },
  special: { multiplier: 1.12, label: 'Special' },
  large: { multiplier: 1.45, label: 'Large' },
  combo: { multiplier: 1.55, label: 'Combo' },
};

export function normalizeNutritionKey(dishName: string): {
  baseKey: string;
  multiplier: number;
  portionLabel: string;
} {
  const cleaned = dishName.trim().toLowerCase().replace(/\s+/g, ' ');
  const suffixMatch = cleaned.match(/\((regular|special|large|combo)\)$/);
  const suffix = suffixMatch ? suffixMatch[1] : null;
  const baseKey = suffixMatch
    ? cleaned.slice(0, suffixMatch.index).trim()
    : cleaned;
  const portion = suffix ? PORTION_MULTIPLIERS[suffix] : PORTION_MULTIPLIERS.regular;
  return {
    baseKey,
    multiplier: portion.multiplier,
    portionLabel: portion.label,
  };
}

export function hasExactNutritionEntry(dishName: string): boolean {
  const { baseKey } = normalizeNutritionKey(dishName);
  return Object.prototype.hasOwnProperty.call(BASE_NUTRITION, baseKey);
}

export function getDishNutrition(dishName: string): DishNutrition {
  const { baseKey, multiplier, portionLabel } = normalizeNutritionKey(dishName);
  const base = BASE_NUTRITION[baseKey] ?? { calories: 320, protein_g: 10 };
  return {
    calories: Math.round((base.calories * multiplier) / 5) * 5,
    protein_g: Math.round(base.protein_g * multiplier * 10) / 10,
    portion_label: portionLabel,
    estimated: true,
  };
}

export function formatProtein(grams: number): string {
  const rounded = Math.round(grams * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}g` : `${rounded.toFixed(1)}g`;
}

export function getCartNutritionTotals(
  items: Array<{ name: string; quantity: number }>,
): { calories: number; protein_g: number } {
  let calories = 0;
  let protein = 0;
  for (const item of items) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const n = getDishNutrition(item.name);
    calories += n.calories * qty;
    protein += n.protein_g * qty;
  }
  return {
    calories: Math.round(calories),
    protein_g: Math.round(protein * 10) / 10,
  };
}
