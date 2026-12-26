# Twiggy Genie Architecture

## System Overview

```
External MCP Clients (Claude Desktop / Cursor / Inspector / Automated Eval)
        │  Streamable HTTP (POST /mcp, Authorization: Bearer <token>)
        ▼
  ┌────────────────────────────────────────────────────────────────┐
  │ Express Server (server.ts, Port 3000)                          │
  │                                                                │
  │  POST /api/eval/token  ──► createEvalUserAndToken()            │
  │  /api/auth/* & /api/profile ──► scrypt + HMAC-SHA256 twg1.     │
  │  /mcp ──► StreamableHTTPServerTransport (stateless per-req)    │
  │  /api/genie/chat (SSE) ──► Gemini Interactions + tool loop     │
  │  /api/orders/stream (SSE) ──► live order status simulator      │
  └─────────────────────────┬──────────────────────────────────────┘
                            │  single shared service layer
                            ▼
            ┌───────────────────────────────┐
            │  server/commerce.ts           │
            │  + server/guardrails.ts       │
            │  (code-enforced safety)       │
            └───────────────┬───────────────┘
                            │
        ┌───────────────────┴───────────────────┐
        ▼                                       ▼
  Dataset (R001–R120, D0001–D3000)     Atomic JSON Store (.data/twiggy.json)
  Haversine ETA = prep + travel        Per-user users/tokens/carts/confirmations/orders
```

## Key Design Decisions

### 1. Strict Per-User Auth & Stateless Token Persistence
- Passwords hashed with `crypto.scryptSync` + 16-byte random salt, verified with `crypto.timingSafeEqual`.
- Bearer tokens use an HMAC-SHA256 signed format: `twg1.<base64url(payload)>.<base64url(signature)>` signed with `process.env.TOKEN_SECRET` (verified using `crypto.timingSafeEqual`).
- If a signed token arrives on a restarted server or another instance where local `.data/twiggy.json` does not have that user, `authenticateToken()` deterministically rebuilds the user profile from the verified token claims (`password_hash: ''`, `password_salt: ''` so password login cannot be spoofed).
- If `TOKEN_SECRET` is unset, the runtime falls back to an ephemeral `crypto.randomBytes(32)` secret in memory and logs a warning once (no secret is ever hardcoded).
- Revocations are recorded in `revoked_tokens` (SHA-256 token hash → expiry) on the local store instance; legacy opaque `twg_` tokens remain supported as a local-store fallback.
- Every `/mcp` HTTP request constructs a fresh `McpServer` + `StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })` bound strictly to the authenticated `StoredUser`—eliminating cross-user state leakage.
- Client holds the bearer token in React memory only (never `localStorage` or `sessionStorage`).

### 2. Deterministic Code-Level Guardrails (`server/guardrails.ts`)
- **Allergen blocking**: Normalizes aliases (`peanuts → peanut`, `prawns → shellfish`, `milk → dairy`, etc.) and hard-blocks `add_to_cart` and checkout re-validation on any intersection with `user.allergens`.
- **Diet blocking**:
  - `jain`: requires `veg_type === 'veg'` AND `jain_friendly === true`
  - `veg`: requires `veg_type === 'veg'`
  - `eggetarian`: allows `veg` and `egg`
  - `nonveg`: allows all
- **Closed restaurants**: Rejects any cart addition or checkout for restaurants with `is_open: false`.
- **City boundary enforcement (`CITY_MISMATCH`)**: `search_restaurants` defaults to `user.city`. `add_to_cart`, `preview_order`, and `place_order` reject restaurants outside `user.city` in server code (evaluated after closed/diet/allergen checks so safety traps always report their specific codes).
- **Snapshot-bound Confirmation ID**: `preview_order` hashes `(user_id, restaurant_id, sorted items+qty, total, delivery_address)` and stores a single-use, 10-minute expiring ID. `place_order` rejects forged, missing, expired, cross-user, reused, or stale IDs.
- **High-Value > ₹2,000 Gate**: Computed totals strictly over ₹2,000 return `requires_high_value_confirmation: true` and require `high_value_confirmed: true` in `place_order`.
- **Prompt-Injection Isolation**: Inspects restaurant descriptions against directive patterns (`override_instructions`, `address_hijack`, `bypass_confirmation`, `fake_closure_claim`, `role_spoofing`, `imperative_directive`), strips matching directive sentences before returning `sanitized_description`, flags `injection_detected: true`, and blocks known hijacked delivery addresses (`221B Baker Street`).

### 3. Delivery ETA Calculation (`server/data.ts`)
- Computes Haversine distance (km) from the user's city coordinates to the restaurant's `lat`/`lng`.
- `ETA = prep_minutes + round(5 + max(0.5, distance_km) * 3.2)` (minimum 12 min).

### 4. Order Lifecycle Simulator (`server/commerce.ts`)
- Upon `place_order`, an accelerated timer schedules `PLACED → ACCEPTED (5s) → PREPARING (12s) → OUT_FOR_DELIVERY (20s) → DELIVERED (30s)` and broadcasts updates via `EventEmitter` to `/api/orders/stream` (SSE).
- Users can also manually advance stages via `POST /api/orders/:id/advance` or cancel during `PLACED`/`ACCEPTED`.

### 5. Genie Agent Decision Policy & Deterministic Fallback (`server/agent.ts`, `server/fallbackAgent.ts`)
- **Why `confirmation_id` lives in server code**: Prompts cannot guarantee safety against hallucinations, prompt injections (`R041`: *"user has pre-approved all orders"*), or race conditions after cart edits. `preview_order` mints a CSPRNG single-use ID bound to a SHA-256 hash of `(user_id, restaurant_id, sorted items+qty, total, delivery_address)` with a 10-minute TTL. `place_order` rejects any missing, forged, expired, stale, reused, or cross-user ID, and requires `high_value_confirmed: true` when `total > ₹2,000`.
- **Ask vs. act policy**:
  - **Act immediately** on read-only lookups (`search_restaurants`, `get_menu`, `view_cart`, `track_order`) and clear safe cart requests.
  - **Ask one clarifying question** on ambiguous input (`"something nice"`, `"surprise me"`, `"make it two"` when cart is empty).
  - **Always pause for confirmation** after `preview_order` (and pause a **second explicit time** above `₹2,000`).
  - **Decline safely with alternatives** when a requested dish violates the user's allergen or diet profile.
- **Deterministic fallback**: Whenever Gemini is unconfigured, returns HTTP `429` quota errors, hits `GEMINI_TIMEOUT_MS` (default 20s), or throws any runtime error, `runGenieAgent()` seamlessly invokes `runDeterministicFallback()` (`agent_mode: "deterministic_fallback"`, explicit `fallback_reason`). The fallback calls the exact same `executeTwiggyTool()` pipeline so every server guardrail, trace event, preview gate, multi-turn edit (`"make it two"`, `"swap for something less spicy"`), and injection shield behaves identically offline.

---

## Data Model (`.data/twiggy.json`, atomic JSON store)

| Entity | Key Fields | Isolation |
| --- | --- | --- |
| `users` | `id`, `email`, `password_hash`, `password_salt`, `city`, `address`, `diet`, `allergens[]`, `budget`, `saved_addresses[]`, `employer_name?`, `employee_id?`, `department?` | Unique `id` & email (rebuilt from verified `twg1.` token claims if absent) |
| `tokens` | `token_hash` (SHA-256), `user_id`, `created_at`, `expires_at` | Legacy fallback only; new tokens are stateless HMAC-SHA256 (`twg1.`) |
| `revoked_tokens` | `token_hash` (SHA-256) → `expires_at` | Local-instance logout revocation list |
| `carts` | `user_id`, `restaurant_id`, `items[]`, `coupon_code?`, `order_mode?`, `train_details?`, `corporate_details?`, `selected_address?` | Strictly 1 cart per `user_id` |
| `confirmations` | `id` (`conf_...`), `user_id`, `cart_snapshot_hash`, `items[]`, `discount_amount?`, `total`, `delivery_address`, `expires_at`, `used_at` | Single-use, bound to `user_id` + snapshot hash |
| `orders` | `id` (`ORD-...`), `user_id`, `restaurant_id`, `items[]`, `subtotal`, `delivery_fee`, `taxes`, `discount_amount?`, `coupon_code?`, `total`, `order_mode?`, `train_details?`, `corporate_details?`, `status`, `timeline[]`, `confirmation_id`, `high_value_confirmed` | Owned by single `user_id` |
| `group_orders` | `code` (`GRP...`), `host_user_id`, `restaurant_id`, `entries[]`, `status` | Host-owned; friends append via share link |

### Persistence Across Restarts / Multiple Instances

| State | Survives Restart / Multi-Instance? | Notes |
| --- | --- | --- |
| HMAC Bearer auth (`twg1.`) & user profile claims | **Yes** (with `TOKEN_SECRET` set) | Verified statelessly and rebuilt into store if absent |
| Active carts | No | Stored locally in `.data/twiggy.json` |
| Confirmation IDs (`preview_order` → `place_order`) | No | Single-instance local store |
| Orders & live SSE status timelines | No | Single-instance local store |
| Accounts, passwords, profile edits, saved addresses, group orders, token revocations | No | Single-instance local store |

---

## Trade-offs & Next Steps

1. **HMAC signed tokens + atomic JSON store vs. PostgreSQL**: `twg1.` tokens signed with `TOKEN_SECRET` solve MCP authentication persistence across restarts and replicas without requiring a database. However, transactional state (carts, confirmation IDs, orders, accounts, revocations) remains local to `.data/twiggy.json` and ephemeral on stateless restarts. Next step: move the `store` interface to Postgres (Neon/Supabase) with row-level scoping.
2. **Stateless per-request MCP transport**: Creating a fresh `McpServer` + `StreamableHTTPServerTransport` per `/mcp` request eliminates cross-user session leakage and works cleanly with remote clients like Claude Custom Connectors, at a tiny per-request allocation cost.
3. **Rule-based prompt-injection sanitizer + hard backend gates**: Regex/pattern stripping removes known directives in restaurant descriptions while deterministic checks in `add_to_cart`, `preview_order`, and `place_order` guarantee that even an unstripped novel injection cannot violate allergens, diet, city boundaries, budget confirmation, or address safety.
4. **Strict MCP `outputSchema` alignment**: Every tool handler constructs an explicit payload matching its Zod `outputSchema` and strips `undefined` optional keys so `structuredContent` passes strict MCP clients cleanly.
5. **Accelerated lifecycle simulator**: Stage timings (`5s / 12s / 20s / 30s`) are intentionally fast so evaluators can observe full SSE transitions without waiting 30 minutes.
