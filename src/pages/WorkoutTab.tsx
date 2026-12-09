import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { actionSheet, ask, confirmDanger, toast } from '../components/ui';
import { db, uid } from '../db';
import { useExerciseMap } from '../lib/hooks';
import { startWorkout } from '../lib/start';
import { useActive } from '../store/active';
import type { Folder, Routine } from '../types';

export function WorkoutTab() {
  const nav = useNavigate();
  const active = useActive((s) => s.workout);
  const exMap = useExerciseMap();
  const routines = useLiveQuery(() => db.routines.orderBy('order').toArray(), []) ?? [];
  const folders = useLiveQuery(() => db.folders.orderBy('order').toArray(), []) ?? [];

  const newFolder = async () => {
    const name = prompt('Folder name');
    if (!name?.trim()) return;
    await db.folders.add({ id: uid(), name: name.trim(), order: folders.length });
  };

  const folderMenu = (f: Folder) =>
    actionSheet(
      [
        {
          label: 'Rename Folder',
          icon: 'edit',
          onClick: async () => {
            const name = prompt('Folder name', f.name);
            if (name?.trim()) await db.folders.update(f.id, { name: name.trim() });
          },
        },
        {
          label: 'Delete Folder',
          icon: 'trash',
          danger: true,
          onClick: async () => {
            const inside = routines.filter((r) => r.folderId === f.id);
            if (inside.length) {
              const r = await ask(`Delete "${f.name}"?`, `It has ${inside.length} routine${inside.length > 1 ? 's' : ''}.`, [
                { label: 'Delete folder, keep routines', kind: 'secondary', value: 'keep' },
                { label: 'Delete folder and routines', kind: 'danger', value: 'all' },
                { label: 'Cancel', kind: 'secondary', value: 'cancel' },
              ]);
              if (r === 'keep') await db.routines.where('folderId').equals(f.id).modify({ folderId: null });
              else if (r === 'all') await db.routines.where('folderId').equals(f.id).delete();
              else return;
            }
            await db.folders.delete(f.id);
          },
        },
      ],
      f.name,
    );

  const routineMenu = (r: Routine) =>
    actionSheet(
      [
        { label: 'Edit Routine', icon: 'edit', onClick: () => nav(`/routine/${r.id}`) },
        {
          label: 'Duplicate Routine',
          icon: 'copy',
          onClick: async () => {
            await db.routines.add({ ...r, id: uid(), name: r.name + ' (copy)', order: routines.length, createdAt: Date.now(), updatedAt: Date.now() });
            toast('Routine duplicated');
          },
        },
        {
          label: 'Move to Folder',
          icon: 'folder',
          onClick: () =>
            actionSheet(
              [
                { label: 'No folder', onClick: () => db.routines.update(r.id, { folderId: null }) },
                ...folders.map((f) => ({ label: f.name, onClick: () => db.routines.update(r.id, { folderId: f.id }) })),
              ],
              'Move to',
            ),
        },
        {
          label: 'Delete Routine',
          icon: 'trash',
          danger: true,
          onClick: async () => {
            if (await confirmDanger('Delete routine?', `"${r.name}" will be deleted. Your logged workouts stay.`)) await db.routines.delete(r.id);
          },
        },
      ],
      r.name,
    );

  const card = (r: Routine) => (
    <div className="routine-card" key={r.id}>
      <div className="top">
        <h3 onClick={() => nav(`/routine/${r.id}`)}>{r.name}</h3>
        <button className="nav-btn" style={{ margin: '-8px -8px 0 0' }} onClick={() => routineMenu(r)} aria-label="Routine options">
          <Icon name="more" />
        </button>
      </div>
      <div className="exs">{r.exercises.map((we) => exMap.get(we.exerciseId)?.name ?? 'Exercise').join(', ') || 'No exercises yet'}</div>
      <button className="btn primary sm" onClick={() => startWorkout(nav, { name: r.name, exercises: r.exercises, routineId: r.id })}>
        Start Routine
      </button>
    </div>
  );

  const loose = routines.filter((r) => !r.folderId || !folders.some((f) => f.id === r.folderId));

  return (
    <div className={'page' + (active ? ' has-mini' : '')} style={{ paddingTop: 'calc(var(--safe-top) + 8px)' }}>
      <h1 className="big-title">Workout</h1>

      <div className="section-label" style={{ marginTop: 4 }}>
        Quick Start
      </div>
      <div className="pad">
        <button className="btn secondary" style={{ justifyContent: 'flex-start', padding: '0 14px' }} onClick={() => (active ? nav('/log') : startWorkout(nav))}>
          <Icon name="plus" /> {active ? 'Resume Workout' : 'Start Empty Workout'}
        </button>
      </div>

      <div className="section-head">
        <h2>Routines</h2>
        <button className="nav-btn" onClick={newFolder} aria-label="New folder">
          <Icon name="folder" />
        </button>
      </div>
      <div className="quick-grid">
        <button className="btn secondary" onClick={() => nav('/routine/new')}>
          <Icon name="list" /> New Routine
        </button>
        <button className="btn secondary" onClick={() => nav('/exercises')}>
          <Icon name="search" /> Exercises
        </button>
      </div>

      {routines.length === 0 && folders.length === 0 && (
        <div className="tip" style={{ marginTop: 20 }}>
          <b>No routines yet.</b> Build one for each day of your split — Push, Pull, Legs, whatever you run — and start it with one tap.
        </div>
      )}

      {(loose.length > 0 || folders.length > 0) && (
        <div className="folder-head" style={{ marginTop: 12 }}>
          <span className="grow">My Routines ({loose.length})</span>
        </div>
      )}
      {loose.map(card)}

      {folders.map((f) => {
        const inside = routines.filter((r) => r.folderId === f.id);
        return (
          <div key={f.id}>
            <div className="folder-head">
              <button style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1 }} onClick={() => db.folders.update(f.id, { collapsed: !f.collapsed })}>
                <Icon name={f.collapsed ? 'right' : 'down'} size={18} />
                <span className="grow">
                  {f.name} ({inside.length})
                </span>
              </button>
              <button className="nav-btn" onClick={() => folderMenu(f)}>
                <Icon name="more" />
              </button>
            </div>
            {!f.collapsed && inside.map(card)}
            {!f.collapsed && inside.length === 0 && (
              <div className="muted" style={{ padding: '0 16px 10px', fontSize: 14 }}>
                Empty. Move a routine here from its ••• menu.
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
