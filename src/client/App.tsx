import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import type {
  BootstrapResponse,
  Circle,
  CircleColorToken,
  PersonEnriched
} from '../shared/types.js';
import { CircleModal } from './components/CircleModal.js';
import { CirclesView } from './components/CirclesView.js';
import { DataOwnershipView } from './components/DataOwnershipView.js';
import { type ActiveTab, Header } from './components/Header.js';
import { MomentsView } from './components/MomentsView.js';
import { PersonDetailDrawer } from './components/PersonDetailDrawer.js';
import { PersonModal } from './components/PersonModal.js';
import { QuickLogModal } from './components/QuickLogModal.js';
import { WeeklyRitualView } from './components/WeeklyRitualView.js';
import { api } from './lib/api.js';

interface ToastState {
  message: string;
  tone: 'success' | 'error';
}

export function App() {
  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [activeTab, setActiveTab] = useState<ActiveTab>('ritual');
  const [toast, setToast] = useState<ToastState | null>(null);

  // Modals & Drawers
  const [quickLogOpen, setQuickLogOpen] = useState(false);
  const [quickLogTarget, setQuickLogTarget] = useState<PersonEnriched | null>(
    null
  );
  const [personModalOpen, setPersonModalOpen] = useState(false);
  const [editingPerson, setEditingPerson] = useState<PersonEnriched | null>(
    null
  );
  const [defaultCircleId, setDefaultCircleId] = useState<string | undefined>(
    undefined
  );
  const [circleModalOpen, setCircleModalOpen] = useState(false);
  const [editingCircle, setEditingCircle] = useState<Circle | null>(null);
  const [drawerPersonId, setDrawerPersonId] = useState<string | null>(null);

  const notify = useCallback(
    (message: string, tone: 'success' | 'error' = 'success') => {
      setToast({ message, tone });
      window.setTimeout(() => {
        setToast((prev) => (prev?.message === message ? null : prev));
      }, 3400);
    },
    []
  );

  const refresh = useCallback(async () => {
    try {
      const data = await api.getBootstrap();
      setBootstrap(data);
      setLoadError(null);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not reach local Warm CRM server.';
      setLoadError(msg);
      notify(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Global Cmd+K / Ctrl+K shortcut for Quick Log & Escape to close overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickLogTarget(null);
        setQuickLogOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setQuickLogOpen(false);
        setPersonModalOpen(false);
        setCircleModalOpen(false);
        setDrawerPersonId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleOpenQuickLog = (person?: PersonEnriched) => {
    setQuickLogTarget(person ?? null);
    setQuickLogOpen(true);
  };

  const handleOpenNewPerson = (circleId?: string) => {
    setEditingPerson(null);
    setDefaultCircleId(circleId);
    setPersonModalOpen(true);
  };

  const handleOpenNewCircle = () => {
    setEditingCircle(null);
    setCircleModalOpen(true);
  };

  const handleOpenEditCircle = (circle: Circle) => {
    setEditingCircle(circle);
    setCircleModalOpen(true);
  };

  const handleSnoozeWeek = async (personId: string) => {
    try {
      await api.snoozePerson(personId, 7);
      await refresh();
      notify('Snoozed gently for 7 days.');
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Failed to snooze person.',
        'error'
      );
    }
  };

  const handleUpdateCircleCadence = async (
    circleId: string,
    cadenceDays: number
  ) => {
    try {
      await api.updateCircle(circleId, { cadenceDays });
      await refresh();
      notify(`Updated circle cadence to every ${cadenceDays} days.`);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Failed to update circle cadence.',
        'error'
      );
    }
  };

  const handleSaveCircle = async (payload: {
    id?: string;
    name: string;
    cadenceDays: number;
    targetSize: number;
    description: string;
    colorToken: CircleColorToken;
  }) => {
    if (payload.id) {
      await api.updateCircle(payload.id, {
        name: payload.name,
        cadenceDays: payload.cadenceDays,
        targetSize: payload.targetSize,
        description: payload.description,
        colorToken: payload.colorToken
      });
      notify(`Updated ${payload.name}.`);
    } else {
      await api.createCircle({
        name: payload.name,
        cadenceDays: payload.cadenceDays,
        targetSize: payload.targetSize,
        description: payload.description,
        colorToken: payload.colorToken
      });
      notify(`Created ${payload.name} circle.`);
    }
    await refresh();
  };

  const handleDeleteCircle = async (
    circleId: string,
    reassignToCircleId?: string
  ) => {
    const res = await api.deleteCircle(circleId, reassignToCircleId);
    await refresh();
    notify(
      res.movedPeopleCount > 0
        ? `Circle deleted and moved ${res.movedPeopleCount} ${
            res.movedPeopleCount === 1 ? 'person' : 'people'
          }.`
        : 'Circle deleted.'
    );
  };

  const handleSavePerson = async (payload: {
    id?: string;
    name: string;
    nickname: string;
    circleId: string;
    customCadenceDays: number | null;
    city: string;
    neighborhood: string;
    howWeMet: string;
    sharedInterests: string[];
    preferredVibe: string;
    pinnedContext: string;
  }) => {
    if (payload.id) {
      await api.updatePerson(payload.id, payload);
      notify(`Updated ${payload.name}.`);
    } else {
      await api.createPerson(payload);
      notify(`Added ${payload.name} to your circles.`);
    }
    await refresh();
  };

  const handleToggleFollowUpDone = async (
    interactionId: string,
    done: boolean,
    personName: string
  ) => {
    try {
      await api.updateInteraction(interactionId, { followUpDone: done });
      await refresh();
      notify(
        done
          ? `Marked follow-up with ${personName} as done.`
          : `Reopened follow-up with ${personName}.`
      );
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Failed to update follow-up.',
        'error'
      );
    }
  };

  const handleUnarchivePerson = async (person: PersonEnriched) => {
    try {
      await api.updatePerson(person.id, { archived: false });
      await refresh();
      notify(`Restored ${person.name} to active circles.`);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Failed to restore contact.',
        'error'
      );
    }
  };

  const handleClearSampleData = async () => {
    try {
      await api.setSampleData(false);
      await refresh();
      notify('Sample data removed — ready for your own circle.');
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Failed to remove sample data.',
        'error'
      );
    }
  };

  if (loading || !bootstrap) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#FAF6F0] px-4 text-center text-sm text-[#6F6158]">
        <p>
          {loadError
            ? `Unable to open your Warm CRM notebook: ${loadError}`
            : 'Opening your local Warm CRM notebook...'}
        </p>
        {loadError && (
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void refresh();
            }}
            className="rounded-xl bg-[#C86D51] px-4 py-2 text-xs font-semibold text-[#FFFDF9] hover:bg-[#B55E43]"
          >
            Try again
          </button>
        )}
      </div>
    );
  }

  const editingCircleMemberCount = editingCircle
    ? bootstrap.people.filter((p) => p.circleId === editingCircle.id).length
    : 0;

  return (
    <div className="min-h-screen bg-[#FAF6F0] text-[#2B2420]">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        ritualCount={bootstrap.ritual.items.length}
        sampleDataEnabled={bootstrap.stats.sampleDataEnabled}
        onOpenQuickLog={() => handleOpenQuickLog()}
        onOpenNewPerson={() => handleOpenNewPerson()}
        onClearSampleData={() => void handleClearSampleData()}
      />

      <main className="mx-auto max-w-6xl px-4 py-7 sm:px-6">
        {activeTab === 'ritual' && (
          <WeeklyRitualView
            ritual={bootstrap.ritual}
            openFollowUps={bootstrap.openFollowUps}
            totalPeopleCount={bootstrap.people.length}
            onLogCatchUp={(p) => handleOpenQuickLog(p)}
            onSnoozeWeek={(id) => void handleSnoozeWeek(id)}
            onToggleFollowUpDone={handleToggleFollowUpDone}
            onOpenPerson={(id) => setDrawerPersonId(id)}
            onGoToData={() => setActiveTab('data')}
            onOpenNewPerson={() => handleOpenNewPerson()}
          />
        )}

        {activeTab === 'circles' && (
          <CirclesView
            circles={bootstrap.circles}
            people={bootstrap.people}
            archivedPeopleCount={bootstrap.stats.archivedPeopleCount}
            refreshKey={refreshKey}
            onUpdateCircleCadence={handleUpdateCircleCadence}
            onOpenPerson={(id) => setDrawerPersonId(id)}
            onLogCatchUp={(p) => handleOpenQuickLog(p)}
            onOpenNewPerson={handleOpenNewPerson}
            onOpenNewCircle={handleOpenNewCircle}
            onOpenEditCircle={handleOpenEditCircle}
            onUnarchivePerson={handleUnarchivePerson}
          />
        )}

        {activeTab === 'moments' && (
          <MomentsView
            circles={bootstrap.circles}
            people={bootstrap.people}
            refreshKey={refreshKey}
            onOpenPerson={(id) => setDrawerPersonId(id)}
            onUpdated={refresh}
            onNotify={notify}
            onOpenQuickLog={() => handleOpenQuickLog()}
          />
        )}

        {activeTab === 'data' && (
          <DataOwnershipView
            stats={bootstrap.stats}
            onRefresh={refresh}
            onNotify={notify}
          />
        )}
      </main>

      <QuickLogModal
        isOpen={quickLogOpen}
        people={bootstrap.people}
        circles={bootstrap.circles}
        initialPerson={quickLogTarget}
        onClose={() => setQuickLogOpen(false)}
        onSubmit={async (payload) => {
          const result = await api.submitQuickLog(payload);
          await refresh();
          notify(`Logged catch-up with ${result.person.name}.`);
        }}
      />

      <PersonModal
        isOpen={personModalOpen}
        circles={bootstrap.circles}
        editingPerson={editingPerson}
        defaultCircleId={defaultCircleId}
        onClose={() => setPersonModalOpen(false)}
        onSave={handleSavePerson}
      />

      <CircleModal
        isOpen={circleModalOpen}
        circles={bootstrap.circles}
        editingCircle={editingCircle}
        activeMemberCount={editingCircleMemberCount}
        onClose={() => setCircleModalOpen(false)}
        onSave={handleSaveCircle}
        onDelete={handleDeleteCircle}
      />

      <PersonDetailDrawer
        personId={drawerPersonId}
        onClose={() => setDrawerPersonId(null)}
        onEditPerson={(p) => {
          setDrawerPersonId(null);
          setEditingPerson(p);
          setPersonModalOpen(true);
        }}
        onDeletedPerson={async () => {
          await refresh();
          notify('Removed profile from local database.');
        }}
        onUpdated={refresh}
        onNotify={notify}
      />

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-lg ${
            toast.tone === 'error'
              ? 'border-[#E8C4B6] bg-[#F8E7E0] text-[#9A4329]'
              : 'border-[#C1D6C5] bg-[#EFF5F0] text-[#3B5941]'
          }`}
        >
          {toast.tone === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
