// Run: npm run test:db
// Microwave-style time entry (src/lib/format.ts clockEntry).
import { clockEntry, fmtClock } from '../../src/lib/format.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
const typed = (keys: string) => { let t = ''; for (const k of keys) t = clockEntry(t + k).text; return clockEntry(t); };

ok(typed('2').text === '0:02' && typed('2').sec === 2, '2 → 0:02');
ok(typed('24').text === '0:24', '24 → 0:24');
ok(typed('244').text === '2:44' && typed('244').sec === 164, '244 → 2:44');
ok(typed('2448').text === '24:48' && typed('2448').sec === 24 * 60 + 48, '2448 → 24:48');
ok(typed('12448').text === '1:24:48' && typed('12448').sec === 3600 + 24 * 60 + 48, '12448 → 1:24:48');
ok(clockEntry('24:4').text === '2:44', 'backspace takes off the last digit');
ok(clockEntry('').sec === undefined && clockEntry('0:0').sec === undefined, 'emptied: no time');
ok(clockEntry('2:4:4:8').text === '24:48', 'colons typed by hand are ignored');
ok(clockEntry(fmtClock(1488) + '5').text === '2:44:85', 'typing on after a shown time carries on, like a microwave');
ok(clockEntry('90').sec === 90 && fmtClock(90) === '1:30', '90 → 90 seconds, shown as 1:30 afterwards');
ok(clockEntry('1234567').text === '12:34:56', 'at most six digits; more are ignored');
