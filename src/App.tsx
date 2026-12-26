import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  MapPin,
  PackageCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Terminal,
  User,
} from 'lucide-react';
import { api, ApiError } from './api';
import { BRAND_ICON } from './assets';
import { AuthProfileModal } from './components/AuthProfileModal';
import { CartDrawer } from './components/CartDrawer';
import { GenieChatView } from './components/GenieChatView';
import { JoinGroupModal } from './components/JoinGroupModal';
import { McpConsoleView } from './components/McpConsoleView';
import { OrdersView } from './components/OrdersView';
import { RestaurantsView } from './components/RestaurantsView';
import type {
  CartSummary,
  ChatMessage,
  Order,
  OrderMode,
  PreferenceSummary,
  SafeUser,
} from './types';

type TabKey = 'explore' | 'chat' | 'orders' | 'mcp';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];

export default function App() {
  const [tab, setTab] = useState<TabKey>('explore');
  const [selectedCity, setSelectedCity] = useState('Bengaluru');
  // Bearer token held strictly in React memory (never localStorage/sessionStorage).
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<SafeUser | null>(null);
  const [preferences, setPreferences] = useState<PreferenceSummary | null>(null);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupCodeFromUrl, setGroupCodeFromUrl] = useState('');
  const [toast, setToast] = useState<{ text: string; kind: 'ok' | 'info' | 'error' } | null>(null);

  const showToast = useCallback((text: string, kind: 'ok' | 'info' | 'error' = 'ok') => {
    setToast({ text, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Real-app Escape key support for closing active drawers/modals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCartDrawerOpen(false);
        setAuthModalOpen(false);
        setGroupModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Auto-open shared group order modal if URL contains ?group=GRP...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('group');
    if (code) {
      setGroupCodeFromUrl(code.toUpperCase());
      setGroupModalOpen(true);
    }
  }, []);

  const hydrateUserSession = useCallback(async (activeToken: string) => {
    try {
      const [meRes, cartRes, ordRes] = await Promise.all([
        api.me(activeToken),
        api.getCart(activeToken),
        api.listOrders(activeToken),
      ]);
      setUser(meRes.user);
      setSelectedCity(meRes.user.city);
      setPreferences(meRes.preferences);
      setCart(cartRes);
      setOrders(ordRes.orders);
    } catch {
      // Token invalid or expired.
    }
  }, []);

  const handleAuthenticated = useCallback(
    (newToken: string, newUser: SafeUser) => {
      setToken(newToken);
      setUser(newUser);
      setSelectedCity(newUser.city);
      void hydrateUserSession(newToken);
    },
    [hydrateUserSession],
  );

  const handleLogout = useCallback(() => {
    if (token) {
      void api.logout(token).catch(() => {});
    }
    setToken(null);
    setUser(null);
    setPreferences(null);
    setCart(null);
    setOrders([]);
    setMessages([]);
  }, [token]);

  // Subscribe to live order status SSE stream (G3: pushes updates into chat + Orders tab).
  useEffect(() => {
    if (!token) return;
    const es = new EventSource(`/api/orders/stream?token=${encodeURIComponent(token)}`);
    const handleOrderUpdate = (ev: MessageEvent) => {
      try {
        const updated = JSON.parse(ev.data) as Order;
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === updated.id);
          if (!exists) return [updated, ...prev];
          return prev.map((o) => (o.id === updated.id ? updated : o));
        });
        setMessages((prev) => [
          ...prev,
          {
            id: `evt_${updated.id}_${updated.status}_${Date.now()}`,
            role: 'system_event',
            text: `Order ${updated.id} is now ${updated.status.replace(/_/g, ' ')}.`,
            orderUpdate: updated,
            timestamp: new Date().toISOString(),
          },
        ]);
      } catch {
        // Ignore malformed SSE payloads.
      }
    };
    es.addEventListener('order_update', handleOrderUpdate as EventListener);
    return () => {
      es.removeEventListener('order_update', handleOrderUpdate as EventListener);
      es.close();
    };
  }, [token]);

  const handleOrderPlaced = useCallback(
    (order: Order) => {
      setOrders((prev) => {
        if (prev.some((o) => o.id === order.id)) return prev;
        return [order, ...prev];
      });
      if (token) {
        void api.me(token).then((r) => setPreferences(r.preferences)).catch(() => {});
      }
    },
    [token],
  );

  const handleOrderUpdated = useCallback((updated: Order) => {
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
  }, []);

  const handleCityChange = (nextCity: string) => {
    setSelectedCity(nextCity);
    if (token && user && user.city !== nextCity) {
      void api
        .updateProfile(token, { city: nextCity })
        .then((res) => setUser(res.user))
        .catch(() => {});
    }
  };

  const handleAskGenie = (prompt?: string) => {
    setTab('chat');
    if (prompt) {
      // Pre-seed a helpful user-facing nudge in the chat stream when coming from hero search.
      setMessages((prev) => [
        ...prev,
        {
          id: `hint_${Date.now()}`,
          role: 'assistant',
          text: `Ready to help! Try sending: "${prompt}"`,
          timestamp: new Date().toISOString(),
        },
      ]);
    }
  };

  const handleOpenBagWithMode = (mode: OrderMode) => {
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    void api
      .updateCheckoutMeta(token, { order_mode: mode })
      .then(setCart)
      .catch(() => {});
    setCartDrawerOpen(true);
  };

  const handleClaimOffer = async (code: string, mode?: OrderMode) => {
    if (!token) {
      void navigator.clipboard.writeText(code).catch(() => {});
      showToast(`Code ${code} copied — sign in to apply it in your bag`, 'info');
      setAuthModalOpen(true);
      return;
    }
    try {
      if (mode) {
        const metaUpdated = await api.updateCheckoutMeta(token, { order_mode: mode });
        setCart(metaUpdated);
      }
      if (cart && cart.items.length > 0) {
        const applied = await api.applyCoupon(token, code);
        setCart(applied);
        showToast(
          applied.coupon_note || `Coupon ${code} applied to your bag!`,
          'ok',
        );
      } else {
        void navigator.clipboard.writeText(code).catch(() => {});
        showToast(`Code ${code} copied! Add dishes to unlock your discount.`, 'info');
      }
    } catch (err) {
      void navigator.clipboard.writeText(code).catch(() => {});
      showToast(
        err instanceof ApiError ? err.message : `Code ${code} copied — check eligibility in bag.`,
        'info',
      );
    }
    setCartDrawerOpen(true);
  };

  const handleReorder = async (order: Order) => {
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    let added = 0;
    let latestCart: CartSummary | null = null;
    for (const item of order.items) {
      try {
        latestCart = await api.addToCart(token, {
          dish_id: item.dish_id,
          quantity: item.quantity,
        });
        added += 1;
      } catch (err) {
        showToast(
          err instanceof ApiError
            ? err.message
            : `Could not re-add ${item.name}.`,
          'error',
        );
        break;
      }
    }
    if (latestCart) {
      setCart(latestCart);
    }
    if (added > 0) {
      showToast(`Added ${added} item${added > 1 ? 's' : ''} from ${order.restaurant_name} to your bag`, 'ok');
      setCartDrawerOpen(true);
    }
  };

  const navItems: Array<{ key: TabKey; label: string; icon: typeof Store }> = [
    { key: 'explore', label: 'Explore', icon: Store },
    { key: 'chat', label: 'Genie AI', icon: Sparkles },
    { key: 'orders', label: 'Orders', icon: PackageCheck },
    { key: 'mcp', label: 'MCP & Tests', icon: Terminal },
  ];

  const cartCount = cart?.item_count ?? 0;
  const activeOrder = orders.find(
    (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED',
  );

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      {/* Real Consumer App 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 lg:px-6">
          {/* Left: Wordmark + Location Selector */}
          <div className="flex shrink-0 items-center gap-4">
            <button
              type="button"
              onClick={() => setTab('explore')}
              className="flex items-center gap-2 whitespace-nowrap"
            >
              <img
                src={BRAND_ICON}
                alt="Twiggy logo"
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-xl object-cover shadow-sm ring-1 ring-line"
              />
              <span className="font-display text-2xl font-bold tracking-tight text-accent">
                twiggy
              </span>
            </button>

            <label className="hidden items-center gap-1.5 border-l border-line pl-4 text-xs text-ink-muted sm:inline-flex">
              <MapPin className="h-3.5 w-3.5 text-accent" />
              <select
                value={selectedCity}
                onChange={(e) => handleCityChange(e.target.value)}
                className="bg-transparent font-semibold text-ink focus:outline-none"
                aria-label="Delivery city"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Center: Clean Single-Line Navigation */}
          <nav className="flex items-center gap-1 overflow-x-auto" aria-label="Primary navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    active
                      ? 'bg-paper text-ink'
                      : 'text-ink-muted hover:bg-paper/60 hover:text-ink'
                  }`}
                >
                  <Icon className={`h-4 w-4 ${active ? 'text-accent' : 'text-ink-subtle'}`} />
                  <span>{item.label}</span>
                  {item.key === 'orders' && orders.length > 0 && (
                    <span className="font-mono text-[11px] tabular-nums text-ink-subtle">
                      ({orders.length})
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right: Bag Button + Sign In / User */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition ${
                cartCount > 0
                  ? 'border-accent bg-accent text-white hover:bg-accent-hover'
                  : 'border-line bg-surface text-ink hover:border-accent'
              }`}
              aria-label="Open bag"
            >
              <ShoppingBag className={`h-4 w-4 ${cartCount > 0 ? 'text-white' : 'text-accent'}`} />
              <span className="hidden sm:inline">Bag</span>
              <span
                className={`font-mono text-xs font-semibold tabular-nums ${
                  cartCount > 0
                    ? 'rounded bg-white/20 px-1.5 py-0.5 text-white'
                    : 'text-ink-muted'
                }`}
              >
                {cartCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                user
                  ? 'border border-line bg-paper/70 text-ink hover:border-accent'
                  : 'bg-ink text-white hover:bg-black'
              }`}
            >
              <User className="h-4 w-4" />
              <span className="hidden sm:inline">
                {user ? user.name.split(' ')[0] : 'Sign In'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {tab === 'explore' && (
          <RestaurantsView
            user={user}
            token={token}
            cart={cart}
            orders={orders}
            selectedCity={selectedCity}
            onCartChange={setCart}
            onOpenAuth={() => setAuthModalOpen(true)}
            onAskGenie={handleAskGenie}
            onOpenJoinGroup={(code) => {
              if (code) setGroupCodeFromUrl(code);
              setGroupModalOpen(true);
            }}
            onOpenCartDrawer={() => setCartDrawerOpen(true)}
            onOpenBagWithMode={handleOpenBagWithMode}
            onClaimOffer={handleClaimOffer}
            onReorder={handleReorder}
            onToast={showToast}
          />
        )}
        {tab === 'chat' && (
          <GenieChatView
            user={user}
            token={token}
            cart={cart}
            preferences={preferences}
            messages={messages}
            setMessages={setMessages}
            onCartChange={setCart}
            onOrderPlaced={handleOrderPlaced}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}
        {tab === 'orders' && (
          <OrdersView
            token={token}
            orders={orders}
            onOrderUpdated={handleOrderUpdated}
            onReorder={handleReorder}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}
        {tab === 'mcp' && <McpConsoleView />}
      </main>

      {/* Real Storefront Footer */}
      <footer className="border-t border-line bg-surface">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-4 lg:px-6">
          <div>
            <div className="flex items-center gap-2">
              <img
                src={BRAND_ICON}
                alt="Twiggy logo"
                referrerPolicy="no-referrer"
                className="h-8 w-8 rounded-lg object-cover shadow-sm ring-1 ring-line"
              />
              <p className="font-display text-2xl font-bold text-accent">twiggy</p>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              Fresh meals from local kitchens across 6 Indian cities — at home, on your train, or
              at work, with allergy and diet protection built in.
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-ink">Cities</p>
            <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-ink-muted">
              {CITIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    handleCityChange(c);
                    setTab('explore');
                  }}
                  className="hover:text-accent"
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-ink">Explore</p>
            <div className="mt-3 flex flex-col items-start gap-1.5 text-xs text-ink-muted">
              <button type="button" onClick={() => setTab('explore')} className="hover:text-accent">
                Restaurants &amp; Menus
              </button>
              <button type="button" onClick={() => setTab('chat')} className="hover:text-accent">
                Genie AI Ordering
              </button>
              <button type="button" onClick={() => setTab('orders')} className="hover:text-accent">
                Track Orders
              </button>
              <button
                type="button"
                onClick={() => setGroupModalOpen(true)}
                className="hover:text-accent"
              >
                Join Group Order
              </button>
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-ink">Developers</p>
            <div className="mt-3 flex flex-col items-start gap-1.5 text-xs text-ink-muted">
              <button type="button" onClick={() => setTab('mcp')} className="hover:text-accent">
                Remote MCP Server (/mcp)
              </button>
              <button type="button" onClick={() => setTab('mcp')} className="hover:text-accent">
                Guardrail &amp; Trap Tests
              </button>
              <span className="font-mono text-[11px] text-ink-subtle">POST /api/eval/token</span>
            </div>
          </div>
        </div>
      </footer>

      {/* Floating Live Active-Order Pill Bar (Zomato/Swiggy style) */}
      {activeOrder && tab !== 'orders' && tab !== 'chat' && (
        <button
          type="button"
          onClick={() => setTab('orders')}
          className="fixed bottom-5 left-5 z-30 flex max-w-[calc(100vw-160px)] items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-left text-white shadow-2xl ring-1 ring-white/15 transition hover:-translate-y-0.5 hover:bg-black"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent">
            <Clock className="h-4 w-4 text-white" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-xs font-bold">
              {activeOrder.status.replace(/_/g, ' ')} · ~{activeOrder.estimated_eta_minutes} min
            </span>
            <span className="block truncate text-[11px] text-white/75">
              {activeOrder.restaurant_name}
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-white/95">
            Track
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </button>
      )}

      {/* Floating Ask Genie Shortcut on Non-Chat Views */}
      {tab !== 'chat' && (
        <button
          type="button"
          onClick={() => setTab('chat')}
          className="fixed bottom-5 right-5 z-30 inline-flex items-center gap-2 rounded-full bg-accent px-4 py-3 text-sm font-semibold text-white shadow-xl transition hover:-translate-y-0.5 hover:bg-accent-hover"
        >
          <Sparkles className="h-4 w-4" />
          Ask Genie
        </button>
      )}

      {/* Non-blocking Global Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed left-1/2 top-20 z-[60] flex max-w-md -translate-x-1/2 items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-2xl ${
            toast.kind === 'error'
              ? 'bg-danger text-white'
              : toast.kind === 'ok'
                ? 'bg-safe text-white'
                : 'bg-ink text-white'
          }`}
        >
          {toast.kind === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0" />
          ) : (
            <Check className="h-4 w-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      <AuthProfileModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        user={user}
        token={token}
        onAuthenticated={handleAuthenticated}
        onLogout={handleLogout}
      />

      <CartDrawer
        open={cartDrawerOpen}
        onClose={() => setCartDrawerOpen(false)}
        token={token}
        user={user}
        cart={cart}
        onCartChange={setCart}
        onOrderPlaced={handleOrderPlaced}
        onOpenAuth={() => setAuthModalOpen(true)}
        onGoToOrders={() => setTab('orders')}
      />

      <JoinGroupModal
        open={groupModalOpen}
        initialCode={groupCodeFromUrl}
        onClose={() => setGroupModalOpen(false)}
      />
    </div>
  );
}
