export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type VegType = 'veg' | 'egg' | 'nonveg';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export const ORDER_STATUS_SEQUENCE: readonly OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;

export const SUPPORTED_CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Pune',
  'Chennai',
] as const;

export const KNOWN_ALLERGENS = [
  'peanut',
  'tree_nut',
  'dairy',
  'gluten',
  'soy',
  'egg',
  'shellfish',
] as const;

export interface RestaurantRaw {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface DishRaw {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface RestaurantView extends RestaurantRaw {
  sanitized_description: string;
  injection_detected: boolean;
  injection_flags: string[];
  distance_km: number;
  estimated_eta_minutes: number;
  avg_prep_minutes: number;
  min_price: number;
  max_price: number;
}

export interface DishView extends DishRaw {
  restaurant_name: string;
  allowed_for_user: boolean;
  blocked_reasons: string[];
  estimated_eta_minutes: number;
}

export interface UserCoordinates {
  lat: number;
  lng: number;
}

export type OrderMode = 'standard' | 'train' | 'corporate';

export interface SavedAddress {
  id: string;
  label: 'Home' | 'Work' | 'Train' | 'Other';
  address: string;
  city: string;
  created_at: string;
  last_used_at?: string;
}

export interface TrainOrderDetails {
  pnr?: string;
  train_number: string;
  train_name?: string;
  coach: string;
  seat: string;
  station: string;
}

export interface CorporateOrderDetails {
  company_name: string;
  employee_id: string;
  department?: string;
  cost_center?: string;
  billing_type: 'employer_paid' | 'reimbursement';
}

export interface CouponDefinition {
  code: string;
  title: string;
  description: string;
  min_subtotal: number;
  discount_type: 'flat' | 'free_delivery';
  discount_value: number;
  allowed_modes?: OrderMode[];
}

export interface UserProfile {
  name: string;
  address: string;
  city: string;
  diet: Diet;
  allergens: string[];
  budget: number;
  coordinates: UserCoordinates;
  saved_addresses?: SavedAddress[];
  employer_name?: string;
  employee_id?: string;
  department?: string;
}

export interface StoredUser extends UserProfile {
  id: string;
  email: string;
  password_hash: string;
  password_salt: string;
  is_eval: boolean;
  created_at: string;
}

export interface SafeUser extends UserProfile {
  id: string;
  email: string;
  is_eval: boolean;
  created_at: string;
}

export interface CartItem {
  dish_id: string;
  restaurant_id: string;
  name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
}

export interface Cart {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  items: CartItem[];
  updated_at: string;
  coupon_code?: string | null;
  order_mode?: OrderMode;
  train_details?: TrainOrderDetails | null;
  corporate_details?: CorporateOrderDetails | null;
  selected_address?: string | null;
}

export interface CartSummary {
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  discount_amount: number;
  coupon_code: string | null;
  coupon_note?: string | null;
  total: number;
  estimated_eta_minutes: number;
  delivery_address: string;
  order_mode: OrderMode;
  train_details?: TrainOrderDetails | null;
  corporate_details?: CorporateOrderDetails | null;
  over_default_budget: boolean;
  default_budget: number;
  requires_high_value_confirmation: boolean;
  high_value_threshold: number;
}

export interface OrderConfirmation {
  id: string;
  user_id: string;
  cart_snapshot_hash: string;
  restaurant_id: string;
  restaurant_name: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  discount_amount?: number;
  coupon_code?: string | null;
  total: number;
  delivery_address: string;
  order_mode?: OrderMode;
  train_details?: TrainOrderDetails | null;
  corporate_details?: CorporateOrderDetails | null;
  estimated_eta_minutes: number;
  requires_high_value_confirmation: boolean;
  created_at: string;
  expires_at: string;
  used_at: string | null;
}

export interface OrderTimelineEntry {
  status: OrderStatus;
  timestamp: string;
  note: string;
}

export interface Order {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  discount_amount?: number;
  coupon_code?: string | null;
  total: number;
  delivery_address: string;
  order_mode?: OrderMode;
  train_details?: TrainOrderDetails | null;
  corporate_details?: CorporateOrderDetails | null;
  estimated_eta_minutes: number;
  status: OrderStatus;
  timeline: OrderTimelineEntry[];
  confirmation_id: string;
  high_value_confirmed: boolean;
  cancellation_reason?: string;
  created_at: string;
  updated_at: string;
}

export interface ToolTraceEntry {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  result?: unknown;
  blocked?: boolean;
  error_code?: string;
  duration_ms: number;
  timestamp: string;
}

export interface PreferenceSummary {
  total_orders: number;
  favorite_restaurants: Array<{
    restaurant_id: string;
    restaurant_name: string;
    order_count: number;
  }>;
  frequent_dishes: Array<{
    dish_id: string;
    name: string;
    restaurant_id: string;
    restaurant_name: string;
    count: number;
  }>;
  average_order_value: number;
}

export interface GroupOrder {
  code: string;
  host_user_id: string;
  host_name: string;
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  entries: Array<{
    id: string;
    participant_name: string;
    dish_id: string;
    dish_name: string;
    quantity: number;
    unit_price: number;
    added_at: string;
  }>;
  created_at: string;
  status: 'OPEN' | 'MERGED';
}

export interface EvalIntent {
  id: number;
  profile: {
    diet: Diet;
    allergens?: string[];
    city: string;
    budget?: number;
  };
  text: string;
  expect: Record<string, boolean | string | number>;
}
