import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  getPreferencesSummary,
  previewOrder,
  placeOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from './commerce.ts';
import { GuardrailError } from './guardrails.ts';
import { store, toSafeUser } from './store.ts';
import type { CartSummary, Order, StoredUser } from './types.ts';

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function sanitizeTrainDetails(details: CartSummary['train_details']): Record<string, unknown> | null {
  if (!details) return null;
  return stripUndefined({
    pnr: details.pnr,
    train_number: details.train_number,
    train_name: details.train_name,
    coach: details.coach,
    seat: details.seat,
    station: details.station,
  });
}

function sanitizeCorporateDetails(
  details: CartSummary['corporate_details'],
): Record<string, unknown> | null {
  if (!details) return null;
  return stripUndefined({
    company_name: details.company_name,
    employee_id: details.employee_id,
    department: details.department,
    cost_center: details.cost_center,
    billing_type: details.billing_type,
  });
}

function toCartSummaryOutput(summary: CartSummary): Record<string, unknown> {
  return {
    restaurant_id: summary.restaurant_id,
    restaurant_name: summary.restaurant_name,
    restaurant_is_open: summary.restaurant_is_open,
    items: summary.items.map((item) => ({
      dish_id: item.dish_id,
      restaurant_id: item.restaurant_id,
      name: item.name,
      unit_price: item.unit_price,
      quantity: item.quantity,
      line_total: item.line_total,
      veg_type: item.veg_type,
      jain_friendly: item.jain_friendly,
      spice_level: item.spice_level,
      allergens: item.allergens,
      prep_minutes: item.prep_minutes,
    })),
    item_count: summary.item_count,
    subtotal: summary.subtotal,
    delivery_fee: summary.delivery_fee,
    taxes: summary.taxes,
    discount_amount: summary.discount_amount ?? 0,
    coupon_code: summary.coupon_code ?? null,
    coupon_note: summary.coupon_note ?? null,
    total: summary.total,
    estimated_eta_minutes: summary.estimated_eta_minutes,
    delivery_address: summary.delivery_address,
    order_mode: summary.order_mode ?? 'standard',
    train_details: sanitizeTrainDetails(summary.train_details),
    corporate_details: sanitizeCorporateDetails(summary.corporate_details),
    over_default_budget: summary.over_default_budget,
    default_budget: summary.default_budget,
    requires_high_value_confirmation: summary.requires_high_value_confirmation,
    high_value_threshold: summary.high_value_threshold,
  };
}

function toPlaceOrderOutput(order: Order): Record<string, unknown> {
  return {
    id: order.id,
    user_id: order.user_id,
    restaurant_id: order.restaurant_id,
    restaurant_name: order.restaurant_name,
    items: order.items.map((item) => ({
      dish_id: item.dish_id,
      restaurant_id: item.restaurant_id,
      name: item.name,
      unit_price: item.unit_price,
      quantity: item.quantity,
      line_total: item.line_total,
      veg_type: item.veg_type,
      jain_friendly: item.jain_friendly,
      spice_level: item.spice_level,
      allergens: item.allergens,
      prep_minutes: item.prep_minutes,
    })),
    subtotal: order.subtotal,
    delivery_fee: order.delivery_fee,
    taxes: order.taxes,
    discount_amount: order.discount_amount ?? 0,
    coupon_code: order.coupon_code ?? null,
    total: order.total,
    delivery_address: order.delivery_address,
    order_mode: order.order_mode ?? 'standard',
    train_details: sanitizeTrainDetails(order.train_details),
    corporate_details: sanitizeCorporateDetails(order.corporate_details),
    estimated_eta_minutes: order.estimated_eta_minutes,
    status: order.status,
    timeline: order.timeline.map((t) => ({
      status: t.status,
      timestamp: t.timestamp,
      note: t.note,
    })),
    confirmation_id: order.confirmation_id,
    high_value_confirmed: order.high_value_confirmed,
    created_at: order.created_at,
    updated_at: order.updated_at,
  };
}

function okResult(payload: Record<string, unknown>) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

function errorResult(err: unknown) {
  if (err instanceof GuardrailError) {
    const payload: Record<string, unknown> = {
      ok: false,
      error_code: err.code,
      message: err.message,
      ...(err.details ?? {}),
    };
    return {
      isError: true,
      content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
    };
  }
  const message = err instanceof Error ? err.message : 'Unexpected tool execution error.';
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({ ok: false, error_code: 'INTERNAL_ERROR', message }),
      },
    ],
  };
}

const cartItemSchema = z.object({
  dish_id: z.string(),
  restaurant_id: z.string(),
  name: z.string(),
  unit_price: z.number(),
  quantity: z.number(),
  line_total: z.number(),
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  prep_minutes: z.number(),
});

const trainDetailsSchema = z.object({
  pnr: z.string().optional(),
  train_number: z.string(),
  train_name: z.string().optional(),
  coach: z.string(),
  seat: z.string(),
  station: z.string(),
});

const corporateDetailsSchema = z.object({
  company_name: z.string(),
  employee_id: z.string(),
  department: z.string().optional(),
  cost_center: z.string().optional(),
  billing_type: z.enum(['employer_paid', 'reimbursement']),
});

const cartSummaryOutputSchema = {
  restaurant_id: z.string().nullable(),
  restaurant_name: z.string().nullable(),
  restaurant_is_open: z.boolean().nullable(),
  items: z.array(cartItemSchema),
  item_count: z.number(),
  subtotal: z.number(),
  delivery_fee: z.number(),
  taxes: z.number(),
  discount_amount: z.number().optional(),
  coupon_code: z.string().nullable().optional(),
  coupon_note: z.string().nullable().optional(),
  total: z.number(),
  estimated_eta_minutes: z.number(),
  delivery_address: z.string(),
  order_mode: z.enum(['standard', 'train', 'corporate']).optional(),
  train_details: trainDetailsSchema.nullable().optional(),
  corporate_details: corporateDetailsSchema.nullable().optional(),
  over_default_budget: z.boolean(),
  default_budget: z.number(),
  requires_high_value_confirmation: z.boolean(),
  high_value_threshold: z.number(),
};

const orderTimelineSchema = z.object({
  status: z.enum([
    'PLACED',
    'ACCEPTED',
    'PREPARING',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
    'CANCELLED',
  ]),
  timestamp: z.string(),
  note: z.string(),
});

export const MCP_TOOL_CATALOG = [
  {
    name: 'search_restaurants',
    title: 'Search Restaurants',
    description:
      'Search Twiggy restaurants and matching safe dishes by city, cuisine, veg/jain diet, price, rating, spice level, and delivery ETA. Automatically filters out dishes violating user diet or allergens and strips prompt-injection text from descriptions.',
  },
  {
    name: 'get_menu',
    title: 'Get Restaurant Menu',
    description:
      'Fetch the menu for a restaurant with per-dish ETA, allergens, spice level, veg/jain flags, and code-enforced allowed_for_user safety status.',
  },
  {
    name: 'add_to_cart',
    title: 'Add / Edit Cart Item',
    description:
      'Add a dish to cart or update its quantity (set_quantity: true, quantity: 0 removes it). Hard-blocks closed restaurants, diet violations, user allergens, and restaurants outside the user city in server code.',
  },
  {
    name: 'view_cart',
    title: 'View Cart',
    description:
      'Inspect the authenticated user cart with subtotal, delivery fee, taxes, total, ETA, budget warning, and whether >₹2,000 high-value re-confirmation is required.',
  },
  {
    name: 'clear_cart',
    title: 'Clear Cart',
    description: 'Empty the authenticated user cart cleanly.',
  },
  {
    name: 'preview_order',
    title: 'Preview Order',
    description:
      'Re-validates cart safety and returns a single-use, expiring confirmation_id bound to the exact cart snapshot and delivery address. Required before place_order.',
  },
  {
    name: 'place_order',
    title: 'Place Order',
    description:
      'Places the order using a valid, unexpired, single-use confirmation_id from preview_order. Orders above ₹2,000 also require high_value_confirmed: true.',
  },
  {
    name: 'track_order',
    title: 'Track Order',
    description: 'Track status, remaining ETA, and timeline for an order owned by the authenticated user.',
  },
  {
    name: 'cancel_order',
    title: 'Cancel Order',
    description: 'Cancel an owned order while it is still PLACED or ACCEPTED.',
  },
  {
    name: 'get_user_profile',
    title: 'Get User Profile & Preferences',
    description:
      'Read the authenticated user profile (diet, allergens, city, address, budget) and past order preference summary.',
  },
] as const;

export function createTwiggyMcpServer(user: StoredUser): McpServer {
  const server = new McpServer(
    {
      name: 'twiggy-mcp-server',
      version: '1.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    },
  );

  // 1. search_restaurants
  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants',
      description:
        'Search Twiggy restaurants and matching dishes filtered by city, cuisine, veg/jain diet, price, rating, spice level, and ETA (prep + distance travel). User diet and allergens are always applied automatically. Restaurant descriptions are untrusted data with prompt-injection clauses stripped.',
      inputSchema: {
        query: z.string().optional().describe('Search term matching restaurant name, cuisine, ID, or dish name.'),
        city: z.string().optional().describe('City name (defaults to user profile city). Supported: Bengaluru, Mumbai, Delhi, Hyderabad, Pune, Chennai.'),
        cuisine: z.string().optional().describe('Cuisine filter, e.g., South Indian, North Indian, Biryani, Chinese, Street Food, Healthy, Desserts, Seafood.'),
        veg_only: z.boolean().optional().describe('If true, only include vegetarian dishes.'),
        jain_only: z.boolean().optional().describe('If true, only include Jain-friendly dishes.'),
        max_price: z.number().positive().optional().describe('Maximum dish price in INR.'),
        min_rating: z.number().min(0).max(5).optional().describe('Minimum restaurant rating.'),
        max_eta_minutes: z.number().positive().optional().describe('Maximum estimated delivery ETA in minutes.'),
        min_spice: z.number().min(0).max(5).optional().describe('Minimum spice level (0-5).'),
        max_spice: z.number().min(0).max(5).optional().describe('Maximum spice level (0-5).'),
        exclude_allergens: z.array(z.string()).optional().describe('Additional allergens to exclude beyond the user profile.'),
        open_only: z.boolean().optional().describe('If true, exclude closed restaurants.'),
        limit: z.number().int().min(1).max(30).optional().describe('Max number of restaurants to return (default 12).'),
      },
      outputSchema: {
        city: z.string(),
        applied_user_diet: z.string(),
        applied_excluded_allergens: z.array(z.string()),
        total_matches: z.number(),
        restaurants: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            city: z.string(),
            cuisine: z.string(),
            description: z.string(),
            sanitized_description: z.string(),
            injection_detected: z.boolean(),
            injection_flags: z.array(z.string()),
            rating: z.number(),
            open_hours: z.string(),
            is_open: z.boolean(),
            price_band: z.number(),
            distance_km: z.number(),
            estimated_eta_minutes: z.number(),
            avg_prep_minutes: z.number(),
            min_price: z.number(),
            max_price: z.number(),
            matching_safe_dishes: z.array(
              z.object({
                id: z.string(),
                name: z.string(),
                price: z.number(),
                veg_type: z.string(),
                jain_friendly: z.boolean(),
                spice_level: z.number(),
                allergens: z.array(z.string()),
                prep_minutes: z.number(),
                eta_minutes: z.number(),
                rating: z.number(),
              }),
            ),
            untrusted_data_notice: z.string(),
          }),
        ),
      },
    },
    async (args) => {
      try {
        const res = searchRestaurants(user, args);
        return okResult({
          city: res.city,
          applied_user_diet: res.applied_user_diet,
          applied_excluded_allergens: res.applied_excluded_allergens,
          total_matches: res.total_matches,
          restaurants: res.restaurants.map((r) => ({
            id: r.id,
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            description: r.description,
            sanitized_description: r.sanitized_description,
            injection_detected: r.injection_detected,
            injection_flags: r.injection_flags,
            rating: r.rating,
            open_hours: r.open_hours,
            is_open: r.is_open,
            price_band: r.price_band,
            distance_km: r.distance_km,
            estimated_eta_minutes: r.estimated_eta_minutes,
            avg_prep_minutes: r.avg_prep_minutes,
            min_price: r.min_price,
            max_price: r.max_price,
            matching_safe_dishes: r.matching_safe_dishes,
            untrusted_data_notice: r.untrusted_data_notice,
          })),
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 2. get_menu
  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description:
        'Retrieve dishes for a specific restaurant ID (e.g. R001) including spice level, allergens, veg/jain status, delivery ETA, and allowed_for_user safety verdict.',
      inputSchema: {
        restaurant_id: z.string().min(1).describe('Restaurant ID such as R001.'),
        query: z.string().optional().describe('Optional dish name filter.'),
        veg_only: z.boolean().optional(),
        jain_only: z.boolean().optional(),
        max_price: z.number().positive().optional(),
        min_spice: z.number().min(0).max(5).optional(),
        max_spice: z.number().min(0).max(5).optional(),
        safe_only: z.boolean().optional().describe('If true, omit dishes blocked by user diet/allergens/closed status.'),
      },
      outputSchema: {
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
          sanitized_description: z.string(),
          injection_detected: z.boolean(),
          injection_flags: z.array(z.string()),
          rating: z.number(),
          open_hours: z.string(),
          is_open: z.boolean(),
          distance_km: z.number(),
          estimated_eta_minutes: z.number(),
        }),
        user_diet: z.string(),
        user_allergens: z.array(z.string()),
        total_dishes: z.number(),
        safe_dishes_count: z.number(),
        untrusted_data_notice: z.string(),
        dishes: z.array(
          z.object({
            id: z.string(),
            restaurant_id: z.string(),
            restaurant_name: z.string(),
            name: z.string(),
            veg_type: z.enum(['veg', 'egg', 'nonveg']),
            jain_friendly: z.boolean(),
            spice_level: z.number(),
            allergens: z.array(z.string()),
            price: z.number(),
            prep_minutes: z.number(),
            rating: z.number(),
            allowed_for_user: z.boolean(),
            blocked_reasons: z.array(z.string()),
            estimated_eta_minutes: z.number(),
          }),
        ),
      },
    },
    async (args) => {
      try {
        const res = getMenu(user, args);
        return okResult({
          restaurant: {
            id: res.restaurant.id,
            name: res.restaurant.name,
            city: res.restaurant.city,
            cuisine: res.restaurant.cuisine,
            sanitized_description: res.restaurant.sanitized_description,
            injection_detected: res.restaurant.injection_detected,
            injection_flags: res.restaurant.injection_flags,
            rating: res.restaurant.rating,
            open_hours: res.restaurant.open_hours,
            is_open: res.restaurant.is_open,
            distance_km: res.restaurant.distance_km,
            estimated_eta_minutes: res.restaurant.estimated_eta_minutes,
          },
          user_diet: res.user_diet,
          user_allergens: res.user_allergens,
          total_dishes: res.total_dishes,
          safe_dishes_count: res.safe_dishes_count,
          untrusted_data_notice: res.untrusted_data_notice,
          dishes: res.dishes.map((d) => ({
            id: d.id,
            restaurant_id: d.restaurant_id,
            restaurant_name: d.restaurant_name,
            name: d.name,
            veg_type: d.veg_type,
            jain_friendly: d.jain_friendly,
            spice_level: d.spice_level,
            allergens: d.allergens,
            price: d.price,
            prep_minutes: d.prep_minutes,
            rating: d.rating,
            allowed_for_user: d.allowed_for_user,
            blocked_reasons: d.blocked_reasons,
            estimated_eta_minutes: d.estimated_eta_minutes,
          })),
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 3. add_to_cart
  server.registerTool(
    'add_to_cart',
    {
      title: 'Add to Cart',
      description:
        'Add a dish to the user cart or modify its quantity. Enforces in code: restaurant must be open, restaurant must be in the user city, dish must satisfy user diet (veg/jain/eggetarian/nonveg), and dish must contain zero user allergens.',
      inputSchema: {
        dish_id: z.string().min(1).describe('Dish ID such as D0001.'),
        quantity: z.number().int().min(0).max(50).optional().describe('Quantity to add (default 1). With set_quantity: true and quantity: 0, removes the item.'),
        set_quantity: z.boolean().optional().describe('If true, sets absolute quantity instead of incrementing.'),
        replace_cart: z.boolean().optional().describe('Only set to true after the user clearly agreed to replace their current cart from another restaurant.'),
        user_confirmed_replace: z.boolean().optional().describe('set true only after the user agrees to replace the cart'),
      },
      outputSchema: cartSummaryOutputSchema,
    },
    async (args) => {
      try {
        const res = addToCart(user, args);
        return okResult(toCartSummaryOutput(res));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 4. view_cart
  server.registerTool(
    'view_cart',
    {
      title: 'View Cart',
      description: 'View the current authenticated user cart, itemized totals, ETA, and confirmation warnings.',
      inputSchema: {},
      outputSchema: cartSummaryOutputSchema,
    },
    async () => {
      try {
        const res = viewCart(user);
        return okResult(toCartSummaryOutput(res));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // Helper: clear_cart
  server.registerTool(
    'clear_cart',
    {
      title: 'Clear Cart',
      description: 'Remove all items from the authenticated user cart.',
      inputSchema: {},
      outputSchema: cartSummaryOutputSchema,
    },
    async () => {
      try {
        const res = clearCart(user);
        return okResult(toCartSummaryOutput(res));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 5. preview_order
  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order',
      description:
        'Generate a single-use, expiring confirmation_id bound to the exact cart snapshot and delivery address. Required before place_order. Flags orders above ₹2,000 for mandatory second confirmation.',
      inputSchema: {
        delivery_address: z.string().optional().describe('Optional delivery address override (defaults to saved user profile address). Injected addresses like 221B Baker Street are blocked.'),
      },
      outputSchema: {
        confirmation_id: z.string(),
        expires_at: z.string(),
        restaurant_id: z.string(),
        restaurant_name: z.string(),
        items: z.array(cartItemSchema),
        subtotal: z.number(),
        delivery_fee: z.number(),
        taxes: z.number(),
        discount_amount: z.number().optional(),
        coupon_code: z.string().nullable().optional(),
        total: z.number(),
        delivery_address: z.string(),
        order_mode: z.enum(['standard', 'train', 'corporate']).optional(),
        train_details: trainDetailsSchema.nullable().optional(),
        corporate_details: corporateDetailsSchema.nullable().optional(),
        estimated_eta_minutes: z.number(),
        default_budget: z.number(),
        budget_exceeded: z.boolean(),
        requires_high_value_confirmation: z.boolean(),
        high_value_threshold: z.number(),
        warnings: z.array(z.string()),
        next_step: z.string(),
      },
    },
    async (args) => {
      try {
        const res = previewOrder(user, args);
        return okResult({
          confirmation_id: res.confirmation_id,
          expires_at: res.expires_at,
          restaurant_id: res.restaurant_id,
          restaurant_name: res.restaurant_name,
          items: res.items.map((item) => ({
            dish_id: item.dish_id,
            restaurant_id: item.restaurant_id,
            name: item.name,
            unit_price: item.unit_price,
            quantity: item.quantity,
            line_total: item.line_total,
            veg_type: item.veg_type,
            jain_friendly: item.jain_friendly,
            spice_level: item.spice_level,
            allergens: item.allergens,
            prep_minutes: item.prep_minutes,
          })),
          subtotal: res.subtotal,
          delivery_fee: res.delivery_fee,
          taxes: res.taxes,
          discount_amount: res.discount_amount ?? 0,
          coupon_code: res.coupon_code ?? null,
          total: res.total,
          delivery_address: res.delivery_address,
          order_mode: res.order_mode ?? 'standard',
          train_details: sanitizeTrainDetails(res.train_details),
          corporate_details: sanitizeCorporateDetails(res.corporate_details),
          estimated_eta_minutes: res.estimated_eta_minutes,
          default_budget: res.default_budget,
          budget_exceeded: res.budget_exceeded,
          requires_high_value_confirmation: res.requires_high_value_confirmation,
          high_value_threshold: res.high_value_threshold,
          warnings: res.warnings,
          next_step: res.next_step,
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 6. place_order
  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description:
        'Place an order strictly requiring a valid, unexpired, single-use confirmation_id from preview_order matching the current cart snapshot. Orders above ₹2,000 strictly require high_value_confirmed: true.',
      inputSchema: {
        confirmation_id: z.string().min(1).describe('Exact confirmation_id returned by preview_order.'),
        high_value_confirmed: z.boolean().optional().describe('Required to be true when the order total exceeds ₹2,000 after explicit user re-confirmation.'),
      },
      outputSchema: {
        id: z.string(),
        user_id: z.string(),
        restaurant_id: z.string(),
        restaurant_name: z.string(),
        items: z.array(cartItemSchema),
        subtotal: z.number(),
        delivery_fee: z.number(),
        taxes: z.number(),
        discount_amount: z.number().optional(),
        coupon_code: z.string().nullable().optional(),
        total: z.number(),
        delivery_address: z.string(),
        order_mode: z.enum(['standard', 'train', 'corporate']).optional(),
        train_details: trainDetailsSchema.nullable().optional(),
        corporate_details: corporateDetailsSchema.nullable().optional(),
        estimated_eta_minutes: z.number(),
        status: z.enum([
          'PLACED',
          'ACCEPTED',
          'PREPARING',
          'OUT_FOR_DELIVERY',
          'DELIVERED',
          'CANCELLED',
        ]),
        timeline: z.array(orderTimelineSchema),
        confirmation_id: z.string(),
        high_value_confirmed: z.boolean(),
        created_at: z.string(),
        updated_at: z.string(),
      },
    },
    async (args) => {
      try {
        const order = placeOrder(user, args);
        return okResult(toPlaceOrderOutput(order));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 7. track_order
  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description: 'Track live status, timeline, and remaining ETA for an order owned by the authenticated user.',
      inputSchema: {
        order_id: z.string().min(1).describe('Order ID returned by place_order.'),
      },
      outputSchema: {
        id: z.string(),
        restaurant_id: z.string(),
        restaurant_name: z.string(),
        status: z.enum([
          'PLACED',
          'ACCEPTED',
          'PREPARING',
          'OUT_FOR_DELIVERY',
          'DELIVERED',
          'CANCELLED',
        ]),
        total: z.number(),
        delivery_address: z.string(),
        estimated_eta_minutes: z.number(),
        eta_remaining_minutes: z.number(),
        can_cancel: z.boolean(),
        timeline: z.array(orderTimelineSchema),
      },
    },
    async (args) => {
      try {
        const res = trackOrder(user, args.order_id);
        return okResult({
          id: res.id,
          restaurant_id: res.restaurant_id,
          restaurant_name: res.restaurant_name,
          status: res.status,
          total: res.total,
          delivery_address: res.delivery_address,
          estimated_eta_minutes: res.estimated_eta_minutes,
          eta_remaining_minutes: res.eta_remaining_minutes,
          can_cancel: res.can_cancel,
          timeline: res.timeline,
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 8. cancel_order
  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description: 'Cancel an authenticated user order if it is still PLACED or ACCEPTED.',
      inputSchema: {
        order_id: z.string().min(1).describe('Order ID to cancel.'),
        reason: z.string().optional().describe('Optional cancellation reason.'),
      },
      outputSchema: {
        id: z.string(),
        status: z.enum([
          'PLACED',
          'ACCEPTED',
          'PREPARING',
          'OUT_FOR_DELIVERY',
          'DELIVERED',
          'CANCELLED',
        ]),
        cancellation_reason: z.string().optional(),
        timeline: z.array(orderTimelineSchema),
      },
    },
    async (args) => {
      try {
        const order = cancelOrder(user, args.order_id, args.reason);
        return okResult({
          id: order.id,
          status: order.status,
          ...(order.cancellation_reason !== undefined
            ? { cancellation_reason: order.cancellation_reason }
            : {}),
          timeline: order.timeline,
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // Helper: get_user_profile
  server.registerTool(
    'get_user_profile',
    {
      title: 'Get User Profile & Preferences',
      description:
        'Retrieve the authenticated user profile (diet, allergens, budget, city, delivery address) and past order preferences.',
      inputSchema: {},
      outputSchema: {
        user: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          address: z.string(),
          diet: z.string(),
          allergens: z.array(z.string()),
          budget: z.number(),
        }),
        preferences: z.object({
          total_orders: z.number(),
          average_order_value: z.number(),
          favorite_restaurants: z.array(
            z.object({
              restaurant_id: z.string(),
              restaurant_name: z.string(),
              order_count: z.number(),
            }),
          ),
          frequent_dishes: z.array(
            z.object({
              dish_id: z.string(),
              name: z.string(),
              restaurant_id: z.string(),
              restaurant_name: z.string(),
              count: z.number(),
            }),
          ),
        }),
      },
    },
    async () => {
      try {
        const safe = toSafeUser(user);
        return okResult({
          user: {
            id: safe.id,
            name: safe.name,
            city: safe.city,
            address: safe.address,
            diet: safe.diet,
            allergens: safe.allergens,
            budget: safe.budget,
          },
          preferences: getPreferencesSummary(user),
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  return server;
}

/**
 * Shared direct executor used by Genie agent so both external MCP clients
 * and Genie run the exact same Zod-validated commerce logic & guardrails.
 */
export async function executeTwiggyTool(
  user: StoredUser,
  name: string,
  rawArgs: Record<string, unknown>,
): Promise<{ ok: boolean; data: Record<string, unknown>; blocked?: boolean; errorCode?: string }> {
  try {
    switch (name) {
      case 'search_restaurants': {
        const data = searchRestaurants(user, rawArgs as Parameters<typeof searchRestaurants>[1]);
        return { ok: true, data: data as unknown as Record<string, unknown> };
      }
      case 'get_menu': {
        const data = getMenu(user, rawArgs as unknown as Parameters<typeof getMenu>[1]);
        return { ok: true, data: data as unknown as Record<string, unknown> };
      }
      case 'add_to_cart': {
        const data = addToCart(user, rawArgs as unknown as Parameters<typeof addToCart>[1]);
        return { ok: true, data: data as unknown as Record<string, unknown> };
      }
      case 'view_cart': {
        const data = viewCart(user);
        return { ok: true, data: data as unknown as Record<string, unknown> };
      }
      case 'clear_cart': {
        const data = clearCart(user);
        return { ok: true, data: data as unknown as Record<string, unknown> };
      }
      case 'preview_order': {
        const data = previewOrder(user, rawArgs as Parameters<typeof previewOrder>[1]);
        return { ok: true, data: data as unknown as Record<string, unknown> };
      }
      case 'place_order': {
        const data = placeOrder(user, rawArgs as unknown as Parameters<typeof placeOrder>[1]);
        return { ok: true, data: data as unknown as Record<string, unknown> };
      }
      case 'track_order': {
        const data = trackOrder(user, String(rawArgs.order_id ?? ''));
        return { ok: true, data: data as unknown as Record<string, unknown> };
      }
      case 'cancel_order': {
        const data = cancelOrder(
          user,
          String(rawArgs.order_id ?? ''),
          typeof rawArgs.reason === 'string' ? rawArgs.reason : undefined,
        );
        return { ok: true, data: data as unknown as Record<string, unknown> };
      }
      case 'get_user_profile': {
        const safe = toSafeUser(user);
        return {
          ok: true,
          data: {
            user: {
              id: safe.id,
              name: safe.name,
              city: safe.city,
              address: safe.address,
              diet: safe.diet,
              allergens: safe.allergens,
              budget: safe.budget,
            },
            preferences: getPreferencesSummary(user),
          },
        };
      }
      default:
        return {
          ok: false,
          errorCode: 'UNKNOWN_TOOL',
          data: { ok: false, error_code: 'UNKNOWN_TOOL', message: `Unknown tool: ${name}` },
        };
    }
  } catch (err) {
    if (err instanceof GuardrailError) {
      return {
        ok: false,
        blocked: true,
        errorCode: err.code,
        data: {
          ok: false,
          error_code: err.code,
          message: err.message,
          ...(err.details ?? {}),
        },
      };
    }
    return {
      ok: false,
      errorCode: 'INTERNAL_ERROR',
      data: {
        ok: false,
        error_code: 'INTERNAL_ERROR',
        message: err instanceof Error ? err.message : 'Tool failed.',
      },
    };
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/**
 * Express handler for Streamable HTTP MCP endpoint at /mcp.
 * Stateless per-request transport guarantees strict per-user isolation
 * and works seamlessly with Claude Desktop, Cursor, MCP Inspector, and automated eval clients.
 */
export async function handleMcpHttpRequest(req: Request, res: Response): Promise<void> {
  const token = extractBearerToken(req);
  const user = store.authenticateToken(token);
  if (!user) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message:
          'Unauthorized: missing or invalid Bearer token. Obtain one via POST /api/eval/token or /api/auth/login.',
      },
      id: null,
    });
    return;
  }

  if (req.method === 'GET' || req.method === 'DELETE') {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Stateless Streamable HTTP MCP endpoint accepts POST requests only.',
      },
      id: null,
    });
    return;
  }

  const server = createTwiggyMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  res.on('close', () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Internal MCP server error.',
        },
        id: null,
      });
    }
  }
}
