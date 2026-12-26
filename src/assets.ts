import heroIndianFeast from './assets/images/hero_indian_feast_1797948674378.jpg';
import cuisineBiryani from './assets/images/cuisine_biryani_1797948674580.jpg';
import cuisineChinese from './assets/images/cuisine_chinese_1797948674704.jpg';
import cuisineDesserts from './assets/images/cuisine_desserts_1797948679318.jpg';
import cuisineHealthy from './assets/images/cuisine_healthy_1797948677359.jpg';
import cuisineNorthIndian from './assets/images/cuisine_north_indian_1797948676424.jpg';
import cuisineSeafood from './assets/images/cuisine_seafood_1797948680208.jpg';
import cuisineSouthIndian from './assets/images/cuisine_south_indian_1797948675359.jpg';
import cuisineStreetFood from './assets/images/cuisine_street_food_1797948675040.jpg';
import dishButterChicken from './assets/images/dish_butter_chicken_1797954769309.jpg';
import dishCholeBhature from './assets/images/dish_chole_bhature_1797954768570.jpg';
import dishGulabJamun from './assets/images/dish_gulab_jamun_1797954799390.jpg';
import dishHakkaNoodles from './assets/images/dish_hakka_noodles_1797954770852.jpg';
import dishHyderabadiBiryani from './assets/images/dish_hyderabadi_biryani_1797954800872.jpg';
import dishIdliVada from './assets/images/dish_idli_vada_1797954769634.jpg';
import dishPaneerMasala from './assets/images/dish_paneer_masala_1797954769325.jpg';
import dishPaniPuri from './assets/images/dish_pani_puri_1797954769743.jpg';
import dishPavBhaji from './assets/images/dish_pav_bhaji_1797954799936.jpg';
import dishPrawnCurry from './assets/images/dish_prawn_curry_1797954802372.jpg';
import dishQuinoaBowl from './assets/images/dish_quinoa_bowl_1797954801707.jpg';
import dishVegThali from './assets/images/dish_veg_thali_1797954802086.jpg';
import featureTrainMeal from './assets/images/feature_train_meal_1797955005647.jpg';
import featureWorkMeal from './assets/images/feature_work_meal_1797955005513.jpg';
import featureGroupOrder from './assets/images/feature_group_order_1797955004971.jpg';
import featureOffersFeast from './assets/images/feature_offers_feast_1797955005947.jpg';
import brandTwiggyIcon from './assets/images/brand_twiggy_icon_1797955007213.jpg';
import dishMeduVada from './assets/images/dish_medu_vada_1798292888990.jpg';
import dishCrabMasala from './assets/images/dish_crab_masala_1798292886862.jpg';
import dishFishFry from './assets/images/dish_fish_fry_1798292887053.jpg';
import dishCoastalVegThali from './assets/images/dish_coastal_veg_thali_1798292888558.jpg';
import dishGrilledChickenBowl from './assets/images/dish_grilled_chicken_bowl_1798292888387.jpg';
import dishMilletKhichdi from './assets/images/dish_millet_khichdi_1798292888543.jpg';
import dishSproutsChaat from './assets/images/dish_sprouts_chaat_1798293430152.jpg';
import dishPaneerTikkaSalad from './assets/images/dish_paneer_tikka_salad_1798293430579.jpg';
import dishVegDumBiryani from './assets/images/dish_veg_dum_biryani_1798293432261.jpg';
import dishPaneerBiryani from './assets/images/dish_paneer_biryani_1798293431104.jpg';
import dishRasmalai from './assets/images/dish_rasmalai_1798293430232.jpg';
import dishRavaUpma from './assets/images/dish_rava_upma_1798293434099.jpg';
import dishVegManchurian from './assets/images/dish_veg_manchurian_1798293853506.jpg';
import dishBhelPuri from './assets/images/dish_bhel_puri_1798293855394.jpg';
import dishLemonRice from './assets/images/dish_lemon_rice_1798293858846.jpg';
import dishChilliPaneer from './assets/images/dish_chilli_paneer_1798293854585.jpg';
import dishFruitCustard from './assets/images/dish_fruit_custard_1798293857730.jpg';
import dishChocolateBrownie from './assets/images/dish_chocolate_brownie_1798293856225.jpg';
import dishChettinadChicken from './assets/images/dish_chettinad_chicken_1798294071048.jpg';
import dishSchezwanFriedRice from './assets/images/dish_schezwan_fried_rice_1798294072561.jpg';
import dishVadaPav from './assets/images/dish_vada_pav_1798294075479.jpg';
import dishDabeli from './assets/images/dish_dabeli_1798294075460.jpg';
import dishChickenKathiRoll from './assets/images/dish_chicken_kathi_roll_1798294077270.jpg';
import dishKungPaoChicken from './assets/images/dish_kung_pao_chicken_1798294078256.jpg';
import dishEggFriedRice from './assets/images/dish_egg_fried_rice_1798294349574.jpg';
import dishPeanutChikki from './assets/images/dish_peanut_chikki_1798294351499.jpg';
import dishJeeraRice from './assets/images/dish_jeera_rice_1798294351640.jpg';
import dishDalMakhani from './assets/images/dish_dal_makhani_1798294354763.jpg';
import dishKadaiPaneer from './assets/images/dish_kadai_paneer_1798294353319.jpg';
import dishAlooParatha from './assets/images/dish_aloo_paratha_1798294353590.jpg';
import dishRoganJosh from './assets/images/dish_rogan_josh_1798294628224.jpg';
import dishMysoreMasalaDosa from './assets/images/dish_mysore_masala_dosa_1798294630457.jpg';
import dishEggBiryani from './assets/images/dish_egg_biryani_1798294629499.jpg';

export const HERO_IMAGE = heroIndianFeast;
export const BRAND_ICON = brandTwiggyIcon;

export const FEATURE_IMAGES = {
  train: featureTrainMeal,
  work: featureWorkMeal,
  group: featureGroupOrder,
  offers: featureOffersFeast,
  biryaniOffer: dishHyderabadiBiryani,
};

export const CUISINE_IMAGES: Record<string, string> = {
  'South Indian': cuisineSouthIndian,
  'North Indian': cuisineNorthIndian,
  Biryani: cuisineBiryani,
  Chinese: cuisineChinese,
  'Street Food': cuisineStreetFood,
  Healthy: cuisineHealthy,
  Desserts: cuisineDesserts,
  Seafood: cuisineSeafood,
};

// Strictly cuisine-matched galleries (no mixed hero feast or cross-cuisine photos).
const CUISINE_GALLERIES: Record<string, string[]> = {
  'South Indian': [cuisineSouthIndian, dishIdliVada, dishMeduVada, dishRavaUpma, dishLemonRice, dishChettinadChicken, dishMysoreMasalaDosa],
  'North Indian': [cuisineNorthIndian, dishPaneerMasala, dishButterChicken, dishCholeBhature, dishVegThali, dishDalMakhani, dishKadaiPaneer, dishAlooParatha, dishJeeraRice, dishRoganJosh],
  Biryani: [cuisineBiryani, dishHyderabadiBiryani, dishVegDumBiryani, dishPaneerBiryani, dishEggBiryani],
  Chinese: [cuisineChinese, dishHakkaNoodles, dishVegManchurian, dishChilliPaneer, dishSchezwanFriedRice, dishKungPaoChicken, dishEggFriedRice],
  'Street Food': [cuisineStreetFood, dishPaniPuri, dishPavBhaji, dishBhelPuri, dishVadaPav, dishDabeli, dishChickenKathiRoll],
  Healthy: [cuisineHealthy, dishQuinoaBowl, dishGrilledChickenBowl, dishMilletKhichdi, dishSproutsChaat, dishPaneerTikkaSalad],
  Desserts: [cuisineDesserts, dishGulabJamun, dishRasmalai, dishFruitCustard, dishChocolateBrownie, dishPeanutChikki],
  Seafood: [cuisineSeafood, dishPrawnCurry, dishCrabMasala, dishFishFry, dishCoastalVegThali],
};

function hashIndex(seed: string, length: number): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return length > 0 ? hash % length : 0;
}

export function getCuisineImage(cuisine: string): string | null {
  return CUISINE_IMAGES[cuisine] ?? null;
}

export function getRestaurantImage(restaurantId: string, cuisine: string): string | null {
  const gallery = CUISINE_GALLERIES[cuisine];
  if (!gallery || gallery.length === 0) return null;
  return gallery[hashIndex(restaurantId, gallery.length)];
}

/**
 * Strips portion/size suffixes like "(Regular)", "(Full)", "(Spicy)" while preserving
 * meaningful dish variants like "(Coastal)" so images never cross-match.
 */
function normalizeDishBaseName(dishName: string): string {
  return dishName
    .trim()
    .toLowerCase()
    .replace(/\s*\((regular|small|medium|large|half|full|mild|spicy|extra spicy|jain|classic|mini|family pack|combo|special)\)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Exact visually verified dish-name -> bundled local photo map.
// Dishes without an exact matching photo return null and render a plain dish-name placeholder.
const EXACT_DISH_IMAGES: Record<string, string> = {
  'masala dosa': cuisineSouthIndian,
  'mysore masala dosa': dishMysoreMasalaDosa,
  'idli sambar': dishIdliVada,
  'medu vada': dishMeduVada,
  'rava upma': dishRavaUpma,
  'lemon rice': dishLemonRice,
  'chettinad chicken': dishChettinadChicken,
  'hyderabadi chicken biryani': dishHyderabadiBiryani,
  'egg biryani': dishEggBiryani,
  'mutton biryani': cuisineBiryani,
  'veg dum biryani': dishVegDumBiryani,
  'paneer biryani': dishPaneerBiryani,
  'butter chicken': dishButterChicken,
  'paneer butter masala': dishPaneerMasala,
  'kadai paneer': dishKadaiPaneer,
  'dal makhani': dishDalMakhani,
  'jeera rice': dishJeeraRice,
  'aloo paratha': dishAlooParatha,
  'rogan josh': dishRoganJosh,
  'chole bhature': dishCholeBhature,
  'veg thali': dishVegThali,
  'veg thali (coastal)': dishCoastalVegThali,
  'veg hakka noodles': dishHakkaNoodles,
  'veg manchurian': dishVegManchurian,
  'chilli paneer': dishChilliPaneer,
  'schezwan fried rice': dishSchezwanFriedRice,
  'kung pao chicken': dishKungPaoChicken,
  'egg fried rice': dishEggFriedRice,
  'pani puri': dishPaniPuri,
  'pav bhaji': dishPavBhaji,
  'bhel puri': dishBhelPuri,
  'vada pav': dishVadaPav,
  dabeli: dishDabeli,
  'chicken kathi roll': dishChickenKathiRoll,
  'prawn curry': dishPrawnCurry,
  'crab masala': dishCrabMasala,
  'fish fry': dishFishFry,
  'quinoa salad': dishQuinoaBowl,
  'grilled chicken bowl': dishGrilledChickenBowl,
  'millet khichdi': dishMilletKhichdi,
  'sprouts chaat': dishSproutsChaat,
  'paneer tikka salad': dishPaneerTikkaSalad,
  'gulab jamun': dishGulabJamun,
  rasmalai: dishRasmalai,
  'fruit custard': dishFruitCustard,
  'chocolate brownie': dishChocolateBrownie,
  'peanut chikki': dishPeanutChikki,
};

export function getDishImage(dishName: string): string | null {
  const base = normalizeDishBaseName(dishName);
  if (!base) return null;
  return EXACT_DISH_IMAGES[base] ?? null;
}
