import { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import type { Circle, CircleColorToken } from '../../shared/types.js';
import { CIRCLE_PALETTES } from '../lib/api.js';

interface CircleModalProps {
  isOpen: boolean;
  circles: Circle[];
  editingCircle: Circle | null;
  activeMemberCount: number;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    name: string;
    cadenceDays: number;
    targetSize: number;
    description: string;
    colorToken: CircleColorToken;
  }) => Promise<void>;
  onDelete: (circleId: string, reassignToCircleId?: string) => Promise<void>;
}

const COLOR_OPTIONS: Array<{ token: CircleColorToken; label: string }> = [
  { token: 'terracotta', label: 'Terracotta' },
  { token: 'amber', label: 'Amber' },
  { token: 'sage', label: 'Sage' },
  { token: 'plum', label: 'Plum' }
];

export function CircleModal({
  isOpen,
  circles,
  editingCircle,
  activeMemberCount,
  onClose,
  onSave,
  onDelete
}: CircleModalProps) {
  const [name, setName] = useState('');
  const [cadenceDays, setCadenceDays] = useState('30');
  const [targetSize, setTargetSize] = useState('15');
  const [description, setDescription] = useState('');
  const [colorToken, setColorToken] = useState<CircleColorToken>('amber');
  const [reassignToCircleId, setReassignToCircleId] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const otherCircles = editingCircle
    ? circles.filter((c) => c.id !== editingCircle.id)
    : [];

  useEffect(() => {
    if (!isOpen) return;
    if (editingCircle) {
      setName(editingCircle.name);
      setCadenceDays(String(editingCircle.cadenceDays));
      setTargetSize(String(editingCircle.targetSize));
      setDescription(editingCircle.description);
      setColorToken(editingCircle.colorToken);
      const others = circles.filter((c) => c.id !== editingCircle.id);
      setReassignToCircleId(others[0]?.id ?? '');
    } else {
      setName('');
      setCadenceDays('30');
      setTargetSize('15');
      setDescription('');
      setColorToken('amber');
      setReassignToCircleId('');
    }
    setConfirmDelete(false);
    setError(null);
  }, [isOpen, editingCircle, circles]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter a circle name.');
      return;
    }

    const parsedCadence = Math.min(
      365,
      Math.max(1, Math.round(Number(cadenceDays) || 30))
    );
    const parsedTarget = Math.min(
      500,
      Math.max(1, Math.round(Number(targetSize) || 15))
    );

    setSaving(true);
    setError(null);
    try {
      await onSave({
        id: editingCircle?.id,
        name: name.trim(),
        cadenceDays: parsedCadence,
        targetSize: parsedTarget,
        description: description.trim(),
        colorToken
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save circle.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingCircle) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onDelete(editingCircle.id, reassignToCircleId || undefined);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete circle.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2B2420]/40 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="warm-card max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-editorial text-xl font-semibold text-[#2B2420]">
            {editingCircle ? `Edit ${editingCircle.name}` : 'Create an Intentional Circle'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#8C7B70] hover:bg-[#F4EDE3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#5E5048]">
              Circle Name *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. College Crew, Neighbors"
              className="w-full rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-2 text-sm text-[#2B2420]"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#5E5048]">
                Catch-Up Cadence (days)
              </label>
              <input
                type="number"
                min={1}
                max={365}
                value={cadenceDays}
                onChange={(e) => setCadenceDays(e.target.value)}
                className="w-full rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-2 text-sm text-[#2B2420]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#5E5048]">
                Target Size
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={targetSize}
                onChange={(e) => setTargetSize(e.target.value)}
                className="w-full rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-2 text-sm text-[#2B2420]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#5E5048]">
              Notebook Color
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {COLOR_OPTIONS.map((opt) => {
                const palette = CIRCLE_PALETTES[opt.token];
                const selected = colorToken === opt.token;
                return (
                  <button
                    key={opt.token}
                    type="button"
                    onClick={() => setColorToken(opt.token)}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                      selected
                        ? 'border-[#C86D51] bg-[#FAF6F0] text-[#2B2420] ring-2 ring-[#C86D51]/30'
                        : 'border-[#E8DFD3] bg-[#FFFDF9] text-[#5E5048] hover:bg-[#F4EDE3]'
                    }`}
                  >
                    <span className={`h-3 w-3 rounded-full ${palette.dot}`} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#5E5048]">
              Description (optional)
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What rhythm or bond does this circle represent?"
              className="w-full rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-2 text-sm text-[#2B2420]"
            />
          </div>

          {error && (
            <p className="rounded-xl bg-[#F8E7E0] px-3 py-2 text-xs font-medium text-[#9A4329]">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-medium text-[#6F6158] hover:bg-[#F4EDE3]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#C86D51] px-4 py-2 text-xs font-semibold text-[#FFFDF9] hover:bg-[#B55E43] disabled:opacity-60"
            >
              {saving
                ? 'Saving...'
                : editingCircle
                  ? 'Save Changes'
                  : 'Create Circle'}
            </button>
          </div>
        </form>

        {editingCircle && otherCircles.length > 0 && (
          <div className="mt-6 border-t border-[#E8DFD3] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#5E5048]">
                Delete Circle
                {activeMemberCount > 0 && (
                  <span className="ml-1.5 font-normal text-[#8C7B70]">
                    ({activeMemberCount}{' '}
                    {activeMemberCount === 1 ? 'person' : 'people'} here)
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleDelete()}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  confirmDelete
                    ? 'bg-[#B34F36] text-white'
                    : 'border border-[#E8C4B6] bg-[#F8E7E0] text-[#9A4329] hover:bg-[#F2D6CA]'
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {confirmDelete ? 'Confirm delete circle' : 'Delete circle'}
              </button>
            </div>

            <div className="mt-2.5">
              <label className="mb-1 block text-[11px] text-[#6F6158]">
                Move any people in this circle to:
              </label>
              <select
                value={reassignToCircleId}
                onChange={(e) => setReassignToCircleId(e.target.value)}
                className="w-full rounded-xl border border-[#DFD2C2] bg-[#FAF6F0] px-3 py-1.5 text-xs text-[#2B2420]"
              >
                {otherCircles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (every {c.cadenceDays}d)
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
