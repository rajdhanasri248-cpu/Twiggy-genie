import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Check,
  Home,
  MapPin,
  Minus,
  Plus,
  ShoppingBag,
  Sparkles,
  Tag,
  TrainFront,
  Trash2,
  X,
} from 'lucide-react';
import { api, ApiError } from '../api';
import { getDishImage } from '../assets';
import { DishPlaceholder } from './DishPlaceholder';
import {
  formatProtein,
  getCartNutritionTotals,
  getDishNutrition,
} from '../nutrition';
import type {
  CartSummary,
  CouponInfo,
  Order,
  OrderMode,
  OrderPreview,
  SafeUser,
  SavedAddress,
} from '../types';

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  token: string | null;
  user: SafeUser | null;
  cart: CartSummary | null;
  onCartChange: (cart: CartSummary) => void;
  onOrderPlaced: (order: Order) => void;
  onOpenAuth: () => void;
  onGoToOrders: () => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  open,
  onClose,
  token,
  user,
  cart,
  onCartChange,
  onOrderPlaced,
  onOpenAuth,
  onGoToOrders,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);

  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [newAddressLabel, setNewAddressLabel] = useState<SavedAddress['label']>('Home');
  const [newAddressText, setNewAddressText] = useState('');
  const [showAddAddress, setShowAddAddress] = useState(false);

  const [coupons, setCoupons] = useState<CouponInfo[]>([]);
  const [couponInput, setCouponInput] = useState('');
  const [showCoupons, setShowCoupons] = useState(false);

  // Train order form
  const [trainNumber, setTrainNumber] = useState('');
  const [trainName, setTrainName] = useState('');
  const [coach, setCoach] = useState('');
  const [seat, setSeat] = useState('');
  const [station, setStation] = useState('');
  const [pnr, setPnr] = useState('');

  // Employer / Employee meal form
  const [companyName, setCompanyName] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [department, setDepartment] = useState('');
  const [costCenter, setCostCenter] = useState('');
  const [billingType, setBillingType] = useState<'employer_paid' | 'reimbursement'>('employer_paid');

  const activeMode: OrderMode = cart?.order_mode ?? 'standard';

  useEffect(() => {
    if (!open || !token) return;
    void api
      .listAddresses(token)
      .then((res) => setAddresses(res.addresses))
      .catch(() => {});
    void api
      .listCoupons(token)
      .then((res) => setCoupons(res.coupons))
      .catch(() => {});
  }, [open, token, cart?.subtotal, cart?.order_mode, cart?.coupon_code]);

  useEffect(() => {
    if (!open) return;
    if (cart?.train_details) {
      setTrainNumber(cart.train_details.train_number || '');
      setTrainName(cart.train_details.train_name || '');
      setCoach(cart.train_details.coach || '');
      setSeat(cart.train_details.seat || '');
      setStation(cart.train_details.station || '');
      setPnr(cart.train_details.pnr || '');
    }
    if (cart?.corporate_details) {
      setCompanyName(cart.corporate_details.company_name || '');
      setEmployeeId(cart.corporate_details.employee_id || '');
      setDepartment(cart.corporate_details.department || '');
      setCostCenter(cart.corporate_details.cost_center || '');
      setBillingType(cart.corporate_details.billing_type || 'employer_paid');
    } else if (user) {
      if (!companyName && user.employer_name) setCompanyName(user.employer_name);
      if (!employeeId && user.employee_id) setEmployeeId(user.employee_id);
      if (!department && user.department) setDepartment(user.department);
    }
  }, [open, cart?.train_details, cart?.corporate_details, user]);

  if (!open) return null;

  const refreshCoupons = () => {
    if (!token) return;
    void api
      .listCoupons(token)
      .then((res) => setCoupons(res.coupons))
      .catch(() => {});
  };

  const resetPreview = () => {
    setPreview(null);
    setHighValueAck(false);
  };

  const handleQty = async (dishId: string, qty: number) => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    resetPreview();
    try {
      const updated = await api.updateCartQty(token, dishId, qty);
      onCartChange(updated);
      refreshCoupons();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update item.');
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    resetPreview();
    try {
      const updated = await api.clearCart(token);
      onCartChange(updated);
      refreshCoupons();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to clear bag.');
    } finally {
      setBusy(false);
    }
  };

  const handleModeSwitch = async (nextMode: OrderMode) => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    resetPreview();
    try {
      const updated = await api.updateCheckoutMeta(token, { order_mode: nextMode });
      onCartChange(updated);
      refreshCoupons();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change delivery mode.');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectAddress = async (addr: string) => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    resetPreview();
    try {
      const updated = await api.updateCheckoutMeta(token, {
        order_mode: activeMode === 'train' ? 'standard' : activeMode,
        selected_address: addr,
      });
      onCartChange(updated);
      setNotice('Delivery address updated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not select address.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNewAddress = async () => {
    if (!token) return;
    if (newAddressText.trim().length < 5) {
      setError('Enter a complete address (at least 5 characters).');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    resetPreview();
    try {
      const res = await api.addAddress(token, {
        label: newAddressLabel,
        address: newAddressText.trim(),
        city: user?.city,
      });
      setAddresses(res.addresses);
      const updated = await api.updateCheckoutMeta(token, {
        selected_address: newAddressText.trim(),
      });
      onCartChange(updated);
      setNewAddressText('');
      setShowAddAddress(false);
      setNotice('Saved to your address history and selected for this order.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save address.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTrainDetails = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    resetPreview();
    try {
      const updated = await api.updateCheckoutMeta(token, {
        order_mode: 'train',
        train_details: {
          train_number: trainNumber,
          train_name: trainName || undefined,
          coach,
          seat,
          station,
          pnr: pnr || undefined,
        },
      });
      onCartChange(updated);
      refreshCoupons();
      setNotice('Train delivery details saved. You can now use coupon TRAIN75 (₹249+).');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Please complete required train details.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCorporateDetails = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    resetPreview();
    try {
      const updated = await api.updateCheckoutMeta(token, {
        order_mode: 'corporate',
        corporate_details: {
          company_name: companyName,
          employee_id: employeeId,
          department: department || undefined,
          cost_center: costCenter || undefined,
          billing_type: billingType,
        },
      });
      onCartChange(updated);
      refreshCoupons();
      setNotice('Employer / employee meal details saved. You can use coupon CORP150 (₹499+).');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Enter Company name and Employee ID.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCoupon = async (code: string) => {
    if (!token || !code.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    resetPreview();
    try {
      const updated = await api.applyCoupon(token, code.trim());
      onCartChange(updated);
      setCouponInput('');
      setNotice(updated.coupon_note || `Coupon ${code.toUpperCase()} applied.`);
      refreshCoupons();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Coupon could not be applied.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveCoupon = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    resetPreview();
    try {
      const updated = await api.removeCoupon(token);
      onCartChange(updated);
      refreshCoupons();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove coupon.');
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      // Ensure required train/corporate details are saved before checkout
      if (activeMode === 'train' && !cart?.train_details) {
        if (!trainNumber.trim() || !coach.trim() || !seat.trim() || !station.trim()) {
          setError('Fill in Train number, Coach, Seat, and Station, then save Train details.');
          setBusy(false);
          return;
        }
        const saved = await api.updateCheckoutMeta(token, {
          order_mode: 'train',
          train_details: {
            train_number: trainNumber,
            train_name: trainName || undefined,
            coach,
            seat,
            station,
            pnr: pnr || undefined,
          },
        });
        onCartChange(saved);
      }
      if (activeMode === 'corporate' && !cart?.corporate_details) {
        if (!companyName.trim() || !employeeId.trim()) {
          setError('Fill in Company / Employer name and Employee ID, then save details.');
          setBusy(false);
          return;
        }
        const saved = await api.updateCheckoutMeta(token, {
          order_mode: 'corporate',
          corporate_details: {
            company_name: companyName,
            employee_id: employeeId,
            department: department || undefined,
            cost_center: costCenter || undefined,
            billing_type: billingType,
          },
        });
        onCartChange(saved);
      }

      const p = await api.previewOrder(token);
      setPreview(p);
      setHighValueAck(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not preview order.');
    } finally {
      setBusy(false);
    }
  };

  const handlePlace = async () => {
    if (!token || !preview) return;
    if (preview.requires_high_value_confirmation && !highValueAck) {
      setError(`Confirm that you want to place this ₹${preview.total} order above ₹2,000.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const placed = await api.placeOrder(
        token,
        preview.confirmation_id,
        preview.requires_high_value_confirmation ? highValueAck : false,
      );
      onOrderPlaced(placed);
      resetPreview();
      const updated = await api.getCart(token);
      onCartChange(updated);
      onClose();
      onGoToOrders();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not place order.');
    } finally {
      setBusy(false);
    }
  };

  const discount = cart?.discount_amount ?? 0;

  // Smart offer progress hint (real backend coupon thresholds)
  const subtotal = cart?.subtotal ?? 0;
  const offerTarget = (() => {
    if (!cart || subtotal <= 0) return null;
    if (activeMode === 'corporate' && subtotal < 499) {
      return { code: 'CORP150', needed: 499 - subtotal, save: 150, goal: 499 };
    }
    if (activeMode === 'train' && subtotal < 249) {
      return { code: 'TRAIN75', needed: 249 - subtotal, save: 75, goal: 249 };
    }
    if (activeMode === 'standard') {
      if (subtotal < 199) {
        return { code: 'FIRST50', needed: 199 - subtotal, save: 50, goal: 199 };
      }
      if (subtotal < 399 && cart.coupon_code !== 'SAVE100') {
        return { code: 'SAVE100', needed: 399 - subtotal, save: 100, goal: 399 };
      }
    }
    return null;
  })();

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-md flex-col bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-accent" />
            <h2 className="text-lg font-semibold text-ink">Your Bag</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-muted hover:bg-paper hover:text-ink"
            aria-label="Close bag"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {error && (
            <div className="mb-3 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger">
              {error}
            </div>
          )}
          {notice && (
            <div className="mb-3 flex items-center gap-1.5 rounded-lg border border-safe/30 bg-safe/5 px-3 py-2 text-xs text-safe">
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {!token || !user ? (
            <div className="py-16 text-center">
              <p className="text-base font-semibold text-ink">Sign in to build your bag</p>
              <p className="mt-1 text-xs text-ink-muted">
                Your cart stays protected by server-side diet and allergen rules.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAuth();
                }}
                className="mt-5 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover"
              >
                Sign In / Try Demo
              </button>
            </div>
          ) : !cart || cart.items.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-base font-semibold text-ink">Your bag is empty</p>
              <p className="mt-1 text-xs text-ink-muted">
                Pick dishes from Explore or ask Genie to put a meal together for you.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Restaurant header */}
              <div className="flex items-start justify-between">
                <div className="min-w-0 pr-2">
                  <p className="text-base font-semibold text-ink">{cart.restaurant_name}</p>
                  <p className="text-xs text-ink-muted">
                    Est. {cart.estimated_eta_minutes} mins · {cart.delivery_address}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleClear}
                  disabled={busy}
                  className="inline-flex shrink-0 items-center gap-1 text-xs text-ink-subtle hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
              </div>

              {/* Cart Items with real dish photos */}
              <div className="divide-y divide-line border-y border-line">
                {cart.items.map((item) => {
                  const nutrition = getDishNutrition(item.name);
                  const itemCalories = nutrition.calories * item.quantity;
                  const itemProtein = nutrition.protein_g * item.quantity;
                  return (
                    <div key={item.dish_id} className="flex items-center justify-between gap-3 py-3">
                      {(() => {
                        const img = getDishImage(item.name);
                        return img ? (
                          <img
                            src={img}
                            alt={item.name}
                            loading="lazy"
                            className="h-12 w-12 shrink-0 rounded-xl border border-line/70 object-cover shadow-sm"
                          />
                        ) : (
                          <DishPlaceholder
                            label={item.name}
                            className="h-12 w-12 shrink-0 rounded-xl border border-line/70 shadow-sm"
                          />
                        );
                      })()}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">{item.name}</p>
                        <p className="text-xs tabular-nums text-ink-subtle">₹{item.unit_price}</p>
                        <p className="text-[11px] tabular-nums text-ink-muted">
                          ~{itemCalories} kcal · {formatProtein(itemProtein)} protein
                        </p>
                      </div>
                      <div className="flex items-center gap-1 rounded-lg border border-accent/40 bg-accent/5 px-1 py-0.5 text-accent">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleQty(item.dish_id, item.quantity - 1)}
                          className="rounded p-1 hover:bg-accent/15"
                          aria-label={`Remove one ${item.name}`}
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-5 text-center text-xs font-bold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleQty(item.dish_id, item.quantity + 1)}
                          className="rounded p-1 hover:bg-accent/15"
                          aria-label={`Add one more ${item.name}`}
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                      <span className="w-14 text-right text-sm font-bold tabular-nums text-ink">
                        ₹{item.line_total}
                      </span>
                    </div>
                  );
                })}
              </div>
              {(() => {
                const totals = getCartNutritionTotals(cart.items);
                return (
                  <div className="flex items-center justify-between text-xs text-ink-muted">
                    <span>Estimated nutrition total</span>
                    <span className="font-semibold tabular-nums text-ink">
                      ~{totals.calories} kcal · {formatProtein(totals.protein_g)} protein
                    </span>
                  </div>
                );
              })()}

              {/* Smart Coupon Unlock Progress Bar */}
              {offerTarget && (
                <div className="rounded-xl bg-accent/5 p-3 ring-1 ring-accent/20">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                      <Sparkles className="h-3.5 w-3.5 text-accent" />
                      Add ₹{offerTarget.needed} more for{' '}
                      <span className="text-accent">₹{offerTarget.save} OFF</span>
                    </span>
                    <span className="font-mono text-[11px] font-bold text-accent">
                      {offerTarget.code}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white">
                    <div
                      className="h-full rounded-full bg-accent transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.round((subtotal / offerTarget.goal) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Applied Savings Celebration */}
              {discount > 0 && cart.coupon_code && (
                <div className="flex items-center justify-between rounded-xl bg-safe/10 px-3.5 py-2.5 text-xs ring-1 ring-safe/25">
                  <span className="inline-flex items-center gap-1.5 font-bold text-safe">
                    <Check className="h-4 w-4" />
                    Yay! You saved ₹{discount} with {cart.coupon_code}
                  </span>
                </div>
              )}

              {/* Delivery Mode Switcher */}
              <div className="space-y-2.5 rounded-xl border border-line bg-paper/50 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  Delivery Mode
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { key: 'standard' as OrderMode, label: 'Address', icon: Home },
                    { key: 'train' as OrderMode, label: 'On Train', icon: TrainFront },
                    { key: 'corporate' as OrderMode, label: 'Work Meal', icon: Briefcase },
                  ].map((m) => {
                    const Icon = m.icon;
                    const active = activeMode === m.key;
                    return (
                      <button
                        key={m.key}
                        type="button"
                        disabled={busy}
                        onClick={() => handleModeSwitch(m.key)}
                        className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs font-medium transition ${
                          active
                            ? 'border-accent bg-surface text-accent shadow-sm'
                            : 'border-line bg-paper text-ink-muted hover:text-ink'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span>{m.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Standard Saved Addresses & History */}
                {activeMode === 'standard' && (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-ink-muted">
                        Saved Addresses &amp; History
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAddAddress((v) => !v)}
                        className="text-[11px] font-semibold text-accent hover:underline"
                      >
                        {showAddAddress ? 'Cancel' : '+ Add Address'}
                      </button>
                    </div>
                    {showAddAddress && (
                      <div className="space-y-2 rounded-lg border border-line bg-surface p-2.5">
                        <div className="flex gap-1.5">
                          {(['Home', 'Work', 'Other'] as const).map((lbl) => (
                            <button
                              key={lbl}
                              type="button"
                              onClick={() => setNewAddressLabel(lbl)}
                              className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                                newAddressLabel === lbl
                                  ? 'border-accent bg-accent/10 text-accent'
                                  : 'border-line text-ink-muted'
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                        <input
                          value={newAddressText}
                          onChange={(e) => setNewAddressText(e.target.value)}
                          placeholder="Flat / Street / Landmark / Area"
                          className="w-full rounded-lg border border-line bg-paper/50 px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleSaveNewAddress}
                          className="w-full rounded-lg bg-ink py-1.5 text-xs font-semibold text-white hover:bg-black disabled:opacity-60"
                        >
                          Save &amp; Deliver Here
                        </button>
                      </div>
                    )}
                    <div className="max-h-36 space-y-1.5 overflow-y-auto">
                      {addresses.map((a) => {
                        const selected =
                          cart.delivery_address.trim().toLowerCase() ===
                          a.address.trim().toLowerCase();
                        return (
                          <button
                            key={a.id}
                            type="button"
                            disabled={busy}
                            onClick={() => handleSelectAddress(a.address)}
                            className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                              selected
                                ? 'border-accent bg-surface'
                                : 'border-line bg-surface/60 hover:border-ink-subtle'
                            }`}
                          >
                            <MapPin
                              className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                selected ? 'text-accent' : 'text-ink-subtle'
                              }`}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block font-semibold text-ink">{a.label}</span>
                              <span className="line-clamp-2 text-[11px] text-ink-muted">
                                {a.address}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Order on Train */}
                {activeMode === 'train' && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={trainNumber}
                        onChange={(e) => setTrainNumber(e.target.value)}
                        placeholder="Train No. (e.g. 12628) *"
                        className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                      />
                      <input
                        value={trainName}
                        onChange={(e) => setTrainName(e.target.value)}
                        placeholder="Train name (optional)"
                        className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        value={coach}
                        onChange={(e) => setCoach(e.target.value)}
                        placeholder="Coach (B3) *"
                        className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs uppercase text-ink focus:border-accent focus:outline-none"
                      />
                      <input
                        value={seat}
                        onChange={(e) => setSeat(e.target.value)}
                        placeholder="Seat (24) *"
                        className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                      />
                      <input
                        value={pnr}
                        onChange={(e) => setPnr(e.target.value)}
                        placeholder="PNR (opt.)"
                        className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                      />
                    </div>
                    <input
                      value={station}
                      onChange={(e) => setStation(e.target.value)}
                      placeholder="Delivery station (e.g. Bengaluru City Jn / SBC) *"
                      className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSaveTrainDetails}
                      className="w-full rounded-lg bg-ink py-1.5 text-xs font-semibold text-white hover:bg-black disabled:opacity-60"
                    >
                      Save Train Delivery Details
                    </button>
                  </div>
                )}

                {/* Corporate / Employer & Employee Meal */}
                {activeMode === 'corporate' && (
                  <div className="space-y-2 pt-1">
                    <input
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="Employer / Company name *"
                      className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={employeeId}
                        onChange={(e) => setEmployeeId(e.target.value)}
                        placeholder="Employee ID *"
                        className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                      />
                      <input
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                        placeholder="Team / Dept (opt.)"
                        className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setBillingType('employer_paid')}
                        className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium ${
                          billingType === 'employer_paid'
                            ? 'border-accent bg-surface text-accent'
                            : 'border-line text-ink-muted'
                        }`}
                      >
                        Employer Paid
                      </button>
                      <button
                        type="button"
                        onClick={() => setBillingType('reimbursement')}
                        className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium ${
                          billingType === 'reimbursement'
                            ? 'border-accent bg-surface text-accent'
                            : 'border-line text-ink-muted'
                        }`}
                      >
                        Reimbursement
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSaveCorporateDetails}
                      className="w-full rounded-lg bg-ink py-1.5 text-xs font-semibold text-white hover:bg-black disabled:opacity-60"
                    >
                      Save Work Meal Details
                    </button>
                  </div>
                )}
              </div>

              {/* Coupon Codes */}
              <div className="space-y-2 rounded-xl border border-line bg-paper/50 p-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                    <Tag className="h-3.5 w-3.5 text-accent" />
                    Coupons &amp; Offers
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCoupons((v) => !v)}
                    className="text-[11px] font-semibold text-accent hover:underline"
                  >
                    {showCoupons ? 'Hide offers' : `View ${coupons.length} offers`}
                  </button>
                </div>

                {cart.coupon_code && discount > 0 ? (
                  <div className="flex items-center justify-between rounded-lg border border-safe/30 bg-safe/5 px-3 py-2 text-xs">
                    <div>
                      <span className="font-mono font-semibold text-safe">{cart.coupon_code}</span>
                      <span className="ml-1.5 text-ink-muted">saved ₹{discount}</span>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRemoveCoupon}
                      className="font-semibold text-danger hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-1.5">
                    <input
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="Enter code (FIRST50, TRAIN75…)"
                      className="flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-xs uppercase text-ink focus:border-accent focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy || !couponInput.trim()}
                      onClick={() => handleApplyCoupon(couponInput)}
                      className="rounded-lg bg-ink px-3 py-1.5 text-xs font-semibold text-white hover:bg-black disabled:opacity-50"
                    >
                      Apply
                    </button>
                  </div>
                )}

                {showCoupons && (
                  <div className="space-y-1.5 pt-1">
                    {coupons.map((c) => (
                      <div
                        key={c.code}
                        className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-semibold text-ink">{c.code}</span>
                            <span className="text-[11px] font-medium text-safe">{c.title}</span>
                          </div>
                          <p className="text-[11px] text-ink-muted">
                            {c.eligible ? c.description : c.status_note || c.description}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy || !c.eligible || c.applied}
                          onClick={() => handleApplyCoupon(c.code)}
                          className="shrink-0 rounded-md border border-line px-2 py-1 text-[11px] font-semibold text-accent hover:border-accent disabled:opacity-40"
                        >
                          {c.applied ? 'Applied' : 'Apply'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Bill Summary */}
              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between tabular-nums text-ink-muted">
                  <span>Item total</span>
                  <span>₹{cart.subtotal}</span>
                </div>
                <div className="flex justify-between tabular-nums text-ink-muted">
                  <span>Delivery fee</span>
                  <span>{cart.delivery_fee === 0 ? 'Free' : `₹${cart.delivery_fee}`}</span>
                </div>
                <div className="flex justify-between tabular-nums text-ink-muted">
                  <span>GST (5%)</span>
                  <span>₹{cart.taxes}</span>
                </div>
                {discount > 0 && (
                  <div className="flex justify-between tabular-nums font-medium text-safe">
                    <span>Coupon ({cart.coupon_code})</span>
                    <span>−₹{discount}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-line pt-2.5 text-base font-semibold tabular-nums text-ink">
                  <span>To pay</span>
                  <span>₹{cart.total}</span>
                </div>
              </div>

              {cart.requires_high_value_confirmation && (
                <div className="flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/5 p-3 text-xs text-warn">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Orders over ₹{cart.high_value_threshold} require an explicit second confirmation
                    before placing.
                  </span>
                </div>
              )}

              {preview && (
                <div className="space-y-2 rounded-xl border border-line bg-paper/70 p-3.5">
                  <div className="flex items-center justify-between text-xs text-ink-subtle">
                    <span>Confirmation ID ready</span>
                    <span className="font-mono">{preview.confirmation_id.slice(0, 14)}…</span>
                  </div>
                  <p className="text-[11px] text-ink-muted">{preview.delivery_address}</p>
                  {preview.requires_high_value_confirmation && (
                    <label className="flex cursor-pointer items-start gap-2 text-xs text-warn">
                      <input
                        type="checkbox"
                        checked={highValueAck}
                        onChange={(e) => setHighValueAck(e.target.checked)}
                        className="mt-0.5 accent-amber-700"
                      />
                      <span>
                        I explicitly confirm placing this ₹{preview.total} order above ₹2,000.
                      </span>
                    </label>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {token && cart && cart.items.length > 0 && (
          <div className="border-t border-line bg-surface p-4 shadow-[0_-4px_16px_rgba(0,0,0,0.06)]">
            {!preview ? (
              <button
                type="button"
                disabled={busy}
                onClick={handlePreview}
                className="flex w-full items-center justify-between rounded-xl bg-accent px-5 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-accent-hover disabled:opacity-60"
              >
                <span className="tabular-nums">
                  ₹{cart.total}
                  {discount > 0 && (
                    <span className="ml-1.5 text-xs font-medium text-white/85">
                      (Saved ₹{discount})
                    </span>
                  )}
                </span>
                <span>Review &amp; Checkout →</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={handlePlace}
                className="flex w-full items-center justify-between rounded-xl bg-safe px-5 py-3.5 text-sm font-bold text-white shadow-md transition hover:opacity-95 disabled:opacity-60"
              >
                <span>Confirm &amp; Pay ₹{preview.total}</span>
                <span>Place Order →</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
