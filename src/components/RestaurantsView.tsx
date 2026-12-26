import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  Flame,
  Heart,
  MapPin,
  Minus,
  Plus,
  Search,
  Share2,
  Sparkles,
  Star,
  TicketPercent,
  X,
} from 'lucide-react';
import { api, ApiError } from '../api';
import {
  CUISINE_IMAGES,
  FEATURE_IMAGES,
  HERO_IMAGE,
  getDishImage,
  getRestaurantImage,
} from '../assets';
import { DishPlaceholder } from './DishPlaceholder';
import { formatProtein, getDishNutrition } from '../nutrition';
import type {
  CartSummary,
  DishItem,
  GroupOrder,
  Order,
  OrderMode,
  RestaurantItem,
  SafeUser,
} from '../types';

const CUISINES = [
  'South Indian',
  'North Indian',
  'Biryani',
  'Chinese',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
];

const TRENDING_SEARCHES = ['Dosa', 'Paneer', 'Fried Rice', 'Chaat', 'Rasmalai'];

const FAVORITES_KEY = 'twiggy_favorite_restaurants';

function loadFavorites(): string[] {
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function getMealHeadline(): string {
  const h = new Date().getHours();
  if (h < 11) return 'Fresh morning tiffin & chai, delivered fast.';
  if (h < 16) return 'Craving a great lunch right now?';
  if (h < 19) return 'Evening chaat, snacks & warm cravings.';
  return 'Tonight’s dinner, sorted in minutes.';
}

function DietDot({ type }: { type: 'veg' | 'egg' | 'nonveg' }) {
  const color =
    type === 'veg'
      ? 'border-[#24963F] text-[#24963F]'
      : type === 'egg'
        ? 'border-[#A36200] text-[#A36200]'
        : 'border-[#B42318] text-[#B42318]';
  const fill =
    type === 'veg'
      ? 'bg-[#24963F]'
      : type === 'egg'
        ? 'bg-[#A36200]'
        : 'bg-[#B42318]';
  return (
    <span
      className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${color}`}
      title={type}
      aria-label={type}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${fill}`} />
    </span>
  );
}

function SpiceLabel({ level }: { level: number }) {
  if (level <= 0) return <span className="text-ink-subtle">Mild</span>;
  return (
    <span className="inline-flex items-center gap-0.5 text-ink-muted" title={`Spice ${level}/5`}>
      <Flame className={`h-3 w-3 ${level >= 3 ? 'text-accent' : 'text-ink-subtle'}`} />
      <span>{level >= 4 ? 'Extra spicy' : level === 3 ? 'Spicy' : 'Medium'}</span>
    </span>
  );
}

interface RestaurantsViewProps {
  user: SafeUser | null;
  token: string | null;
  cart: CartSummary | null;
  orders: Order[];
  selectedCity: string;
  onCartChange: (cart: CartSummary) => void;
  onOpenAuth: () => void;
  onAskGenie: (prompt?: string) => void;
  onOpenJoinGroup: (code?: string) => void;
  onOpenCartDrawer: () => void;
  onOpenBagWithMode: (mode: OrderMode) => void;
  onClaimOffer: (code: string, mode?: OrderMode) => void;
  onReorder: (order: Order) => void;
  onToast: (text: string, kind?: 'ok' | 'info' | 'error') => void;
}

export const RestaurantsView: React.FC<RestaurantsViewProps> = ({
  user,
  token,
  cart,
  orders,
  selectedCity,
  onCartChange,
  onOpenAuth,
  onAskGenie,
  onOpenJoinGroup,
  onOpenCartDrawer,
  onOpenBagWithMode,
  onClaimOffer,
  onReorder,
  onToast,
}) => {
  const [cuisine, setCuisine] = useState('All');
  const [query, setQuery] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const [jainOnly, setJainOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [fastOnly, setFastOnly] = useState(false);
  const [topRatedOnly, setTopRatedOnly] = useState(false);
  const [under250, setUnder250] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'rating' | 'eta' | 'price'>('rating');

  const [favorites, setFavorites] = useState<string[]>(() =>
    typeof window !== 'undefined' ? loadFavorites() : [],
  );

  const [restaurants, setRestaurants] = useState<RestaurantItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedRest, setSelectedRest] = useState<RestaurantItem | null>(null);
  const [menuDishes, setMenuDishes] = useState<DishItem[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');
  const [menuFilter, setMenuFilter] = useState<'all' | 'veg' | 'spicy' | 'budget'>('all');
  const [safeOnlyMenu, setSafeOnlyMenu] = useState(false);
  const [dishBusyId, setDishBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [pendingReplace, setPendingReplace] = useState<{
    dish: DishItem;
    message: string;
  } | null>(null);
  const [groupOrder, setGroupOrder] = useState<GroupOrder | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedCoupon, setCopiedCoupon] = useState<string | null>(null);

  const handleCopyCoupon = (e: React.MouseEvent, code: string) => {
    e.stopPropagation();
    void navigator.clipboard.writeText(code).catch(() => {});
    setCopiedCoupon(code);
    onToast(`Coupon ${code} copied — apply it in your bag!`, 'ok');
    setTimeout(() => setCopiedCoupon((prev) => (prev === code ? null : prev)), 1800);
  };

  const toggleFavorite = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setFavorites((prev) => {
      const adding = !prev.includes(id);
      const next = adding ? [...prev, id] : prev.filter((x) => x !== id);
      try {
        window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors.
      }
      onToast(adding ? 'Saved to your favourites' : 'Removed from favourites', 'info');
      return next;
    });
  };

  const loadRestaurants = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        city: selectedCity,
        cuisine: cuisine === 'All' ? undefined : cuisine,
        query: query.trim() || undefined,
        veg_only: vegOnly || undefined,
        jain_only: jainOnly || undefined,
        open_only: openOnly || undefined,
        max_price: under250 ? 250 : undefined,
        max_eta_minutes: fastOnly ? 35 : undefined,
        min_rating: topRatedOnly ? 4.2 : undefined,
        limit: 30,
      };
      const res = token
        ? await api.searchRestaurants(token, params)
        : await api.catalogRestaurants(params);
      setRestaurants(res.restaurants);
    } finally {
      setLoading(false);
    }
  }, [token, selectedCity, cuisine, query, vegOnly, jainOnly, openOnly, under250, fastOnly, topRatedOnly]);

  useEffect(() => {
    void loadRestaurants();
  }, [loadRestaurants]);

  const sortedRestaurants = useMemo(() => {
    let copy = [...restaurants];
    if (savedOnly) {
      copy = copy.filter((r) => favorites.includes(r.id));
    }
    copy.sort((a, b) => {
      if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
      if (sortBy === 'eta') return a.estimated_eta_minutes - b.estimated_eta_minutes;
      if (sortBy === 'price') return a.min_price - b.min_price;
      return b.rating - a.rating || a.estimated_eta_minutes - b.estimated_eta_minutes;
    });
    return copy;
  }, [restaurants, sortBy, savedOnly, favorites]);

  const activeFilterCount = [vegOnly, jainOnly, openOnly, fastOnly, topRatedOnly, under250, savedOnly].filter(Boolean).length + (cuisine !== 'All' ? 1 : 0);

  const clearAllFilters = () => {
    setCuisine('All');
    setQuery('');
    setVegOnly(false);
    setJainOnly(false);
    setOpenOnly(false);
    setFastOnly(false);
    setTopRatedOnly(false);
    setUnder250(false);
    setSavedOnly(false);
  };

  const openMenu = async (rest: RestaurantItem, safeFilter = safeOnlyMenu) => {
    setSelectedRest(rest);
    setMenuLoading(true);
    setMenuSearch('');
    setMenuFilter('all');
    setFeedback(null);
    setPendingReplace(null);
    setGroupOrder(null);
    setCopiedCode(false);
    try {
      const res = token
        ? await api.getMenu(token, rest.id, safeFilter)
        : await api.catalogMenu(rest.id, selectedCity);
      setMenuDishes(res.dishes);
    } finally {
      setMenuLoading(false);
    }
  };

  const filteredMenuDishes = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return menuDishes.filter((d) => {
      if (q && !d.name.toLowerCase().includes(q)) return false;
      if (menuFilter === 'veg' && d.veg_type !== 'veg') return false;
      if (menuFilter === 'spicy' && d.spice_level < 3) return false;
      if (menuFilter === 'budget' && d.price > 250) return false;
      return true;
    });
  }, [menuDishes, menuSearch, menuFilter]);

  const getCartQty = (dishId: string): number => {
    const found = cart?.items?.find((i) => i.dish_id === dishId);
    return found ? found.quantity : 0;
  };

  const handleAddDish = async (dish: DishItem) => {
    if (!token) {
      onOpenAuth();
      return;
    }
    setDishBusyId(dish.id);
    setFeedback(null);
    setPendingReplace(null);
    try {
      const updated = await api.addToCart(token, { dish_id: dish.id, quantity: 1 });
      onCartChange(updated);
      onToast(`Added ${dish.name} to your bag`, 'ok');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'MULTIPLE_RESTAURANTS') {
          setPendingReplace({ dish, message: err.message });
          return;
        }
        setFeedback({ kind: 'error', text: err.message });
      } else {
        setFeedback({ kind: 'error', text: 'Failed to add dish.' });
      }
    } finally {
      setDishBusyId(null);
    }
  };

  const handleStepDish = async (dish: DishItem, nextQty: number) => {
    if (!token) {
      onOpenAuth();
      return;
    }
    setDishBusyId(dish.id);
    setFeedback(null);
    try {
      const updated = await api.updateCartQty(token, dish.id, Math.max(0, nextQty));
      onCartChange(updated);
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to update quantity.',
      });
    } finally {
      setDishBusyId(null);
    }
  };

  const handleConfirmReplaceCart = async () => {
    if (!token || !pendingReplace) return;
    const { dish } = pendingReplace;
    setDishBusyId(dish.id);
    setFeedback(null);
    try {
      const updated = await api.addToCart(token, {
        dish_id: dish.id,
        quantity: 1,
        replace_cart: true,
        user_confirmed_replace: true,
      });
      setPendingReplace(null);
      onCartChange(updated);
      setFeedback({
        kind: 'ok',
        text: `Bag updated with ${dish.name} from ${dish.restaurant_name}.`,
      });
    } catch (err) {
      setPendingReplace(null);
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to replace bag.',
      });
    } finally {
      setDishBusyId(null);
    }
  };

  const handleStartGroup = async () => {
    if (!token || !selectedRest) {
      onOpenAuth();
      return;
    }
    try {
      const g = await api.createGroupOrder(token, selectedRest.id);
      setGroupOrder(g);
      setFeedback({
        kind: 'ok',
        text: `Group code ${g.code} is ready — share the link with friends.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to start group order.',
      });
    }
  };

  const copyGroupLink = () => {
    if (!groupOrder) return;
    const link = `${window.location.origin}/?group=${groupOrder.code}`;
    void navigator.clipboard.writeText(link);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-4 lg:px-6">
      {/* Warm, Appetite-First Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-ink shadow-md">
        <img
          src={HERO_IMAGE}
          alt="Fresh Indian feast with crispy dosa, saffron biryani, and garlic naan"
          referrerPolicy="no-referrer"
          className="h-[340px] w-full object-cover opacity-70 sm:h-[380px]"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/55 to-black/15" />
        <div className="absolute inset-0 flex flex-col justify-center px-6 py-8 sm:px-10 lg:max-w-2xl">
          <div className="flex items-center gap-1.5 text-xs font-medium text-white/90">
            <MapPin className="h-3.5 w-3.5 text-accent" />
            <span>{selectedCity}</span>
            <span aria-hidden="true">·</span>
            <span>Freshly made near you</span>
          </div>
          <h1 className="mt-2.5 text-balance text-3xl font-bold leading-[1.08] tracking-tight text-white sm:text-5xl">
            {getMealHeadline()}
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/85 sm:text-base">
            Explore local favourites across {selectedCity}, order to your train seat or office desk,
            or just tell Genie what you feel like eating.
          </p>

          {/* Unified Zomato-style Search + Genie CTA */}
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-4 top-3.5 h-4 w-4 text-ink-subtle" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search biryani, dosa, or kitchen in ${selectedCity}…`}
                className="w-full rounded-xl bg-surface py-3 pl-11 pr-9 text-sm text-ink shadow-xl placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-3 top-3 rounded-full p-0.5 text-ink-subtle hover:text-ink"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                onAskGenie(query.trim() ? `Find me ${query.trim()} in ${selectedCity}` : undefined)
              }
              className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-accent px-5 py-3 text-sm font-semibold text-white shadow-xl transition hover:bg-accent-hover"
            >
              <Sparkles className="h-4 w-4" />
              Ask Genie
            </button>
          </div>

          {/* One-Tap Trending Searches */}
          <div className="mt-3.5 flex flex-wrap items-center gap-2 text-xs text-white/80">
            <span>Popular:</span>
            {TRENDING_SEARCHES.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => setQuery(term)}
                className="rounded-lg bg-white/15 px-2.5 py-1 font-medium text-white backdrop-blur-sm transition hover:bg-white/25"
              >
                {term}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Visual Cuisine Carousel ("What's on your mind?") */}
      <section className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold text-ink sm:text-2xl">What&apos;s on your mind?</h2>
          {cuisine !== 'All' && (
            <button
              type="button"
              onClick={() => setCuisine('All')}
              className="text-xs font-semibold text-accent hover:underline"
            >
              Show all
            </button>
          )}
        </div>
        <div className="no-scrollbar mt-4 flex gap-5 overflow-x-auto pb-2">
          {CUISINES.map((c) => {
            const active = cuisine === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => setCuisine(active ? 'All' : c)}
                className="group flex shrink-0 flex-col items-center gap-2 text-center transition"
              >
                <div
                  className={`h-20 w-20 overflow-hidden rounded-full border-2 shadow-sm transition duration-200 sm:h-24 sm:w-24 ${
                    active
                      ? 'scale-105 border-accent shadow-md'
                      : 'border-surface group-hover:scale-105 group-hover:shadow-md'
                  }`}
                >
                  <img
                    src={CUISINE_IMAGES[c]}
                    alt={c}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
                <span
                  className={`whitespace-nowrap text-xs font-medium ${
                    active ? 'font-semibold text-accent' : 'text-ink-muted group-hover:text-ink'
                  }`}
                >
                  {c}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Real-Photo Interactive Quick Actions (Train, Work, Friends, Offers) */}
      <section className="mt-7 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onOpenBagWithMode('train')}
          className="group flex items-center gap-3.5 rounded-2xl bg-surface p-3 text-left shadow-sm ring-1 ring-line/80 transition duration-200 hover:-translate-y-0.5 hover:shadow-md hover:ring-accent/50"
        >
          <img
            src={FEATURE_IMAGES.train}
            alt="Order on Train meal"
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-14 w-14 shrink-0 rounded-xl object-cover shadow-sm transition duration-200 group-hover:scale-105 sm:h-16 sm:w-16"
          />
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold text-ink group-hover:text-accent">
              Order on Train
            </span>
            <span className="block truncate text-xs text-ink-muted">Seat delivery · ₹75 off</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => onOpenBagWithMode('corporate')}
          className="group flex items-center gap-3.5 rounded-2xl bg-surface p-3 text-left shadow-sm ring-1 ring-line/80 transition duration-200 hover:-translate-y-0.5 hover:shadow-md hover:ring-accent/50"
        >
          <img
            src={FEATURE_IMAGES.work}
            alt="Work Meals office lunch"
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-14 w-14 shrink-0 rounded-xl object-cover shadow-sm transition duration-200 group-hover:scale-105 sm:h-16 sm:w-16"
          />
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold text-ink group-hover:text-accent">
              Work Meals
            </span>
            <span className="block truncate text-xs text-ink-muted">Employer bill · ₹150 off</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => onOpenJoinGroup()}
          className="group flex items-center gap-3.5 rounded-2xl bg-surface p-3 text-left shadow-sm ring-1 ring-line/80 transition duration-200 hover:-translate-y-0.5 hover:shadow-md hover:ring-accent/50"
        >
          <img
            src={FEATURE_IMAGES.group}
            alt="Group Order with friends"
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-14 w-14 shrink-0 rounded-xl object-cover shadow-sm transition duration-200 group-hover:scale-105 sm:h-16 sm:w-16"
          />
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold text-ink group-hover:text-accent">
              Group Order
            </span>
            <span className="block truncate text-xs text-ink-muted">Order with friends</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            const el = document.getElementById('big-offers-section');
            if (el) el.scrollIntoView({ behavior: 'smooth' });
            else onOpenCartDrawer();
          }}
          className="group flex items-center gap-3.5 rounded-2xl bg-surface p-3 text-left shadow-sm ring-1 ring-line/80 transition duration-200 hover:-translate-y-0.5 hover:shadow-md hover:ring-accent/50"
        >
          <img
            src={FEATURE_IMAGES.offers}
            alt="Big food deals and coupons"
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-14 w-14 shrink-0 rounded-xl object-cover shadow-sm transition duration-200 group-hover:scale-105 sm:h-16 sm:w-16"
          />
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold text-ink group-hover:text-accent">
              Big Offers
            </span>
            <span className="block truncate text-xs font-semibold text-safe">Up to ₹150 OFF</span>
          </span>
        </button>
      </section>

      {/* Big Eye-Catching Promotional Offers Showcase */}
      <section id="big-offers-section" className="mt-9">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-accent">
              Limited-time deals
            </p>
            <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              Big Offers for You
            </h2>
          </div>
          <button
            type="button"
            onClick={onOpenCartDrawer}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-accent hover:underline"
          >
            Apply in Bag
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Hero Mega Deal Banner + 3 Bold Photo Offer Cards */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Mega Featured Deal */}
          <div className="group relative flex min-h-[220px] flex-col justify-between overflow-hidden rounded-3xl bg-ink p-6 text-white shadow-lg lg:col-span-6 sm:min-h-[250px] sm:p-7">
            <img
              src={FEATURE_IMAGES.offers}
              alt="Mega feast deal flat 100 rupees off"
              loading="lazy"
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover opacity-75 transition duration-500 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#7A0E18]/95 via-[#B31B29]/75 to-black/25" />

            <div className="relative flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/20 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-white backdrop-blur-sm">
                <TicketPercent className="h-3.5 w-3.5" />
                Best Seller Deal
              </span>
              <span className="text-xs font-medium text-white/90">Orders ₹399+</span>
            </div>

            <div className="relative mt-6">
              <p className="text-4xl font-extrabold leading-none tracking-tight sm:text-5xl">
                FLAT ₹100 OFF
              </p>
              <p className="mt-2 max-w-sm text-sm text-white/90">
                Save big on biryani feasts, family combos, and dinner favorites across {selectedCity}.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={(e) => handleCopyCoupon(e, 'SAVE100')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-extrabold tracking-wide text-accent shadow-md transition hover:bg-paper"
                >
                  {copiedCoupon === 'SAVE100' ? (
                    <Check className="h-3.5 w-3.5 text-safe" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedCoupon === 'SAVE100' ? 'COPIED SAVE100' : 'CODE: SAVE100'}
                </button>
                <button
                  type="button"
                  onClick={() => onClaimOffer('SAVE100', 'standard')}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/40 bg-black/25 px-4 py-2 text-xs font-bold text-white backdrop-blur-sm transition hover:bg-black/45"
                >
                  Claim in Bag
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* 3 Vibrant Side Offer Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:col-span-6 lg:grid-cols-1">
            {[
              {
                code: 'FIRST50',
                headline: 'FLAT ₹50 OFF',
                sub: 'On orders ₹199+ · Every kitchen',
                img: FEATURE_IMAGES.biryaniOffer,
                action: () => onClaimOffer('FIRST50', 'standard'),
                actionLabel: 'Claim',
                overlay: 'from-black/90 via-black/60 to-black/15',
              },
              {
                code: 'TRAIN75',
                headline: '₹75 OFF ON TRAIN',
                sub: 'Hot seat delivery · Orders ₹249+',
                img: FEATURE_IMAGES.train,
                action: () => onClaimOffer('TRAIN75', 'train'),
                actionLabel: 'Train Order',
                overlay: 'from-[#0F3D2E]/95 via-[#0F3D2E]/65 to-black/15',
              },
              {
                code: 'CORP150',
                headline: '₹150 OFF WORK MEAL',
                sub: 'Employer & team orders ₹499+',
                img: FEATURE_IMAGES.work,
                action: () => onClaimOffer('CORP150', 'corporate'),
                actionLabel: 'Work Order',
                overlay: 'from-[#1E293B]/95 via-[#1E293B]/65 to-black/15',
              },
            ].map((deal) => (
              <div
                key={deal.code}
                className="group relative flex items-center justify-between gap-3 overflow-hidden rounded-2xl bg-ink px-5 py-4 text-white shadow-md transition duration-200 hover:-translate-y-0.5 hover:shadow-lg"
              >
                <img
                  src={deal.img}
                  alt={deal.headline}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover opacity-75 transition duration-500 group-hover:scale-105"
                />
                <div className={`absolute inset-0 bg-gradient-to-r ${deal.overlay}`} />

                <div className="relative min-w-0">
                  <p className="text-xl font-extrabold leading-tight tracking-tight sm:text-2xl">
                    {deal.headline}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-white/85">{deal.sub}</p>
                </div>

                <div className="relative flex shrink-0 flex-col items-end gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => handleCopyCoupon(e, deal.code)}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-extrabold text-ink shadow transition hover:bg-paper"
                  >
                    {copiedCoupon === deal.code ? (
                      <Check className="h-3 w-3 text-safe" />
                    ) : (
                      <Copy className="h-3 w-3 text-accent" />
                    )}
                    {copiedCoupon === deal.code ? 'Copied' : deal.code}
                  </button>
                  <button
                    type="button"
                    onClick={deal.action}
                    className="text-[11px] font-semibold text-white/95 underline-offset-2 hover:underline"
                  >
                    {deal.actionLabel} →
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Bonus Free Delivery Strip */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-safe/10 px-5 py-3 ring-1 ring-safe/25">
          <div className="flex items-center gap-2.5 text-sm">
            <span className="font-extrabold text-safe">FREE DELIVERY</span>
            <span className="text-ink-muted">
              Waive the ₹29 delivery fee on any order with code{' '}
              <span className="font-mono font-bold text-ink">FREEDEL</span>
            </span>
          </div>
          <button
            type="button"
            onClick={(e) => handleCopyCoupon(e, 'FREEDEL')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-safe px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:opacity-90"
          >
            {copiedCoupon === 'FREEDEL' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedCoupon === 'FREEDEL' ? 'Copied!' : 'Copy FREEDEL'}
          </button>
        </div>
      </section>

      {/* Personalized "Order Again" Strip when signed in with past orders */}
      {user && orders.length > 0 && (
        <section className="mt-8">
          <h2 className="text-xl font-bold text-ink sm:text-2xl">Order Again</h2>
          <div className="no-scrollbar mt-3 flex gap-3.5 overflow-x-auto pb-1">
            {orders.slice(0, 4).map((ord) => (
              <div
                key={ord.id}
                className="flex min-w-[260px] shrink-0 items-center gap-3 rounded-2xl bg-surface p-3 shadow-sm ring-1 ring-line/80 transition hover:ring-accent/40"
              >
                {(() => {
                  const thumb = getDishImage(ord.items[0]?.name ?? '');
                  return thumb ? (
                    <img
                      src={thumb}
                      alt={ord.items[0]?.name || ord.restaurant_name}
                      loading="lazy"
                      className="h-14 w-14 shrink-0 rounded-xl object-cover"
                    />
                  ) : (
                    <DishPlaceholder
                      label={ord.items[0]?.name || ord.restaurant_name}
                      className="h-14 w-14 shrink-0 rounded-xl border border-line/70"
                    />
                  );
                })()}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-ink">{ord.restaurant_name}</p>
                  <p className="truncate text-xs text-ink-muted">
                    {ord.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                  </p>
                  <button
                    type="button"
                    onClick={() => onReorder(ord)}
                    className="mt-1 text-xs font-bold text-accent hover:underline"
                  >
                    Reorder · ₹{ord.total} →
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Interactive Filter & Sort Toolbar */}
      <section className="mt-8 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
          {[
            { active: openOnly, toggle: () => setOpenOnly((v) => !v), label: 'Open Now', tone: 'accent' },
            { active: vegOnly, toggle: () => setVegOnly((v) => !v), label: 'Pure Veg', tone: 'safe' },
            { active: jainOnly, toggle: () => setJainOnly((v) => !v), label: 'Jain', tone: 'safe' },
            { active: topRatedOnly, toggle: () => setTopRatedOnly((v) => !v), label: 'Rating 4.2+', tone: 'accent' },
            { active: fastOnly, toggle: () => setFastOnly((v) => !v), label: 'Fast (<35 min)', tone: 'accent' },
            { active: under250, toggle: () => setUnder250((v) => !v), label: 'Under ₹250', tone: 'accent' },
            {
              active: savedOnly,
              toggle: () => setSavedOnly((v) => !v),
              label: favorites.length > 0 ? `Saved (${favorites.length})` : 'Saved',
              tone: 'accent',
            },
          ].map((btn) => (
            <button
              key={btn.label}
              type="button"
              onClick={btn.toggle}
              className={`shrink-0 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                btn.active
                  ? btn.tone === 'safe'
                    ? 'border-safe bg-safe/10 text-safe'
                    : 'border-accent bg-accent/10 text-accent'
                  : 'border-line bg-surface text-ink-muted hover:border-ink-subtle hover:text-ink'
              }`}
            >
              {btn.label}
            </button>
          ))}
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="shrink-0 whitespace-nowrap px-2 text-xs font-semibold text-accent hover:underline"
            >
              Clear ({activeFilterCount})
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="tabular-nums text-ink-subtle">
            {sortedRestaurants.length} places
          </span>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'rating' | 'eta' | 'price')}
            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink focus:border-accent focus:outline-none"
            aria-label="Sort restaurants"
          >
            <option value="rating">Top Rated</option>
            <option value="eta">Fastest Delivery</option>
            <option value="price">Cost: Low to High</option>
          </select>
        </div>
      </section>

      {/* Friendly Guest Sign-In Strip (subtle, non-scolding) */}
      {!user && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface px-5 py-3.5 shadow-sm ring-1 ring-line/80">
          <p className="text-sm text-ink-muted">
            Save favourites, apply coupons, and keep your diet &amp; allergy preferences ready across every order.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:bg-accent-hover"
          >
            Sign In / Try Demo
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Clean Zomato-Style 3-Column Restaurant Grid */}
      <section className="mt-6">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="text-xl font-bold text-ink sm:text-2xl">
            {cuisine === 'All' ? `Popular places in ${selectedCity}` : `${cuisine} in ${selectedCity}`}
          </h2>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="overflow-hidden rounded-2xl bg-surface shadow-sm">
                <div className="aspect-[4/3] animate-pulse bg-line/50" />
                <div className="space-y-2 p-4">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-line/60" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-line/40" />
                </div>
              </div>
            ))}
          </div>
        ) : sortedRestaurants.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-surface p-12 text-center">
            <p className="text-base font-semibold text-ink">
              {savedOnly ? 'No saved restaurants yet' : 'No matching places right now'}
            </p>
            <p className="mt-1 text-sm text-ink-muted">
              {savedOnly
                ? 'Tap the heart icon on any restaurant card to save it here.'
                : 'Try clearing a filter or asking Genie for similar options.'}
            </p>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="mt-4 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                Clear Filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {sortedRestaurants.map((rest) => {
              const isFav = favorites.includes(rest.id);

              return (
                <div
                  key={rest.id}
                  onClick={() => openMenu(rest)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void openMenu(rest);
                    }
                  }}
                  className="group flex h-full cursor-pointer flex-col overflow-hidden rounded-2xl bg-surface text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-paper">
                    {(() => {
                      const restImg = getRestaurantImage(rest.id, rest.cuisine);
                      return restImg ? (
                        <img
                          src={restImg}
                          alt={`${rest.name} — ${rest.cuisine}`}
                          loading="lazy"
                          className={`h-full w-full object-cover transition duration-300 group-hover:scale-[1.04] ${
                            rest.is_open ? '' : 'grayscale opacity-75'
                          }`}
                        />
                      ) : (
                        <DishPlaceholder
                          label={rest.cuisine || rest.name}
                          className="h-full w-full"
                        />
                      );
                    })()}
                    <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />

                    {/* Favorite Heart Button */}
                    <button
                      type="button"
                      onClick={(e) => toggleFavorite(e, rest.id)}
                      aria-label={isFav ? `Remove ${rest.name} from saved` : `Save ${rest.name}`}
                      className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-ink shadow transition hover:scale-105 hover:bg-white"
                    >
                      <Heart
                        className={`h-4 w-4 ${isFav ? 'fill-accent text-accent' : 'text-ink-muted'}`}
                      />
                    </button>

                    {/* Bold Zomato-style Offer Headline + ETA bottom overlay */}
                    <div className="absolute bottom-3 left-3.5 right-3.5 flex items-end justify-between gap-2 text-white">
                      {rest.is_open ? (
                        <div>
                          <p className="text-lg font-extrabold leading-none tracking-tight drop-shadow-md sm:text-xl">
                            {rest.min_price <= 220 ? 'FLAT ₹50 OFF' : 'FLAT ₹100 OFF'}
                          </p>
                          <p className="mt-1 text-[11px] font-semibold text-white/90 drop-shadow">
                            {rest.min_price <= 220
                              ? 'Use code FIRST50'
                              : 'Use code SAVE100'}
                          </p>
                        </div>
                      ) : (
                        <span className="text-sm font-bold tracking-tight drop-shadow">
                          Opens {rest.open_hours.split('-')[0]}
                        </span>
                      )}
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-black/60 px-2 py-1 text-[11px] font-bold tabular-nums backdrop-blur-sm">
                        <Clock className="h-3 w-3" />
                        {rest.is_open ? `${rest.estimated_eta_minutes} min` : 'Closed'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="truncate text-[17px] font-semibold leading-snug text-ink transition group-hover:text-accent">
                          {rest.name}
                        </h3>
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-safe px-1.5 py-0.5 text-xs font-bold tabular-nums text-white">
                          {rest.rating.toFixed(1)}
                          <Star className="h-3 w-3 fill-white text-white" />
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-ink-muted">
                        <span className="truncate">{rest.cuisine}</span>
                        <span className="shrink-0 tabular-nums">
                          ₹{rest.min_price}–₹{rest.max_price} · {rest.distance_km} km
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Slide-over Interactive Zomato-Style Menu Drawer */}
      {selectedRest && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/45 backdrop-blur-[1px]">
          <div className="flex h-full w-full max-w-2xl flex-col bg-surface shadow-2xl">
            {/* Drawer Banner */}
            <div className="relative h-48 shrink-0 overflow-hidden bg-ink">
              {(() => {
                const bannerImg = getRestaurantImage(selectedRest.id, selectedRest.cuisine);
                return bannerImg ? (
                  <img
                    src={bannerImg}
                    alt={`${selectedRest.name} — ${selectedRest.cuisine}`}
                    className="h-full w-full object-cover opacity-80"
                  />
                ) : (
                  <DishPlaceholder
                    label={selectedRest.cuisine || selectedRest.name}
                    className="h-full w-full opacity-80"
                  />
                );
              })()}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
              <div className="absolute right-4 top-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => toggleFavorite(e, selectedRest.id)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-ink shadow hover:bg-white"
                  aria-label="Toggle favourite"
                >
                  <Heart
                    className={`h-4 w-4 ${
                      favorites.includes(selectedRest.id)
                        ? 'fill-accent text-accent'
                        : 'text-ink-muted'
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRest(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-ink shadow hover:bg-white"
                  aria-label="Close menu"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="absolute bottom-4 left-6 right-6 text-white">
                <p className="text-xs font-medium text-white/85">
                  {selectedRest.cuisine} · {selectedRest.city} ·{' '}
                  {selectedRest.is_open
                    ? `${selectedRest.estimated_eta_minutes} min delivery`
                    : `Closed (${selectedRest.open_hours})`}
                </p>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <h2 className="truncate text-2xl font-bold">{selectedRest.name}</h2>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-safe px-2 py-0.5 text-sm font-bold tabular-nums text-white">
                    {selectedRest.rating.toFixed(1)}
                    <Star className="h-3.5 w-3.5 fill-white" />
                  </span>
                </div>
                <p className="mt-1 line-clamp-1 text-xs text-white/80">
                  {selectedRest.sanitized_description}
                </p>
              </div>
            </div>

            {/* Menu Search + Quick Filter Strip */}
            <div className="space-y-2.5 border-b border-line bg-surface px-5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[180px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-ink-subtle" />
                  <input
                    value={menuSearch}
                    onChange={(e) => setMenuSearch(e.target.value)}
                    placeholder="Search dishes in menu…"
                    className="w-full rounded-lg border border-line bg-paper py-2 pl-9 pr-3 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                  />
                </div>
                {selectedRest.is_open && (
                  <button
                    type="button"
                    onClick={handleStartGroup}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:border-accent"
                  >
                    <Share2 className="h-3.5 w-3.5 text-accent" />
                    Order with Friends
                  </button>
                )}
              </div>

              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto text-xs">
                {[
                  { key: 'all' as const, label: 'All Dishes' },
                  { key: 'veg' as const, label: 'Veg' },
                  { key: 'spicy' as const, label: 'Spicy' },
                  { key: 'budget' as const, label: 'Under ₹250' },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setMenuFilter(tab.key)}
                    className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1 font-medium transition ${
                      menuFilter === tab.key
                        ? 'border-accent bg-accent/10 text-accent'
                        : 'border-line bg-paper text-ink-muted hover:text-ink'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
                {user && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = !safeOnlyMenu;
                      setSafeOnlyMenu(next);
                      void openMenu(selectedRest, next);
                    }}
                    className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1 font-medium transition ${
                      safeOnlyMenu
                        ? 'border-safe bg-safe/10 text-safe'
                        : 'border-line bg-paper text-ink-muted hover:text-ink'
                    }`}
                  >
                    Safe for my diet
                  </button>
                )}
              </div>
            </div>

            {groupOrder && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-accent/5 px-5 py-2.5 text-xs">
                <div>
                  <p className="font-semibold text-ink">
                    Group order live:{' '}
                    <span className="font-mono text-accent">{groupOrder.code}</span>
                  </p>
                  <p className="text-ink-muted">
                    {groupOrder.entries.length} friend item(s) added so far.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={copyGroupLink}
                  className="inline-flex items-center gap-1 rounded-lg bg-surface px-3 py-1.5 font-semibold text-ink shadow-sm ring-1 ring-line hover:ring-accent"
                >
                  {copiedCode ? (
                    <Check className="h-3.5 w-3.5 text-safe" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedCode ? 'Link Copied' : 'Copy Share Link'}
                </button>
              </div>
            )}

            {pendingReplace && (
              <div className="mx-5 mt-3 space-y-2 rounded-xl border border-warn/40 bg-warn/5 px-4 py-3 text-xs text-ink">
                <p className="font-semibold text-warn">Switch restaurant?</p>
                <p className="text-ink-muted">{pendingReplace.message}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleConfirmReplaceCart()}
                    className="rounded-lg bg-accent px-3 py-1.5 font-semibold text-white hover:bg-accent-hover"
                  >
                    Yes, Start Fresh Bag
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingReplace(null)}
                    className="rounded-lg border border-line bg-surface px-3 py-1.5 font-medium text-ink hover:border-ink"
                  >
                    Keep Current Bag
                  </button>
                </div>
              </div>
            )}

            {feedback && (
              <div
                className={`mx-5 mt-3 flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2 text-xs ${
                  feedback.kind === 'error'
                    ? 'border-danger/35 bg-danger/5 text-danger'
                    : 'border-safe/35 bg-safe/5 text-safe'
                }`}
              >
                <span>{feedback.text}</span>
              </div>
            )}

            {/* Menu List with Live ADD -> Stepper */}
            <div className="flex-1 divide-y divide-line overflow-y-auto px-5 py-2">
              {menuLoading ? (
                <div className="space-y-4 py-6">
                  {[1, 2, 3, 4].map((n) => (
                    <div key={n} className="h-14 animate-pulse rounded-lg bg-paper" />
                  ))}
                </div>
              ) : filteredMenuDishes.length === 0 ? (
                <p className="py-12 text-center text-sm text-ink-muted">
                  No dishes match that search or filter.
                </p>
              ) : (
                filteredMenuDishes.map((dish) => {
                  const isAllowed = !user || dish.allowed_for_user;
                  const qty = getCartQty(dish.id);
                  const rowBusy = dishBusyId === dish.id;
                  const nutrition = getDishNutrition(dish.name);

                  return (
                    <div key={dish.id} className="flex items-start justify-between gap-4 py-4">
                      <div className="min-w-0 flex-1 pr-1">
                        <div className="flex items-center gap-2">
                          <DietDot type={dish.veg_type} />
                          <h4 className="text-[15px] font-semibold leading-snug text-ink">
                            {dish.name}
                          </h4>
                          {dish.jain_friendly && (
                            <span className="shrink-0 text-[11px] font-medium text-safe">Jain</span>
                          )}
                        </div>
                        <p className="mt-1 text-sm font-semibold tabular-nums text-ink">
                          ₹{dish.price}
                        </p>
                        <p className="mt-1 text-xs tabular-nums text-ink-muted">
                          ~{nutrition.calories} kcal · {formatProtein(nutrition.protein_g)} protein
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-ink-muted">
                          <SpiceLabel level={dish.spice_level} />
                          <span>· {dish.estimated_eta_minutes} min</span>
                          <span>· ★ {dish.rating.toFixed(1)}</span>
                        </div>
                        {dish.allergens.length > 0 && (
                          <p className="mt-1.5 text-[11px] text-ink-subtle">
                            Contains: {dish.allergens.join(', ')}
                          </p>
                        )}
                        {user && !dish.allowed_for_user && (
                          <p className="mt-1 text-[11px] font-medium text-danger">
                            {dish.blocked_reasons[0]}
                          </p>
                        )}
                      </div>

                      {/* Real dish photo thumbnail + overlaid Zomato-style ADD / Stepper */}
                      <div className="relative shrink-0 pb-3.5">
                        <div className="h-24 w-24 overflow-hidden rounded-xl border border-line/70 bg-paper shadow-sm sm:h-[104px] sm:w-[104px]">
                          {(() => {
                            const dishImg = getDishImage(dish.name);
                            return dishImg ? (
                              <img
                                src={dishImg}
                                alt={dish.name}
                                loading="lazy"
                                className={`h-full w-full object-cover ${
                                  user && !dish.allowed_for_user ? 'opacity-60 grayscale' : ''
                                }`}
                              />
                            ) : (
                              <DishPlaceholder
                                label={dish.name}
                                className={`h-full w-full ${
                                  user && !dish.allowed_for_user ? 'opacity-60' : ''
                                }`}
                              />
                            );
                          })()}
                        </div>
                        <div className="absolute bottom-0 left-1/2 -translate-x-1/2">
                          {qty > 0 ? (
                            <div className="inline-flex min-w-[84px] items-center justify-between gap-1 rounded-lg border border-accent bg-surface px-1.5 py-1 text-accent shadow-md">
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={() => void handleStepDish(dish, qty - 1)}
                                className="rounded p-0.5 hover:bg-accent/15"
                                aria-label={`Remove one ${dish.name}`}
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="min-w-[16px] text-center text-xs font-bold tabular-nums">
                                {qty}
                              </span>
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={() => void handleStepDish(dish, qty + 1)}
                                className="rounded p-0.5 hover:bg-accent/15"
                                aria-label={`Add one more ${dish.name}`}
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={rowBusy}
                              onClick={() => void handleAddDish(dish)}
                              className={`inline-flex min-w-[82px] items-center justify-center gap-1 rounded-lg border px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide shadow-md transition ${
                                !user || isAllowed
                                  ? 'border-accent/40 bg-surface text-accent hover:bg-accent hover:text-white'
                                  : 'border-line bg-surface text-ink-subtle hover:border-danger/40 hover:text-danger'
                              }`}
                            >
                              {!user || isAllowed ? (
                                <>
                                  Add
                                  <Plus className="h-3 w-3" />
                                </>
                              ) : (
                                'Blocked'
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              {!menuLoading && filteredMenuDishes.length > 0 && (
                <p className="py-3 text-[11px] text-ink-subtle">
                  Calories (kcal) and protein values are standard estimated per-serving figures scaled by portion size.
                </p>
              )}
            </div>

            {/* Sticky Bottom Live Bag Bar (Zomato/Swiggy style) */}
            {cart && cart.item_count > 0 && (
              <div className="shrink-0 border-t border-line bg-surface p-3.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRest(null);
                    onOpenCartDrawer();
                  }}
                  className="flex w-full items-center justify-between rounded-xl bg-accent px-5 py-3 text-white shadow-md transition hover:bg-accent-hover"
                >
                  <span className="text-left text-xs font-semibold tabular-nums">
                    {cart.item_count} item{cart.item_count > 1 ? 's' : ''} · ₹{cart.total}
                    {cart.restaurant_name ? (
                      <span className="ml-1.5 font-normal text-white/85">
                        from {cart.restaurant_name}
                      </span>
                    ) : null}
                  </span>
                  <span className="inline-flex items-center gap-1 text-sm font-bold">
                    View Bag
                    <ArrowRight className="h-4 w-4" />
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
