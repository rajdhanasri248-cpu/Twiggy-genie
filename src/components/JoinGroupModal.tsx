import React, { useEffect, useState } from 'react';
import { Plus, Users, X } from 'lucide-react';
import { api, ApiError } from '../api';
import type { DishItem, GroupOrder } from '../types';

interface JoinGroupModalProps {
  open: boolean;
  initialCode?: string;
  onClose: () => void;
}

export const JoinGroupModal: React.FC<JoinGroupModalProps> = ({
  open,
  initialCode = '',
  onClose,
}) => {
  const [code, setCode] = useState(initialCode);
  const [participant, setParticipant] = useState('');
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [menu, setMenu] = useState<DishItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (initialCode) {
      setCode(initialCode);
    }
  }, [initialCode]);

  const loadGroup = async (targetCode: string) => {
    const clean = targetCode.trim().toUpperCase();
    if (!clean) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const g = await api.getGroupOrder(clean);
      setGroup(g);
      const m = await api.catalogMenu(g.restaurant_id, g.city);
      setMenu(m.dishes);
    } catch (err) {
      setGroup(null);
      setMenu([]);
      setError(err instanceof ApiError ? err.message : 'Group order not found.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && initialCode) {
      void loadGroup(initialCode);
    }
  }, [open, initialCode]);

  if (!open) return null;

  const handleAdd = async (dish: DishItem) => {
    if (!group) return;
    setError(null);
    setNotice(null);
    try {
      const updated = await api.addGroupItem(
        group.code,
        participant.trim() || 'Guest',
        dish.id,
        1,
      );
      setGroup(updated);
      setNotice(`Added ${dish.name} for ${participant.trim() || 'Guest'}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add item.');
    }
  };

  const groupTotal = (group?.entries ?? []).reduce(
    (sum, e) => sum + e.quantity * e.unit_price,
    0,
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-accent" />
            <div>
              <h2 className="text-lg font-semibold text-ink">Join Group Order</h2>
              <p className="text-xs text-ink-muted">
                Enter a shared group code to add your dishes to a friend&apos;s order.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-muted hover:bg-paper hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadGroup(code);
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="e.g. GRP4A2B9F"
              className="flex-1 rounded-lg border border-line bg-paper/50 px-3 py-2 font-mono text-sm uppercase focus:border-accent focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !code.trim()}
              className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-black disabled:opacity-60"
            >
              {loading ? 'Loading…' : 'Open Group'}
            </button>
          </form>

          {error && (
            <div className="mt-3 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger">
              {error}
            </div>
          )}
          {notice && (
            <div className="mt-3 rounded-lg border border-safe/30 bg-safe/5 px-3 py-2 text-xs text-safe">
              {notice}
            </div>
          )}

          {group && (
            <div className="mt-5 space-y-5">
              <div className="rounded-xl border border-line bg-paper/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs text-accent">{group.code}</p>
                    <h3 className="text-base font-semibold text-ink">{group.restaurant_name}</h3>
                    <p className="text-xs text-ink-muted">
                      Hosted by {group.host_name} · {group.city}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-ink-muted">Group total</p>
                    <p className="text-lg font-semibold tabular-nums text-ink">₹{groupTotal}</p>
                  </div>
                </div>

                {group.entries.length > 0 && (
                  <div className="mt-3 divide-y divide-line border-t border-line pt-2 text-xs">
                    {group.entries.map((entry) => (
                      <div key={entry.id} className="flex items-center justify-between py-1.5">
                        <span>
                          <strong>{entry.participant_name}</strong> · {entry.quantity}×{' '}
                          {entry.dish_name}
                        </span>
                        <span className="tabular-nums text-ink-muted">
                          ₹{entry.quantity * entry.unit_price}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                  Your name
                </label>
                <input
                  value={participant}
                  onChange={(e) => setParticipant(e.target.value)}
                  placeholder="Enter your name before adding dishes"
                  className="w-full rounded-lg border border-line bg-paper/50 px-3 py-2 text-sm focus:border-accent focus:outline-none"
                />
              </div>

              <div className="divide-y divide-line rounded-xl border border-line">
                {menu.slice(0, 15).map((dish) => (
                  <div key={dish.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <p className="text-sm font-medium text-ink">{dish.name}</p>
                      <p className="text-xs text-ink-muted">
                        {dish.veg_type} · ₹{dish.price}
                        {dish.allergens.length > 0 ? ` · ${dish.allergens.join(', ')}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAdd(dish)}
                      className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
