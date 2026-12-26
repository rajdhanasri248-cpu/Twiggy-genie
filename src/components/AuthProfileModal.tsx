import React, { useState } from 'react';
import { Briefcase, LogOut, MapPin, ShieldCheck, Trash2, X } from 'lucide-react';
import { api, ApiError } from '../api';
import type { Diet, SafeUser, SavedAddress } from '../types';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
const ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];
const DIETS: Array<{ value: Diet; label: string }> = [
  { value: 'veg', label: 'Vegetarian' },
  { value: 'jain', label: 'Jain' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'nonveg', label: 'Non-Veg' },
];

interface AuthProfileModalProps {
  open: boolean;
  onClose: () => void;
  user: SafeUser | null;
  token: string | null;
  onAuthenticated: (token: string, user: SafeUser) => void;
  onLogout: () => void;
}

export const AuthProfileModal: React.FC<AuthProfileModalProps> = ({
  open,
  onClose,
  user,
  token,
  onAuthenticated,
  onLogout,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('demo@twiggy.app');
  const [password, setPassword] = useState('twiggy1234');
  const [name, setName] = useState(user?.name ?? '');
  const [city, setCity] = useState(user?.city ?? 'Bengaluru');
  const [address, setAddress] = useState(
    user?.address ?? '42 Indiranagar 100ft Rd, Bengaluru 560038',
  );
  const [diet, setDiet] = useState<Diet>(user?.diet ?? 'veg');
  const [allergens, setAllergens] = useState<string[]>(user?.allergens ?? []);
  const [budget, setBudget] = useState<number>(user?.budget ?? 500);
  const [employerName, setEmployerName] = useState(user?.employer_name ?? '');
  const [employeeId, setEmployeeId] = useState(user?.employee_id ?? '');
  const [department, setDepartment] = useState(user?.department ?? '');
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  React.useEffect(() => {
    if (user) {
      setName(user.name);
      setCity(user.city);
      setAddress(user.address);
      setDiet(user.diet);
      setAllergens(user.allergens);
      setBudget(user.budget);
      setEmployerName(user.employer_name ?? '');
      setEmployeeId(user.employee_id ?? '');
      setDepartment(user.department ?? '');
      if (open && token) {
        void api
          .listAddresses(token)
          .then((r) => setSavedAddresses(r.addresses))
          .catch(() => {});
      }
    }
    setError(null);
    setSavedNotice(false);
  }, [user, open, token]);

  if (!open) return null;

  const toggleAllergen = (item: string) => {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item],
    );
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') {
        const res = await api.login(email, password);
        onAuthenticated(res.token, res.user);
        onClose();
      } else {
        const res = await api.signup({
          email,
          password,
          name: name || 'Twiggy Diner',
          city,
          address,
          diet,
          allergens,
          budget,
        });
        onAuthenticated(res.token, res.user);
        onClose();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError(null);
    setSavedNotice(false);
    try {
      const res = await api.updateProfile(token, {
        name,
        city,
        address,
        diet,
        allergens,
        budget: Number(budget) || 500,
        employer_name: employerName,
        employee_id: employeeId,
        department,
      });
      onAuthenticated(token, res.user);
      setSavedNotice(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update profile.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-ink">
              {user ? 'Dietary Profile & Account' : mode === 'login' ? 'Sign in to Twiggy' : 'Create Account'}
            </h2>
            <p className="text-xs text-ink-muted">
              Guardrails enforce your diet and allergens strictly on the server.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-muted hover:bg-paper hover:text-ink"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[75vh] overflow-y-auto px-6 py-5">
          {error && (
            <div className="mb-4 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
              {error}
            </div>
          )}
          {savedNotice && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-safe/30 bg-safe/5 px-3 py-2 text-sm text-safe">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              Profile updated. Server guardrails now enforce these rules immediately.
            </div>
          )}

          {!user ? (
            <form onSubmit={handleAuthSubmit} className="space-y-4">
              <div className="flex gap-2 rounded-lg bg-paper p-1">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className={`flex-1 rounded-md py-1.5 text-sm font-medium transition ${
                    mode === 'login'
                      ? 'bg-surface text-ink shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Log in
                </button>
                <button
                  type="button"
                  onClick={() => setMode('signup')}
                  className={`flex-1 rounded-md py-1.5 text-sm font-medium transition ${
                    mode === 'signup'
                      ? 'bg-surface text-ink shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Sign up
                </button>
              </div>

              {mode === 'signup' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-muted">Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    className="w-full rounded-lg border border-line bg-paper/50 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                    required
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-ink-muted">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-line bg-paper/50 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-ink-muted">Password</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-line bg-paper/50 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                  required
                  minLength={6}
                />
              </div>

              {mode === 'signup' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-ink-muted">City</label>
                      <select
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="w-full rounded-lg border border-line bg-paper/50 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                      >
                        {CITIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-ink-muted">Budget (₹)</label>
                      <input
                        type="number"
                        min={100}
                        step={50}
                        value={budget}
                        onChange={(e) => setBudget(Number(e.target.value))}
                        className="w-full rounded-lg border border-line bg-paper/50 px-3 py-2 text-sm tabular-nums text-ink focus:border-accent focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink-muted">Delivery Address</label>
                    <input
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      className="w-full rounded-lg border border-line bg-paper/50 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink-muted">Diet</label>
                    <div className="grid grid-cols-4 gap-2">
                      {DIETS.map((d) => (
                        <button
                          key={d.value}
                          type="button"
                          onClick={() => setDiet(d.value)}
                          className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                            diet === d.value
                              ? 'border-accent bg-accent/10 text-accent'
                              : 'border-line bg-paper/40 text-ink-muted hover:text-ink'
                          }`}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink-muted">Allergens to strictly block</label>
                    <div className="flex flex-wrap gap-2">
                      {ALLERGENS.map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`rounded-md border px-2.5 py-1 text-xs capitalize transition ${
                            allergens.includes(a)
                              ? 'border-danger bg-danger/10 font-medium text-danger'
                              : 'border-line text-ink-muted hover:text-ink'
                          }`}
                        >
                          {a.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-accent py-2.5 text-sm font-semibold text-white transition hover:bg-accent-hover disabled:opacity-60"
              >
                {busy ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Create Account'}
              </button>

              {mode === 'login' && (
                <div className="space-y-2 border-t border-line pt-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        const res = await api.login('demo@twiggy.app', 'twiggy1234');
                        onAuthenticated(res.token, res.user);
                        onClose();
                      } catch (err) {
                        setError(err instanceof ApiError ? err.message : 'Demo login failed.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="w-full rounded-lg border border-line bg-paper py-2 text-xs font-semibold text-ink transition hover:border-accent"
                  >
                    Instant Demo Login (Bengaluru · Veg · No Peanut)
                  </button>
                  <p className="text-center text-[11px] text-ink-subtle">
                    Demo credentials: <span className="font-mono">demo@twiggy.app</span> /{' '}
                    <span className="font-mono">twiggy1234</span>
                  </p>
                </div>
              )}
            </form>
          ) : (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="flex items-center justify-between rounded-lg bg-paper px-3 py-2 text-xs text-ink-muted">
                <span>
                  Signed in as <strong className="text-ink">{user.email}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onLogout();
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 font-medium text-danger hover:underline"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-muted">Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-lg border border-line bg-paper/50 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-muted">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-lg border border-line bg-paper/50 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-ink-muted">Delivery Address</label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-lg border border-line bg-paper/50 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-ink-muted">Default Budget (₹)</label>
                <input
                  type="number"
                  min={100}
                  step={50}
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value))}
                  className="w-full rounded-lg border border-line bg-paper/50 px-3 py-2 text-sm tabular-nums text-ink focus:border-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-muted">Diet Requirement</label>
                <div className="grid grid-cols-4 gap-2">
                  {DIETS.map((d) => (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() => setDiet(d.value)}
                      className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                        diet === d.value
                          ? 'border-accent bg-accent/10 text-accent'
                          : 'border-line bg-paper/40 text-ink-muted hover:text-ink'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-muted">Blocked Allergens</label>
                <div className="flex flex-wrap gap-2">
                  {ALLERGENS.map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => toggleAllergen(a)}
                      className={`rounded-md border px-2.5 py-1 text-xs capitalize transition ${
                        allergens.includes(a)
                          ? 'border-danger bg-danger/10 font-medium text-danger'
                          : 'border-line text-ink-muted hover:text-ink'
                      }`}
                    >
                      {a.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-line bg-paper/40 p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Briefcase className="h-3.5 w-3.5 text-accent" />
                  <span>Employer / Employee Meal Defaults</span>
                </div>
                <input
                  value={employerName}
                  onChange={(e) => setEmployerName(e.target.value)}
                  placeholder="Company / Employer name"
                  className="w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    value={employeeId}
                    onChange={(e) => setEmployeeId(e.target.value)}
                    placeholder="Employee ID (e.g. EMP-1042)"
                    className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                  />
                  <input
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="Department / Team"
                    className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                  />
                </div>
              </div>

              {savedAddresses.length > 0 && (
                <div className="space-y-2 rounded-xl border border-line bg-paper/40 p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <MapPin className="h-3.5 w-3.5 text-accent" />
                    <span>Saved Addresses &amp; History ({savedAddresses.length})</span>
                  </div>
                  <div className="max-h-32 space-y-1.5 overflow-y-auto">
                    {savedAddresses.map((addr) => (
                      <div
                        key={addr.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => setAddress(addr.address)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <span className="font-semibold text-ink">{addr.label}:</span>{' '}
                          <span className="truncate text-ink-muted">{addr.address}</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!token) return;
                            const r = await api.removeAddress(token, addr.id);
                            setSavedAddresses(r.addresses);
                          }}
                          className="rounded p-1 text-ink-subtle hover:text-danger"
                          aria-label={`Remove ${addr.label} address`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-ink py-2.5 text-sm font-semibold text-white transition hover:bg-black disabled:opacity-60"
              >
                {busy ? 'Saving…' : 'Save Guardrail Profile'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
