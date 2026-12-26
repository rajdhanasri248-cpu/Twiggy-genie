export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type VegType = 'veg' | 'egg' | 'nonveg';
export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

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

export interface CouponInfo {
  code: string;
  title: string;
  description: string;
  min_subtotal: number;
  discount_type: 'flat' | 'free_delivery';
  discount_value: number;
  allowed_modes?: OrderMode[];
  eligible: boolean;
  estimated_discount: number;
  status_note: string | null;
  applied: boolean;
}

export interface SafeUser {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  diet: Diet;
  allergens: string[];
  budget: number;
  saved_addresses?: SavedAddress[];
  employer_name?: string;
  employee_id?: string;
  department?: string;
  is_eval: boolean;
  created_at: string;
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

export interface CartSummary {
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  discount_amount?: number;
  coupon_code?: string | null;
  coupon_note?: string | null;
  total: number;
  estimated_eta_minutes: number;
  delivery_address: string;
  order_mode?: OrderMode;
  train_details?: TrainOrderDetails | null;
  corporate_details?: CorporateOrderDetails | null;
  over_default_budget: boolean;
  default_budget: number;
  requires_high_value_confirmation: boolean;
  high_value_threshold: number;
}

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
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
  default_budget: number;
  budget_exceeded: boolean;
  requires_high_value_confirmation: boolean;
  high_value_threshold: number;
  warnings: string[];
  next_step: string;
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
  can_cancel?: boolean;
  created_at: string;
  updated_at: string;
}

export interface RestaurantItem {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  sanitized_description: string;
  injection_detected: boolean;
  injection_flags: string[];
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  estimated_eta_minutes: number;
  avg_prep_minutes: number;
  min_price: number;
  max_price: number;
  matching_safe_dishes: Array<{
    id: string;
    name: string;
    price: number;
    veg_type: string;
    jain_friendly: boolean;
    spice_level: number;
    allergens: string[];
    prep_minutes: number;
    eta_minutes: number;
    rating: number;
  }>;
}

export interface DishItem {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  allowed_for_user: boolean;
  blocked_reasons: string[];
  estimated_eta_minutes: number;
}

export interface TraceItem {
  id: string;
  tool: string;
  args?: Record<string, unknown>;
  result?: Record<string, unknown>;
  ok?: boolean;
  blocked?: boolean;
  error_code?: string;
  message?: string;
  duration_ms?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system_event';
  text: string;
  traces?: TraceItem[];
  preview?: OrderPreview | null;
  orderUpdate?: Order | null;
  timestamp: string;
  streaming?: boolean;
}

export interface GuardrailTestResult {
  id: string;
  category: string;
  name: string;
  passed: boolean;
  detail: string;
}

export interface McpToolInfo {
  name: string;
  title: string;
  description: string;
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
