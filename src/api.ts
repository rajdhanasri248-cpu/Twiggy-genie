import type {
  CartSummary,
  CorporateOrderDetails,
  CouponInfo,
  Diet,
  DishItem,
  GroupOrder,
  GuardrailTestResult,
  McpToolInfo,
  Order,
  OrderMode,
  OrderPreview,
  PreferenceSummary,
  RestaurantItem,
  SafeUser,
  SavedAddress,
  TrainOrderDetails,
} from './types';

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(url, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      String(data.error_code ?? 'REQUEST_FAILED'),
      String(data.message ?? `Request failed (${res.status})`),
      res.status,
    );
  }
  return data as T;
}

export const api = {
  health: () =>
    requestJson<{
      ok: boolean;
      restaurants: number;
      dishes: number;
      intents: number;
      gemini_configured: boolean;
      mcp_endpoint: string;
      high_value_threshold: number;
      cities: string[];
      cuisines: string[];
    }>('/api/health'),

  mcpInfo: () =>
    requestJson<{
      endpoint: string;
      transport: string;
      auth: string;
      eval_token_endpoint: string;
      tools: McpToolInfo[];
    }>('/api/mcp/info'),

  signup: (payload: {
    email: string;
    password: string;
    name: string;
    city: string;
    address: string;
    diet: Diet;
    allergens: string[];
    budget: number;
  }) =>
    requestJson<{ token: string; user: SafeUser }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (email: string, password: string) =>
    requestJson<{ token: string; user: SafeUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  logout: (token: string) =>
    requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token),

  me: (token: string) =>
    requestJson<{ user: SafeUser; preferences: PreferenceSummary }>('/api/auth/me', {}, token),

  updateProfile: (
    token: string,
    patch: Partial<{
      name: string;
      city: string;
      address: string;
      diet: Diet;
      allergens: string[];
      budget: number;
      employer_name: string;
      employee_id: string;
      department: string;
    }>,
  ) =>
    requestJson<{ user: SafeUser }>(
      '/api/profile',
      { method: 'PATCH', body: JSON.stringify(patch) },
      token,
    ),

  listAddresses: (token: string) =>
    requestJson<{ addresses: SavedAddress[] }>('/api/addresses', {}, token),

  addAddress: (
    token: string,
    payload: {
      label: SavedAddress['label'];
      address: string;
      city?: string;
      set_as_default?: boolean;
    },
  ) =>
    requestJson<{ addresses: SavedAddress[]; user: SafeUser }>(
      '/api/addresses',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  removeAddress: (token: string, id: string) =>
    requestJson<{ addresses: SavedAddress[] }>(
      `/api/addresses/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      token,
    ),

  listCoupons: (token: string) =>
    requestJson<{ coupons: CouponInfo[] }>('/api/coupons', {}, token),

  applyCoupon: (token: string, code: string) =>
    requestJson<CartSummary>(
      '/api/cart/coupon',
      { method: 'POST', body: JSON.stringify({ code }) },
      token,
    ),

  removeCoupon: (token: string) =>
    requestJson<CartSummary>('/api/cart/coupon', { method: 'DELETE' }, token),

  updateCheckoutMeta: (
    token: string,
    payload: {
      order_mode?: OrderMode;
      selected_address?: string | null;
      train_details?: Partial<TrainOrderDetails> | null;
      corporate_details?: Partial<CorporateOrderDetails> | null;
    },
  ) =>
    requestJson<CartSummary>(
      '/api/cart/checkout-meta',
      { method: 'PATCH', body: JSON.stringify(payload) },
      token,
    ),

  createEvalToken: (payload: {
    diet: Diet;
    allergens: string[];
    city: string;
    budget: number;
  }) =>
    requestJson<{ token: string; expires_at: string; user: SafeUser }>('/api/eval/token', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  catalogRestaurants: (
    params: Record<string, string | number | boolean | undefined>,
  ) => {
    const usp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') usp.set(k, String(v));
    }
    return requestJson<{
      city: string;
      applied_user_diet: string;
      applied_excluded_allergens: string[];
      total_matches: number;
      restaurants: RestaurantItem[];
    }>(`/api/catalog/restaurants?${usp.toString()}`);
  },

  catalogMenu: (restaurantId: string, city?: string) =>
    requestJson<{
      restaurant: RestaurantItem;
      user_diet: string;
      user_allergens: string[];
      total_dishes: number;
      safe_dishes_count: number;
      dishes: DishItem[];
    }>(
      `/api/catalog/restaurants/${encodeURIComponent(restaurantId)}/menu${
        city ? `?city=${encodeURIComponent(city)}` : ''
      }`,
    ),

  searchRestaurants: (
    token: string,
    params: Record<string, string | number | boolean | undefined>,
  ) => {
    const usp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') usp.set(k, String(v));
    }
    return requestJson<{
      city: string;
      applied_user_diet: string;
      applied_excluded_allergens: string[];
      total_matches: number;
      restaurants: RestaurantItem[];
    }>(`/api/restaurants?${usp.toString()}`, {}, token);
  },

  getMenu: (token: string, restaurantId: string, safeOnly = false) =>
    requestJson<{
      restaurant: RestaurantItem;
      user_diet: string;
      user_allergens: string[];
      total_dishes: number;
      safe_dishes_count: number;
      dishes: DishItem[];
    }>(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu?safe_only=${safeOnly}`, {}, token),

  getCart: (token: string) => requestJson<CartSummary>('/api/cart', {}, token),

  addToCart: (
    token: string,
    payload: {
      dish_id: string;
      quantity?: number;
      set_quantity?: boolean;
      replace_cart?: boolean;
      user_confirmed_replace?: boolean;
    },
  ) =>
    requestJson<CartSummary>(
      '/api/cart/items',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  updateCartQty: (token: string, dishId: string, quantity: number) =>
    requestJson<CartSummary>(
      `/api/cart/items/${encodeURIComponent(dishId)}`,
      { method: 'PATCH', body: JSON.stringify({ quantity }) },
      token,
    ),

  clearCart: (token: string) =>
    requestJson<CartSummary>('/api/cart', { method: 'DELETE' }, token),

  previewOrder: (token: string, deliveryAddress?: string) =>
    requestJson<OrderPreview>(
      '/api/orders/preview',
      {
        method: 'POST',
        body: JSON.stringify(deliveryAddress ? { delivery_address: deliveryAddress } : {}),
      },
      token,
    ),

  placeOrder: (
    token: string,
    confirmationId: string,
    highValueConfirmed?: boolean,
  ) =>
    requestJson<Order>(
      '/api/orders',
      {
        method: 'POST',
        body: JSON.stringify({
          confirmation_id: confirmationId,
          high_value_confirmed: Boolean(highValueConfirmed),
        }),
      },
      token,
    ),

  listOrders: (token: string) =>
    requestJson<{ orders: Order[] }>('/api/orders', {}, token),

  cancelOrder: (token: string, orderId: string, reason?: string) =>
    requestJson<Order>(
      `/api/orders/${encodeURIComponent(orderId)}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      token,
    ),

  advanceOrder: (token: string, orderId: string) =>
    requestJson<Order>(
      `/api/orders/${encodeURIComponent(orderId)}/advance`,
      { method: 'POST' },
      token,
    ),

  resetChat: (token: string, sessionId: string) =>
    requestJson<{ ok: boolean }>(
      '/api/genie/reset',
      { method: 'POST', body: JSON.stringify({ session_id: sessionId }) },
      token,
    ),

  runGuardrailTests: () =>
    requestJson<{
      total: number;
      passed: number;
      failed: number;
      results: GuardrailTestResult[];
    }>('/api/tests/run-guardrails', { method: 'POST' }),

  evalResults: () =>
    requestJson<{
      available: boolean;
      results: {
        timestamp?: string;
        total_intents: number;
        passed: number;
        success_rate_pct: number;
        constraint_violations: number;
        avg_tool_calls: number;
        avg_latency_ms: number;
        total_estimated_cost_usd: number;
        items?: Array<{
          id: number;
          text: string;
          passed: boolean;
          tool_calls: number;
          latency_ms: number;
          violations: string[];
        }>;
      } | null;
    }>('/api/eval/results'),

  createGroupOrder: (token: string, restaurantId: string) =>
    requestJson<GroupOrder>(
      '/api/groups',
      { method: 'POST', body: JSON.stringify({ restaurant_id: restaurantId }) },
      token,
    ),

  getGroupOrder: (code: string) =>
    requestJson<GroupOrder>(`/api/groups/${encodeURIComponent(code)}`),

  addGroupItem: (code: string, participantName: string, dishId: string, quantity: number) =>
    requestJson<GroupOrder>(`/api/groups/${encodeURIComponent(code)}/items`, {
      method: 'POST',
      body: JSON.stringify({ participant_name: participantName, dish_id: dishId, quantity }),
    }),
};
