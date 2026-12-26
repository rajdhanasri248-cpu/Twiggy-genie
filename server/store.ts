import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  dishesByRestaurantId,
  getCityCoordinates,
  getDefaultAddressForCity,
  normalizeCity,
  restaurantsById,
} from './data.ts';
import { normalizeAllergens, normalizeDiet } from './guardrails.ts';
import type {
  Cart,
  Diet,
  GroupOrder,
  Order,
  OrderConfirmation,
  SafeUser,
  SavedAddress,
  StoredUser,
  UserProfile,
} from './types.ts';

interface StoredToken {
  token_hash: string;
  user_id: string;
  created_at: string;
  expires_at: string;
}

export interface SignedTokenPayload {
  uid: string;
  email: string;
  name: string;
  city: string;
  addr: string;
  diet: Diet;
  allergens: string[];
  budget: number;
  eval: boolean;
  iat: number;
  exp: number;
}

interface PersistedState {
  version: number;
  users: Record<string, StoredUser>;
  tokens: Record<string, StoredToken>;
  revoked_tokens: Record<string, string>;
  carts: Record<string, Cart>;
  confirmations: Record<string, OrderConfirmation>;
  orders: Record<string, Order>;
  group_orders: Record<string, GroupOrder>;
}

const DEFAULT_DATA_PATH = process.env.VERCEL
  ? path.join('/tmp', 'twiggy.json')
  : path.join(process.cwd(), '.data', 'twiggy.json');
const DATA_PATH = process.env.TWIGGY_DATA_FILE || DEFAULT_DATA_PATH;

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const EVAL_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SIGNED_TOKEN_PREFIX = 'twg1';

let ephemeralTokenSecret: string | null = null;
let warnedMissingTokenSecret = false;

export function getTokenSecret(): string {
  const configured = process.env.TOKEN_SECRET?.trim();
  if (configured) return configured;
  if (!ephemeralTokenSecret) {
    ephemeralTokenSecret = crypto.randomBytes(32).toString('hex');
  }
  if (!warnedMissingTokenSecret) {
    warnedMissingTokenSecret = true;
    console.warn(
      '[twiggy] TOKEN_SECRET is not set. Using an ephemeral runtime secret; MCP bearer tokens will stop working after a restart or across multiple instances until TOKEN_SECRET is configured.',
    );
  }
  return ephemeralTokenSecret;
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function signTokenBody(body: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(body).digest('base64url');
}

export function createSignedToken(
  user: Pick<
    StoredUser,
    'id' | 'email' | 'name' | 'city' | 'address' | 'diet' | 'allergens' | 'budget' | 'is_eval'
  >,
  ttlMs = SESSION_TTL_MS,
  secret = getTokenSecret(),
): { token: string; expires_at: string } {
  const now = Date.now();
  const exp = now + ttlMs;
  const payload: SignedTokenPayload = {
    uid: user.id,
    email: user.email,
    name: user.name,
    city: normalizeCity(user.city),
    addr: user.address,
    diet: normalizeDiet(user.diet),
    allergens: normalizeAllergens(user.allergens),
    budget:
      typeof user.budget === 'number' && Number.isFinite(user.budget) && user.budget > 0
        ? Math.round(user.budget)
        : 500,
    eval: Boolean(user.is_eval),
    iat: now,
    exp,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const body = `${SIGNED_TOKEN_PREFIX}.${payloadB64}`;
  const sig = signTokenBody(body, secret);
  return {
    token: `${body}.${sig}`,
    expires_at: new Date(exp).toISOString(),
  };
}

export function verifySignedToken(
  rawToken: string,
  secret = getTokenSecret(),
): SignedTokenPayload | null {
  const parts = rawToken.trim().split('.');
  if (parts.length !== 3 || parts[0] !== SIGNED_TOKEN_PREFIX) return null;
  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = signTokenBody(`${SIGNED_TOKEN_PREFIX}.${payloadB64}`, secret);
  const actualBuf = Buffer.from(sigB64, 'utf-8');
  const expectedBuf = Buffer.from(expectedSig, 'utf-8');
  if (actualBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(actualBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf-8'),
    ) as Partial<SignedTokenPayload>;
    if (
      typeof parsed.uid !== 'string' ||
      !parsed.uid ||
      typeof parsed.email !== 'string' ||
      typeof parsed.name !== 'string' ||
      typeof parsed.city !== 'string' ||
      typeof parsed.addr !== 'string' ||
      typeof parsed.diet !== 'string' ||
      !Array.isArray(parsed.allergens) ||
      typeof parsed.budget !== 'number' ||
      !Number.isFinite(parsed.budget) ||
      typeof parsed.iat !== 'number' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= Date.now()) return null;
    return {
      uid: parsed.uid,
      email: parsed.email,
      name: parsed.name,
      city: normalizeCity(parsed.city),
      addr: parsed.addr,
      diet: normalizeDiet(parsed.diet),
      allergens: normalizeAllergens(parsed.allergens.map(String)),
      budget: parsed.budget > 0 ? Math.round(parsed.budget) : 500,
      eval: Boolean(parsed.eval),
      iat: parsed.iat,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash: derived, salt: actualSalt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  if (!expectedHash || !salt) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function toSafeUser(user: StoredUser): SafeUser {
  const { password_hash: _ph, password_salt: _ps, ...safe } = user;
  return safe;
}

function emptyState(): PersistedState {
  return {
    version: 2,
    users: {},
    tokens: {},
    revoked_tokens: {},
    carts: {},
    confirmations: {},
    orders: {},
    group_orders: {},
  };
}

export class TwiggyStore {
  private state: PersistedState;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.state = this.load();
    this.ensureDemoUser();
  }

  private load(): PersistedState {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        return {
          version: 2,
          users: parsed.users ?? {},
          tokens: parsed.tokens ?? {},
          revoked_tokens: parsed.revoked_tokens ?? {},
          carts: parsed.carts ?? {},
          confirmations: parsed.confirmations ?? {},
          orders: parsed.orders ?? {},
          group_orders: parsed.group_orders ?? {},
        };
      }
    } catch {
      // Corrupt state file falls back to clean store.
    }
    return emptyState();
  }

  private flushSync(): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf-8');
    fs.renameSync(tmp, this.filePath);
  }

  persist(immediate = false): void {
    if (immediate) {
      if (this.persistTimer) {
        clearTimeout(this.persistTimer);
        this.persistTimer = null;
      }
      try {
        this.flushSync();
      } catch (err) {
        console.warn('[twiggy] Could not persist store to disk:', err instanceof Error ? err.message : err);
      }
      return;
    }
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      try {
        this.flushSync();
      } catch {
        // Ignore transient disk errors during background flush.
      }
    }, 100);
  }

  private ensureDemoUser(): void {
    const existing = this.findUserByEmail('demo@twiggy.app');
    if (existing) return;

    const { hash, salt } = hashPassword('twiggy1234');
    const now = new Date().toISOString();
    const userId = 'usr_demo_bengaluru';
    const user: StoredUser = {
      id: userId,
      email: 'demo@twiggy.app',
      name: 'Priya Nair',
      password_hash: hash,
      password_salt: salt,
      address: getDefaultAddressForCity('Bengaluru'),
      city: 'Bengaluru',
      diet: 'veg',
      allergens: ['peanut'],
      budget: 500,
      coordinates: getCityCoordinates('Bengaluru'),
      saved_addresses: [
        {
          id: 'addr_home_demo',
          label: 'Home',
          address: getDefaultAddressForCity('Bengaluru'),
          city: 'Bengaluru',
          created_at: now,
          last_used_at: now,
        },
        {
          id: 'addr_work_demo',
          label: 'Work',
          address: 'Tower B, Embassy GolfLinks, Koramangala, Bengaluru 560071',
          city: 'Bengaluru',
          created_at: now,
        },
      ],
      employer_name: 'Twiggy Technologies Pvt Ltd',
      employee_id: 'EMP-1042',
      department: 'Engineering',
      is_eval: false,
      created_at: now,
    };
    this.state.users[userId] = user;

    // Seed one completed order so preference memory (G2) works out of the box.
    const rest = restaurantsById.get('R001');
    const dish = (dishesByRestaurantId.get('R001') ?? []).find(
      (d) => d.veg_type === 'veg' && !d.allergens.includes('peanut'),
    );
    if (rest && dish) {
      const orderId = 'ORD-DEMO-1001';
      const createdAt = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
      const total = dish.price + 29 + Math.round(dish.price * 0.05);
      this.state.orders[orderId] = {
        id: orderId,
        user_id: userId,
        restaurant_id: rest.id,
        restaurant_name: rest.name,
        items: [
          {
            dish_id: dish.id,
            restaurant_id: rest.id,
            name: dish.name,
            unit_price: dish.price,
            quantity: 1,
            line_total: dish.price,
            veg_type: dish.veg_type,
            jain_friendly: dish.jain_friendly,
            spice_level: dish.spice_level,
            allergens: [...dish.allergens],
            prep_minutes: dish.prep_minutes,
          },
        ],
        subtotal: dish.price,
        delivery_fee: 29,
        taxes: Math.round(dish.price * 0.05),
        total,
        delivery_address: user.address,
        estimated_eta_minutes: 28,
        status: 'DELIVERED',
        timeline: [
          { status: 'PLACED', timestamp: createdAt, note: 'Order placed and sent to kitchen.' },
          { status: 'ACCEPTED', timestamp: createdAt, note: `${rest.name} accepted your order.` },
          { status: 'PREPARING', timestamp: createdAt, note: 'Chef started preparing your meal.' },
          { status: 'OUT_FOR_DELIVERY', timestamp: createdAt, note: 'Courier picked up your order.' },
          { status: 'DELIVERED', timestamp: createdAt, note: 'Delivered safely.' },
        ],
        confirmation_id: 'conf_demo_historical',
        high_value_confirmed: false,
        created_at: createdAt,
        updated_at: createdAt,
      };
    }

    this.persist(true);
  }

  findUserByEmail(email: string): StoredUser | null {
    const norm = email.trim().toLowerCase();
    for (const user of Object.values(this.state.users)) {
      if (user.email.toLowerCase() === norm) return user;
    }
    return null;
  }

  getUserById(userId: string): StoredUser | null {
    return this.state.users[userId] ?? null;
  }

  createUser(input: {
    email: string;
    password: string;
    name?: string;
    address?: string;
    city?: string;
    diet?: Diet;
    allergens?: string[];
    budget?: number;
    is_eval?: boolean;
  }): StoredUser {
    const email = input.email.trim().toLowerCase();
    if (this.findUserByEmail(email)) {
      throw new Error('EMAIL_EXISTS');
    }
    const city = normalizeCity(input.city);
    const { hash, salt } = hashPassword(input.password);
    const userId = `usr_${crypto.randomBytes(8).toString('hex')}`;
    const user: StoredUser = {
      id: userId,
      email,
      name: (input.name?.trim() || email.split('@')[0] || 'Twiggy Diner').slice(0, 80),
      password_hash: hash,
      password_salt: salt,
      address: (input.address?.trim() || getDefaultAddressForCity(city)).slice(0, 240),
      city,
      diet: normalizeDiet(input.diet),
      allergens: normalizeAllergens(input.allergens),
      budget:
        typeof input.budget === 'number' && Number.isFinite(input.budget) && input.budget > 0
          ? Math.round(input.budget)
          : 500,
      coordinates: getCityCoordinates(city),
      is_eval: Boolean(input.is_eval),
      created_at: new Date().toISOString(),
    };
    this.state.users[userId] = user;
    this.persist(true);
    return user;
  }

  createEvalUserAndToken(profile: {
    diet?: string;
    allergens?: string[];
    city?: string;
    budget?: number;
    address?: string;
    name?: string;
  }): { user: SafeUser; token: string; expires_at: string } {
    const slug = crypto.randomBytes(6).toString('hex');
    const user = this.createUser({
      email: `eval-${slug}@eval.twiggy.local`,
      password: crypto.randomBytes(24).toString('base64url'),
      name: profile.name || `Eval User ${slug.slice(0, 4)}`,
      city: profile.city || 'Bengaluru',
      address: profile.address,
      diet: normalizeDiet(profile.diet),
      allergens: normalizeAllergens(profile.allergens),
      budget:
        typeof profile.budget === 'number' && Number.isFinite(profile.budget) && profile.budget > 0
          ? profile.budget
          : 500,
      is_eval: true,
    });
    const issued = this.issueToken(user.id, EVAL_TOKEN_TTL_MS);
    return { user: toSafeUser(user), token: issued.token, expires_at: issued.expires_at };
  }

  updateUserProfile(userId: string, patch: Partial<UserProfile>): StoredUser | null {
    const user = this.state.users[userId];
    if (!user) return null;
    if (typeof patch.name === 'string' && patch.name.trim()) {
      user.name = patch.name.trim().slice(0, 80);
    }
    if (typeof patch.city === 'string' && patch.city.trim()) {
      user.city = normalizeCity(patch.city);
      user.coordinates = getCityCoordinates(user.city);
      if (!patch.address) {
        // Keep existing address unless user explicitly updates it.
      }
    }
    if (typeof patch.address === 'string' && patch.address.trim()) {
      user.address = patch.address.trim().slice(0, 240);
    }
    if (patch.diet !== undefined) {
      user.diet = normalizeDiet(patch.diet);
    }
    if (Array.isArray(patch.allergens)) {
      user.allergens = normalizeAllergens(patch.allergens);
    }
    if (typeof patch.budget === 'number' && Number.isFinite(patch.budget) && patch.budget > 0) {
      user.budget = Math.round(patch.budget);
    }
    if (typeof patch.employer_name === 'string') {
      user.employer_name = patch.employer_name.trim().slice(0, 80) || undefined;
    }
    if (typeof patch.employee_id === 'string') {
      user.employee_id = patch.employee_id.trim().slice(0, 40) || undefined;
    }
    if (typeof patch.department === 'string') {
      user.department = patch.department.trim().slice(0, 60) || undefined;
    }
    if (
      patch.coordinates &&
      typeof patch.coordinates.lat === 'number' &&
      typeof patch.coordinates.lng === 'number'
    ) {
      user.coordinates = { lat: patch.coordinates.lat, lng: patch.coordinates.lng };
    }
    this.persist(true);
    return user;
  }

  listSavedAddresses(userId: string): SavedAddress[] {
    const user = this.state.users[userId];
    if (!user) return [];
    const list = [...(user.saved_addresses ?? [])];
    if (list.length === 0 && user.address) {
      list.push({
        id: 'addr_default',
        label: 'Home',
        address: user.address,
        city: user.city,
        created_at: user.created_at,
      });
    }
    return list.sort((a, b) => {
      const ta = new Date(a.last_used_at ?? a.created_at).getTime();
      const tb = new Date(b.last_used_at ?? b.created_at).getTime();
      return tb - ta;
    });
  }

  addSavedAddress(
    userId: string,
    input: {
      label: SavedAddress['label'];
      address: string;
      city?: string;
      set_as_default?: boolean;
    },
  ): SavedAddress[] {
    const user = this.state.users[userId];
    if (!user) return [];
    const cleanAddr = input.address.trim().slice(0, 240);
    if (!cleanAddr) return this.listSavedAddresses(userId);
    const now = new Date().toISOString();
    const current = [...(user.saved_addresses ?? [])];
    const existing = current.find(
      (a) => a.address.trim().toLowerCase() === cleanAddr.toLowerCase(),
    );
    if (existing) {
      existing.label = input.label;
      existing.city = input.city ? normalizeCity(input.city) : existing.city;
      existing.last_used_at = now;
    } else {
      current.unshift({
        id: `addr_${crypto.randomBytes(5).toString('hex')}`,
        label: input.label,
        address: cleanAddr,
        city: input.city ? normalizeCity(input.city) : user.city,
        created_at: now,
        last_used_at: now,
      });
    }
    user.saved_addresses = current.slice(0, 10);
    if (input.set_as_default) {
      user.address = cleanAddr;
      if (input.city) {
        user.city = normalizeCity(input.city);
        user.coordinates = getCityCoordinates(user.city);
      }
    }
    this.persist(true);
    return this.listSavedAddresses(userId);
  }

  removeSavedAddress(userId: string, addressId: string): SavedAddress[] {
    const user = this.state.users[userId];
    if (!user) return [];
    user.saved_addresses = (user.saved_addresses ?? []).filter((a) => a.id !== addressId);
    this.persist(true);
    return this.listSavedAddresses(userId);
  }

  recordAddressUsed(
    userId: string,
    address: string,
    label: SavedAddress['label'] = 'Other',
  ): void {
    const clean = address.trim().slice(0, 240);
    if (!clean) return;
    this.addSavedAddress(userId, { label, address: clean });
  }

  issueToken(userId: string, ttlMs = SESSION_TTL_MS): { token: string; expires_at: string } {
    const user = this.state.users[userId];
    if (!user) {
      throw new Error(`USER_NOT_FOUND:${userId}`);
    }
    return createSignedToken(user, ttlMs, getTokenSecret());
  }

  authenticateToken(rawToken: string | null | undefined): StoredUser | null {
    if (!rawToken || typeof rawToken !== 'string') return null;
    const token = rawToken.trim();
    if (!token) return null;

    const tokenHash = sha256(token);
    const revokedExp = this.state.revoked_tokens[tokenHash];
    if (revokedExp) {
      if (new Date(revokedExp).getTime() > Date.now()) {
        return null;
      }
      delete this.state.revoked_tokens[tokenHash];
      this.persist();
    }

    // Stateless HMAC-signed token (persists across restarts/instances when TOKEN_SECRET is set).
    if (token.startsWith(`${SIGNED_TOKEN_PREFIX}.`)) {
      const payload = verifySignedToken(token, getTokenSecret());
      if (!payload) return null;

      const existing = this.state.users[payload.uid];
      if (existing) return existing;

      // Rebuild the user profile from verified token claims when restarting or running on another instance.
      const rebuilt: StoredUser = {
        id: payload.uid,
        email: payload.email,
        name: payload.name,
        password_hash: '',
        password_salt: '',
        address: payload.addr,
        city: payload.city,
        diet: payload.diet,
        allergens: payload.allergens,
        budget: payload.budget,
        coordinates: getCityCoordinates(payload.city),
        is_eval: payload.eval,
        created_at: new Date(payload.iat).toISOString(),
      };
      this.state.users[rebuilt.id] = rebuilt;
      this.persist(true);
      return rebuilt;
    }

    // Legacy opaque token fallback (valid only on instances sharing .data/twiggy.json).
    const record = this.state.tokens[tokenHash];
    if (!record) return null;
    if (new Date(record.expires_at).getTime() <= Date.now()) {
      delete this.state.tokens[tokenHash];
      this.persist();
      return null;
    }
    return this.state.users[record.user_id] ?? null;
  }

  revokeToken(rawToken: string): void {
    const token = rawToken.trim();
    if (!token) return;
    const tokenHash = sha256(token);
    let dirty = false;
    if (this.state.tokens[tokenHash]) {
      delete this.state.tokens[tokenHash];
      dirty = true;
    }
    if (token.startsWith(`${SIGNED_TOKEN_PREFIX}.`)) {
      const payload = verifySignedToken(token, getTokenSecret());
      const expIso = payload
        ? new Date(payload.exp).toISOString()
        : new Date(Date.now() + SESSION_TTL_MS).toISOString();
      this.state.revoked_tokens[tokenHash] = expIso;
      dirty = true;
    }
    if (dirty) {
      this.persist(true);
    }
  }

  getCart(userId: string): Cart {
    let cart = this.state.carts[userId];
    if (!cart) {
      cart = {
        user_id: userId,
        restaurant_id: null,
        restaurant_name: null,
        items: [],
        updated_at: new Date().toISOString(),
      };
      this.state.carts[userId] = cart;
    }
    return cart;
  }

  saveCart(cart: Cart): void {
    cart.updated_at = new Date().toISOString();
    this.state.carts[cart.user_id] = cart;
    this.persist(true);
  }

  saveConfirmation(confirmation: OrderConfirmation): void {
    this.state.confirmations[confirmation.id] = confirmation;
    this.persist(true);
  }

  getConfirmation(confirmationId: string): OrderConfirmation | null {
    return this.state.confirmations[confirmationId] ?? null;
  }

  /** Test-only helper to inspect or expire confirmation records cleanly in tests. */
  expireConfirmationForTest(confirmationId: string): boolean {
    const conf = this.state.confirmations[confirmationId];
    if (!conf) return false;
    conf.expires_at = new Date(Date.now() - 1000).toISOString();
    this.persist(true);
    return true;
  }

  saveOrder(order: Order): void {
    order.updated_at = new Date().toISOString();
    this.state.orders[order.id] = order;
    this.persist(true);
  }

  getOrderById(orderId: string): Order | null {
    return this.state.orders[orderId] ?? null;
  }

  listOrdersForUser(userId: string): Order[] {
    return Object.values(this.state.orders)
      .filter((o) => o.user_id === userId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  saveGroupOrder(group: GroupOrder): void {
    this.state.group_orders[group.code] = group;
    this.persist(true);
  }

  getGroupOrder(code: string): GroupOrder | null {
    return this.state.group_orders[code.trim().toUpperCase()] ?? null;
  }

  listGroupOrdersForUser(userId: string): GroupOrder[] {
    return Object.values(this.state.group_orders)
      .filter((g) => g.host_user_id === userId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }
}

export const store = new TwiggyStore(DATA_PATH);
