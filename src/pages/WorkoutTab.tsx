import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { ShareLinkSheet, type ShareTarget } from '../components/ShareLink';
import { useNavigate } from 'react-router-dom';
import { DragList } from '../components/DragList';
import { Icon } from '../components/Icon';
import { actionSheet, ask, confirmDanger, Sheet, toast } from '../components/ui';
import { db, uid } from '../db';
import { useExerciseMap } from '../lib/hooks';
import { conversionChanges, planConversion } from '../lib/convert';
import { freshIds } from '../lib/ops';
import { changedWeeks, clampVariants, compress, exercisesForWeek, inProgramOrder, fmtWeeks, isProgram, MAX_WEEKS, programWeek, routineWeek, startingWeeks, weekLists } from '../lib/program';
import { fixedCountExercises, movementOf, rangeChange, withRanges } from '../lib/progression';
import { RangeOffer, type RangeItem } from '../components/RangeOffer';
import { startWorkout } from '../lib/start';
import { useActive } from '../store/active';
import type { Folder, Routine } from '../types';
import { downloadPack, packFrom } from '../lib/packs';
import { useNewLook } from '../lib/look';

export function WorkoutTab() {
  const nav = useNavigate();
  const active = useActive((s) => s.workout);
  const exMap = useExerciseMap();
  const routines = useLiveQuery(() => db.routines.orderBy('order').toArray(), []) ?? [];
  const allFolders = useLiveQuery(() => db.folders.orderBy('order').toArray(), []) ?? [];
  const folders = allFolders.filter((f) => !f.archivedAt);
  const archived = allFolders.filter((f) => f.archivedAt);
  // Routines in a program that don't have their own week yet: worked out from their workouts.
  const unset = routines.filter((r) => r.currentWeek == null && isProgram(allFolders.find((f) => f.id === r.folderId))).map((r) => r.id);
  const unsetWorkouts = useLiveQuery(() => (unset.length ? db.workouts.where('routineId').anyOf(unset).toArray() : []), [unset.join()]) ?? [];
  const weekOf = (r: Routine, f: Folder & { weeks: number }) =>
    r.currentWeek == null ? (startingWeeks(f, [r], unsetWorkouts).get(r.id) ?? routineWeek(r, f)) : routineWeek(r, f);
  const folderWeek = (f: Folder & { weeks: number }) => programWeek(f, routines.filter((r) => r.folderId === f.id).map((r) => ({ currentWeek: weekOf(r, f) })));
  const newLook = useNewLook();
  const [showArchived, setShowArchived] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [shareFor, setShareFor] = useState<ShareTarget | null>(null);
  const [rangeOffer, setRangeOffer] = useState<{ folder: Folder & { weeks: number }; items: RangeItem[] } | null>(null);

  /** Program progression just went on: find exercises (any routine, any week) on a single rep count. */
  const offerRanges = async (f: Folder & { weeks: number }) => {
    const inProgram = await db.routines.where('folderId').equals(f.id).sortBy('order');
    const items: RangeItem[] = [];
    for (const r of inProgram) {
      const seen = new Set<string>();
      for (const list of weekLists(r, f.weeks)) {
        for (const we of fixedCountExercises(list, (x) => exMap.get(x))) {
          if (seen.has(we.exerciseId)) continue;
          seen.add(we.exerciseId);
          const ex = exMap.get(we.exerciseId);
          items.push({ key: `${r.id}:${we.exerciseId}`, name: ex?.name ?? 'Exercise', where: r.name, movement: movementOf(ex), ...rangeChange(we, movementOf(ex)) });
        }
      }
    }
    if (items.length) setRangeOffer({ folder: f, items });
  };
  const applyRanges = async (f: Folder & { weeks: number }, keys: string[]) => {
    const pick = new Set(keys);
    const inProgram = await db.routines.where('folderId').equals(f.id).toArray();
    await db.transaction('rw', db.routines, async () => {
      for (const r of inProgram) {
        if (!keys.some((k) => k.startsWith(r.id + ':'))) continue;
        const lists = weekLists(r, f.weeks).map((l) => l.map((we) => (pick.has(`${r.id}:${we.exerciseId}`) ? withRanges(we, movementOf(exMap.get(we.exerciseId))) : we)));
        await db.routines.update(r.id, { ...compress(lists), updatedAt: Date.now() });
      }
    });
    toast(`Rep ranges set for ${keys.length} exercise${keys.length === 1 ? '' : 's'}`);
  };

  const newFolder = async () => {
    const name = prompt('Folder name');
    if (!name?.trim()) return;
    await db.folders.add({ id: uid(), name: name.trim(), order: Math.max(-1, ...allFolders.map((f) => f.order)) + 1 });
  };

  // Drag order among the folders in use; archived ones keep their place after them.
  const moveFolder = (from: number, to: number) => {
    const list = [...folders];
    const [f] = list.splice(from, 1);
    list.splice(to, 0, f);
    db.transaction('rw', db.folders, async () => {
      for (const [i, x] of [...list, ...archived].entries()) if (x.order !== i) await db.folders.update(x.id, { order: i });
    });
  };

  const setArchived = async (f: Folder, on: boolean) => {
    await db.folders.update(f.id, { archivedAt: on ? Date.now() : null });
    toast(on ? `Archived ${f.name}` : `${f.name} is back in your routines`);
  };

  const askWeeks = (current?: number | null) => {
    const v = prompt(`How many weeks? (1–${MAX_WEEKS})`, current ? String(current) : '8');
    if (v == null) return null;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 1 || n > MAX_WEEKS) {
      toast(`Enter a number of weeks from 1 to ${MAX_WEEKS}`);
      return null;
    }
    return n;
  };

  const setWeeks = async (f: Folder, weeks: number) => {
    const inside = routines.filter((r) => r.folderId === f.id);
    await db.transaction('rw', db.folders, db.routines, async () => {
      await db.folders.update(f.id, { weeks, currentWeek: Math.min(f.currentWeek ?? 1, weeks) });
      for (const r of inside) if (r.variants?.length) await db.routines.update(r.id, { ...clampVariants(r, weeks), updatedAt: Date.now() });
    });
  };

  // The whole program: every routine goes to the week.
  const pickWeek = (f: Folder & { weeks: number }) =>
    actionSheet(
      Array.from({ length: f.weeks }, (_, i) => ({
        label: `Week ${i + 1}`,
        tag: i + 1 === folderWeek(f) ? <Icon name="check" size={18} /> : undefined,
        onClick: () =>
          db.transaction('rw', db.folders, db.routines, async () => {
            await db.folders.update(f.id, { currentWeek: i + 1 });
            for (const r of routines.filter((x) => x.folderId === f.id)) if (r.currentWeek !== i + 1) await db.routines.update(r.id, { currentWeek: i + 1, updatedAt: Date.now() });
          }),
      })),
      'Current Week',
      'Puts every routine in the program on this week.',
    );

  // One routine in a program.
  const pickRoutineWeek = (r: Routine, f: Folder & { weeks: number }) =>
    actionSheet(
      Array.from({ length: f.weeks }, (_, i) => ({
        label: `Week ${i + 1}`,
        tag: i + 1 === weekOf(r, f) ? <Icon name="check" size={18} /> : undefined,
        onClick: () =>
          db.transaction('rw', db.folders, db.routines, async () => {
            await db.routines.update(r.id, { currentWeek: i + 1, updatedAt: Date.now() });
            const others = routines.filter((x) => x.folderId === f.id && x.id !== r.id).map((x) => ({ currentWeek: weekOf(x, f) }));
            const week = programWeek(f, [...others, { currentWeek: i + 1 }]);
            if ((f.currentWeek ?? 1) !== week) await db.folders.update(f.id, { currentWeek: week });
          }),
      })),
      `${r.name}: Week`,
      'Starting this routine uses this week.',
    );

  // A folder of day-by-day routines ("Day 12 (Upper 2)") becomes one routine per day of the split,
  // with week changes. Either in place, or as a copy next to the original.
  const convert = async (f: Folder) => {
    const inside = routines.filter((r) => r.folderId === f.id);
    const workouts = await db.workouts.toArray();
    const plan = planConversion(inside, workouts);
    const kept = plan.groups.length + plan.unmatched.length;
    const names = plan.groups.map((g) => g.label).join(', ');
    const lines = [
      `${inside.length} routines become ${kept} over ${plan.weeks} weeks: ${names}${plan.unmatched.length ? `, plus ${plan.unmatched.map((r) => r.name).join(', ')} as is` : ''}.`,
      plan.duplicates.length ? `Left out as repeats: ${plan.duplicates.map((r) => r.name).join(', ')}.` : '',
      plan.currentWeek > 1 ? `Your history puts you in week ${plan.currentWeek}.` : '',
      'Replace swaps the folder for the program and moves your logged workouts to the new routines. Keep Original adds the program as a new folder.',
    ];
    const mode = await ask(`Convert ${f.name}?`, lines.filter(Boolean).join('\n\n'), [
      { label: 'Replace Folder', kind: 'danger', value: 'replace' },
      { label: 'Keep Original, Make Copy', kind: 'primary', value: 'copy' },
      { label: 'Cancel', kind: 'secondary', value: 'cancel' },
    ]);
    if (mode !== 'replace' && mode !== 'copy') return;
    const c = conversionChanges(f, inside, workouts, plan, mode, Math.max(-1, ...allFolders.map((x) => x.order)) + 1);
    await db.transaction('rw', db.folders, db.routines, db.workouts, async () => {
      if (mode === 'replace') {
        await db.folders.update(f.id, { weeks: c.program.weeks, currentWeek: c.program.currentWeek });
        await db.routines.bulkDelete(c.removed);
        for (const w of c.relinked) await db.workouts.update(w.id, { routineId: w.routineId, programWeek: w.programWeek });
      } else {
        await db.folders.add(c.program);
      }
      await db.routines.bulkAdd(c.routines);
    });
    toast(mode === 'replace' ? `${f.name} is now a ${plan.weeks}-week program` : `Made ${c.program.name}`);
  };

  const programItems = (f: Folder) =>
    isProgram(f)
      ? [
          { label: 'Current Week', icon: 'calendar' as const, onClick: () => pickWeek(f) },
          {
            label: 'Progressive Overload',
            icon: 'chart' as const,
            tag: f.progression ? 'On' : 'Off',
            onClick: async () => {
              const on = !f.progression;
              await db.folders.update(f.id, { progression: on });
              toast(on ? `Progressive overload on for ${f.name}` : `Progressive overload off for ${f.name}`);
              if (on) await offerRanges(f);
            },
          },
          {
            label: `Program Length (${f.weeks} weeks)`,
            icon: 'clock' as const,
            onClick: async () => {
              const n = askWeeks(f.weeks);
              if (n) await setWeeks(f, n);
            },
          },
          {
            label: 'Make Normal Folder',
            icon: 'folder' as const,
            onClick: async () => {
              const inside = routines.filter((r) => r.folderId === f.id && r.variants?.length);
              if (
                inside.length &&
                !(await confirmDanger('Make a normal folder?', `Routines keep week 1's exercises. Changes for later weeks in ${inside.length} routine${inside.length > 1 ? 's' : ''} are removed.`, 'Make Normal Folder'))
              )
                return;
              await db.transaction('rw', db.folders, db.routines, async () => {
                await db.folders.update(f.id, { weeks: null, currentWeek: null });
                for (const r of inside) await db.routines.update(r.id, { variants: [], updatedAt: Date.now() });
                for (const r of routines.filter((x) => x.folderId === f.id && x.currentWeek != null)) await db.routines.update(r.id, { currentWeek: null, updatedAt: Date.now() });
              });
            },
          },
        ]
      : [
          ...(planConversion(routines.filter((r) => r.folderId === f.id), []).weeks > 1
            ? [{ label: 'Convert to Program', icon: 'calendar' as const, onClick: () => convert(f) }]
            : []),
          {
            label: 'Make Program',
            icon: 'calendar' as const,
            onClick: async () => {
              const n = askWeeks();
              if (!n) return;
              await db.folders.update(f.id, { weeks: n, currentWeek: 1 });
              toast(`${f.name} is now a ${n}-week program`);
            },
          },
        ];

  const folderMenu = (f: Folder) =>
    actionSheet(
      [
        ...(f.archivedAt
          ? [{ label: 'Unarchive Folder', icon: 'unarchive' as const, onClick: () => setArchived(f, false) }]
          : [
              ...programItems(f),
              ...(folders.length > 1 ? [{ label: 'Reorder Folders', icon: 'sort' as const, onClick: () => setReordering(true) }] : []),
              ...(routines.some((r) => r.folderId === f.id)
                ? [
                    { label: 'Share Link', icon: 'link' as const, onClick: () => setShareFor({ kind: 'folder', id: f.id, name: f.name, program: !!f.weeks }) },
                    { label: 'Share to Discover', icon: 'upload' as const, onClick: () => nav('/discover/publish?folder=' + f.id) },
                    {
                      label: 'Download Pack File',
                      icon: 'download' as const,
                      onClick: async () => {
                        const ids = routines.filter((r) => r.folderId === f.id).sort((a, b) => a.order - b.order).map((r) => r.id);
                        downloadPack(await packFrom(ids, { title: f.name, weeks: f.weeks ?? null, progression: !!f.progression, keepWeights: true }));
                      },
                    },
                  ]
                : []),
            ]),
        {
          label: 'Rename Folder',
          icon: 'edit',
          onClick: async () => {
            const name = prompt('Folder name', f.name);
            if (name?.trim()) await db.folders.update(f.id, { name: name.trim() });
          },
        },
        ...(f.archivedAt
          ? []
          : [{ label: 'Archive Folder', icon: 'archive' as const, onClick: () => setArchived(f, true) }]),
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

  const routineMenu = (r: Routine, program?: Folder & { weeks: number }) =>
    actionSheet(
      [
        { label: 'Edit Routine', icon: 'edit', onClick: () => nav(`/routine/${r.id}`) },
        ...(program ? [{ label: `Change Week (${weekOf(r, program)} of ${program.weeks})`, icon: 'calendar' as const, onClick: () => pickRoutineWeek(r, program) }] : []),
        {
          label: 'Duplicate Routine',
          icon: 'copy',
          onClick: async () => {
            await db.routines.add({
              ...r,
              id: uid(),
              name: r.name + ' (copy)',
              currentWeek: null,
              order: routines.length,
              exercises: freshIds(r.exercises),
              variants: r.variants?.map((v) => ({ ...v, exercises: freshIds(v.exercises) })),
              createdAt: Date.now(),
              updatedAt: Date.now(),
            });
            toast('Routine duplicated');
          },
        },
        {
          label: 'Move to Folder',
          icon: 'folder',
          onClick: () =>
            actionSheet(
              [
                { label: 'No folder', onClick: () => db.routines.update(r.id, { folderId: null, currentWeek: null }) },
                ...folders.map((f) => ({ label: f.name, onClick: () => db.routines.update(r.id, { folderId: f.id, currentWeek: null }) })),
              ],
              'Move to',
            ),
        },
        { label: 'Share Link', icon: 'link', onClick: () => setShareFor({ kind: 'routine', id: r.id, name: r.name }) },
        { label: 'Share to Discover', icon: 'upload', onClick: () => nav('/discover/publish?routine=' + r.id) },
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

  const card = (r: Routine, program?: Folder & { weeks: number }) => {
    const week = program ? weekOf(r, program) : null;
    const list = exercisesForWeek(r, week);
    const changed = program ? changedWeeks(r).filter((w) => w <= program.weeks) : [];
    return (
      <div className="routine-card" key={r.id}>
        <div className="top">
          <h3 onClick={() => nav(`/routine/${r.id}`)}>{r.name}</h3>
          {program && week && (
            <button className="week-pill" onClick={() => pickRoutineWeek(r, program)} aria-label={`${r.name} week`}>
              Week {week}
            </button>
          )}
          <button className="nav-btn" style={{ margin: '-8px -8px 0 0' }} onClick={() => routineMenu(r, program)} aria-label="Routine options">
            <Icon name="more" />
          </button>
        </div>
        <div className="exs">{list.map((we) => exMap.get(we.exerciseId)?.name ?? 'Exercise').join(', ') || 'No exercises yet'}</div>
        {changed.length > 0 && <div className="week-note">
            Changes in week{changed.length > 1 ? 's' : ''} {fmtWeeks(changed)}
          </div>}
        <button className="btn primary sm" onClick={() => startWorkout(nav, { name: r.name, exercises: list, routineId: r.id, programWeek: week, progression: !!(r.progression || program?.progression), exMap })}>
          {week ? `Start Week ${week}` : 'Start Routine'}
        </button>
      </div>
    );
  };

  // In a program, routines on earlier weeks come first: the one at the top is the next to do.
  const insideOf = (f: Folder) => {
    const inside = routines.filter((r) => r.folderId === f.id);
    return isProgram(f) ? inProgramOrder(inside, (r) => weekOf(r, f)) : inside;
  };

  // New look: each routine is a row in its folder's card, with a play button to start it.
  const row = (r: Routine, program?: Folder & { weeks: number }) => {
    const week = program ? weekOf(r, program) : null;
    const list = exercisesForWeek(r, week);
    const names = list.map((we) => exMap.get(we.exerciseId)?.name ?? 'Exercise');
    const start = () => startWorkout(nav, { name: r.name, exercises: list, routineId: r.id, programWeek: week, progression: !!(r.progression || program?.progression), exMap });
    return (
      <div className="r-row" key={r.id}>
        <button className="r-main" onClick={() => nav(`/routine/${r.id}`)}>
          <span className="t">{r.name}</span>
          <span className="s">{names.length ? `${names.length} exercise${names.length === 1 ? '' : 's'} · ${names.join(', ')}` : 'No exercises yet'}</span>
        </button>
        {program && week && (
          <button className="week-pill" onClick={() => pickRoutineWeek(r, program)} aria-label={`${r.name} week`}>
            W{week}
          </button>
        )}
        <button className="nav-btn r-more" onClick={() => routineMenu(r, program)} aria-label="Routine options">
          <Icon name="more" />
        </button>
        <button className="r-play" onClick={start} aria-label={week ? `Start ${r.name}, week ${week}` : `Start ${r.name}`}>
          <Icon name="play" size={18} />
        </button>
      </div>
    );
  };

  const folderCard = (f: Folder) => {
    const inside = insideOf(f);
    const program = isProgram(f) ? f : undefined;
    const week = program ? folderWeek(program) : 0;
    return (
      <section className="g-card folder-card" key={f.id}>
        <div className="fc-head">
          <button className="fc-name" onClick={() => db.folders.update(f.id, { collapsed: !f.collapsed })} aria-expanded={!f.collapsed}>
            <span className="t">{f.name}</span>
            <span className="s">
              {inside.length} routine{inside.length === 1 ? '' : 's'}
              {program ? ` · Week ${week} of ${program.weeks}` : ''}
            </span>
          </button>
          {program && (
            <button className="week-pill" onClick={() => pickWeek(program)} aria-label="Current week">
              Week {week}
            </button>
          )}
          <button className="nav-btn" onClick={() => folderMenu(f)} aria-label="Folder options">
            <Icon name="more" />
          </button>
          <button className="nav-btn" onClick={() => db.folders.update(f.id, { collapsed: !f.collapsed })} aria-label={f.collapsed ? 'Expand' : 'Collapse'}>
            <Icon name={f.collapsed ? 'down' : 'up'} size={20} />
          </button>
        </div>
        {program && (
          <div className="fc-progress" aria-hidden>
            <span style={{ width: `${((week - 1) / program.weeks) * 100}%` }} />
          </div>
        )}
        {!f.collapsed && inside.map((r) => row(r, program))}
        {!f.collapsed && inside.length === 0 && <div className="fc-empty">Empty. Move a routine here from its ••• menu.</div>}
      </section>
    );
  };

  const folderBlock = (f: Folder) => {
    if (newLook) return folderCard(f);
    const inside = insideOf(f);
    return (
      <div key={f.id}>
        <div className="folder-head">
          <button style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1 }} onClick={() => db.folders.update(f.id, { collapsed: !f.collapsed })}>
            <Icon name={f.collapsed ? 'right' : 'down'} size={18} />
            <span className="grow">
              {f.name} ({inside.length})
            </span>
          </button>
          {isProgram(f) && (
            <button className="week-pill" onClick={() => pickWeek(f)} aria-label="Current week">
              Week {folderWeek(f)} of {f.weeks}
            </button>
          )}
          <button className="nav-btn" onClick={() => folderMenu(f)} aria-label="Folder options">
            <Icon name="more" />
          </button>
        </div>
        {!f.collapsed && inside.map((r) => card(r, isProgram(f) ? f : undefined))}
        {!f.collapsed && inside.length === 0 && (
          <div className="muted" style={{ padding: '0 16px 10px', fontSize: 14 }}>
            Empty. Move a routine here from its ••• menu.
          </div>
        )}
      </div>
    );
  };

  const loose = routines.filter((r) => !r.folderId || !allFolders.some((f) => f.id === r.folderId));

  const sheets = (
    <>
      <ShareLinkSheet target={shareFor} onClose={() => setShareFor(null)} />
      <Sheet open={reordering} onClose={() => setReordering(false)} title="Reorder Folders">
        <DragList
          items={folders}
          keyOf={(f) => f.id}
          label={(f) => f.name}
          onMove={moveFolder}
          render={(f) => (
            <div className="reorder-row">
              <Icon name="folder" size={20} />
              <span className="grow">{f.name}</span>
              <span className="muted">{routines.filter((r) => r.folderId === f.id).length}</span>
            </div>
          )}
        />
        <div className="pad" style={{ paddingTop: 8 }}>
          <button className="btn primary" onClick={() => setReordering(false)}>
            Done
          </button>
        </div>
      </Sheet>
      {rangeOffer && (
        <RangeOffer
          items={rangeOffer.items}
          onClose={() => setRangeOffer(null)}
          onApply={(keys) => {
            const f = rangeOffer.folder;
            setRangeOffer(null);
            void applyRanges(f, keys);
          }}
        />
      )}
    </>
  );

  if (newLook)
    return (
      <div className={'page workout-new' + (active ? ' has-mini' : '')} style={{ paddingTop: 'calc(var(--safe-top) + 8px)' }}>
        <div className="home-head">
          <h1 className="big-title">Workout</h1>
          <button className="round-btn" onClick={() => nav('/exercises')} aria-label="Exercises">
            <Icon name="search" size={21} />
          </button>
          <button className="round-btn" onClick={newFolder} aria-label="New folder">
            <Icon name="folder" size={21} />
          </button>
        </div>
        <div className="tiles">
          <button className="tile main" onClick={() => (active ? nav('/log') : startWorkout(nav))}>
            <Icon name={active ? 'play' : 'plus'} size={22} />
            {active ? 'Resume' : 'Empty Workout'}
          </button>
          {!active && (
            <button className="tile" onClick={() => nav('/random')}>
              <Icon name="shuffle" size={22} />
              Random
            </button>
          )}
          <button className="tile" onClick={() => nav('/routine/new')}>
            <Icon name="list" size={22} />
            New Routine
          </button>
        </div>

        {routines.length === 0 && allFolders.length === 0 && (
          <div className="tip" style={{ marginTop: 20 }}>
            <b>No routines yet.</b> Build one for each day of your split — Push, Pull, Legs, whatever you run — and start it with one tap.
          </div>
        )}

        {folders.map(folderCard)}

        {loose.length > 0 && (
          <section className="g-card folder-card">
            <div className="fc-head">
              <div className="fc-name">
                <span className="t">My Routines</span>
                <span className="s">
                  {loose.length} routine{loose.length === 1 ? '' : 's'}
                </span>
              </div>
            </div>
            {loose.map((r) => row(r))}
          </section>
        )}

        {archived.length > 0 && (
          <>
            <button className="folder-head archived-toggle" onClick={() => setShowArchived(!showArchived)} aria-expanded={showArchived}>
              <Icon name="archive" size={18} />
              <span className="grow">Archived Folders ({archived.length})</span>
              <Icon name={showArchived ? 'down' : 'right'} size={18} />
            </button>
            {showArchived && <div className="archived-list">{archived.map(folderCard)}</div>}
          </>
        )}
        {sheets}
      </div>
    );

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
        {!active && (
          <button className="btn secondary" style={{ justifyContent: 'flex-start', padding: '0 14px', marginTop: 8 }} onClick={() => nav('/random')}>
            <Icon name="shuffle" /> Random Workout
          </button>
        )}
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

      {routines.length === 0 && allFolders.length === 0 && (
        <div className="tip" style={{ marginTop: 20 }}>
          <b>No routines yet.</b> Build one for each day of your split — Push, Pull, Legs, whatever you run — and start it with one tap.
        </div>
      )}

      {(loose.length > 0 || folders.length > 0) && (
        <div className="folder-head" style={{ marginTop: 12 }}>
          <span className="grow">My Routines ({loose.length})</span>
        </div>
      )}
      {loose.map((r) => card(r))}

      {folders.map(folderBlock)}

      {archived.length > 0 && (
        <>
          <button className="folder-head archived-toggle" onClick={() => setShowArchived(!showArchived)} aria-expanded={showArchived}>
            <Icon name="archive" size={18} />
            <span className="grow">Archived Folders ({archived.length})</span>
            <Icon name={showArchived ? 'down' : 'right'} size={18} />
          </button>
          {showArchived && <div className="archived-list">{archived.map(folderBlock)}</div>}
        </>
      )}

      {sheets}
    </div>
  );
}
