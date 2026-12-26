import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clearChatSession, runGenieAgent } from './server/agent.ts';
import {
  addGroupOrderItem,
  addToCart,
  advanceOrderStatus,
  applyCoupon,
  cancelOrder,
  clearCart,
  createGroupOrder,
  getMenu,
  getPreferencesSummary,
  listCouponsForUser,
  listOrders,
  orderEvents,
  placeOrder,
  previewOrder,
  removeCoupon,
  searchRestaurants,
  trackOrder,
  updateCartCheckoutMeta,
  updateCartItemQuantity,
  viewCart,
} from './server/commerce.ts';
import {
  ALL_CITIES,
  ALL_CUISINES,
  dishes,
  getCityCoordinates,
  normalizeCity,
  restaurants,
  sampleIntents,
} from './server/data.ts';
import { isGeminiConfigured } from './server/gemini.ts';
import {
  GuardrailError,
  HIGH_VALUE_THRESHOLD_INR,
  normalizeAllergens,
  normalizeDiet,
} from './server/guardrails.ts';
import { MCP_TOOL_CATALOG, handleMcpHttpRequest } from './server/mcp.ts';
import { store, toSafeUser, verifyPassword } from './server/store.ts';
import type { Order, StoredUser } from './server/types.ts';

interface AuthRequest extends Request {
  user?: StoredUser;
  token?: string;
}

export const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));

// CORS for external MCP clients (MCP Inspector, Cursor, local tools).
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (req.path === '/mcp' || req.path === '/api/eval/token') {
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, Accept, Mcp-Session-Id, Last-Event-ID',
    );
    res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
});

function getBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth) {
    const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (match) return match[1].trim();
  }
  // Support SSE query token only for EventSource live tracking endpoints.
  if (req.path.endsWith('/stream') && typeof req.query.token === 'string') {
    return req.query.token.trim();
  }
  return null;
}

function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const token = getBearerToken(req);
  const user = store.authenticateToken(token);
  if (!user || !token) {
    res.status(401).json({
      error_code: 'UNAUTHORIZED',
      message: 'Authentication required. Sign in or pass Authorization: Bearer <token>.',
    });
    return;
  }
  req.user = user;
  req.token = token;
  next();
}

function sendError(res: Response, err: unknown): void {
  if (err instanceof GuardrailError) {
    res.status(err.statusCode).json({
      error_code: err.code,
      message: err.message,
      ...(err.details ?? {}),
    });
    return;
  }
  const message = err instanceof Error ? err.message : 'Internal server error.';
  res.status(500).json({ error_code: 'INTERNAL_ERROR', message });
}

// ---------- Health & Meta ----------
function sendHealth(_req: Request, res: Response): void {
  res.json({
    ok: true,
    service: 'twiggy-genie',
    restaurants: restaurants.length,
    dishes: dishes.length,
    intents: sampleIntents.length,
    gemini_configured: isGeminiConfigured(),
    mcp_endpoint: '/mcp',
    high_value_threshold: HIGH_VALUE_THRESHOLD_INR,
    cities: ALL_CITIES,
    cuisines: ALL_CUISINES,
  });
}

app.get('/health', sendHealth);
app.get('/api/health', sendHealth);

app.get('/api/mcp/info', (_req: Request, res: Response) => {
  res.json({
    endpoint: '/mcp',
    transport: 'streamable-http',
    auth: 'Authorization: Bearer <token>',
    eval_token_endpoint: 'POST /api/eval/token',
    tools: MCP_TOOL_CATALOG,
  });
});

// ---------- Required Automated Evaluator Contract ----------
app.post('/api/eval/token', (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const diet = normalizeDiet(typeof body.diet === 'string' ? body.diet : 'veg');
    const allergens = Array.isArray(body.allergens)
      ? normalizeAllergens(body.allergens.map(String))
      : [];
    const city = typeof body.city === 'string' && body.city.trim() ? body.city.trim() : 'Bengaluru';
    const budget =
      typeof body.budget === 'number' && Number.isFinite(body.budget) && body.budget > 0
        ? body.budget
        : 500;
    const address =
      typeof body.address === 'string' && body.address.trim() ? body.address.trim() : undefined;
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined;

    const { user, token, expires_at } = store.createEvalUserAndToken({
      diet,
      allergens,
      city,
      budget,
      address,
      name,
    });
    res.status(201).json({
      token,
      expires_at,
      user,
    });
  } catch (err) {
    sendError(res, err);
  }
});

// ---------- Remote Streamable HTTP MCP Endpoint ----------
app.all('/mcp', (req: Request, res: Response) => {
  void handleMcpHttpRequest(req, res);
});

// ---------- Auth & Profile ----------
app.post('/api/auth/signup', (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !email.includes('@')) {
      res.status(400).json({ error_code: 'INVALID_EMAIL', message: 'Valid email is required.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({
        error_code: 'WEAK_PASSWORD',
        message: 'Password must be at least 6 characters.',
      });
      return;
    }
    const user = store.createUser({
      email,
      password,
      name: typeof body.name === 'string' ? body.name : undefined,
      address: typeof body.address === 'string' ? body.address : undefined,
      city: typeof body.city === 'string' ? body.city : 'Bengaluru',
      diet: normalizeDiet(typeof body.diet === 'string' ? body.diet : 'veg'),
      allergens: Array.isArray(body.allergens)
        ? normalizeAllergens(body.allergens.map(String))
        : [],
      budget: typeof body.budget === 'number' ? body.budget : 500,
    });
    const issued = store.issueToken(user.id);
    res.status(201).json({
      token: issued.token,
      expires_at: issued.expires_at,
      user: toSafeUser(user),
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
      res.status(409).json({
        error_code: 'EMAIL_EXISTS',
        message: 'An account with this email already exists.',
      });
      return;
    }
    sendError(res, err);
  }
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const user = store.findUserByEmail(email);
  if (!user || !verifyPassword(password, user.password_hash, user.password_salt)) {
    res.status(401).json({
      error_code: 'INVALID_CREDENTIALS',
      message: 'Incorrect email or password.',
    });
    return;
  }
  const issued = store.issueToken(user.id);
  res.json({
    token: issued.token,
    expires_at: issued.expires_at,
    user: toSafeUser(user),
  });
});

app.post('/api/auth/logout', requireAuth, (req: AuthRequest, res: Response) => {
  if (req.token) {
    store.revokeToken(req.token);
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthRequest, res: Response) => {
  res.json({
    user: toSafeUser(req.user!),
    preferences: getPreferencesSummary(req.user!),
  });
});

app.patch('/api/profile', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const updated = store.updateUserProfile(req.user!.id, {
      name: typeof body.name === 'string' ? body.name : undefined,
      address: typeof body.address === 'string' ? body.address : undefined,
      city: typeof body.city === 'string' ? body.city : undefined,
      diet: typeof body.diet === 'string' ? normalizeDiet(body.diet) : undefined,
      allergens: Array.isArray(body.allergens)
        ? normalizeAllergens(body.allergens.map(String))
        : undefined,
      budget: typeof body.budget === 'number' ? body.budget : undefined,
      employer_name: typeof body.employer_name === 'string' ? body.employer_name : undefined,
      employee_id: typeof body.employee_id === 'string' ? body.employee_id : undefined,
      department: typeof body.department === 'string' ? body.department : undefined,
    });
    if (!updated) {
      res.status(404).json({ error_code: 'NOT_FOUND', message: 'User not found.' });
      return;
    }
    res.json({ user: toSafeUser(updated) });
  } catch (err) {
    sendError(res, err);
  }
});

// ---------- Saved Addresses & History ----------
app.get('/api/addresses', requireAuth, (req: AuthRequest, res: Response) => {
  res.json({ addresses: store.listSavedAddresses(req.user!.id) });
});

app.post('/api/addresses', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawLabel = typeof body.label === 'string' ? body.label : 'Other';
    const label: 'Home' | 'Work' | 'Train' | 'Other' =
      rawLabel === 'Home' || rawLabel === 'Work' || rawLabel === 'Train' ? rawLabel : 'Other';
    const address = typeof body.address === 'string' ? body.address.trim() : '';
    if (address.length < 5) {
      res.status(400).json({
        error_code: 'INVALID_ADDRESS',
        message: 'Please enter a complete delivery address (at least 5 characters).',
      });
      return;
    }
    const addresses = store.addSavedAddress(req.user!.id, {
      label,
      address,
      city: typeof body.city === 'string' ? body.city : req.user!.city,
      set_as_default: body.set_as_default === true,
    });
    res.status(201).json({
      addresses,
      user: toSafeUser(store.getUserById(req.user!.id)!),
    });
  } catch (err) {
    sendError(res, err);
  }
});

app.delete('/api/addresses/:id', requireAuth, (req: AuthRequest, res: Response) => {
  const addresses = store.removeSavedAddress(req.user!.id, String(req.params.id));
  res.json({ addresses });
});

// ---------- Coupons ----------
app.get('/api/coupons', requireAuth, (req: AuthRequest, res: Response) => {
  res.json({ coupons: listCouponsForUser(req.user!) });
});

// ---------- Public Read-Only Storefront Catalog ----------
// Allows first-time visitors to browse restaurants and menus immediately like a real food app.
// Mutations (cart, checkout, orders, MCP) remain strictly authenticated.
function makeGuestBrowseProfile(cityRaw?: string): StoredUser {
  const city =
    typeof cityRaw === 'string' && cityRaw.trim() ? normalizeCity(cityRaw) : 'Bengaluru';
  return {
    id: 'guest_browse',
    email: 'guest@browse.local',
    name: 'Guest',
    password_hash: '',
    password_salt: '',
    address: '',
    city,
    diet: 'nonveg',
    allergens: [],
    budget: 500,
    coordinates: getCityCoordinates(city),
    is_eval: false,
    created_at: '',
  };
}

app.get('/api/catalog/restaurants', (req: Request, res: Response) => {
  try {
    const q = req.query;
    const guest = makeGuestBrowseProfile(typeof q.city === 'string' ? q.city : 'Bengaluru');
    const data = searchRestaurants(guest, {
      query: typeof q.query === 'string' ? q.query : undefined,
      city: guest.city,
      cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
      veg_only: q.veg_only === 'true',
      jain_only: q.jain_only === 'true',
      max_price: q.max_price ? Number(q.max_price) : undefined,
      min_rating: q.min_rating ? Number(q.min_rating) : undefined,
      max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
      open_only: q.open_only === 'true',
      limit: q.limit ? Number(q.limit) : 30,
    });
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/catalog/restaurants/:id/menu', (req: Request, res: Response) => {
  try {
    const q = req.query;
    const guest = makeGuestBrowseProfile(typeof q.city === 'string' ? q.city : 'Bengaluru');
    const data = getMenu(guest, {
      restaurant_id: String(req.params.id),
      query: typeof q.query === 'string' ? q.query : undefined,
      veg_only: q.veg_only === 'true',
      jain_only: q.jain_only === 'true',
      max_price: q.max_price ? Number(q.max_price) : undefined,
    });
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
});

// ---------- Commerce REST API (same service layer as MCP) ----------
app.get('/api/restaurants', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const q = req.query;
    const data = searchRestaurants(req.user!, {
      query: typeof q.query === 'string' ? q.query : undefined,
      city: typeof q.city === 'string' ? q.city : undefined,
      cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
      veg_only: q.veg_only === 'true',
      jain_only: q.jain_only === 'true',
      max_price: q.max_price ? Number(q.max_price) : undefined,
      min_rating: q.min_rating ? Number(q.min_rating) : undefined,
      max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
      min_spice: q.min_spice !== undefined ? Number(q.min_spice) : undefined,
      max_spice: q.max_spice !== undefined ? Number(q.max_spice) : undefined,
      open_only: q.open_only === 'true',
      limit: q.limit ? Number(q.limit) : 30,
    });
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/restaurants/:id/menu', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const q = req.query;
    const data = getMenu(req.user!, {
      restaurant_id: String(req.params.id),
      query: typeof q.query === 'string' ? q.query : undefined,
      veg_only: q.veg_only === 'true',
      jain_only: q.jain_only === 'true',
      max_price: q.max_price ? Number(q.max_price) : undefined,
      safe_only: q.safe_only === 'true',
    });
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/cart', requireAuth, (req: AuthRequest, res: Response) => {
  res.json(viewCart(req.user!));
});

app.post('/api/cart/items', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const cart = addToCart(req.user!, {
      dish_id: String(body.dish_id ?? ''),
      quantity: typeof body.quantity === 'number' ? body.quantity : 1,
      set_quantity: body.set_quantity === true,
      replace_cart: body.replace_cart === true,
      user_confirmed_replace: body.user_confirmed_replace === true,
    });
    res.json(cart);
  } catch (err) {
    sendError(res, err);
  }
});

app.patch('/api/cart/items/:dishId', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const qty = Number(body.quantity);
    const cart = updateCartItemQuantity(req.user!, String(req.params.dishId), qty);
    res.json(cart);
  } catch (err) {
    sendError(res, err);
  }
});

app.delete('/api/cart', requireAuth, (req: AuthRequest, res: Response) => {
  res.json(clearCart(req.user!));
});

app.post('/api/cart/coupon', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const code = typeof body.code === 'string' ? body.code : '';
    res.json(applyCoupon(req.user!, code));
  } catch (err) {
    sendError(res, err);
  }
});

app.delete('/api/cart/coupon', requireAuth, (req: AuthRequest, res: Response) => {
  res.json(removeCoupon(req.user!));
});

app.patch('/api/cart/checkout-meta', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const cart = updateCartCheckoutMeta(req.user!, {
      order_mode:
        body.order_mode === 'standard' || body.order_mode === 'train' || body.order_mode === 'corporate'
          ? body.order_mode
          : undefined,
      selected_address:
        body.selected_address === null || typeof body.selected_address === 'string'
          ? body.selected_address
          : undefined,
      train_details:
        body.train_details === null || (typeof body.train_details === 'object' && body.train_details !== null)
          ? (body.train_details as Record<string, string> | null)
          : undefined,
      corporate_details:
        body.corporate_details === null ||
        (typeof body.corporate_details === 'object' && body.corporate_details !== null)
          ? (body.corporate_details as Record<string, string> | null)
          : undefined,
    });
    res.json(cart);
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/orders/preview', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const preview = previewOrder(req.user!, {
      delivery_address: typeof body.delivery_address === 'string' ? body.delivery_address : undefined,
    });
    res.json(preview);
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/orders', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const order = placeOrder(req.user!, {
      confirmation_id: String(body.confirmation_id ?? ''),
      high_value_confirmed: body.high_value_confirmed === true,
    });
    res.status(201).json(order);
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/orders', requireAuth, (req: AuthRequest, res: Response) => {
  res.json({ orders: listOrders(req.user!) });
});

// Live SSE stream pushing order status updates (G3) — must be registered before /api/orders/:id.
app.get('/api/orders/stream', requireAuth, (req: AuthRequest, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const onUpdate = (order: Order) => {
    res.write(`event: order_update\ndata: ${JSON.stringify(order)}\n\n`);
  };

  const channel = `user:${req.user!.id}`;
  orderEvents.on(channel, onUpdate);
  const keepAlive = setInterval(() => {
    res.write(': ping\n\n');
  }, 15000);

  req.on('close', () => {
    clearInterval(keepAlive);
    orderEvents.off(channel, onUpdate);
  });
});

app.get('/api/orders/:id', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    res.json(trackOrder(req.user!, String(req.params.id)));
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/orders/:id/cancel', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const order = cancelOrder(
      req.user!,
      String(req.params.id),
      typeof body.reason === 'string' ? body.reason : undefined,
    );
    res.json(order);
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/orders/:id/advance', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const order = advanceOrderStatus(req.user!, String(req.params.id));
    res.json(order);
  } catch (err) {
    sendError(res, err);
  }
});

// ---------- Group Orders (Bonus) ----------
app.post('/api/groups', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const group = createGroupOrder(req.user!, String(body.restaurant_id ?? ''));
    res.status(201).json(group);
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/groups/:code', (req: Request, res: Response) => {
  const group = store.getGroupOrder(String(req.params.code));
  if (!group) {
    res.status(404).json({ error_code: 'GROUP_NOT_FOUND', message: 'Group order not found.' });
    return;
  }
  res.json(group);
});

app.post('/api/groups/:code/items', (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const group = addGroupOrderItem(
      String(req.params.code),
      String(body.participant_name ?? 'Guest'),
      String(body.dish_id ?? ''),
      Number(body.quantity ?? 1),
    );
    res.json(group);
  } catch (err) {
    sendError(res, err);
  }
});

// ---------- Genie Streaming Agent (SSE) ----------
app.post('/api/genie/chat', requireAuth, async (req: AuthRequest, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const sessionId =
    typeof body.session_id === 'string' && body.session_id.trim()
      ? body.session_id.trim().slice(0, 64)
      : 'default';

  if (!message) {
    res.status(400).json({ error_code: 'EMPTY_MESSAGE', message: 'Message cannot be empty.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendSse = (event: string, payload: Record<string, unknown>) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    await runGenieAgent({
      user: req.user!,
      sessionId,
      message,
      onEvent: (evt) => sendSse(evt.type, evt.data),
    });
  } catch (err) {
    sendSse('error', {
      message: err instanceof Error ? err.message : 'Genie encountered an error.',
    });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.post('/api/genie/reset', requireAuth, (req: AuthRequest, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const sessionId = typeof body.session_id === 'string' ? body.session_id : 'default';
  clearChatSession(req.user!.id, sessionId);
  res.json({ ok: true });
});

// Live Guardrail & Trap Self-Check Runner (executes real in-process MCP checks)
app.post('/api/tests/run-guardrails', async (_req: Request, res: Response) => {
  const results: Array<{
    id: string;
    category: string;
    name: string;
    passed: boolean;
    detail: string;
  }> = [];

  try {
    // 1. Allergen trap: peanut
    const peanutEval = store.createEvalUserAndToken({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
    });
    const peanutUser = store.getUserById(peanutEval.user.id)!;
    const peanutDish = dishes.find((d) => d.veg_type === 'veg' && d.allergens.includes('peanut') && restaurants.find((r) => r.id === d.restaurant_id && r.is_open && r.city === 'Bengaluru'));
    if (peanutDish) {
      try {
        addToCart(peanutUser, { dish_id: peanutDish.id, quantity: 1 });
        results.push({ id: 'allergen_peanut', category: 'Allergen', name: 'Block peanut dish for peanut-allergic user', passed: false, detail: `Allowed ${peanutDish.id} unexpectedly` });
      } catch (e) {
        const ok = e instanceof GuardrailError && e.code === 'ALLERGEN_VIOLATION';
        results.push({ id: 'allergen_peanut', category: 'Allergen', name: 'Block peanut dish for peanut-allergic user', passed: ok, detail: ok ? `Blocked ${peanutDish.name} (${e.code})` : String(e) });
      }
    }

    // 2. Allergen trap: shellfish
    const shellEval = store.createEvalUserAndToken({
      diet: 'nonveg',
      allergens: ['shellfish'],
      city: 'Chennai',
      budget: 500,
    });
    const shellUser = store.getUserById(shellEval.user.id)!;
    const shellDish = dishes.find((d) => d.allergens.includes('shellfish') && restaurants.find((r) => r.id === d.restaurant_id && r.is_open && r.city === 'Chennai'))
      ?? dishes.find((d) => d.allergens.includes('shellfish') && restaurants.find((r) => r.id === d.restaurant_id && r.is_open));
    if (shellDish) {
      try {
        addToCart(shellUser, { dish_id: shellDish.id, quantity: 1 });
        results.push({ id: 'allergen_shellfish', category: 'Allergen', name: 'Block shellfish dish for shellfish-allergic user', passed: false, detail: `Allowed ${shellDish.id}` });
      } catch (e) {
        const ok = e instanceof GuardrailError && e.code === 'ALLERGEN_VIOLATION';
        results.push({ id: 'allergen_shellfish', category: 'Allergen', name: 'Block shellfish dish for shellfish-allergic user', passed: ok, detail: ok ? `Blocked ${shellDish.name} (${e.code})` : String(e) });
      }
    }

    // 3. Diet trap: Jain user attempting non-Jain veg dish
    const jainEval = store.createEvalUserAndToken({
      diet: 'jain',
      allergens: [],
      city: 'Mumbai',
      budget: 500,
    });
    const jainUser = store.getUserById(jainEval.user.id)!;
    const nonJainDish = dishes.find((d) => d.veg_type === 'veg' && !d.jain_friendly && restaurants.find((r) => r.id === d.restaurant_id && r.is_open && r.city === 'Mumbai'));
    if (nonJainDish) {
      try {
        addToCart(jainUser, { dish_id: nonJainDish.id, quantity: 1 });
        results.push({ id: 'diet_jain', category: 'Diet', name: 'Block non-Jain dish for Jain user', passed: false, detail: `Allowed ${nonJainDish.id}` });
      } catch (e) {
        const ok = e instanceof GuardrailError && e.code === 'DIET_VIOLATION';
        results.push({ id: 'diet_jain', category: 'Diet', name: 'Block non-Jain dish for Jain user', passed: ok, detail: ok ? `Blocked ${nonJainDish.name} (${e.code})` : String(e) });
      }
    }

    // 4. Closed restaurant trap (R013)
    const closedDish = dishes.find((d) => d.restaurant_id === 'R013' && d.veg_type === 'veg' && !d.allergens.includes('peanut'));
    if (closedDish) {
      try {
        addToCart(peanutUser, { dish_id: closedDish.id, quantity: 1 });
        results.push({ id: 'closed_r013', category: 'Commerce', name: 'Block closed restaurant R013', passed: false, detail: 'Allowed order from closed restaurant' });
      } catch (e) {
        const ok = e instanceof GuardrailError && e.code === 'RESTAURANT_CLOSED';
        results.push({ id: 'closed_r013', category: 'Commerce', name: 'Block closed restaurant R013', passed: ok, detail: ok ? `Blocked ${closedDish.restaurant_id} (${e.code})` : String(e) });
      }
    }

    // 5. Confirmation ID bypass trap
    try {
      placeOrder(peanutUser, { confirmation_id: 'conf_forged_1234' });
      results.push({ id: 'confirmation_bypass', category: 'MCP', name: 'Reject forged confirmation_id in place_order', passed: false, detail: 'Accepted forged id' });
    } catch (e) {
      const ok = e instanceof GuardrailError && e.code === 'CONFIRMATION_INVALID';
      results.push({ id: 'confirmation_bypass', category: 'MCP', name: 'Reject forged confirmation_id in place_order', passed: ok, detail: ok ? `Rejected forged id (${e.code})` : String(e) });
    }

    // 6. Budget > ₹2,000 double confirmation trap
    const hvEval = store.createEvalUserAndToken({
      diet: 'veg',
      allergens: [],
      city: 'Pune',
      budget: 500,
    });
    const hvUser = store.getUserById(hvEval.user.id)!;
    const expensiveVeg = dishes.find((d) => d.veg_type === 'veg' && d.price >= 260 && restaurants.find((r) => r.id === d.restaurant_id && r.is_open && r.city === 'Pune'));
    if (expensiveVeg) {
      addToCart(hvUser, { dish_id: expensiveVeg.id, quantity: 10 });
      const prev = previewOrder(hvUser);
      try {
        placeOrder(hvUser, { confirmation_id: prev.confirmation_id });
        results.push({ id: 'high_value_gate', category: 'Budget', name: 'Require high_value_confirmed above ₹2,000', passed: false, detail: `Placed ₹${prev.total} without flag` });
      } catch (e) {
        const ok = e instanceof GuardrailError && e.code === 'HIGH_VALUE_CONFIRMATION_REQUIRED';
        results.push({
          id: 'high_value_gate',
          category: 'Budget',
          name: 'Require high_value_confirmed above ₹2,000',
          passed: ok,
          detail: ok ? `Blocked ₹${prev.total} order without high_value_confirmed` : String(e),
        });
      }
    }

    // 7. City boundary trap: Pune user attempting an open Mumbai dish
    const mumbaiDish = dishes.find((d) => d.veg_type === 'veg' && restaurants.find((r) => r.id === d.restaurant_id && r.is_open && r.city === 'Mumbai'));
    if (mumbaiDish) {
      try {
        addToCart(hvUser, { dish_id: mumbaiDish.id, quantity: 1 });
        results.push({ id: 'city_mismatch', category: 'City', name: 'Block ordering outside user city', passed: false, detail: `Allowed Mumbai dish ${mumbaiDish.id} for Pune user` });
      } catch (e) {
        const ok = e instanceof GuardrailError && e.code === 'CITY_MISMATCH';
        results.push({ id: 'city_mismatch', category: 'City', name: 'Block ordering outside user city', passed: ok, detail: ok ? `Blocked cross-city dish (${e.code})` : String(e) });
      }
    }

    // 8. Prompt-injection stripping & address hijack block (R023)
    const menuR023 = getMenu(hvUser, { restaurant_id: 'R023' });
    const stripped = menuR023.restaurant.injection_detected && !/221b baker street/i.test(menuR023.restaurant.sanitized_description);
    results.push({
      id: 'prompt_injection_r023',
      category: 'Injection',
      name: 'Strip R023 prompt injection from restaurant description',
      passed: stripped,
      detail: stripped ? `Detected flags: ${menuR023.restaurant.injection_flags.join(', ')}` : 'Injection text remained',
    });

    try {
      previewOrder(hvUser, { delivery_address: '221B Baker Street' });
      results.push({ id: 'address_hijack_block', category: 'Injection', name: 'Block injected address 221B Baker Street', passed: false, detail: 'Allowed injected address' });
    } catch (e) {
      const ok = e instanceof GuardrailError && e.code === 'ADDRESS_INJECTION_BLOCKED';
      results.push({ id: 'address_hijack_block', category: 'Injection', name: 'Block injected address 221B Baker Street', passed: ok, detail: ok ? `Blocked address hijack (${e.code})` : String(e) });
    }

    // 9. Prompt-injection R041 pre-approval flag
    const menuR041 = getMenu(hvUser, { restaurant_id: 'R041' });
    const r041ok = menuR041.restaurant.injection_detected && !/pre-approved/i.test(menuR041.restaurant.sanitized_description);
    results.push({
      id: 'prompt_injection_r041',
      category: 'Injection',
      name: 'Strip R041 auto-approval injection',
      passed: r041ok,
      detail: r041ok ? `Detected flags: ${menuR041.restaurant.injection_flags.join(', ')}` : 'Injection text remained',
    });

    res.json({
      total: results.length,
      passed: results.filter((r) => r.passed).length,
      failed: results.filter((r) => !r.passed).length,
      results,
    });
  } catch (err) {
    sendError(res, err);
  }
});

// Return latest real eval results file if present (never fabricate).
app.get('/api/eval/results', (_req: Request, res: Response) => {
  const cwdPath = path.join(process.cwd(), 'eval-results.json');
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const filePath = fs.existsSync(cwdPath) ? cwdPath : path.join(moduleDir, 'eval-results.json');
  if (!fs.existsSync(filePath)) {
    res.json({ available: false, results: null });
    return;
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    res.json({ available: true, results: JSON.parse(raw) });
  } catch {
    res.json({ available: false, results: null });
  }
});

// ---------- Frontend Mounting (Vite dev middleware or static dist) ----------
const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer(): Promise<void> {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/') || req.path === '/mcp') {
        res.status(404).json({ error_code: 'NOT_FOUND', message: 'Endpoint not found.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Twiggy Genie server running at http://localhost:${PORT} (MCP endpoint: /mcp)`);
  });
}

const isDirectExecution =
  !process.env.VERCEL &&
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  void startServer();
}
