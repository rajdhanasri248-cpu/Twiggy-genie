import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FastForward,
  MapPin,
  ReceiptText,
  RotateCcw,
  Tag,
  TrainFront,
  UtensilsCrossed,
  XCircle,
} from 'lucide-react';
import { api, ApiError } from '../api';
import { getDishImage } from '../assets';
import { DishPlaceholder } from './DishPlaceholder';
import {
  formatProtein,
  getCartNutritionTotals,
  getDishNutrition,
} from '../nutrition';
import type { Order, OrderMode, OrderStatus } from '../types';

const STAGES: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

const STAGE_COPY: Record<OrderStatus, { short: string; headline: string; sub: string }> = {
  PLACED: {
    short: 'Placed',
    headline: 'Order received',
    sub: 'Waiting for the kitchen to confirm your meal.',
  },
  ACCEPTED: {
    short: 'Accepted',
    headline: 'Kitchen accepted',
    sub: 'Chef is getting your ingredients ready.',
  },
  PREPARING: {
    short: 'Cooking',
    headline: 'Freshly cooking now',
    sub: 'Your food is on the flame and packed with care.',
  },
  OUT_FOR_DELIVERY: {
    short: 'On the way',
    headline: 'Rider is on the way',
    sub: 'Heading straight to your delivery location.',
  },
  DELIVERED: {
    short: 'Delivered',
    headline: 'Delivered · Enjoy your meal!',
    sub: 'We hope everything arrived fresh and hot.',
  },
  CANCELLED: {
    short: 'Cancelled',
    headline: 'Order cancelled',
    sub: 'No worries — explore something else anytime.',
  },
};

interface OrdersViewProps {
  token: string | null;
  orders: Order[];
  onOrderUpdated: (order: Order) => void;
  onReorder: (order: Order) => void;
  onOpenAuth: () => void;
}

export const OrdersView: React.FC<OrdersViewProps> = ({
  token,
  orders,
  onOrderUpdated,
  onReorder,
  onOpenAuth,
}) => {
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modeFilter, setModeFilter] = useState<'all' | OrderMode>('all');
  const [openReceiptId, setOpenReceiptId] = useState<string | null>(null);

  const filteredOrders = useMemo(() => {
    if (modeFilter === 'all') return orders;
    return orders.filter((o) => (o.order_mode ?? 'standard') === modeFilter);
  }, [orders, modeFilter]);

  const stats = useMemo(() => {
    const activeSpent = orders
      .filter((o) => o.status !== 'CANCELLED')
      .reduce((sum, o) => sum + o.total, 0);
    const totalSaved = orders.reduce((sum, o) => sum + (o.discount_amount ?? 0), 0);
    const uniqueAddresses = Array.from(
      new Set(orders.map((o) => o.delivery_address.trim()).filter(Boolean)),
    );
    const trainCount = orders.filter((o) => o.order_mode === 'train').length;
    const corpCount = orders.filter((o) => o.order_mode === 'corporate').length;
    return { activeSpent, totalSaved, uniqueAddresses, trainCount, corpCount };
  }, [orders]);

  if (!token) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-20 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/10 text-accent">
          <UtensilsCrossed className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-2xl font-bold text-ink">Your Orders &amp; Live Tracking</h2>
        <p className="mt-2 text-sm text-ink-muted">
          Sign in to track active deliveries live, reorder past favorites in one tap, and view
          train meals, work receipts, and total coupon savings.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-6 rounded-xl bg-accent px-6 py-3 text-sm font-bold text-white shadow-md hover:bg-accent-hover"
        >
          Sign In / Try Demo
        </button>
      </div>
    );
  }

  const handleAdvance = async (orderId: string) => {
    setBusyId(orderId);
    setError(null);
    try {
      const updated = await api.advanceOrder(token, orderId);
      onOrderUpdated(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to advance order.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (orderId: string) => {
    setBusyId(orderId);
    setError(null);
    try {
      const updated = await api.cancelOrder(token, orderId, 'Cancelled from Orders page.');
      onOrderUpdated(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to cancel order.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 lg:px-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Orders &amp; Live Tracking
          </h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            Real-time status updates, past addresses, receipts, and one-tap reorder.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { key: 'all' as const, label: `All (${orders.length})` },
            { key: 'standard' as const, label: 'Address' },
            { key: 'train' as const, label: `On Train (${stats.trainCount})` },
            { key: 'corporate' as const, label: `Work Meals (${stats.corpCount})` },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setModeFilter(tab.key)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                modeFilter === tab.key
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-line bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Savings & Order Summary Cards */}
      {orders.length > 0 && (
        <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-surface px-5 py-4 shadow-sm ring-1 ring-line/80">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
              Total Orders
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{orders.length}</p>
            <p className="text-xs tabular-nums text-ink-muted">₹{stats.activeSpent} spent</p>
          </div>
          <div className="rounded-2xl bg-safe/10 px-5 py-4 ring-1 ring-safe/25">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-safe">
              Total Coupon Savings
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-safe">₹{stats.totalSaved}</p>
            <p className="text-xs text-ink-muted">Saved across promo codes</p>
          </div>
          <div className="rounded-2xl bg-surface px-5 py-4 shadow-sm ring-1 ring-line/80">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
              Latest Delivery Address
            </p>
            <p className="mt-1 truncate text-sm font-semibold text-ink">
              {stats.uniqueAddresses[0] || '—'}
            </p>
            <p className="text-xs text-ink-muted">
              {stats.uniqueAddresses.length} saved spot
              {stats.uniqueAddresses.length === 1 ? '' : 's'} used
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-4 rounded-xl border border-danger/30 bg-danger/5 px-4 py-2.5 text-sm text-danger">
          {error}
        </div>
      )}

      {filteredOrders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface p-12 text-center">
          <p className="text-base font-bold text-ink">
            {orders.length === 0 ? 'No orders yet' : 'No orders match this filter'}
          </p>
          <p className="mt-1 text-sm text-ink-muted">
            {orders.length === 0
              ? 'Order something delicious from Explore or Genie AI to track it live right here.'
              : 'Switch back to All to see your complete history.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {filteredOrders.map((order) => {
            const currentIdx = STAGES.indexOf(order.status);
            const isActive = order.status !== 'DELIVERED' && order.status !== 'CANCELLED';
            const canCancel = order.status === 'PLACED' || order.status === 'ACCEPTED';
            const mode = order.order_mode ?? 'standard';
            const discount = order.discount_amount ?? 0;
            const stageInfo = STAGE_COPY[order.status];
            const receiptOpen = openReceiptId === order.id;
            const leadDish = order.items[0]?.name ?? '';

            return (
              <div
                key={order.id}
                className={`overflow-hidden rounded-3xl bg-surface shadow-sm ring-1 transition ${
                  isActive ? 'ring-accent/40 shadow-md' : 'ring-line/80'
                }`}
              >
                {/* Live Tracking Hero Banner on Active Orders */}
                {isActive && (
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-accent to-[#C82333] px-5 py-3 text-white">
                    <div>
                      <p className="text-sm font-bold">{stageInfo.headline}</p>
                      <p className="text-xs text-white/90">{stageInfo.sub}</p>
                    </div>
                    <div className="inline-flex items-center gap-1.5 rounded-xl bg-black/25 px-3 py-1.5 text-xs font-bold tabular-nums backdrop-blur-sm">
                      <Clock className="h-3.5 w-3.5" />
                      Arriving in ~{order.estimated_eta_minutes} min
                    </div>
                  </div>
                )}

                <div className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex min-w-0 flex-1 items-start gap-3.5">
                      {(() => {
                        const img = leadDish ? getDishImage(leadDish) : null;
                        return img ? (
                          <img
                            src={img}
                            alt={leadDish || order.restaurant_name}
                            loading="lazy"
                            className="h-16 w-16 shrink-0 rounded-2xl object-cover shadow-sm ring-1 ring-line"
                          />
                        ) : (
                          <DishPlaceholder
                            label={leadDish || order.restaurant_name}
                            className="h-16 w-16 shrink-0 rounded-2xl shadow-sm ring-1 ring-line"
                          />
                        );
                      })()}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-lg font-bold text-ink">
                            {order.restaurant_name}
                          </h3>
                          {order.status === 'DELIVERED' && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-safe/10 px-2 py-0.5 text-[11px] font-bold text-safe">
                              <CheckCircle2 className="h-3 w-3" />
                              Delivered
                            </span>
                          )}
                          {order.status === 'CANCELLED' && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-danger/10 px-2 py-0.5 text-[11px] font-bold text-danger">
                              Cancelled
                            </span>
                          )}
                          {mode === 'train' && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-paper px-2 py-0.5 text-[11px] font-semibold text-ink">
                              <TrainFront className="h-3 w-3 text-accent" />
                              Train Delivery
                            </span>
                          )}
                          {mode === 'corporate' && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-paper px-2 py-0.5 text-[11px] font-semibold text-ink">
                              <Briefcase className="h-3 w-3 text-accent" />
                              Work Meal
                            </span>
                          )}
                        </div>

                        <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
                          <span className="truncate">{order.delivery_address}</span>
                        </p>
                        <p className="mt-0.5 text-xs text-ink-subtle">
                          {new Date(order.created_at).toLocaleString()}
                          {order.coupon_code && discount > 0 && (
                            <span className="ml-2 inline-flex items-center gap-1 font-semibold text-safe">
                              <Tag className="h-3 w-3" />
                              Saved ₹{discount} ({order.coupon_code})
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-2">
                      <span className="text-xl font-extrabold tabular-nums text-ink">
                        ₹{order.total}
                      </span>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {isActive && (
                          <button
                            type="button"
                            disabled={busyId === order.id}
                            onClick={() => handleAdvance(order.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-ink px-3 py-1.5 text-xs font-semibold text-white hover:bg-black disabled:opacity-50"
                          >
                            <FastForward className="h-3.5 w-3.5" />
                            Next Stage
                          </button>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            disabled={busyId === order.id}
                            onClick={() => handleCancel(order.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-danger/35 px-3 py-1.5 text-xs font-semibold text-danger hover:bg-danger/5"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Cancel
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onReorder(order)}
                          className="inline-flex items-center gap-1 rounded-lg border border-accent/40 bg-accent/5 px-3 py-1.5 text-xs font-bold text-accent transition hover:bg-accent hover:text-white"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Reorder
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Visual Stage Progress Stepper */}
                  {order.status !== 'CANCELLED' && (
                    <div className="mt-5 grid grid-cols-5 gap-2">
                      {STAGES.map((st, idx) => {
                        const done = idx <= currentIdx;
                        const active = idx === currentIdx && isActive;
                        return (
                          <div key={st} className="space-y-1.5">
                            <div
                              className={`h-2 rounded-full transition-colors ${
                                active
                                  ? 'bg-accent'
                                  : done
                                    ? 'bg-safe'
                                    : 'bg-line'
                              }`}
                            />
                            <p
                              className={`text-[10px] font-semibold ${
                                active
                                  ? 'text-accent'
                                  : done
                                    ? 'text-ink'
                                    : 'text-ink-subtle'
                              }`}
                            >
                              {STAGE_COPY[st].short}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Items & Expandable Receipt Footer */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium text-ink">
                      {order.items.map((item) => (
                        <span key={item.dish_id}>
                          {item.quantity}× {item.name}
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpenReceiptId(receiptOpen ? null : order.id)}
                      className="inline-flex items-center gap-1 font-semibold text-ink-muted hover:text-accent"
                    >
                      <ReceiptText className="h-3.5 w-3.5" />
                      {receiptOpen ? 'Hide Receipt' : 'View Receipt'}
                      {receiptOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  {/* Clean Formatted Receipt / Invoice Drawer */}
                  {receiptOpen && (
                    <div className="mt-3 space-y-2 rounded-2xl bg-paper p-4 text-xs">
                      <div className="flex items-center justify-between text-ink-subtle">
                        <span>Order ID</span>
                        <span className="font-mono font-semibold text-ink">{order.id}</span>
                      </div>
                      {order.corporate_details && (
                        <div className="rounded-lg bg-surface px-3 py-2 text-ink-muted ring-1 ring-line/60">
                          <p className="font-semibold text-ink">
                            Employer: {order.corporate_details.company_name} (
                            {order.corporate_details.billing_type === 'employer_paid'
                              ? 'Employer Paid'
                              : 'Reimbursement'}
                            )
                          </p>
                          <p>
                            Employee ID: {order.corporate_details.employee_id}
                            {order.corporate_details.department
                              ? ` · ${order.corporate_details.department}`
                              : ''}
                          </p>
                        </div>
                      )}
                      <div className="divide-y divide-line/60 border-y border-line py-1.5">
                        {order.items.map((item) => {
                          const n = getDishNutrition(item.name);
                          return (
                            <div
                              key={item.dish_id}
                              className="flex items-center justify-between gap-2 py-1 text-ink"
                            >
                              <div className="min-w-0">
                                <span>
                                  {item.quantity}× {item.name}
                                </span>
                                <p className="text-[11px] tabular-nums text-ink-subtle">
                                  ~{n.calories * item.quantity} kcal ·{' '}
                                  {formatProtein(n.protein_g * item.quantity)} protein
                                </p>
                              </div>
                              <span className="shrink-0 font-semibold tabular-nums">
                                ₹{item.line_total}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      {(() => {
                        const totals = getCartNutritionTotals(order.items);
                        return (
                          <div className="flex justify-between text-ink-muted tabular-nums">
                            <span>Est. nutrition total</span>
                            <span className="font-medium text-ink">
                              ~{totals.calories} kcal · {formatProtein(totals.protein_g)} protein
                            </span>
                          </div>
                        );
                      })()}
                      <div className="space-y-1 text-ink-muted">
                        <div className="flex justify-between tabular-nums">
                          <span>Item total</span>
                          <span>₹{order.subtotal}</span>
                        </div>
                        <div className="flex justify-between tabular-nums">
                          <span>Delivery</span>
                          <span>{order.delivery_fee === 0 ? 'Free' : `₹${order.delivery_fee}`}</span>
                        </div>
                        <div className="flex justify-between tabular-nums">
                          <span>GST</span>
                          <span>₹{order.taxes}</span>
                        </div>
                        {discount > 0 && (
                          <div className="flex justify-between font-semibold tabular-nums text-safe">
                            <span>Coupon ({order.coupon_code})</span>
                            <span>−₹{discount}</span>
                          </div>
                        )}
                        <div className="flex justify-between border-t border-line pt-1.5 text-sm font-bold tabular-nums text-ink">
                          <span>Total Paid</span>
                          <span>₹{order.total}</span>
                        </div>
                      </div>
                      <p className="pt-1 font-mono text-[10px] text-ink-subtle">
                        Ref: {order.confirmation_id}
                        {order.high_value_confirmed ? ' · High-value verified' : ''}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
