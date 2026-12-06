import { useCallback, useEffect, useState } from 'react';
import {
  BookHeart,
  Check,
  Coffee,
  Footprints,
  Home,
  MapPin,
  NotebookPen,
  Pencil,
  Phone,
  Search,
  Sparkles,
  Trash2,
  Users,
  Utensils,
  X
} from 'lucide-react';
import { formatShortISODate } from '../../shared/dates.js';
import type {
  Circle,
  InteractionKind,
  PersonEnriched,
  RecentInteractionItem
} from '../../shared/types.js';
import {
  CIRCLE_PALETTES,
  INTERACTION_KIND_LABELS,
  api
} from '../lib/api.js';

interface MomentsViewProps {
  circles: Circle[];
  people: PersonEnriched[];
  refreshKey: number;
  onOpenPerson: (personId: string) => void;
  onUpdated: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  onOpenQuickLog: () => void;
}

const PAGE_SIZE = 20;

const KIND_ICONS: Record<InteractionKind, typeof Coffee> = {
  coffee: Coffee,
  meal: Utensils,
  walk: Footprints,
  call: Phone,
  visit: Home,
  meetup: Users,
  note: NotebookPen
};

export function MomentsView({
  circles,
  people,
  refreshKey,
  onOpenPerson,
  onUpdated,
  onNotify,
  onOpenQuickLog
}: MomentsViewProps) {
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [personFilter, setPersonFilter] = useState<string>('all');
  const [circleFilter, setCircleFilter] = useState<string>('all');
  const [followUpFilter, setFollowUpFilter] = useState<'all' | 'open' | 'done'>(
    'all'
  );
  const [kindFilter, setKindFilter] = useState<'all' | InteractionKind>('all');

  const [items, setItems] = useState<RecentInteractionItem[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editKind, setEditKind] = useState<InteractionKind>('coffee');
  const [editOccurredAt, setEditOccurredAt] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editFollowUp, setEditFollowUp] = useState('');
  const [editFollowUpDone, setEditFollowUpDone] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (
      circleFilter !== 'all' &&
      !circles.some((c) => c.id === circleFilter)
    ) {
      setCircleFilter('all');
    }
  }, [circles, circleFilter]);

  const fetchPage = useCallback(
    async (offset: number, append: boolean) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await api.queryInteractions({
          q: debouncedQuery || undefined,
          personId: personFilter,
          circleId: circleFilter,
          kind: kindFilter,
          followUp: followUpFilter,
          limit: PAGE_SIZE,
          offset
        });
        setTotal(res.total);
        setHasMore(res.hasMore);
        setItems((prev) => {
          if (!append) return res.interactions;
          const seen = new Set(prev.map((i) => i.id));
          return [
            ...prev,
            ...res.interactions.filter((item) => !seen.has(item.id))
          ];
        });
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to load moments.'
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [debouncedQuery, personFilter, circleFilter, kindFilter, followUpFilter]
  );

  useEffect(() => {
    void fetchPage(0, false);
  }, [fetchPage, refreshKey]);

  const hasActiveFilters =
    searchInput.trim() !== '' ||
    personFilter !== 'all' ||
    circleFilter !== 'all' ||
    followUpFilter !== 'all' ||
    kindFilter !== 'all';

  const clearFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setPersonFilter('all');
    setCircleFilter('all');
    setFollowUpFilter('all');
    setKindFilter('all');
  };

  const startEdit = (item: RecentInteractionItem) => {
    setEditingId(item.id);
    setEditKind(item.kind);
    setEditOccurredAt(item.occurredAt);
    setEditLocation(item.location);
    setEditSummary(item.summary);
    setEditFollowUp(item.followUp);
    setEditFollowUpDone(item.followUpDone);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId) return;
    if (!editSummary.trim()) {
      onNotify('Interaction summary cannot be empty.', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      await api.updateInteraction(editingId, {
        kind: editKind,
        occurredAt: editOccurredAt,
        location: editLocation.trim(),
        summary: editSummary.trim(),
        followUp: editFollowUp.trim(),
        followUpDone: editFollowUp.trim() ? editFollowUpDone : false
      });
      setEditingId(null);
      await onUpdated();
      onNotify('Updated moment.');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to update moment.',
        'error'
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleFollowUp = async (item: RecentInteractionItem) => {
    try {
      const nextDone = !item.followUpDone;
      await api.updateInteraction(item.id, { followUpDone: nextDone });
      await onUpdated();
      onNotify(
        nextDone
          ? `Marked follow-up with ${item.personName} as done.`
          : `Reopened follow-up with ${item.personName}.`
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to update follow-up.',
        'error'
      );
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteInteraction(id);
      if (editingId === id) {
        setEditingId(null);
      }
      await onUpdated();
      onNotify('Removed catch-up entry.');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to delete moment.',
        'error'
      );
    }
  };

  return (
    <div className="space-y-6">
      <section className="warm-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-6">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#F4EDE3] px-2.5 py-1 text-xs font-medium text-[#5E5048]">
            <BookHeart className="h-3.5 w-3.5 text-[#C86D51]" />
            Moments Journal
          </div>
          <h2 className="mt-2 font-editorial text-2xl font-semibold text-[#2B2420]">
            Real-Life Catch-Ups &amp; Memories
          </h2>
          <p className="mt-1 text-sm text-[#6F6158]">
            A quiet chronological log of coffees, dinners, walks, and phone calls — never scraped from social feeds.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenQuickLog}
          className="inline-flex items-center gap-2 rounded-xl bg-[#C86D51] px-4 py-2 text-sm font-medium text-[#FFFDF9] hover:bg-[#B55E43]"
        >
          <Sparkles className="h-4 w-4" />
          Quick Log (⌘K)
        </button>
      </section>

      {/* Search & Filters */}
      <section className="warm-card space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8C7B70]" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search memories, venues, people, or follow-ups..."
              className="w-full rounded-xl border border-[#E2D6C5] bg-[#FAF6F0] py-2 pl-9 pr-3 text-sm text-[#2B2420] placeholder-[#9B8B7E] focus:border-[#C86D51] focus:outline-none"
            />
          </div>

          <select
            value={personFilter}
            onChange={(e) => setPersonFilter(e.target.value)}
            className="rounded-xl border border-[#E2D6C5] bg-[#FAF6F0] px-3 py-2 text-xs font-medium text-[#2B2420]"
          >
            <option value="all">All People</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={circleFilter}
            onChange={(e) => setCircleFilter(e.target.value)}
            className="rounded-xl border border-[#E2D6C5] bg-[#FAF6F0] px-3 py-2 text-xs font-medium text-[#2B2420]"
          >
            <option value="all">All Circles</option>
            {circles.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 rounded-xl border border-[#DFD2C2] bg-[#FFFDF9] px-3 py-2 text-xs font-medium text-[#6F6158] hover:bg-[#F4EDE3]"
            >
              <X className="h-3.5 w-3.5" />
              Clear filters
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setKindFilter('all')}
              className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                kindFilter === 'all'
                  ? 'bg-[#2B2420] text-[#FFFDF9]'
                  : 'border border-[#E8DFD3] bg-[#FFFDF9] text-[#5E5048] hover:bg-[#F4EDE3]'
              }`}
            >
              All Types
            </button>
            {(Object.keys(INTERACTION_KIND_LABELS) as InteractionKind[]).map(
              (k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                    kindFilter === k
                      ? 'bg-[#C86D51] text-[#FFFDF9]'
                      : 'border border-[#E8DFD3] bg-[#FFFDF9] text-[#5E5048] hover:bg-[#F4EDE3]'
                  }`}
                >
                  {INTERACTION_KIND_LABELS[k]}
                </button>
              )
            )}
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-[#F4EDE3] p-1 text-xs">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'open', label: 'Open Follow-ups' },
                { id: 'done', label: 'Done' }
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFollowUpFilter(opt.id)}
                className={`rounded-lg px-2.5 py-1 font-medium transition ${
                  followUpFilter === opt.id
                    ? 'bg-[#FFFDF9] text-[#2B2420] shadow-xs'
                    : 'text-[#6F6158] hover:text-[#2B2420]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-2xl border border-[#E8C4B6] bg-[#F8E7E0] px-4 py-3 text-xs font-medium text-[#9A4329]">
          {error}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="warm-card rounded-2xl p-10 text-center text-sm text-[#6F6158]">
          Loading moments...
        </div>
      ) : items.length === 0 ? (
        <div className="warm-card rounded-2xl p-10 text-center">
          <p className="font-editorial text-lg font-medium text-[#2B2420]">
            {hasActiveFilters
              ? 'No moments match your filters'
              : 'No logged moments here yet'}
          </p>
          <p className="mt-1 text-sm text-[#6F6158]">
            {hasActiveFilters ? (
              'Try clearing your search or choosing another filter.'
            ) : (
              <>
                Press{' '}
                <kbd className="rounded border px-1.5 py-0.5 text-xs">⌘K</kbd>{' '}
                anytime to log a catch-up in under 10 seconds.
              </>
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1 text-xs text-[#6F6158]">
            <span>
              Showing {items.length} of {total}{' '}
              {total === 1 ? 'moment' : 'moments'}
            </span>
          </div>

          {items.map((item) => {
            const Icon = KIND_ICONS[item.kind];
            const palette = CIRCLE_PALETTES[item.circleColor];

            if (editingId === item.id) {
              return (
                <form
                  key={item.id}
                  onSubmit={handleSaveEdit}
                  className="warm-card space-y-3 rounded-2xl p-4 sm:p-5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-editorial text-base font-semibold text-[#2B2420]">
                      Editing catch-up with {item.personName}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="rounded-lg p-1 text-[#8C7B70] hover:bg-[#F4EDE3]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <select
                      value={editKind}
                      onChange={(e) =>
                        setEditKind(e.target.value as InteractionKind)
                      }
                      className="rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-2 text-xs text-[#2B2420]"
                    >
                      {(
                        Object.keys(
                          INTERACTION_KIND_LABELS
                        ) as InteractionKind[]
                      ).map((k) => (
                        <option key={k} value={k}>
                          {INTERACTION_KIND_LABELS[k]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      value={editOccurredAt}
                      onChange={(e) => setEditOccurredAt(e.target.value)}
                      className="rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-2 text-xs text-[#2B2420]"
                    />
                    <input
                      type="text"
                      value={editLocation}
                      onChange={(e) => setEditLocation(e.target.value)}
                      placeholder="Where? (optional)"
                      className="rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-2 text-xs text-[#2B2420]"
                    />
                  </div>

                  <textarea
                    rows={2}
                    value={editSummary}
                    onChange={(e) => setEditSummary(e.target.value)}
                    className="w-full rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-2 text-sm text-[#2B2420]"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      type="text"
                      value={editFollowUp}
                      onChange={(e) => setEditFollowUp(e.target.value)}
                      placeholder="Follow-up thread (optional)"
                      className="min-w-[200px] flex-1 rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-2 text-xs text-[#2B2420]"
                    />
                    {editFollowUp.trim() && (
                      <label className="inline-flex items-center gap-1.5 text-xs text-[#5E5048]">
                        <input
                          type="checkbox"
                          checked={editFollowUpDone}
                          onChange={(e) =>
                            setEditFollowUpDone(e.target.checked)
                          }
                        />
                        Follow-up done
                      </label>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-xl px-3 py-2 text-xs font-medium text-[#6F6158] hover:bg-[#F4EDE3]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingEdit}
                        className="rounded-xl bg-[#C86D51] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B55E43] disabled:opacity-60"
                      >
                        {savingEdit ? 'Saving...' : 'Save Changes'}
                      </button>
                    </div>
                  </div>
                </form>
              );
            }

            return (
              <article
                key={item.id}
                className="warm-card flex items-start justify-between gap-4 rounded-2xl p-4 sm:p-5"
              >
                <div className="flex items-start gap-3.5">
                  <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F4EDE3] text-[#9A4329]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenPerson(item.personId)}
                        className="font-editorial text-base font-semibold text-[#2B2420] hover:text-[#C86D51]"
                      >
                        {item.personName}
                      </button>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${palette.badge}`}
                      >
                        {item.circleName}
                      </span>
                      <span className="text-xs text-[#6F6158]">
                        {formatShortISODate(item.occurredAt, true)}
                      </span>
                      {item.location && (
                        <span className="inline-flex items-center gap-1 text-xs text-[#6F6158]">
                          <MapPin className="h-3 w-3 text-[#8C7B70]" />
                          {item.location}
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#2B2420]">
                      {item.summary}
                    </p>
                    {item.followUp && (
                      <button
                        type="button"
                        onClick={() => void handleToggleFollowUp(item)}
                        title={
                          item.followUpDone
                            ? 'Reopen follow-up'
                            : 'Mark follow-up done'
                        }
                        className={`mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs transition ${
                          item.followUpDone
                            ? 'bg-[#E7F0E9] text-[#3B5941] line-through'
                            : 'bg-[#F9EEDB]/70 text-[#7D4F18] hover:bg-[#F4E2C2]'
                        }`}
                      >
                        <Check className="h-3 w-3 shrink-0" />
                        <span>
                          <strong>
                            {item.followUpDone ? 'Done:' : 'Follow-up:'}
                          </strong>{' '}
                          {item.followUp}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => startEdit(item)}
                    className="rounded-lg p-1.5 text-[#9B8B7E] hover:bg-[#EFE7DC] hover:text-[#2B2420]"
                    title="Edit entry"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    className="rounded-lg p-1.5 text-[#9B8B7E] hover:bg-[#F8E7E0] hover:text-[#9A4329]"
                    title="Delete entry"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </article>
            );
          })}

          {hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void fetchPage(items.length, true)}
                className="rounded-xl border border-[#DFD2C2] bg-[#FFFDF9] px-5 py-2.5 text-xs font-semibold text-[#2B2420] hover:bg-[#F4EDE3] disabled:opacity-60"
              >
                {loadingMore ? 'Loading more...' : 'Load more moments'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
