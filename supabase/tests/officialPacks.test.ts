// Run: npm run test:db
// Ironwood Official packs: every exercise is a library exercise, every pack imports cleanly,
// and the newest official-packs migration matches src/data/officialPacks.ts.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { BUILTIN_EXERCISES } from '../../src/data/exercises.ts';
import { OFFICIAL_PACKS, officialPack } from '../../src/data/officialPacks.ts';
import { planImport, readPack } from '../../src/lib/pack.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
ok(OFFICIAL_PACKS.length >= 6, `${OFFICIAL_PACKS.length} official packs`);
ok(new Set(OFFICIAL_PACKS.map((p) => p.id)).size === OFFICIAL_PACKS.length, 'ids are unique');
for (const p of OFFICIAL_PACKS) {
  const { pack, missing } = officialPack(p, BUILTIN_EXERCISES);
  ok(!missing.length, `${p.title}: every exercise is in the library${missing.length ? ' (missing ' + missing.join(', ') + ')' : ''}`);
  const again = readPack(JSON.parse(JSON.stringify(pack)));
  ok(!again.warnings.length, `${p.title}: reads back without warnings`);
  const plan = planImport(pack, BUILTIN_EXERCISES);
  ok(!plan.newExercises.length && plan.routines.length === p.routines.length, `${p.title}: imports with no new exercises`);
  ok(pack.routines.every((r) => r.exercises.every((x) => x.sets.every((s) => s.reps != null || s.durationSeconds != null))), `${p.title}: every set has reps or a time`);
  ok(pack.routines.every((r) => r.exercises.every((x) => !x.sets.some((s) => s.weightKg != null))), `${p.title}: no weights`);
}

const dir = new URL('../migrations/', import.meta.url).pathname;
const seeded = fs.readdirSync(dir).filter((f) => f.endsWith('_official_packs.sql')).map((f) => fs.readFileSync(dir + f, 'utf8')).join('\n');
const unseeded = OFFICIAL_PACKS.filter((p) => !seeded.includes(`'${p.id}'`));
ok(!unseeded.length, `every official pack is in a migration${unseeded.length ? ` (missing ${unseeded.map((p) => p.title).join(', ')}: write one with tools/official-packs.ts)` : ''}`);
const tmp = `${process.env.TMPDIR ?? '/tmp'}/official-packs-check.sql`;
execFileSync('node', [new URL('../../tools/official-packs.ts', import.meta.url).pathname, tmp]);
const gen = fs.readFileSync(tmp, 'utf8');
ok(gen.includes('on conflict (id) do nothing') && !gen.includes('do update'), 'new official-pack migrations never overwrite packs edited in the app');
