import { useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  CalendarHeart,
  Check,
  Clock,
  Coffee,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  X
} from 'lucide-react';
import {
  SHORT_MONTH_NAMES,
  formatShortISODate,
  todayLocalISO
} from '../../shared/dates.js';
import type {
  Interaction,
  InteractionKind,
  LifeDate,
  PersonEnriched
} from '../../shared/types.js';
import {
  CIRCLE_PALETTES,
  INTERACTION_KIND_LABELS,
  WARMTH_STYLE,
  api
} from '../lib/api.js';

interface PersonDetailDrawerProps {
  personId: string | null;
  onClose: () => void;
  onEditPerson: (person: PersonEnriched) => void;
  onDeletedPerson: () => Promise<void>;
  onUpdated: () => Promise<void>;
  onNotify?: (msg: string, tone?: 'success' | 'error') => void;
}

export function PersonDetailDrawer({
  personId,
  onClose,
  onEditPerson,
  onDeletedPerson,
  onUpdated,
  onNotify
}: PersonDetailDrawerProps) {
  const [person, setPerson] = useState<PersonEnriched | null>(null);
  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Add interaction form
  const [kind, setKind] = useState<InteractionKind>('coffee');
  const [occurredAt, setOccurredAt] = useState(todayLocalISO());
  const [location, setLocation] = useState('');
  const [summary, setSummary] = useState('');
  const [followUp, setFollowUp] = useState('');

  // Edit interaction inline
  const [editingInteractionId, setEditingInteractionId] = useState<
    string | null
  >(null);
  const [intEditKind, setIntEditKind] = useState<InteractionKind>('coffee');
  const [intEditOccurredAt, setIntEditOccurredAt] = useState('');
  const [intEditLocation, setIntEditLocation] = useState('');
  const [intEditSummary, setIntEditSummary] = useState('');
  const [intEditFollowUp, setIntEditFollowUp] = useState('');
  const [intEditFollowUpDone, setIntEditFollowUpDone] = useState(false);

  // Add life date form
  const [showAddDate, setShowAddDate] = useState(false);
  const [ldLabel, setLdLabel] = useState('');
  const [ldMonth, setLdMonth] = useState(1);
  const [ldDay, setLdDay] = useState(1);
  const [ldYear, setLdYear] = useState('');
  const [ldAnnual, setLdAnnual] = useState(true);
  const [ldNote, setLdNote] = useState('');

  // Edit life date inline
  const [editingLifeDateId, setEditingLifeDateId] = useState<string | null>(
    null
  );
  const [ldEditLabel, setLdEditLabel] = useState('');
  const [ldEditMonth, setLdEditMonth] = useState(1);
  const [ldEditDay, setLdEditDay] = useState(1);
  const [ldEditYear, setLdEditYear] = useState('');
  const [ldEditAnnual, setLdEditAnnual] = useState(true);
  const [ldEditNote, setLdEditNote] = useState('');

  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadDetail = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getPersonDetail(id);
      setPerson(data.person);
      setInteractions(data.interactions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load profile.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!personId) {
      setPerson(null);
      setInteractions([]);
      setConfirmDelete(false);
      setEditingInteractionId(null);
      setEditingLifeDateId(null);
      setError(null);
      return;
    }
    setOccurredAt(todayLocalISO());
    setConfirmDelete(false);
    setEditingInteractionId(null);
    setEditingLifeDateId(null);
    void loadDetail(personId);
  }, [personId]);

  if (!personId) return null;

  const handleAddInteraction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!person || !summary.trim()) return;
    setError(null);
    try {
      await api.createInteraction({
        personId: person.id,
        occurredAt,
        kind,
        location: location.trim(),
        summary: summary.trim(),
        followUp: followUp.trim()
      });
      setLocation('');
      setSummary('');
      setFollowUp('');
      await loadDetail(person.id);
      await onUpdated();
      onNotify?.(`Logged catch-up with ${person.name}.`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to save catch-up.';
      setError(msg);
      onNotify?.(msg, 'error');
    }
  };

  const startEditInteraction = (inter: Interaction) => {
    setEditingInteractionId(inter.id);
    setIntEditKind(inter.kind);
    setIntEditOccurredAt(inter.occurredAt);
    setIntEditLocation(inter.location);
    setIntEditSummary(inter.summary);
    setIntEditFollowUp(inter.followUp);
    setIntEditFollowUpDone(inter.followUpDone);
  };

  const handleSaveEditInteraction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!person || !editingInteractionId) return;
    if (!intEditSummary.trim()) {
      setError('Interaction summary cannot be empty.');
      return;
    }
    setError(null);
    try {
      await api.updateInteraction(editingInteractionId, {
        kind: intEditKind,
        occurredAt: intEditOccurredAt,
        location: intEditLocation.trim(),
        summary: intEditSummary.trim(),
        followUp: intEditFollowUp.trim(),
        followUpDone: intEditFollowUp.trim() ? intEditFollowUpDone : false
      });
      setEditingInteractionId(null);
      await loadDetail(person.id);
      await onUpdated();
      onNotify?.('Updated catch-up memory.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to update catch-up.';
      setError(msg);
      onNotify?.(msg, 'error');
    }
  };

  const handleToggleFollowUpDone = async (inter: Interaction) => {
    if (!person) return;
    setError(null);
    try {
      await api.updateInteraction(inter.id, {
        followUpDone: !inter.followUpDone
      });
      await loadDetail(person.id);
      await onUpdated();
      onNotify?.(
        !inter.followUpDone
          ? 'Marked follow-up thread as done.'
          : 'Reopened follow-up thread.'
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to update follow-up.';
      setError(msg);
      onNotify?.(msg, 'error');
    }
  };

  const handleDeleteInteraction = async (id: string) => {
    if (!person) return;
    setError(null);
    try {
      await api.deleteInteraction(id);
      if (editingInteractionId === id) {
        setEditingInteractionId(null);
      }
      await loadDetail(person.id);
      await onUpdated();
      onNotify?.('Removed catch-up entry.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to delete catch-up.';
      setError(msg);
      onNotify?.(msg, 'error');
    }
  };

  const handleAddLifeDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!person || !ldLabel.trim()) return;
    setError(null);
    try {
      await api.addLifeDate(person.id, {
        label: ldLabel.trim(),
        dateMonth: ldMonth,
        dateDay: ldDay,
        dateYear: ldYear.trim() ? Number(ldYear) : null,
        recurringAnnual: ldAnnual,
        note: ldNote.trim()
      });
      setLdLabel('');
      setLdYear('');
      setLdNote('');
      setShowAddDate(false);
      await loadDetail(person.id);
      await onUpdated();
      onNotify?.('Saved important life date.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to save life date.';
      setError(msg);
      onNotify?.(msg, 'error');
    }
  };

  const startEditLifeDate = (ld: LifeDate) => {
    setEditingLifeDateId(ld.id);
    setLdEditLabel(ld.label);
    setLdEditMonth(ld.dateMonth);
    setLdEditDay(ld.dateDay);
    setLdEditYear(ld.dateYear != null ? String(ld.dateYear) : '');
    setLdEditAnnual(ld.recurringAnnual);
    setLdEditNote(ld.note);
  };

  const handleSaveEditLifeDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!person || !editingLifeDateId) return;
    if (!ldEditLabel.trim()) {
      setError('Life date label cannot be empty.');
      return;
    }
    setError(null);
    try {
      await api.updateLifeDate(editingLifeDateId, {
        label: ldEditLabel.trim(),
        dateMonth: ldEditMonth,
        dateDay: ldEditDay,
        dateYear: ldEditYear.trim() ? Number(ldEditYear) : null,
        recurringAnnual: ldEditAnnual,
        note: ldEditNote.trim()
      });
      setEditingLifeDateId(null);
      await loadDetail(person.id);
      await onUpdated();
      onNotify?.('Updated life date.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to update life date.';
      setError(msg);
      onNotify?.(msg, 'error');
    }
  };

  const handleDeleteLifeDate = async (id: string) => {
    if (!person) return;
    setError(null);
    try {
      await api.deleteLifeDate(id);
      if (editingLifeDateId === id) {
        setEditingLifeDateId(null);
      }
      await loadDetail(person.id);
      await onUpdated();
      onNotify?.('Removed life date.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to delete life date.';
      setError(msg);
      onNotify?.(msg, 'error');
    }
  };

  const handleSnooze = async (days: number) => {
    if (!person) return;
    setError(null);
    try {
      await api.snoozePerson(person.id, days);
      await loadDetail(person.id);
      await onUpdated();
      onNotify?.(days === 0 ? 'Cleared snooze.' : `Snoozed gently for ${days} days.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to snooze.';
      setError(msg);
      onNotify?.(msg, 'error');
    }
  };

  const handleToggleArchive = async () => {
    if (!person) return;
    setError(null);
    const nextArchived = !person.archived;
    try {
      await api.updatePerson(person.id, { archived: nextArchived });
      await loadDetail(person.id);
      await onUpdated();
      onNotify?.(
        nextArchived
          ? `Archived ${person.name}.`
          : `Restored ${person.name} to active circles.`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to update archive state.';
      setError(msg);
      onNotify?.(msg, 'error');
    }
  };

  const handleDeletePerson = async () => {
    if (!person) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setError(null);
    try {
      await api.deletePerson(person.id);
      onClose();
      await onDeletedPerson();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to delete profile.';
      setError(msg);
      onNotify?.(msg, 'error');
    }
  };

  const palette = person ? CIRCLE_PALETTES[person.circleColor] : null;
  const warmth = person ? WARMTH_STYLE[person.cadence.status] : null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#2B2420]/35 backdrop-blur-xs"
      onClick={onClose}
    >
      <aside
        className="h-full w-full max-w-2xl overflow-y-auto border-l border-[#E8DFD3] bg-[#FAF6F0] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E8DFD3] pb-4">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#8C7B70]">
            Relationship Profile
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#8C7B70] hover:bg-[#EFE7DC] hover:text-[#2B2420]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-[#E8C4B6] bg-[#F8E7E0] px-3.5 py-2 text-xs font-medium text-[#9A4329]">
            {error}
          </div>
        )}

        {loading && !person ? (
          <div className="py-12 text-center text-sm text-[#6F6158]">
            Loading profile...
          </div>
        ) : person && palette && warmth ? (
          <div className="mt-5 space-y-6">
            {/* Identity Header */}
            <div className="warm-card rounded-2xl p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-editorial text-2xl font-semibold text-[#2B2420]">
                    {person.name}
                    {person.nickname && (
                      <span className="ml-2 text-base font-normal text-[#7D6C62]">
                        ({person.nickname})
                      </span>
                    )}
                  </h2>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${palette.badge}`}
                    >
                      {person.circleName} · every {person.cadence.effectiveCadenceDays}d
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        person.archived
                          ? 'bg-[#EFE9E1] text-[#6F6158]'
                          : warmth.pill
                      }`}
                    >
                      {person.archived
                        ? 'Archived'
                        : person.cadence.isSnoozed
                          ? `Snoozed until ${person.snoozedUntil}`
                          : warmth.label}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onEditPerson(person)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#DFD2C2] bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#2B2420] hover:bg-[#F4EDE3]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  {!person.archived && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleSnooze(person.cadence.isSnoozed ? 0 : 7)
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-[#DFD2C2] bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#5E5048] hover:bg-[#F4EDE3]"
                    >
                      <Clock className="h-3.5 w-3.5" />
                      {person.cadence.isSnoozed ? 'Unsnooze' : 'Snooze 1w'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleToggleArchive()}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#DFD2C2] bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#5E5048] hover:bg-[#F4EDE3]"
                  >
                    {person.archived ? (
                      <>
                        <ArchiveRestore className="h-3.5 w-3.5 text-[#3B5941]" />
                        Restore
                      </>
                    ) : (
                      <>
                        <Archive className="h-3.5 w-3.5" />
                        Archive
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeletePerson()}
                    className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium ${
                      confirmDelete
                        ? 'bg-[#B34F36] text-white'
                        : 'text-[#9A4329] hover:bg-[#F8E7E0]'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {confirmDelete ? 'Confirm delete' : 'Delete'}
                  </button>
                </div>
              </div>

              <div className="mt-4 space-y-2 text-xs text-[#5E5048]">
                {(person.neighborhood || person.city) && (
                  <p className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#8C7B70]" />
                    {[person.neighborhood, person.city]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                )}
                {person.howWeMet && (
                  <p>
                    <strong className="text-[#2B2420]">How you met:</strong>{' '}
                    {person.howWeMet}
                  </p>
                )}
                {person.preferredVibe && (
                  <p>
                    <strong className="text-[#2B2420]">Preferred vibe:</strong>{' '}
                    {person.preferredVibe}
                  </p>
                )}
                {person.pinnedContext && (
                  <p className="rounded-xl bg-[#FAF6F0] p-3 text-sm leading-relaxed text-[#2B2420]">
                    {person.pinnedContext}
                  </p>
                )}
              </div>

              {person.sharedInterests.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {person.sharedInterests.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-lg bg-[#F4EDE3] px-2.5 py-1 text-xs text-[#5E5048]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <div className="mt-4 rounded-xl border border-[#E5DCCF] bg-[#FCF9F4] p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#3B5941]">
                  <Coffee className="h-3.5 w-3.5" />
                  Low-pressure IRL meetup idea
                </div>
                <p className="mt-1 text-sm font-medium text-[#2B2420]">
                  {person.meetupPrompt.activityIdea}
                </p>
              </div>
            </div>

            {/* Life Dates */}
            <div className="warm-card rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CalendarHeart className="h-4 w-4 text-[#C9873E]" />
                  <h3 className="font-editorial text-lg font-semibold text-[#2B2420]">
                    Important Life Dates
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddDate((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#F4EDE3] px-3 py-1.5 text-xs font-medium text-[#5E5048] hover:bg-[#EAE0D2]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Date
                </button>
              </div>

              {showAddDate && (
                <form
                  onSubmit={handleAddLifeDate}
                  className="mt-3 space-y-2.5 rounded-xl border border-[#E8DFD3] bg-[#FAF6F0] p-3.5"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      value={ldLabel}
                      onChange={(e) => setLdLabel(e.target.value)}
                      placeholder="Label (e.g. Birthday)"
                      className="rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-2.5 py-1.5 text-xs"
                    />
                    <select
                      value={ldMonth}
                      onChange={(e) => setLdMonth(Number(e.target.value))}
                      className="rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-2.5 py-1.5 text-xs"
                    >
                      {SHORT_MONTH_NAMES.map((m, i) => (
                        <option key={m} value={i + 1}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={ldDay}
                        onChange={(e) => setLdDay(Number(e.target.value))}
                        placeholder="Day"
                        className="w-16 rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-2 py-1.5 text-xs"
                      />
                      <input
                        type="number"
                        value={ldYear}
                        onChange={(e) => setLdYear(e.target.value)}
                        placeholder="Year (opt)"
                        className="w-24 rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-2 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      type="text"
                      value={ldNote}
                      onChange={(e) => setLdNote(e.target.value)}
                      placeholder="Gift idea or note (optional)"
                      className="flex-1 rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-2.5 py-1.5 text-xs"
                    />
                    <label className="inline-flex items-center gap-1.5 text-xs text-[#5E5048]">
                      <input
                        type="checkbox"
                        checked={ldAnnual}
                        onChange={(e) => setLdAnnual(e.target.checked)}
                      />
                      Annual
                    </label>
                    <button
                      type="submit"
                      className="rounded-lg bg-[#C86D51] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Save
                    </button>
                  </div>
                </form>
              )}

              {person.lifeDates.length === 0 ? (
                <p className="mt-2.5 text-xs text-[#7D6C62]">
                  No birthdays, anniversaries, or big milestones saved yet.
                </p>
              ) : (
                <div className="mt-3 space-y-2">
                  {person.lifeDates.map((ld) =>
                    editingLifeDateId === ld.id ? (
                      <form
                        key={ld.id}
                        onSubmit={handleSaveEditLifeDate}
                        className="space-y-2 rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] p-3 text-xs"
                      >
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <input
                            type="text"
                            value={ldEditLabel}
                            onChange={(e) => setLdEditLabel(e.target.value)}
                            placeholder="Label"
                            className="rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-2.5 py-1.5 text-xs"
                          />
                          <select
                            value={ldEditMonth}
                            onChange={(e) =>
                              setLdEditMonth(Number(e.target.value))
                            }
                            className="rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-2.5 py-1.5 text-xs"
                          >
                            {SHORT_MONTH_NAMES.map((m, i) => (
                              <option key={m} value={i + 1}>
                                {m}
                              </option>
                            ))}
                          </select>
                          <div className="flex gap-2">
                            <input
                              type="number"
                              min={1}
                              max={31}
                              value={ldEditDay}
                              onChange={(e) =>
                                setLdEditDay(Number(e.target.value))
                              }
                              className="w-16 rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-2 py-1.5 text-xs"
                            />
                            <input
                              type="number"
                              value={ldEditYear}
                              onChange={(e) => setLdEditYear(e.target.value)}
                              placeholder="Year"
                              className="w-24 rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-2 py-1.5 text-xs"
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <input
                            type="text"
                            value={ldEditNote}
                            onChange={(e) => setLdEditNote(e.target.value)}
                            placeholder="Note (optional)"
                            className="flex-1 rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-2.5 py-1.5 text-xs"
                          />
                          <label className="inline-flex items-center gap-1.5 text-xs text-[#5E5048]">
                            <input
                              type="checkbox"
                              checked={ldEditAnnual}
                              onChange={(e) => setLdEditAnnual(e.target.checked)}
                            />
                            Annual
                          </label>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingLifeDateId(null)}
                              className="rounded-lg px-2.5 py-1.5 text-xs text-[#6F6158] hover:bg-[#EFE7DC]"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="rounded-lg bg-[#C86D51] px-3 py-1.5 text-xs font-semibold text-white"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      </form>
                    ) : (
                      <div
                        key={ld.id}
                        className="flex items-center justify-between rounded-xl border border-[#EDE5DA] bg-[#FCF9F4] px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-[#2B2420]">
                            {ld.label}
                          </span>{' '}
                          <span className="text-[#7D4F18]">
                            · {ld.formattedDate}
                            {ld.daysUntil != null && ld.daysUntil >= 0
                              ? ` (in ${ld.daysUntil}d)`
                              : ''}
                          </span>
                          {ld.note && (
                            <p className="mt-0.5 text-[#6F6158]">{ld.note}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEditLifeDate(ld)}
                            title="Edit life date"
                            className="rounded-md p-1 text-[#9B8B7E] hover:bg-[#EFE7DC] hover:text-[#2B2420]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteLifeDate(ld.id)}
                            title="Delete life date"
                            className="rounded-md p-1 text-[#9B8B7E] hover:bg-[#F8E7E0] hover:text-[#9A4329]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>

            {/* Log a catch-up form */}
            <form
              onSubmit={handleAddInteraction}
              className="warm-card space-y-3 rounded-2xl p-5"
            >
              <h3 className="font-editorial text-lg font-semibold text-[#2B2420]">
                Log a Catch-Up
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as InteractionKind)}
                  className="rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-2 text-xs text-[#2B2420]"
                >
                  {(
                    Object.keys(INTERACTION_KIND_LABELS) as InteractionKind[]
                  ).map((k) => (
                    <option key={k} value={k}>
                      {INTERACTION_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={occurredAt}
                  onChange={(e) => setOccurredAt(e.target.value)}
                  className="rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-2 text-xs text-[#2B2420]"
                />
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Where? (optional)"
                  className="rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-2 text-xs text-[#2B2420]"
                />
              </div>
              <textarea
                rows={2}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="What did you talk about or share?"
                className="w-full rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-2 text-sm text-[#2B2420]"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={followUp}
                  onChange={(e) => setFollowUp(e.target.value)}
                  placeholder="Optional follow-up thread for next time"
                  className="min-w-[200px] flex-1 rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-2 text-xs text-[#2B2420]"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[#C86D51] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B55E43]"
                >
                  Save Catch-Up
                </button>
              </div>
            </form>

            {/* History */}
            <div className="warm-card rounded-2xl p-5">
              <h3 className="font-editorial text-lg font-semibold text-[#2B2420]">
                Catch-Up Timeline ({interactions.length})
              </h3>
              {interactions.length === 0 ? (
                <p className="mt-2 text-xs text-[#7D6C62]">
                  No moments logged yet with {person.name}.
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  {interactions.map((inter) =>
                    editingInteractionId === inter.id ? (
                      <form
                        key={inter.id}
                        onSubmit={handleSaveEditInteraction}
                        className="space-y-2.5 rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] p-3.5"
                      >
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <select
                            value={intEditKind}
                            onChange={(e) =>
                              setIntEditKind(e.target.value as InteractionKind)
                            }
                            className="rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-2.5 py-1.5 text-xs text-[#2B2420]"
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
                            value={intEditOccurredAt}
                            onChange={(e) =>
                              setIntEditOccurredAt(e.target.value)
                            }
                            className="rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-2.5 py-1.5 text-xs text-[#2B2420]"
                          />
                          <input
                            type="text"
                            value={intEditLocation}
                            onChange={(e) => setIntEditLocation(e.target.value)}
                            placeholder="Where? (optional)"
                            className="rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-2.5 py-1.5 text-xs text-[#2B2420]"
                          />
                        </div>
                        <textarea
                          rows={2}
                          value={intEditSummary}
                          onChange={(e) => setIntEditSummary(e.target.value)}
                          className="w-full rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-3 py-2 text-sm text-[#2B2420]"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <input
                            type="text"
                            value={intEditFollowUp}
                            onChange={(e) => setIntEditFollowUp(e.target.value)}
                            placeholder="Follow-up thread (optional)"
                            className="min-w-[180px] flex-1 rounded-lg border border-[#DFD2C2] bg-[#FFFDF9] px-2.5 py-1.5 text-xs text-[#2B2420]"
                          />
                          {intEditFollowUp.trim() && (
                            <label className="inline-flex items-center gap-1.5 text-xs text-[#5E5048]">
                              <input
                                type="checkbox"
                                checked={intEditFollowUpDone}
                                onChange={(e) =>
                                  setIntEditFollowUpDone(e.target.checked)
                                }
                              />
                              Done
                            </label>
                          )}
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingInteractionId(null)}
                              className="rounded-lg px-2.5 py-1.5 text-xs text-[#6F6158] hover:bg-[#EFE7DC]"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="rounded-lg bg-[#C86D51] px-3 py-1.5 text-xs font-semibold text-white"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      </form>
                    ) : (
                      <div
                        key={inter.id}
                        className="flex items-start justify-between gap-3 rounded-xl border border-[#EDE5DA] bg-[#FCF9F4] p-3.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6F6158]">
                            <span className="font-semibold text-[#9A4329]">
                              {INTERACTION_KIND_LABELS[inter.kind]}
                            </span>
                            <span>
                              · {formatShortISODate(inter.occurredAt, true)}
                            </span>
                            {inter.location && <span>· {inter.location}</span>}
                          </div>
                          <p className="mt-1 text-sm text-[#2B2420]">
                            {inter.summary}
                          </p>
                          {inter.followUp && (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleToggleFollowUpDone(inter)
                                }
                                title={
                                  inter.followUpDone
                                    ? 'Reopen follow-up'
                                    : 'Mark follow-up done'
                                }
                                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs transition ${
                                  inter.followUpDone
                                    ? 'bg-[#E7F0E9] text-[#3B5941] line-through'
                                    : 'bg-[#F9EEDB]/80 text-[#7D4F18] hover:bg-[#F4E2C2]'
                                }`}
                              >
                                <Check className="h-3 w-3 shrink-0" />
                                <span>
                                  <strong>
                                    {inter.followUpDone ? 'Done:' : 'Follow-up:'}
                                  </strong>{' '}
                                  {inter.followUp}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEditInteraction(inter)}
                            title="Edit catch-up"
                            className="rounded-md p-1 text-[#9B8B7E] hover:bg-[#EFE7DC] hover:text-[#2B2420]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteInteraction(inter.id)}
                            title="Delete catch-up"
                            className="rounded-md p-1 text-[#9B8B7E] hover:bg-[#F8E7E0] hover:text-[#9A4329]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
