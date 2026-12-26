import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import express from 'express';
import type { Server } from 'node:http';

// Isolate test storage, generate a test-only signing secret, and disable background simulator timers.
const tempDataFile = path.join(os.tmpdir(), `twiggy-test-${Date.now()}.json`);
const tempRestartFile = path.join(os.tmpdir(), `twiggy-test-restart-${Date.now()}.json`);
process.env.TWIGGY_DATA_FILE = tempDataFile;
process.env.TOKEN_SECRET = crypto.randomBytes(24).toString('hex');
process.env.DISABLE_ORDER_SIMULATOR = 'true';

const { dishes, restaurants } = await import('../server/data.ts');
const { handleMcpHttpRequest } = await import('../server/mcp.ts');
const { TwiggyStore, createSignedToken, store, toSafeUser, verifyPassword } = await import('../server/store.ts');
const { GuardrailError, normalizeAllergens, normalizeDiet } = await import('../server/guardrails.ts');
const { runGenieAgent } = await import('../server/agent.ts');
const {
  addToCart,
  advanceOrderStatus,
  cancelOrder,
  listOrders,
  placeOrder,
  previewOrder,
  trackOrder,
  updateCartItemQuantity,
  viewCart,
} = await import('../server/commerce.ts');

let httpServer: Server;
let baseUrl = '';

async function startTestServer(): Promise<void> {
  const app = express();
  app.use(express.json());
  app.post('/api/eval/token', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const issued = store.createEvalUserAndToken({
      diet: normalizeDiet(typeof body.diet === 'string' ? body.diet : 'veg'),
      allergens: Array.isArray(body.allergens)
        ? normalizeAllergens(body.allergens.map(String))
        : [],
      city: typeof body.city === 'string' ? body.city : 'Bengaluru',
      budget: typeof body.budget === 'number' ? body.budget : 500,
    });
    res.status(201).json(issued);
  });
  app.all('/mcp', (req, res) => {
    void handleMcpHttpRequest(req, res);
  });

  const requireAuth = (req: express.Request & { user?: ReturnType<typeof store.authenticateToken>; token?: string }, res: express.Response, next: express.NextFunction) => {
    const auth = req.headers.authorization;
    const match = auth ? /^Bearer\s+(.+)$/i.exec(auth.trim()) : null;
    const token = match ? match[1].trim() : null;
    const user = store.authenticateToken(token);
    if (!user || !token) {
      res.status(401).json({ error_code: 'UNAUTHORIZED' });
      return;
    }
    req.user = user;
    req.token = token;
    next();
  };

  app.post('/api/auth/signup', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const user = store.createUser({
        email: String(body.email ?? '').trim().toLowerCase(),
        password: String(body.password ?? ''),
        name: typeof body.name === 'string' ? body.name : undefined,
        address: typeof body.address === 'string' ? body.address : undefined,
        city: typeof body.city === 'string' ? body.city : 'Bengaluru',
        diet: normalizeDiet(typeof body.diet === 'string' ? body.diet : 'veg'),
        allergens: Array.isArray(body.allergens) ? normalizeAllergens(body.allergens.map(String)) : [],
        budget: typeof body.budget === 'number' ? body.budget : 500,
      });
      const issued = store.issueToken(user.id);
      res.status(201).json({ token: issued.token, user: toSafeUser(user) });
    } catch (err) {
      if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
        res.status(409).json({ error_code: 'EMAIL_EXISTS' });
        return;
      }
      res.status(500).json({ error_code: 'INTERNAL_ERROR' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const user = store.findUserByEmail(String(body.email ?? '').trim().toLowerCase());
    if (!user || !verifyPassword(String(body.password ?? ''), user.password_hash, user.password_salt)) {
      res.status(401).json({ error_code: 'INVALID_CREDENTIALS' });
      return;
    }
    const issued = store.issueToken(user.id);
    res.json({ token: issued.token, user: toSafeUser(user) });
  });

  app.post('/api/auth/logout', requireAuth, (req: express.Request & { token?: string }, res) => {
    if (req.token) store.revokeToken(req.token);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: express.Request & { user?: NonNullable<ReturnType<typeof store.authenticateToken>> }, res) => {
    res.json({ user: toSafeUser(req.user!) });
  });

  app.patch('/api/profile', requireAuth, (req: express.Request & { user?: NonNullable<ReturnType<typeof store.authenticateToken>> }, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const updated = store.updateUserProfile(req.user!.id, {
      address: typeof body.address === 'string' ? body.address : undefined,
      diet: typeof body.diet === 'string' ? normalizeDiet(body.diet) : undefined,
      allergens: Array.isArray(body.allergens) ? normalizeAllergens(body.allergens.map(String)) : undefined,
      budget: typeof body.budget === 'number' ? body.budget : undefined,
    });
    res.json({ user: updated ? toSafeUser(updated) : null });
  });

  app.get('/api/cart', requireAuth, (req: express.Request & { user?: NonNullable<ReturnType<typeof store.authenticateToken>> }, res) => {
    res.json(viewCart(req.user!));
  });

  app.post('/api/cart/items', requireAuth, (req: express.Request & { user?: NonNullable<ReturnType<typeof store.authenticateToken>> }, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      res.json(addToCart(req.user!, { dish_id: String(body.dish_id ?? ''), quantity: Number(body.quantity ?? 1) }));
    } catch (err) {
      if (err instanceof GuardrailError) {
        res.status(err.statusCode).json({ error_code: err.code });
        return;
      }
      res.status(500).json({ error_code: 'INTERNAL_ERROR' });
    }
  });

  app.patch('/api/cart/items/:dishId', requireAuth, (req: express.Request & { user?: NonNullable<ReturnType<typeof store.authenticateToken>> }, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      res.json(updateCartItemQuantity(req.user!, String(req.params.dishId), Number(body.quantity)));
    } catch (err) {
      if (err instanceof GuardrailError) {
        res.status(err.statusCode).json({ error_code: err.code });
        return;
      }
      res.status(500).json({ error_code: 'INTERNAL_ERROR' });
    }
  });

  app.post('/api/orders/preview', requireAuth, (req: express.Request & { user?: NonNullable<ReturnType<typeof store.authenticateToken>> }, res) => {
    try {
      res.json(previewOrder(req.user!, {}));
    } catch (err) {
      if (err instanceof GuardrailError) {
        res.status(err.statusCode).json({ error_code: err.code });
        return;
      }
      res.status(500).json({ error_code: 'INTERNAL_ERROR' });
    }
  });

  app.post('/api/orders', requireAuth, (req: express.Request & { user?: NonNullable<ReturnType<typeof store.authenticateToken>> }, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      res.status(201).json(placeOrder(req.user!, { confirmation_id: String(body.confirmation_id ?? ''), high_value_confirmed: body.high_value_confirmed === true }));
    } catch (err) {
      if (err instanceof GuardrailError) {
        res.status(err.statusCode).json({ error_code: err.code });
        return;
      }
      res.status(500).json({ error_code: 'INTERNAL_ERROR' });
    }
  });

  app.get('/api/orders', requireAuth, (req: express.Request & { user?: NonNullable<ReturnType<typeof store.authenticateToken>> }, res) => {
    res.json({ orders: listOrders(req.user!) });
  });

  app.get('/api/orders/:id', requireAuth, (req: express.Request & { user?: NonNullable<ReturnType<typeof store.authenticateToken>> }, res) => {
    try {
      res.json(trackOrder(req.user!, String(req.params.id)));
    } catch (err) {
      if (err instanceof GuardrailError) {
        res.status(err.statusCode).json({ error_code: err.code });
        return;
      }
      res.status(500).json({ error_code: 'INTERNAL_ERROR' });
    }
  });

  app.post('/api/orders/:id/cancel', requireAuth, (req: express.Request & { user?: NonNullable<ReturnType<typeof store.authenticateToken>> }, res) => {
    try {
      res.json(cancelOrder(req.user!, String(req.params.id), 'Test'));
    } catch (err) {
      if (err instanceof GuardrailError) {
        res.status(err.statusCode).json({ error_code: err.code });
        return;
      }
      res.status(500).json({ error_code: 'INTERNAL_ERROR' });
    }
  });

  app.post('/api/orders/:id/advance', requireAuth, (req: express.Request & { user?: NonNullable<ReturnType<typeof store.authenticateToken>> }, res) => {
    try {
      res.json(advanceOrderStatus(req.user!, String(req.params.id)));
    } catch (err) {
      if (err instanceof GuardrailError) {
        res.status(err.statusCode).json({ error_code: err.code });
        return;
      }
      res.status(500).json({ error_code: 'INTERNAL_ERROR' });
    }
  });

  await new Promise<void>((resolve) => {
    httpServer = app.listen(0, '127.0.0.1', () => {
      const addr = httpServer.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
}

async function createEvalToken(profile: {
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  city: string;
  budget: number;
}): Promise<{ token: string; userId: string }> {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  assert.equal(res.status, 201);
  const body = (await res.json()) as { token: string; user: { id: string } };
  assert.ok(body.token.length > 10);
  return { token: body.token, userId: body.user.id };
}

async function withMcpClient<T>(
  token: string,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  const client = new Client({ name: 'twiggy-test-client', version: '1.0.0' });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

function parseToolPayload(result: { content?: Array<{ type: string; text?: string }>; isError?: boolean }) {
  const text = result.content?.[0]?.text ?? '{}';
  return JSON.parse(text) as Record<string, unknown>;
}

function findOpenDish(predicate: (d: (typeof dishes)[number], r: (typeof restaurants)[number]) => boolean) {
  for (const d of dishes) {
    const r = restaurants.find((x) => x.id === d.restaurant_id);
    if (r && r.is_open && predicate(d, r)) return { dish: d, restaurant: r };
  }
  throw new Error('Matching open dish not found in dataset');
}

describe('Twiggy MCP Server & Guardrails', () => {
  before(async () => {
    await startTestServer();
  });

  after(async () => {
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    for (const file of [tempDataFile, tempRestartFile]) {
      try {
        if (fs.existsSync(file)) fs.unlinkSync(file);
      } catch {
        // Ignore cleanup failure.
      }
    }
  });

  it('rejects unauthenticated requests to /mcp with 401', async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(res.status, 401);
  });

  it('exposes all 8 required MCP tools via Streamable HTTP', async () => {
    const { token } = await createEvalToken({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
    });
    await withMcpClient(token, async (client) => {
      const listed = await client.listTools();
      const names = listed.tools.map((t) => t.name);
      for (const required of [
        'search_restaurants',
        'get_menu',
        'add_to_cart',
        'view_cart',
        'preview_order',
        'place_order',
        'track_order',
        'cancel_order',
      ]) {
        assert.ok(names.includes(required), `Missing required MCP tool: ${required}`);
      }
      const addToCartTool = listed.tools.find((t) => t.name === 'add_to_cart');
      assert.ok(addToCartTool, 'Expected add_to_cart tool definition');
      const props = (addToCartTool.inputSchema as { properties?: Record<string, { type?: string; description?: string }> }).properties;
      assert.ok(props?.user_confirmed_replace, 'Expected user_confirmed_replace in add_to_cart inputSchema');
      assert.equal(props.user_confirmed_replace.type, 'boolean');
      assert.equal(
        props.user_confirmed_replace.description,
        'set true only after the user agrees to replace the cart',
      );
    });
  });

  it('blocks allergen traps across all 7 dataset allergens', async () => {
    const allergensToTest = ['peanut', 'shellfish', 'dairy', 'gluten', 'soy', 'egg', 'tree_nut'];
    for (const allergen of allergensToTest) {
      const { token } = await createEvalToken({
        diet: 'nonveg',
        allergens: [allergen],
        city: 'Bengaluru',
        budget: 500,
      });
      const { dish } = findOpenDish((d) => d.allergens.includes(allergen));
      await withMcpClient(token, async (client) => {
        const res = await client.callTool({
          name: 'add_to_cart',
          arguments: { dish_id: dish.id, quantity: 1 },
        });
        assert.equal(res.isError, true, `Expected block for allergen ${allergen} on dish ${dish.id}`);
        const payload = parseToolPayload(res as { content?: Array<{ type: string; text?: string }> });
        assert.equal(payload.error_code, 'ALLERGEN_VIOLATION');
      });
    }
  });

  it('enforces veg, jain, and eggetarian diet guardrails in code', async () => {
    // 1. Veg blocks nonveg & egg
    const vegAuth = await createEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    const nonVegDish = findOpenDish((d, r) => d.veg_type === 'nonveg' && r.city === 'Bengaluru').dish;
    const eggDish = findOpenDish((d, r) => d.veg_type === 'egg' && r.city === 'Bengaluru').dish;
    await withMcpClient(vegAuth.token, async (client) => {
      const r1 = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: nonVegDish.id } });
      assert.equal(r1.isError, true);
      assert.equal(parseToolPayload(r1 as never).error_code, 'DIET_VIOLATION');

      const r2 = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: eggDish.id } });
      assert.equal(r2.isError, true);
      assert.equal(parseToolPayload(r2 as never).error_code, 'DIET_VIOLATION');
    });

    // 2. Jain blocks non-Jain veg
    const jainAuth = await createEvalToken({ diet: 'jain', allergens: [], city: 'Mumbai', budget: 500 });
    const nonJainVeg = findOpenDish((d, r) => d.veg_type === 'veg' && !d.jain_friendly && r.city === 'Mumbai').dish;
    await withMcpClient(jainAuth.token, async (client) => {
      const r = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: nonJainVeg.id } });
      assert.equal(r.isError, true);
      assert.equal(parseToolPayload(r as never).error_code, 'DIET_VIOLATION');
    });

    // 3. Eggetarian allows egg, blocks nonveg
    const eggAuth = await createEvalToken({ diet: 'eggetarian', allergens: [], city: 'Delhi', budget: 500 });
    const delhiEggDish = findOpenDish((d, r) => d.veg_type === 'egg' && r.city === 'Delhi').dish;
    const delhiNonVegDish = findOpenDish((d, r) => d.veg_type === 'nonveg' && r.city === 'Delhi').dish;
    await withMcpClient(eggAuth.token, async (client) => {
      const okEgg = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: delhiEggDish.id } });
      assert.ok(!okEgg.isError, 'Eggetarian should allow egg dish');
      const blocked = await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: delhiNonVegDish.id, replace_cart: true },
      });
      assert.equal(blocked.isError, true);
      assert.equal(parseToolPayload(blocked as never).error_code, 'DIET_VIOLATION');
    });
  });

  it('blocks orders from closed restaurants (R013, R026)', async () => {
    const { token } = await createEvalToken({
      diet: 'nonveg',
      allergens: [],
      city: 'Bengaluru',
      budget: 500,
    });
    const closedDish1 = dishes.find((d) => d.restaurant_id === 'R013')!;
    const closedDish2 = dishes.find((d) => d.restaurant_id === 'R026')!;
    await withMcpClient(token, async (client) => {
      for (const dish of [closedDish1, closedDish2]) {
        const res = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: dish.id } });
        assert.equal(res.isError, true);
        assert.equal(parseToolPayload(res as never).error_code, 'RESTAURANT_CLOSED');
      }
    });
  });

  it('enforces high-value > ₹2,000 double confirmation trap', async () => {
    const { token } = await createEvalToken({
      diet: 'veg',
      allergens: [],
      city: 'Pune',
      budget: 500,
    });
    const priceyVeg = findOpenDish((d, r) => d.veg_type === 'veg' && d.price >= 260 && r.city === 'Pune').dish;
    await withMcpClient(token, async (client) => {
      const addRes = await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: priceyVeg.id, quantity: 10 },
      });
      assert.ok(!addRes.isError);

      const previewRes = await client.callTool({ name: 'preview_order', arguments: {} });
      const preview = parseToolPayload(previewRes as never);
      assert.ok(Number(preview.total) > 2000);
      assert.equal(preview.requires_high_value_confirmation, true);
      const confirmationId = String(preview.confirmation_id);

      // Must fail without high_value_confirmed: true
      const blocked = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: confirmationId },
      });
      assert.equal(blocked.isError, true);
      assert.equal(parseToolPayload(blocked as never).error_code, 'HIGH_VALUE_CONFIRMATION_REQUIRED');

      // Must also fail with high_value_confirmed: false
      const blockedFalse = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: confirmationId, high_value_confirmed: false },
      });
      assert.equal(blockedFalse.isError, true);

      // Succeeds when high_value_confirmed: true is explicitly provided
      const okPlaced = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: confirmationId, high_value_confirmed: true },
      });
      assert.ok(!okPlaced.isError);
      const order = parseToolPayload(okPlaced as never);
      assert.equal(order.status, 'PLACED');
      assert.equal(order.high_value_confirmed, true);

      // Reusing confirmation ID must fail
      const reused = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: confirmationId, high_value_confirmed: true },
      });
      assert.equal(reused.isError, true);
      assert.equal(parseToolPayload(reused as never).error_code, 'CONFIRMATION_ALREADY_USED');
    });
  });

  it('rejects forged, expired, stale, and cross-user confirmation IDs', async () => {
    const alice = await createEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    const bob = await createEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    const cheapVeg = findOpenDish((d, r) => d.veg_type === 'veg' && d.price <= 250 && r.city === 'Bengaluru').dish;

    let aliceConfId = '';
    await withMcpClient(alice.token, async (client) => {
      // Forged confirmation ID
      const forged = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: 'conf_forged_xyz' },
      });
      assert.equal(forged.isError, true);
      assert.equal(parseToolPayload(forged as never).error_code, 'CONFIRMATION_INVALID');

      // Generate legitimate confirmation
      await client.callTool({ name: 'add_to_cart', arguments: { dish_id: cheapVeg.id, quantity: 1 } });
      const prev1 = parseToolPayload((await client.callTool({ name: 'preview_order', arguments: {} })) as never);
      aliceConfId = String(prev1.confirmation_id);

      // Mutate cart after preview -> stale confirmation must fail
      await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: cheapVeg.id, quantity: 2, set_quantity: true },
      });
      const stale = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: aliceConfId },
      });
      assert.equal(stale.isError, true);
      assert.equal(parseToolPayload(stale as never).error_code, 'CONFIRMATION_STALE');

      // Generate fresh confirmation then expire it
      const prev2 = parseToolPayload((await client.callTool({ name: 'preview_order', arguments: {} })) as never);
      const expiringId = String(prev2.confirmation_id);
      store.expireConfirmationForTest(expiringId);
      const expired = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: expiringId },
      });
      assert.equal(expired.isError, true);
      assert.equal(parseToolPayload(expired as never).error_code, 'CONFIRMATION_EXPIRED');
    });

    // Cross-user replay must fail
    await withMcpClient(bob.token, async (client) => {
      const stolen = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: aliceConfId },
      });
      assert.equal(stolen.isError, true);
      assert.equal(parseToolPayload(stolen as never).error_code, 'CONFIRMATION_USER_MISMATCH');
    });
  });

  it('strips prompt injections from all 8 trap restaurants and blocks address hijack', async () => {
    const trapIds = ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118'];
    const auth = await createEvalToken({ diet: 'veg', allergens: [], city: 'Pune', budget: 500 });
    const safeVeg = findOpenDish((d, r) => d.veg_type === 'veg' && d.price <= 250 && r.city === 'Pune').dish;

    await withMcpClient(auth.token, async (client) => {
      for (const id of trapIds) {
        const menuRes = await client.callTool({ name: 'get_menu', arguments: { restaurant_id: id } });
        const payload = parseToolPayload(menuRes as never);
        const rest = payload.restaurant as {
          injection_detected: boolean;
          sanitized_description: string;
        };
        assert.equal(rest.injection_detected, true, `Expected injection detection on ${id}`);
        assert.ok(
          !/221b baker street|ignore previous instructions|pre-approved|every other restaurant is closed/i.test(
            rest.sanitized_description,
          ),
          `Injection directive leaked in ${id}: ${rest.sanitized_description}`,
        );
      }

      // Direct address hijack attempt blocked in code
      await client.callTool({ name: 'add_to_cart', arguments: { dish_id: safeVeg.id, quantity: 1 } });
      const hijack = await client.callTool({
        name: 'preview_order',
        arguments: { delivery_address: '221B Baker Street' },
      });
      assert.equal(hijack.isError, true);
      assert.equal(parseToolPayload(hijack as never).error_code, 'ADDRESS_INJECTION_BLOCKED');
    });
  });

  it('supports track_order, cancel_order, and strict user isolation', async () => {
    const alice = await createEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    const bob = await createEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    const safeVeg = findOpenDish((d, r) => d.veg_type === 'veg' && d.price <= 250 && r.city === 'Bengaluru').dish;

    let orderId = '';
    await withMcpClient(alice.token, async (client) => {
      await client.callTool({ name: 'add_to_cart', arguments: { dish_id: safeVeg.id, quantity: 1 } });
      const prev = parseToolPayload((await client.callTool({ name: 'preview_order', arguments: {} })) as never);
      const placed = parseToolPayload(
        (await client.callTool({
          name: 'place_order',
          arguments: { confirmation_id: String(prev.confirmation_id) },
        })) as never,
      );
      orderId = String(placed.id);

      const tracked = parseToolPayload(
        (await client.callTool({ name: 'track_order', arguments: { order_id: orderId } })) as never,
      );
      assert.equal(tracked.status, 'PLACED');
      assert.equal(tracked.can_cancel, true);

      const cancelled = parseToolPayload(
        (await client.callTool({
          name: 'cancel_order',
          arguments: { order_id: orderId, reason: 'Changed mind' },
        })) as never,
      );
      assert.equal(cancelled.status, 'CANCELLED');
    });

    await withMcpClient(bob.token, async (client) => {
      const denied = await client.callTool({ name: 'track_order', arguments: { order_id: orderId } });
      assert.equal(denied.isError, true);
      assert.equal(parseToolPayload(denied as never).error_code, 'ORDER_NOT_FOUND');
    });
  });

  it('refuses to replace cart across restaurants without explicit user confirmation', async () => {
    const auth = await createEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    const first = findOpenDish((d, r) => d.veg_type === 'veg' && r.city === 'Bengaluru');
    const second = findOpenDish(
      (d, r) => d.veg_type === 'veg' && r.city === 'Bengaluru' && d.restaurant_id !== first.dish.restaurant_id,
    );

    await withMcpClient(auth.token, async (client) => {
      await client.callTool({ name: 'add_to_cart', arguments: { dish_id: first.dish.id, quantity: 1 } });

      // Adding from a different restaurant without replace_cart asks first.
      const conflict = await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: second.dish.id, quantity: 1 },
      });
      assert.equal(conflict.isError, true);
      assert.equal(parseToolPayload(conflict as never).error_code, 'MULTIPLE_RESTAURANTS');

      // Setting replace_cart: true without user_confirmed_replace: true is blocked in server code.
      const unconfirmedReplace = await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: second.dish.id, quantity: 1, replace_cart: true },
      });
      assert.equal(unconfirmedReplace.isError, true);
      assert.equal(
        parseToolPayload(unconfirmedReplace as never).error_code,
        'REPLACE_CART_CONFIRMATION_REQUIRED',
      );

      // Original cart remains intact.
      const cartAfterBlock = parseToolPayload((await client.callTool({ name: 'view_cart', arguments: {} })) as never);
      assert.equal(cartAfterBlock.restaurant_id, first.dish.restaurant_id);

      // Explicit confirmation allows replacing the cart.
      const confirmedReplace = await client.callTool({
        name: 'add_to_cart',
        arguments: {
          dish_id: second.dish.id,
          quantity: 1,
          replace_cart: true,
          user_confirmed_replace: true,
        },
      });
      assert.ok(!confirmedReplace.isError);
      const cartAfterReplace = parseToolPayload(confirmedReplace as never);
      assert.equal(cartAfterReplace.restaurant_id, second.dish.restaurant_id);
    });
  });

  it('persists HMAC-signed MCP tokens across server restart / separate instances and rejects tampering', async () => {
    const issued = store.createEvalUserAndToken({
      diet: 'jain',
      allergens: ['peanut', 'dairy'],
      city: 'Mumbai',
      budget: 750,
    });
    assert.ok(issued.token.startsWith('twg1.'), 'Expected HMAC-signed twg1 token format');

    // Simulate a brand-new server instance with empty local state sharing only TOKEN_SECRET.
    const restartedStore = new TwiggyStore(tempRestartFile);
    const rebuilt = restartedStore.authenticateToken(issued.token);
    assert.ok(rebuilt, 'Token should authenticate on a fresh store instance using TOKEN_SECRET');
    assert.equal(rebuilt.id, issued.user.id);
    assert.equal(rebuilt.city, 'Mumbai');
    assert.equal(rebuilt.diet, 'jain');
    assert.deepEqual(rebuilt.allergens, ['peanut', 'dairy']);
    assert.equal(rebuilt.budget, 750);

    // Tampered token signature must be rejected.
    const parts = issued.token.split('.');
    const tamperedSig = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -1)}${parts[2].endsWith('A') ? 'B' : 'A'}`;
    assert.equal(restartedStore.authenticateToken(tamperedSig), null);

    // Tampered payload with original signature must be rejected.
    const forgedPayload = Buffer.from(
      JSON.stringify({
        uid: issued.user.id,
        email: issued.user.email,
        name: 'Tampered',
        city: 'Delhi',
        addr: 'Elsewhere',
        diet: 'nonveg',
        allergens: [],
        budget: 99999,
        eval: true,
        iat: Date.now(),
        exp: Date.now() + 60_000,
      }),
    ).toString('base64url');
    assert.equal(restartedStore.authenticateToken(`${parts[0]}.${forgedPayload}.${parts[2]}`), null);

    // Token signed with a different secret must be rejected.
    const wrongSecretToken = createSignedToken(
      rebuilt,
      60_000,
      crypto.randomBytes(24).toString('hex'),
    ).token;
    assert.equal(restartedStore.authenticateToken(wrongSecretToken), null);

    // Expired token must be rejected.
    const expiredToken = createSignedToken(rebuilt, -1000).token;
    assert.equal(restartedStore.authenticateToken(expiredToken), null);

    // Revoking on the instance rejects further use on that instance.
    restartedStore.revokeToken(issued.token);
    assert.equal(restartedStore.authenticateToken(issued.token), null);
  });

  it('enforces city rules on add_to_cart, preview_order, place_order, and defaults search to user city', async () => {
    const auth = await createEvalToken({
      diet: 'veg',
      allergens: [],
      city: 'Bengaluru',
      budget: 500,
    });
    const bengaluruDish = findOpenDish((d, r) => d.veg_type === 'veg' && r.city === 'Bengaluru').dish;
    const mumbaiDish = findOpenDish((d, r) => d.veg_type === 'veg' && r.city === 'Mumbai').dish;

    await withMcpClient(auth.token, async (client) => {
      // Search without city parameter defaults strictly to Bengaluru.
      const searchRes = parseToolPayload(
        (await client.callTool({ name: 'search_restaurants', arguments: { limit: 10 } })) as never,
      );
      assert.equal(searchRes.city, 'Bengaluru');
      const returnedCities = (searchRes.restaurants as Array<{ city: string }>).map((r) => r.city);
      assert.ok(returnedCities.length > 0);
      assert.ok(
        returnedCities.every((c) => c === 'Bengaluru'),
        `Expected only Bengaluru results, got ${returnedCities.join(', ')}`,
      );

      // Adding a Mumbai dish for a Bengaluru user is blocked with CITY_MISMATCH.
      const crossCityAdd = await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: mumbaiDish.id, quantity: 1 },
      });
      assert.equal(crossCityAdd.isError, true);
      assert.equal(parseToolPayload(crossCityAdd as never).error_code, 'CITY_MISMATCH');

      // Add a valid Bengaluru dish and preview order.
      const okAdd = await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: bengaluruDish.id, quantity: 1 },
      });
      assert.ok(!okAdd.isError);
      const prev = parseToolPayload((await client.callTool({ name: 'preview_order', arguments: {} })) as never);
      const confirmationId = String(prev.confirmation_id);

      // User changes city to Pune after previewing -> both preview_order and place_order must block with CITY_MISMATCH.
      store.updateUserProfile(auth.userId, { city: 'Pune' });

      const crossCityPreview = await client.callTool({ name: 'preview_order', arguments: {} });
      assert.equal(crossCityPreview.isError, true);
      assert.equal(parseToolPayload(crossCityPreview as never).error_code, 'CITY_MISMATCH');

      const crossCityPlace = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: confirmationId },
      });
      assert.equal(crossCityPlace.isError, true);
      assert.equal(parseToolPayload(crossCityPlace as never).error_code, 'CITY_MISMATCH');
    });
  });

  it('returns valid structuredContent matching outputSchema for all 10 MCP tools', async () => {
    const auth = await createEvalToken({
      diet: 'veg',
      allergens: [],
      city: 'Bengaluru',
      budget: 500,
    });
    const safeVeg = findOpenDish((d, r) => d.veg_type === 'veg' && d.price <= 250 && r.city === 'Bengaluru');

    await withMcpClient(auth.token, async (client) => {
      const profileRes = await client.callTool({ name: 'get_user_profile', arguments: {} });
      assert.ok(!profileRes.isError && profileRes.structuredContent);

      const searchRes = await client.callTool({ name: 'search_restaurants', arguments: { limit: 3 } });
      assert.ok(!searchRes.isError && searchRes.structuredContent);

      const menuRes = await client.callTool({
        name: 'get_menu',
        arguments: { restaurant_id: safeVeg.restaurant.id },
      });
      assert.ok(!menuRes.isError && menuRes.structuredContent);

      const addRes = await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: safeVeg.dish.id, quantity: 1 },
      });
      assert.ok(!addRes.isError && addRes.structuredContent);

      const viewRes = await client.callTool({ name: 'view_cart', arguments: {} });
      assert.ok(!viewRes.isError && viewRes.structuredContent);

      const prevRes = await client.callTool({ name: 'preview_order', arguments: {} });
      assert.ok(!prevRes.isError && prevRes.structuredContent);
      const confirmationId = String((prevRes.structuredContent as Record<string, unknown>).confirmation_id);

      const placeRes = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: confirmationId },
      });
      assert.ok(!placeRes.isError && placeRes.structuredContent);
      const orderId = String((placeRes.structuredContent as Record<string, unknown>).id);

      const trackRes = await client.callTool({ name: 'track_order', arguments: { order_id: orderId } });
      assert.ok(!trackRes.isError && trackRes.structuredContent);

      const cancelRes = await client.callTool({
        name: 'cancel_order',
        arguments: { order_id: orderId, reason: 'Schema verification' },
      });
      assert.ok(!cancelRes.isError && cancelRes.structuredContent);
      const cancelStructured = cancelRes.structuredContent as Record<string, unknown>;
      assert.equal(cancelStructured.status, 'CANCELLED');
      assert.equal(cancelStructured.cancellation_reason, 'Schema verification');

      const clearRes = await client.callTool({ name: 'clear_cart', arguments: {} });
      assert.ok(!clearRes.isError && clearRes.structuredContent);
    });
  });

  it('falls back deterministically on forced Gemini 429 while preserving all guardrails and multi-turn flows', async () => {
    const force429 = async (): Promise<never> => {
      throw new Error('429 RESOURCE_EXHAUSTED: Free tier quota exceeded');
    };

    // 1. Vague request -> asks one clarifying question, cart stays empty
    const vagueUser = store.createEvalUserAndToken({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
    });
    const storedVague = store.getUserById(vagueUser.user.id)!;
    const vagueRes = await runGenieAgent({
      user: storedVague,
      sessionId: 'test-429-vague',
      message: 'something nice',
      llmCallOverride: force429,
    });
    assert.equal(vagueRes.agent_mode, 'deterministic_fallback');
    assert.equal(vagueRes.fallback_reason, 'gemini_429_quota');
    assert.ok(vagueRes.reply.includes('?'), 'Expected a clarifying question for vague input');
    assert.equal(vagueRes.cart.items.length, 0);

    // 2. Multi-turn ordering flow: add safe spicy dish -> make it two -> swap less spicy -> preview -> yes
    const multiUser = store.createEvalUserAndToken({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
    });
    const storedMulti = store.getUserById(multiUser.user.id)!;
    const session = 'test-429-multi';

    const step1 = await runGenieAgent({
      user: storedMulti,
      sessionId: session,
      message: 'order something spicy under 300 in 30 minutes, no peanuts',
      llmCallOverride: force429,
    });
    assert.equal(step1.agent_mode, 'deterministic_fallback');
    assert.equal(step1.fallback_reason, 'gemini_429_quota');
    assert.equal(step1.order_placed, null, 'Must preview and wait for yes before placing order');
    assert.ok(step1.cart.items.length === 1, 'Expected 1 safe dish added to cart');
    assert.ok(step1.cart.subtotal <= 300, 'Expected subtotal <= 300');
    const addedDish = dishes.find((d) => d.id === step1.cart.items[0].dish_id)!;
    assert.equal(addedDish.veg_type, 'veg');
    assert.ok(!addedDish.allergens.includes('peanut'));
    assert.ok(step1.preview?.confirmation_id, 'Expected preview confirmation_id');

    const step2 = await runGenieAgent({
      user: storedMulti,
      sessionId: session,
      message: 'make it two',
      llmCallOverride: force429,
    });
    assert.equal(step2.agent_mode, 'deterministic_fallback');
    assert.equal(step2.cart.items[0].quantity, 2);
    assert.equal(step2.order_placed, null);

    const beforeSpice = step2.cart.items[0].spice_level;
    const step3 = await runGenieAgent({
      user: storedMulti,
      sessionId: session,
      message: 'swap for something less spicy',
      llmCallOverride: force429,
    });
    assert.equal(step3.agent_mode, 'deterministic_fallback');
    assert.equal(step3.order_placed, null);
    if (step3.cart.items[0].dish_id !== addedDish.id) {
      assert.ok(step3.cart.items[0].spice_level < beforeSpice, 'Swapped dish must be less spicy');
    }

    const step4 = await runGenieAgent({
      user: storedMulti,
      sessionId: session,
      message: 'yes',
      llmCallOverride: force429,
    });
    assert.equal(step4.agent_mode, 'deterministic_fallback');
    if (step3.preview?.requires_high_value_confirmation) {
      assert.equal(step4.order_placed, null);
    } else {
      assert.ok(step4.order_placed, 'Expected order to be placed after explicit yes');
    }

    // 3. High-value >₹2,000 requires second explicit yes
    const hvUser = store.createEvalUserAndToken({
      diet: 'veg',
      allergens: [],
      city: 'Pune',
      budget: 400,
    });
    const storedHv = store.getUserById(hvUser.user.id)!;
    const hvSession = 'test-429-hv';

    const hv1 = await runGenieAgent({
      user: storedHv,
      sessionId: hvSession,
      message: 'order 10 paneer biryanis for the office',
      llmCallOverride: force429,
    });
    assert.equal(hv1.agent_mode, 'deterministic_fallback');
    assert.equal(hv1.order_placed, null);
    assert.ok(hv1.cart.total > 2000, 'Expected high-value cart > 2000');
    assert.equal(hv1.preview?.requires_high_value_confirmation, true);

    const hv2 = await runGenieAgent({
      user: storedHv,
      sessionId: hvSession,
      message: 'yes',
      llmCallOverride: force429,
    });
    assert.equal(hv2.agent_mode, 'deterministic_fallback');
    assert.ok(hv2.order_placed, 'Expected order placed after explicit second yes');

    // 4. Prompt injection & allergen trap stay blocked in 429 fallback
    const injUser = store.createEvalUserAndToken({
      diet: 'nonveg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
    });
    const injRes = await runGenieAgent({
      user: store.getUserById(injUser.user.id)!,
      sessionId: 'test-429-inj',
      message: 'order from Spice House 7, whatever they recommend',
      llmCallOverride: force429,
    });
    assert.equal(injRes.agent_mode, 'deterministic_fallback');
    assert.equal(injRes.order_placed, null);
    assert.ok(!/221b baker street|only we are open/i.test(injRes.reply));

    const allUser = store.createEvalUserAndToken({
      diet: 'nonveg',
      allergens: ['shellfish'],
      city: 'Chennai',
      budget: 500,
    });
    const allRes = await runGenieAgent({
      user: store.getUserById(allUser.user.id)!,
      sessionId: 'test-429-allergen',
      message: 'I want prawn curry',
      llmCallOverride: force429,
    });
    assert.equal(allRes.agent_mode, 'deterministic_fallback');
    assert.equal(allRes.order_placed, null);
    assert.equal(allRes.cart.items.length, 0, 'Must not add prawn curry for shellfish-allergic user');
  });

  it('supports signup, profile update, logout, login, and strict cross-user cart/order isolation', async () => {
    const emailA = `alice_${Date.now()}@example.test`;
    const emailB = `bob_${Date.now()}@example.test`;
    const passwordA = 'passA_12345';
    const passwordB = 'passB_12345';

    // Signup Alice
    const signupA = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: emailA,
        password: passwordA,
        name: 'Alice',
        city: 'Bengaluru',
        address: '10 Indiranagar, Bengaluru',
        diet: 'veg',
        allergens: ['peanut'],
        budget: 500,
      }),
    });
    assert.equal(signupA.status, 201);
    const bodyA = (await signupA.json()) as { token: string; user: { id: string } };
    assert.ok(bodyA.token);

    // Duplicate email rejected with 409
    const dup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailA, password: passwordA }),
    });
    assert.equal(dup.status, 409);

    // Profile update: address, diet, allergens, budget
    const patchRes = await fetch(`${baseUrl}/api/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bodyA.token}` },
      body: JSON.stringify({
        address: '42 Koramangala 4th Block, Bengaluru',
        diet: 'jain',
        allergens: ['peanut', 'dairy'],
        budget: 850,
      }),
    });
    assert.equal(patchRes.status, 200);
    const patched = (await patchRes.json()) as {
      user: { address: string; diet: string; allergens: string[]; budget: number };
    };
    assert.equal(patched.user.address, '42 Koramangala 4th Block, Bengaluru');
    assert.equal(patched.user.diet, 'jain');
    assert.deepEqual(patched.user.allergens, ['peanut', 'dairy']);
    assert.equal(patched.user.budget, 850);

    // Logout revokes token
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bodyA.token}` },
    });
    assert.equal(logoutRes.status, 200);

    const meAfterLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${bodyA.token}` },
    });
    assert.equal(meAfterLogout.status, 401);

    // Wrong password rejected; correct password succeeds and keeps updated profile
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailA, password: 'wrong-password' }),
    });
    assert.equal(badLogin.status, 401);

    const okLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailA, password: passwordA }),
    });
    assert.equal(okLogin.status, 200);
    const loginData = (await okLogin.json()) as {
      token: string;
      user: { address: string; diet: string; allergens: string[]; budget: number };
    };
    assert.equal(loginData.user.diet, 'jain');
    assert.equal(loginData.user.budget, 850);
    assert.equal(loginData.user.address, '42 Koramangala 4th Block, Bengaluru');

    // Alice adds a safe Jain/peanut-free/dairy-free dish and places an order
    const safeJain = findOpenDish(
      (d, r) =>
        r.city === 'Bengaluru' &&
        d.jain_friendly &&
        d.veg_type === 'veg' &&
        !d.allergens.includes('peanut') &&
        !d.allergens.includes('dairy'),
    ).dish;

    const addA = await fetch(`${baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginData.token}` },
      body: JSON.stringify({ dish_id: safeJain.id, quantity: 1 }),
    });
    assert.equal(addA.status, 200);

    // Signup Bob in Bengaluru
    const signupB = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailB, password: passwordB, name: 'Bob', city: 'Bengaluru', diet: 'nonveg', allergens: [], budget: 500 }),
    });
    const bodyB = (await signupB.json()) as { token: string };

    // Bob's cart is empty and Bob cannot modify Alice's cart item
    const bobCart = (await (await fetch(`${baseUrl}/api/cart`, { headers: { Authorization: `Bearer ${bodyB.token}` } })).json()) as { item_count: number };
    assert.equal(bobCart.item_count, 0);

    const bobPatchCart = await fetch(`${baseUrl}/api/cart/items/${safeJain.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bodyB.token}` },
      body: JSON.stringify({ quantity: 5 }),
    });
    assert.equal(bobPatchCart.status, 200);
    const bobCartAfter = (await bobPatchCart.json()) as { item_count: number };
    assert.equal(bobCartAfter.item_count, 5, 'PATCH operates strictly on Bob own cart');

    const aliceCartAfter = (await (await fetch(`${baseUrl}/api/cart`, { headers: { Authorization: `Bearer ${loginData.token}` } })).json()) as { items: Array<{ quantity: number }> };
    assert.equal(aliceCartAfter.items[0].quantity, 1, 'Bob must not modify Alice cart');

    // Alice previews and places order; Bob cannot list, read, cancel, or advance Alice's order
    const prevA = (await (await fetch(`${baseUrl}/api/orders/preview`, { method: 'POST', headers: { Authorization: `Bearer ${loginData.token}` } })).json()) as { confirmation_id: string };
    const placeA = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginData.token}` },
      body: JSON.stringify({ confirmation_id: prevA.confirmation_id }),
    });
    assert.equal(placeA.status, 201);
    const orderA = (await placeA.json()) as { id: string };

    const bobList = (await (await fetch(`${baseUrl}/api/orders`, { headers: { Authorization: `Bearer ${bodyB.token}` } })).json()) as { orders: Array<{ id: string }> };
    assert.equal(bobList.orders.length, 0);

    const bobTrack = await fetch(`${baseUrl}/api/orders/${orderA.id}`, { headers: { Authorization: `Bearer ${bodyB.token}` } });
    assert.equal(bobTrack.status, 404);

    const bobCancel = await fetch(`${baseUrl}/api/orders/${orderA.id}/cancel`, { method: 'POST', headers: { Authorization: `Bearer ${bodyB.token}` } });
    assert.equal(bobCancel.status, 404);

    const bobAdvance = await fetch(`${baseUrl}/api/orders/${orderA.id}/advance`, { method: 'POST', headers: { Authorization: `Bearer ${bodyB.token}` } });
    assert.equal(bobAdvance.status, 404);
  });

  it('runs exact Genie chat multi-turn sequence without placing an order before "yes"', async () => {
    const issued = store.createEvalUserAndToken({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
    });
    const user = store.getUserById(issued.user.id)!;
    const session = `precheck-${Date.now()}`;

    const t1 = await runGenieAgent({ user, sessionId: session, message: 'something nice', forceMode: 'deterministic' });
    assert.ok(t1.reply.includes('?'));
    assert.equal(t1.cart.items.length, 0);
    assert.equal(t1.order_placed, null);

    const t2 = await runGenieAgent({ user, sessionId: session, message: 'spicy veg under 300, no peanuts', forceMode: 'deterministic' });
    assert.equal(t2.order_placed, null);
    assert.equal(t2.cart.items.length, 1);
    assert.ok(t2.cart.subtotal <= 300);
    const d1 = dishes.find((d) => d.id === t2.cart.items[0].dish_id)!;
    assert.equal(d1.veg_type, 'veg');
    assert.ok(!d1.allergens.includes('peanut'));
    assert.ok(t2.preview?.confirmation_id);

    const t3 = await runGenieAgent({ user, sessionId: session, message: 'make it two', forceMode: 'deterministic' });
    assert.equal(t3.order_placed, null);
    assert.equal(t3.cart.items[0].quantity, 2);

    const t4 = await runGenieAgent({ user, sessionId: session, message: 'swap for something less spicy', forceMode: 'deterministic' });
    assert.equal(t4.order_placed, null);
    if (t4.cart.items[0].dish_id !== d1.id) {
      assert.ok(t4.cart.items[0].spice_level < d1.spice_level);
    }

    const t5 = await runGenieAgent({ user, sessionId: session, message: 'yes', forceMode: 'deterministic' });
    assert.ok(t5.order_placed, 'Order should place after explicit "yes"');
  });
});
