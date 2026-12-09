// Run: npm run test:db
// The app's offline workout search (src/lib/search.ts).
import { searchWorkouts, snippet } from '../../src/lib/search.ts';
import type { Workout } from '../../src/types.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };

const wk = (id: string, name: string, notes: string, exNotes: string[] = []): Workout => ({
  id, name, notes, start: 0, end: 0, exerciseIds: [],
  exercises: exNotes.map((n, i) => ({ id: id + i, exerciseId: 'ex' + i, notes: n, restSec: 0, supersetId: null, sets: [] })),
});
const ws = [
  wk('a', 'Push Day', 'Shoulder felt tight'),
  wk('b', 'Legs', '', ['', 'Belt on the TOP sets']),
  wk('c', 'Pull', '50% effort, deload'),
];

ok(searchWorkouts(ws, '').length === 0 && searchWorkouts(ws, '   ').length === 0, 'a blank query matches nothing');
let r = searchWorkouts(ws, 'belt on the top');
ok(r.length === 1 && r[0].w.id === 'b' && r[0].hits[0].field === 'exercise' && r[0].hits[0].exerciseId === 'ex1', 'matches exercise notes, ignoring case');
ok(r[0].hits[0].parts[1] === 'Belt on the TOP', 'the match keeps its original case');
r = searchWorkouts(ws, 'PUSH'); ok(r.length === 1 && r[0].hits[0].field === 'title', 'matches the title');
r = searchWorkouts(ws, 'tight'); ok(r.length === 1 && r[0].w.id === 'a' && r[0].hits[0].field === 'notes', 'matches workout notes');
r = searchWorkouts(ws, '50%'); ok(r.length === 1 && r[0].w.id === 'c', '% is a plain character');
r = searchWorkouts(ws, 'e'); ok(r.map((x) => x.w.id).join() === 'a,b,c', 'keeps the order given');

const long = 'Warm up was slow. '.repeat(10) + 'Left knee clicked on the third set. ' + 'Otherwise fine. '.repeat(10);
const s = snippet(long, 'knee')!;
ok(s[0].startsWith('…') && s[2].endsWith('…') && s[1] === 'knee', 'long notes are cut around the match');
ok(s[0].length < 60 && s[2].length < 60, 'with some context either side');
const at = long.indexOf(s[0].slice(1) + 'knee');
ok(at > 0 && long[at - 1] === ' ', 'starting on a word boundary');
ok(snippet('a\n\nb knee', 'knee')![0] === 'a b ', 'line breaks collapse in the snippet');
