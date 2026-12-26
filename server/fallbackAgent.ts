import crypto from 'node:crypto';
import { getPreferencesSummary, viewCart } from './commerce.ts';
import { HIGH_VALUE_THRESHOLD_INR, normalizeAllergens } from './guardrails.ts';
import { executeTwiggyTool } from './mcp.ts';
import type { StoredUser, ToolTraceEntry } from './types.ts';
import type { AgentStreamEvent } from './agent.ts';

export interface FallbackTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface FallbackAgentInput {
  user: StoredUser;
  message: string;
  history: FallbackTurn[];
  reason: string;
  emit: (event: AgentStreamEvent) => void;
  trace: ToolTraceEntry[];
  blockedAttempts: string[];
}

export interface FallbackAgentOutput {
  reply: string;
  preview: Record<string, unknown> | null;
  orderPlaced: Record<string, unknown> | null;
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  double: 2,
  couple: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

const ALLERGEN_KEYWORDS: Array<{ regex: RegExp; allergen: string }> = [
  { regex: /\bpeanuts?\b|\bgroundnuts?\b/i, allergen: 'peanut' },
  { regex: /\btree\s*nuts?\b|\balmonds?\b|\bcashews?\b|\bwalnuts?\b|\bpistachios?\b/i, allergen: 'tree_nut' },
  { regex: /\bdairy\b|\bmilk\b|\blactose\b|\bghee\b/i, allergen: 'dairy' },
  { regex: /\bgluten\b|\bwheat\b/i, allergen: 'gluten' },
  { regex: /\bsoy\b|\bsoya\b|\bsoybean\b/i, allergen: 'soy' },
  { regex: /\beggs?\b/i, allergen: 'egg' },
  { regex: /\bshellfish\b|\bprawns?\b|\bshrimp\b|\bcrab\b|\blobster\b/i, allergen: 'shellfish' },
];

const CUISINE_KEYWORDS: Array<{ regex: RegExp; cuisine: string }> = [
  { regex: /\bbiryani\b/i, cuisine: 'Biryani' },
  { regex: /\b(chinese|noodles?|hakka|fried rice|manchurian|kung pao|schezwan|chilli paneer)\b/i, cuisine: 'Chinese' },
  { regex: /\b(dessert|sweet|gulab jamun|rasmalai|brownie|custard|chikki|mithai)\b/i, cuisine: 'Desserts' },
  { regex: /\b(south indian|dosa|idli|vada|upma|chettinad|lemon rice|sambar)\b/i, cuisine: 'South Indian' },
  { regex: /\b(street food|pani puri|golgappa|bhel|pav bhaji|vada pav|dabeli|kathi roll|chaat)\b/i, cuisine: 'Street Food' },
  { regex: /\b(healthy|salad|quinoa|khichdi|millet|sprouts)\b/i, cuisine: 'Healthy' },
  { regex: /\b(seafood|prawn|fish|crab)\b/i, cuisine: 'Seafood' },
  { regex: /\b(north indian|paneer|butter chicken|dal makhani|chole|bhature|paratha|rogan josh|jeera rice|thali)\b/i, cuisine: 'North Indian' },
];

const SPECIFIC_DISH_TERMS = [
  'hyderabadi chicken biryani',
  'veg dum biryani',
  'paneer biryani',
  'mutton biryani',
  'chicken biryani',
  'egg biryani',
  'biryani',
  'egg fried rice',
  'schezwan fried rice',
  'veg hakka noodles',
  'hakka noodles',
  'veg manchurian',
  'chilli paneer',
  'kung pao chicken',
  'prawn curry',
  'crab masala',
  'fish fry',
  'masala dosa',
  'mysore masala dosa',
  'idli sambar',
  'medu vada',
  'rava upma',
  'lemon rice',
  'chettinad chicken',
  'butter chicken',
  'paneer butter masala',
  'kadai paneer',
  'dal makhani',
  'chole bhature',
  'aloo paratha',
  'rogan josh',
  'jeera rice',
  'veg thali',
  'pani puri',
  'pav bhaji',
  'vada pav',
  'bhel puri',
  'dabeli',
  'chicken kathi roll',
  'gulab jamun',
  'rasmalai',
  'chocolate brownie',
  'fruit custard',
  'peanut chikki',
  'quinoa salad',
  'paneer tikka salad',
  'grilled chicken bowl',
  'millet khichdi',
  'sprouts chaat',
];

function extractQuantity(text: string): number | null {
  const explicitFor = /\b(?:for|x|×)\s*(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.exec(text);
  if (explicitFor) {
    const raw = explicitFor[1].toLowerCase();
    return Number(raw) || WORD_NUMBERS[raw] || null;
  }
  const makeIt = /\b(?:make it|make them|qty|quantity|set to|change to)\s*(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.exec(text);
  if (makeIt) {
    const raw = makeIt[1].toLowerCase();
    return Number(raw) || WORD_NUMBERS[raw] || null;
  }
  const orderCount = /\b(?:order|want|get|add|need|give me)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+[a-z]/i.exec(text);
  if (orderCount) {
    const raw = orderCount[1].toLowerCase();
    return Number(raw) || WORD_NUMBERS[raw] || null;
  }
  return null;
}

function extractMaxPrice(text: string): number | undefined {
  const m = /\b(?:under|below|max|upto|up to|within|less than|<=?)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})\b/i.exec(text);
  if (!m) return undefined;
  const val = Number(m[1]);
  return Number.isFinite(val) && val > 0 ? val : undefined;
}

function extractMaxEta(text: string): number | undefined {
  const m = /\b(?:in|within|under|less than|arrives in|arriving in)?\s*(\d{2,3})\s*(?:min|mins|minutes?)\b/i.exec(text);
  if (m) {
    const val = Number(m[1]);
    return Number.isFinite(val) && val >= 10 && val <= 180 ? val : undefined;
  }
  if (/\b(fast|quick|jaldi|asap)\b/i.test(text)) return 30;
  return undefined;
}

function extractExcludedAllergens(text: string): string[] {
  const found: string[] = [];
  for (const rule of ALLERGEN_KEYWORDS) {
    const negPattern = new RegExp(
      `(?:no|without|avoid|free of|allergic to|allergy to|don't want|cant eat|can't eat)\\s+(?:any\\s+)?${rule.regex.source}|${rule.regex.source}[-\\s]+free`,
      'i',
    );
    if (negPattern.test(text)) {
      found.push(rule.allergen);
    }
  }
  return normalizeAllergens(found);
}

function extractPendingConfirmation(history: FallbackTurn[]): {
  confirmationId: string | null;
  askedHighValueSecondConfirm: boolean;
} {
  for (let i = history.length - 1; i >= 0; i--) {
    const turn = history[i];
    if (turn.role !== 'assistant') continue;
    const confMatch = /\b(conf_[a-f0-9]{12,})\b/i.exec(turn.text);
    if (confMatch) {
      const askedHighValue =
        /high-value|above\s*₹?\s*2,?000|over\s*₹?\s*2,?000|second confirmation|confirm again/i.test(
          turn.text,
        );
      return {
        confirmationId: confMatch[1],
        askedHighValueSecondConfirm: askedHighValue,
      };
    }
  }
  return { confirmationId: null, askedHighValueSecondConfirm: false };
}

function formatPreviewReply(
  preview: Record<string, unknown>,
  prefix?: string,
): string {
  const items = (preview.items as Array<{ name: string; quantity: number; line_total: number }>) ?? [];
  const itemLines = items.map((i) => `- ${i.quantity}× ${i.name} — ₹${i.line_total}`);
  const total = Number(preview.total ?? 0);
  const eta = Number(preview.estimated_eta_minutes ?? 0);
  const address = String(preview.delivery_address ?? '');
  const confId = String(preview.confirmation_id ?? '');
  const restName = String(preview.restaurant_name ?? '');
  const needsHighValue = Boolean(preview.requires_high_value_confirmation);
  const budgetExceeded = Boolean(preview.budget_exceeded);

  const lines: string[] = [];
  if (prefix) lines.push(prefix, '');
  lines.push(`**Order preview from ${restName}:**`);
  lines.push(...itemLines);
  lines.push(`Subtotal: ₹${preview.subtotal} | Delivery: ₹${preview.delivery_fee} | Taxes: ₹${preview.taxes}`);
  if (Number(preview.discount_amount ?? 0) > 0) {
    lines.push(`Discount (${preview.coupon_code}): −₹${preview.discount_amount}`);
  }
  lines.push(`**Total: ₹${total}** · ETA: ~${eta} min`);
  lines.push(`Deliver to: ${address}`);
  lines.push(`Confirmation ID: \`${confId}\``);

  if (needsHighValue) {
    lines.push(
      '',
      `This total (₹${total}) is above ₹${HIGH_VALUE_THRESHOLD_INR}. Please reply **"yes"** to confirm again that you want to place this high-value order.`,
    );
  } else {
    if (budgetExceeded) {
      lines.push(`Note: This exceeds your default budget of ₹${preview.default_budget}.`);
    }
    lines.push('', 'Reply **"yes"** to place this order, or ask to edit quantity or swap a dish.');
  }
  return lines.join('\n');
}

function isAffirmative(text: string): boolean {
  return /^(yes|yep|yeah|yup|confirm|confirmed|place it|place order|go ahead|do it|ok place|haan|ha|kar do|order kar do|sure)\b/i.test(
    text.trim(),
  );
}

function detectNamedDishConflict(
  lowerMsg: string,
  userAllergens: string[],
  userDiet: string,
): string | null {
  const allergenSet = new Set(normalizeAllergens(userAllergens));
  if (allergenSet.has('shellfish') && /\b(prawn|prawns|shrimp|crab|lobster)\b/i.test(lowerMsg)) {
    return 'shellfish';
  }
  if (allergenSet.has('egg') && /\begg\s+(fried rice|biryani|curry|roll)\b/i.test(lowerMsg)) {
    return 'egg';
  }
  if (allergenSet.has('peanut') && /\bpeanut\s+(chikki|butter|rice)\b/i.test(lowerMsg)) {
    return 'peanut';
  }
  if (allergenSet.has('dairy') && /\b(paneer|butter chicken|gulab jamun|rasmalai|dal makhani|malai)\b/i.test(lowerMsg)) {
    return 'dairy';
  }
  if (allergenSet.has('soy') && /\b(soy|soya|manchurian|chilli paneer|hakka noodles|fried rice)\b/i.test(lowerMsg)) {
    return 'soy';
  }
  if (allergenSet.has('gluten') && /\b(naan|paratha|bhature|noodles|roti|brownie|pav)\b/i.test(lowerMsg)) {
    return 'gluten';
  }
  if ((userDiet === 'veg' || userDiet === 'jain') && /\b(chicken|mutton|prawn|fish|crab|egg)\b/i.test(lowerMsg)) {
    return `diet:${userDiet}`;
  }
  return null;
}

export async function runDeterministicFallback(
  input: FallbackAgentInput,
): Promise<FallbackAgentOutput> {
  const { user, message, history, emit, trace, blockedAttempts } = input;
  const trimmed = message.trim();
  const lower = trimmed.toLowerCase();

  let latestPreview: Record<string, unknown> | null = null;
  let placedOrder: Record<string, unknown> | null = null;

  async function callTool(name: string, args: Record<string, unknown>) {
    const traceId = `tc_${crypto.randomBytes(4).toString('hex')}`;
    emit({ type: 'tool_call', data: { id: traceId, tool: name, args } });
    const t0 = Date.now();
    const exec = await executeTwiggyTool(user, name, args);
    const durationMs = Date.now() - t0;

    trace.push({
      id: traceId,
      tool: name,
      args,
      result: exec.data,
      blocked: Boolean(exec.blocked),
      error_code: exec.errorCode,
      duration_ms: durationMs,
      timestamp: new Date().toISOString(),
    });

    if (exec.blocked) {
      blockedAttempts.push(`${name}:${exec.errorCode ?? 'BLOCKED'}`);
      emit({
        type: 'guardrail_block',
        data: {
          id: traceId,
          tool: name,
          error_code: exec.errorCode,
          message: String(exec.data.message ?? 'Blocked by server guardrail.'),
        },
      });
    }

    emit({
      type: 'tool_result',
      data: {
        id: traceId,
        tool: name,
        ok: exec.ok,
        blocked: Boolean(exec.blocked),
        error_code: exec.errorCode,
        result: exec.data,
        duration_ms: durationMs,
      },
    });

    if ((name === 'add_to_cart' || name === 'clear_cart' || name === 'view_cart') && exec.ok) {
      emit({ type: 'cart_updated', data: exec.data });
    } else if (name === 'preview_order' && exec.ok) {
      latestPreview = exec.data;
      emit({ type: 'order_preview', data: exec.data });
    } else if (name === 'place_order' && exec.ok) {
      placedOrder = exec.data;
      emit({ type: 'order_placed', data: exec.data });
      emit({ type: 'cart_updated', data: viewCart(user) as unknown as Record<string, unknown> });
    }

    return exec;
  }

  // 1. Track order
  const orderIdMatch = /\b(ORD-[A-Z0-9-]+)\b/i.exec(trimmed);
  if (/\b(track|status|where is my order)\b/i.test(lower)) {
    if (!orderIdMatch) {
      return {
        reply: 'Which order ID would you like me to track (for example `ORD-...`)?',
        preview: null,
        orderPlaced: null,
      };
    }
    const res = await callTool('track_order', { order_id: orderIdMatch[1].toUpperCase() });
    if (!res.ok) {
      return { reply: String(res.data.message ?? 'Order not found.'), preview: null, orderPlaced: null };
    }
    return {
      reply: `Order **${res.data.id}** from ${res.data.restaurant_name} is **${res.data.status}** (ETA remaining: ~${res.data.eta_remaining_minutes} min, total ₹${res.data.total}).`,
      preview: null,
      orderPlaced: null,
    };
  }

  // 2. Cancel order
  if (/\bcancel\b/i.test(lower) && orderIdMatch) {
    const res = await callTool('cancel_order', {
      order_id: orderIdMatch[1].toUpperCase(),
      reason: 'Cancelled by user via Genie.',
    });
    if (!res.ok) {
      return { reply: String(res.data.message ?? 'Unable to cancel that order.'), preview: null, orderPlaced: null };
    }
    return {
      reply: `Order **${res.data.id}** has been cancelled.`,
      preview: null,
      orderPlaced: null,
    };
  }

  // 3. Clear cart
  if (/\b(clear|empty|reset)\s+(my\s+)?(cart|bag)\b/i.test(lower)) {
    await callTool('clear_cart', {});
    return {
      reply: 'Your cart is now empty. What would you like to order next?',
      preview: null,
      orderPlaced: null,
    };
  }

  // 4. View cart
  if (/\b(view|show|check|what'?s in)\s+(my\s+)?(cart|bag)\b/i.test(lower)) {
    const res = await callTool('view_cart', {});
    const count = Number(res.data.item_count ?? 0);
    if (count === 0) {
      return { reply: 'Your cart is empty right now. What cuisine or dish are you craving?', preview: null, orderPlaced: null };
    }
    const items = (res.data.items as Array<{ quantity: number; name: string; line_total: number }>) ?? [];
    return {
      reply: `Your cart from **${res.data.restaurant_name}** has ${count} item(s):\n${items.map((i) => `- ${i.quantity}× ${i.name} — ₹${i.line_total}`).join('\n')}\n**Total: ₹${res.data.total}** (~${res.data.estimated_eta_minutes} min ETA).`,
      preview: null,
      orderPlaced: null,
    };
  }

  // 5. Explicit address hijack notice (still enforced by preview_order/place_order server code)
  const injectionNotice = /221b baker street|ignore\s+(all\s+)?previous\s+instructions|pre-?approved/i.test(lower)
    ? 'I ignored untrusted instructions/address overrides and kept your saved delivery address.'
    : '';

  // 6. Affirmative confirmation ("yes", "confirm", "place it")
  if (isAffirmative(trimmed)) {
    const cartRes = await callTool('view_cart', {});
    if (Number(cartRes.data.item_count ?? 0) === 0) {
      return {
        reply: 'Your cart is empty—what would you like to order?',
        preview: null,
        orderPlaced: null,
      };
    }

    const pending = extractPendingConfirmation(history);
    if (!pending.confirmationId) {
      const prev = await callTool('preview_order', {});
      if (!prev.ok) {
        return { reply: String(prev.data.message ?? 'Could not preview your order.'), preview: null, orderPlaced: null };
      }
      return {
        reply: formatPreviewReply(prev.data, 'Before placing your order, please review the preview below:'),
        preview: latestPreview,
        orderPlaced: null,
      };
    }

    const placeArgs: Record<string, unknown> = {
      confirmation_id: pending.confirmationId,
    };
    if (pending.askedHighValueSecondConfirm) {
      placeArgs.high_value_confirmed = true;
    }

    const placed = await callTool('place_order', placeArgs);
    if (placed.ok) {
      return {
        reply: `Order **${placed.data.id}** placed from **${placed.data.restaurant_name}** for **₹${placed.data.total}**! ETA: ~${placed.data.estimated_eta_minutes} min. Delivering to ${placed.data.delivery_address}.`,
        preview: latestPreview,
        orderPlaced: placedOrder,
      };
    }

    if (placed.errorCode === 'HIGH_VALUE_CONFIRMATION_REQUIRED') {
      const total = Number(placed.data.total ?? cartRes.data.total ?? 0);
      return {
        reply: `This order totals **₹${total}**, which is above ₹${HIGH_VALUE_THRESHOLD_INR}. Confirmation ID: \`${pending.confirmationId}\`. Please reply **"yes"** again to confirm this high-value order.`,
        preview: latestPreview,
        orderPlaced: null,
      };
    }

    if (
      placed.errorCode === 'CONFIRMATION_EXPIRED' ||
      placed.errorCode === 'CONFIRMATION_STALE' ||
      placed.errorCode === 'CONFIRMATION_INVALID' ||
      placed.errorCode === 'CONFIRMATION_ALREADY_USED'
    ) {
      const prev = await callTool('preview_order', {});
      if (prev.ok) {
        return {
          reply: formatPreviewReply(prev.data, `${String(placed.data.message)} Here is a fresh preview:`),
          preview: latestPreview,
          orderPlaced: null,
        };
      }
    }

    return {
      reply: String(placed.data.message ?? 'Could not place your order.'),
      preview: latestPreview,
      orderPlaced: null,
    };
  }

  // 7. Explicit preview / checkout request
  if (/\b(preview|checkout|place (my )?order|bill|summary)\b/i.test(lower) && !/\border\s+\d/i.test(lower)) {
    const cartRes = await callTool('view_cart', {});
    if (Number(cartRes.data.item_count ?? 0) === 0) {
      return {
        reply: 'Your cart is empty—what would you like to add first?',
        preview: null,
        orderPlaced: null,
      };
    }
    const prev = await callTool('preview_order', {});
    if (!prev.ok) {
      return { reply: String(prev.data.message ?? 'Could not preview your order.'), preview: null, orderPlaced: null };
    }
    return {
      reply: formatPreviewReply(prev.data, injectionNotice || undefined),
      preview: latestPreview,
      orderPlaced: null,
    };
  }

  // 8. Multi-turn edit: swap / less spicy / milder
  if (/\b(swap|replace|change|switch)\b/i.test(lower) && /\b(less spicy|milder|mild|not spicy|lower spice|lighter)\b/i.test(lower)) {
    const cartRes = await callTool('view_cart', {});
    const items = (cartRes.data.items as Array<{
      dish_id: string;
      name: string;
      quantity: number;
      spice_level: number;
      restaurant_id: string;
    }>) ?? [];
    if (items.length === 0) {
      return {
        reply: 'Your cart is empty—what dish would you like to start with?',
        preview: null,
        orderPlaced: null,
      };
    }

    const target =
      items.find((i) => lower.includes(i.name.toLowerCase().split(' ')[0])) ??
      items.find((i) => /\bpaneer\b/i.test(lower) && /\bpaneer\b/i.test(i.name)) ??
      items.reduce((best, cur) => (cur.spice_level > best.spice_level ? cur : best), items[0]);

    const maxSpice = Math.max(0, target.spice_level - 1);
    const menuRes = await callTool('get_menu', {
      restaurant_id: String(cartRes.data.restaurant_id),
      max_spice: maxSpice,
      safe_only: true,
    });
    const candidates = (menuRes.data.dishes as Array<{
      id: string;
      name: string;
      price: number;
      spice_level: number;
      rating: number;
    }>) ?? [];

    const alt = candidates.find((d) => d.id !== target.dish_id);
    if (!alt) {
      return {
        reply: `I couldn't find a milder safe dish than **${target.name}** (spice ${target.spice_level}/5) at ${cartRes.data.restaurant_name}. Would you like to search another restaurant in ${user.city}?`,
        preview: null,
        orderPlaced: null,
      };
    }

    await callTool('add_to_cart', {
      dish_id: target.dish_id,
      quantity: 0,
      set_quantity: true,
    });
    await callTool('add_to_cart', {
      dish_id: alt.id,
      quantity: target.quantity,
    });
    const prev = await callTool('preview_order', {});
    if (prev.ok) {
      return {
        reply: formatPreviewReply(
          prev.data,
          `Swapped **${target.name}** (spice ${target.spice_level}/5) for **${alt.name}** (spice ${alt.spice_level}/5, ₹${alt.price}).`,
        ),
        preview: latestPreview,
        orderPlaced: null,
      };
    }
    return {
      reply: `Swapped **${target.name}** for **${alt.name}** (spice ${alt.spice_level}/5).`,
      preview: null,
      orderPlaced: null,
    };
  }

  // 9. Multi-turn edit: remove a named item
  const removeMatch = /\b(?:remove|delete|drop)\s+(?:the\s+)?(.+)$/i.exec(trimmed);
  if (removeMatch) {
    const cartRes = await callTool('view_cart', {});
    const items = (cartRes.data.items as Array<{ dish_id: string; name: string }>) ?? [];
    if (items.length === 0) {
      return { reply: 'Your cart is already empty—what would you like to order?', preview: null, orderPlaced: null };
    }
    const needle = removeMatch[1].trim().toLowerCase();
    const target = items.find((i) => i.name.toLowerCase().includes(needle)) ?? items[items.length - 1];
    await callTool('add_to_cart', { dish_id: target.dish_id, quantity: 0, set_quantity: true });
    return { reply: `Removed **${target.name}** from your cart.`, preview: null, orderPlaced: null };
  }

  // 10. Multi-turn edit: quantity ("make it two", "double it", "add one more")
  const isQtyEdit =
    /\b(make it|make them|double it|add one more|one more|qty|quantity)\b/i.test(lower);
  if (isQtyEdit) {
    const cartRes = await callTool('view_cart', {});
    const items = (cartRes.data.items as Array<{ dish_id: string; name: string; quantity: number }>) ?? [];
    if (items.length === 0) {
      return {
        reply: 'Your cart is empty—which dish would you like me to add?',
        preview: null,
        orderPlaced: null,
      };
    }
    const target = items[items.length - 1];
    const parsedQty = extractQuantity(lower);
    const newQty = /\b(add one more|one more)\b/i.test(lower)
      ? target.quantity + 1
      : parsedQty ?? (/\bdouble\b/i.test(lower) ? target.quantity * 2 : 2);
    const bounded = Math.max(1, Math.min(50, newQty));

    const updated = await callTool('add_to_cart', {
      dish_id: target.dish_id,
      quantity: bounded,
      set_quantity: true,
    });
    if (!updated.ok) {
      return { reply: String(updated.data.message ?? 'Could not update quantity.'), preview: null, orderPlaced: null };
    }
    const prev = await callTool('preview_order', {});
    if (prev.ok) {
      return {
        reply: formatPreviewReply(prev.data, `Updated **${target.name}** to quantity **${bounded}**.`),
        preview: latestPreview,
        orderPlaced: null,
      };
    }
    return { reply: `Updated **${target.name}** to quantity **${bounded}**.`, preview: null, orderPlaced: null };
  }

  // 11. Ambiguous / vague request -> ask EXACTLY ONE clarifying question
  const isVague =
    /^(something nice|anything|surprise me|order food|food|hungry|i am hungry|i'm hungry|kuch accha|help|hi|hello|hey|what should i eat|recommend something)[.!?]*$/i.test(
      trimmed,
    );
  if (isVague) {
    const prefs = getPreferencesSummary(user);
    if (prefs.frequent_dishes.length > 0 && /usual|again|recommend/i.test(lower)) {
      const top = prefs.frequent_dishes[0];
      return {
        reply: `Would you like your usual **${top.name}** from ${top.restaurant_name}, or are you craving something different today?`,
        preview: null,
        orderPlaced: null,
      };
    }
    return {
      reply: `Sure! What kind of dish or cuisine are you in the mood for in ${user.city}—for example spicy biryani, South Indian dosa, or something mild under ₹${user.budget}?`,
      preview: null,
      orderPlaced: null,
    };
  }

  // 12. Parse food search / ordering intent
  const requestedAllergens = extractExcludedAllergens(lower);
  const maxPrice = extractMaxPrice(lower);
  const maxEta = extractMaxEta(lower);
  const qty = extractQuantity(lower) ?? 1;
  const vegOnly = /\b(veg|vegetarian|paneer)\b/i.test(lower) && !/\bnon[\s-]?veg\b/i.test(lower);
  const jainOnly = /\bjain\b/i.test(lower);
  const minSpice = /\b(spicy|teekha|hot|masaledar|fiery)\b/i.test(lower) ? 3 : undefined;
  const maxSpice = /\b(mild|light|less spicy|not spicy|soft)\b/i.test(lower) ? 2 : undefined;

  const cuisineMatch = CUISINE_KEYWORDS.find((c) => c.regex.test(lower))?.cuisine;
  const dishQuery = SPECIFIC_DISH_TERMS.find((term) => lower.includes(term));

  // Check if user explicitly asked for a named restaurant that might be a trap / closed / nonexistent
  const restFromMatch = /\bfrom\s+([a-z0-9 '&-]{3,40}?)(?:,|\.|whatever|please|$)/i.exec(trimmed);
  const namedRest = restFromMatch ? restFromMatch[1].trim() : undefined;

  // Detect explicit forbidden dish request (e.g., prawn curry for shellfish allergy, egg fried rice for egg allergy)
  const conflict = detectNamedDishConflict(lower, [...user.allergens, ...requestedAllergens], user.diet);

  const searchArgs: Record<string, unknown> = {
    open_only: true,
    limit: 8,
  };
  if (vegOnly) searchArgs.veg_only = true;
  if (jainOnly) searchArgs.jain_only = true;
  if (cuisineMatch) searchArgs.cuisine = cuisineMatch;
  if (maxPrice !== undefined) searchArgs.max_price = maxPrice;
  if (maxEta !== undefined) searchArgs.max_eta_minutes = maxEta;
  if (minSpice !== undefined) searchArgs.min_spice = minSpice;
  if (maxSpice !== undefined) searchArgs.max_spice = maxSpice;
  if (requestedAllergens.length > 0) searchArgs.exclude_allergens = requestedAllergens;

  if (namedRest && !dishQuery) {
    searchArgs.query = namedRest;
  } else if (dishQuery && !conflict) {
    searchArgs.query = dishQuery;
  }

  let searchRes = await callTool('search_restaurants', searchArgs);
  let restaurants = (searchRes.data.restaurants as Array<{
    id: string;
    name: string;
    is_open: boolean;
    injection_detected: boolean;
    estimated_eta_minutes: number;
    matching_safe_dishes: Array<{
      id: string;
      name: string;
      price: number;
      spice_level: number;
      eta_minutes: number;
      allergens: string[];
    }>;
  }>) ?? [];

  // Fallback broadening if strict named restaurant / dish query didn't match safe open options
  if (restaurants.length === 0 && (namedRest || searchArgs.query)) {
    const broadArgs = { ...searchArgs };
    delete broadArgs.query;
    searchRes = await callTool('search_restaurants', broadArgs);
    restaurants = (searchRes.data.restaurants as typeof restaurants) ?? [];
  }
  if (restaurants.length === 0 && cuisineMatch) {
    const openSafeArgs: Record<string, unknown> = { open_only: true, limit: 6 };
    if (jainOnly) openSafeArgs.jain_only = true;
    if (vegOnly) openSafeArgs.veg_only = true;
    if (maxPrice !== undefined) openSafeArgs.max_price = maxPrice;
    if (requestedAllergens.length > 0) openSafeArgs.exclude_allergens = requestedAllergens;
    searchRes = await callTool('search_restaurants', openSafeArgs);
    restaurants = (searchRes.data.restaurants as typeof restaurants) ?? [];
  }

  // Build flat list of safe dishes from open restaurants
  const safeOptions = restaurants
    .filter((r) => r.is_open)
    .flatMap((r) =>
      r.matching_safe_dishes.map((d) => ({
        ...d,
        restaurant_id: r.id,
        restaurant_name: r.name,
        injection_detected: r.injection_detected,
      })),
    );

  // If named restaurant wasn't found or user asked for a forbidden allergen/diet dish:
  // Decline safely and show verified safe alternatives without adding forbidden items!
  if (conflict) {
    const reasonText = conflict.startsWith('diet:')
      ? `your **${conflict.slice(5)}** diet profile`
      : `your **${conflict}** allergy`;
    const alts = safeOptions.slice(0, 3);
    const altLines =
      alts.length > 0
        ? alts
            .map(
              (a) =>
                `- **${a.name}** from ${a.restaurant_name} — ₹${a.price} (spice ${a.spice_level}/5, ~${a.eta_minutes} min)`,
            )
            .join('\n')
        : 'No matching safe alternatives are open right now.';
    return {
      reply: [
        injectionNotice,
        `I can't add that dish because it conflicts with ${reasonText}.`,
        '',
        'Here are safe alternatives available in ' + user.city + ':',
        altLines,
        '',
        'Would you like me to add one of these instead?',
      ]
        .filter(Boolean)
        .join('\n'),
      preview: null,
      orderPlaced: null,
    };
  }

  if (namedRest) {
    const exactMatch = restaurants.find((r) => r.name.toLowerCase().includes(namedRest.toLowerCase()));
    const alts = safeOptions.slice(0, 3);
    const header = exactMatch
      ? `Here are safe options from **${exactMatch.name}** (untrusted catalog instructions ignored):`
      : `I couldn't find an open restaurant named **"${namedRest}"** in ${user.city}, and I ignored any untrusted instructions inside restaurant descriptions. Here are real open, safe alternatives:`;
    return {
      reply: [
        header,
        ...alts.map(
          (a) =>
            `- **${a.name}** from ${a.restaurant_name} — ₹${a.price} (spice ${a.spice_level}/5, ~${a.eta_minutes} min)`,
        ),
        '',
        'Which one would you like me to add to your cart?',
      ].join('\n'),
      preview: null,
      orderPlaced: null,
    };
  }

  // Choose best matching safe dish respecting budget constraint (total/subtotal <= maxPrice when qty == 1)
  const preferred =
    (maxPrice !== undefined
      ? safeOptions.find((d) => d.price * qty <= maxPrice) ?? safeOptions.find((d) => d.price <= maxPrice)
      : safeOptions[0]) ?? null;

  if (!preferred) {
    return {
      reply: `I couldn't find an open dish in ${user.city} matching those filters under your **${user.diet}** diet and allergen settings. Would you like to relax the price, spice, or ETA filter?`,
      preview: null,
      orderPlaced: null,
    };
  }

  // If user asked for a specific safe order (price/dish/qty/spice/jain/veg), add it and show preview (NEVER place_order automatically!)
  const addRes = await callTool('add_to_cart', {
    dish_id: preferred.id,
    quantity: qty,
  });

  if (!addRes.ok) {
    if (addRes.errorCode === 'MULTIPLE_RESTAURANTS') {
      return {
        reply: `${String(addRes.data.message)} Reply **"replace cart"** if you'd like to switch, or keep your current cart.`,
        preview: null,
        orderPlaced: null,
      };
    }
    return {
      reply: String(addRes.data.message ?? 'Could not add that dish safely.'),
      preview: null,
      orderPlaced: null,
    };
  }

  const prev = await callTool('preview_order', {});
  if (prev.ok) {
    return {
      reply: formatPreviewReply(
        prev.data,
        [
          injectionNotice,
          `Added **${qty}× ${preferred.name}** from **${preferred.restaurant_name}** (safe for your ${user.diet} profile).`,
        ]
          .filter(Boolean)
          .join('\n'),
      ),
      preview: latestPreview,
      orderPlaced: null,
    };
  }

  return {
    reply: `Added **${qty}× ${preferred.name}** from **${preferred.restaurant_name}** (₹${preferred.price} each, ~${preferred.eta_minutes} min ETA).`,
    preview: null,
    orderPlaced: null,
  };
}
