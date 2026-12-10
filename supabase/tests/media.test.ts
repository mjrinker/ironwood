// Run: npm run test:db
// Every exercise drawing points at a real built-in exercise and at files that exist.
import fs from 'node:fs';
import { BUILTIN_EXERCISES } from '../../src/data/exercises.ts';
import { EVERKINETIC, exerciseMedia } from '../../src/data/exerciseMedia.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
const ids = new Set(BUILTIN_EXERCISES.map((e) => e.id));
const unknown = Object.keys(EVERKINETIC).filter((id) => !ids.has(id));
ok(unknown.length === 0, 'every drawing is for a built-in exercise' + (unknown.length ? ': ' + unknown.join(', ') : ''));
const root = new URL('../../public', import.meta.url).pathname;
const missing = Object.keys(EVERKINETIC).flatMap((id) => exerciseMedia(id)!.frames).filter((f) => !fs.existsSync(root + f));
ok(missing.length === 0, 'every drawing has both frames' + (missing.length ? ': ' + [...new Set(missing)].join(', ') : ''));
const used = new Set(Object.keys(EVERKINETIC).flatMap((id) => exerciseMedia(id)!.frames.map((f) => f.split('/').pop())));
const extra = fs.readdirSync(root + '/exercises/everkinetic').filter((f) => /\.(svg|webp)$/.test(f) && !used.has(f));
ok(extra.length === 0, 'no unused drawing files are shipped' + (extra.length ? ': ' + extra.join(', ') : ''));
ok(exerciseMedia('running') === null && exerciseMedia(undefined) === null, 'exercises without a drawing get none');
