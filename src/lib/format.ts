import type { BodyWeightUnit, DistanceUnit, LengthUnit, WeightUnit } from '../store/settings';

export const KG_PER_LB = 0.45359237;
export const KG_PER_ST = 6.35029318;
export const KM_PER_MI = 1.609344;
export const CM_PER_IN = 2.54;

export function trimNum(n: number, maxDecimals = 2) {
  const f = Math.pow(10, maxDecimals);
  return String(Math.round(n * f) / f);
}

export function toDisplayWeight(kg: number, unit: WeightUnit) {
  return unit === 'kg' ? kg : kg / KG_PER_LB;
}
export function fromDisplayWeight(v: number, unit: WeightUnit) {
  return unit === 'kg' ? v : v * KG_PER_LB;
}
/** Body weight in kg, lbs or decimal stone. */
export function toDisplayBody(kg: number, unit: BodyWeightUnit) {
  return unit === 'st' ? kg / KG_PER_ST : toDisplayWeight(kg, unit);
}
export function fromDisplayBody(v: number, unit: BodyWeightUnit) {
  return unit === 'st' ? v * KG_PER_ST : fromDisplayWeight(v, unit);
}
/** Whole stone and the pounds over (to 0.1 lb), the way stone is written. */
export function stoneParts(kg: number): [number, number] {
  const lb = Math.round((kg / KG_PER_LB) * 10) / 10;
  const st = Math.floor(lb / 14);
  return [st, Math.round((lb - st * 14) * 10) / 10];
}
/** "12 st 4 lb", "81.4 kg", "179.5 lbs". */
export function fmtBodyWeight(kg: number, unit: BodyWeightUnit) {
  if (unit !== 'st') return fmtWeight(kg, unit);
  const [st, lb] = stoneParts(kg);
  return lb ? `${st} st ${trimNum(lb, 1)} lb` : `${st} st`;
}
export function toDisplayDistance(km: number, unit: DistanceUnit) {
  return unit === 'km' ? km : km / KM_PER_MI;
}
export function fromDisplayDistance(v: number, unit: DistanceUnit) {
  return unit === 'km' ? v : v * KM_PER_MI;
}
export function toDisplayLength(cm: number, unit: LengthUnit) {
  return unit === 'cm' ? cm : cm / CM_PER_IN;
}
export function fromDisplayLength(v: number, unit: LengthUnit) {
  return unit === 'cm' ? v : v * CM_PER_IN;
}

export function fmtWeight(kg: number, unit: WeightUnit, decimals = 1) {
  return `${trimNum(toDisplayWeight(kg, unit), decimals)} ${unit}`;
}

export function fmtVolume(kg: number, unit: WeightUnit) {
  const v = Math.round(toDisplayWeight(kg, unit));
  return `${v.toLocaleString()} ${unit}`;
}

/** 4521 -> "1h 15min", 312 -> "5min 12s" when withSeconds */
export function fmtDuration(sec: number, withSeconds = false) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h) return `${h}h ${m}min`;
  if (withSeconds) return m ? `${m}min ${s}s` : `${s}s`;
  return `${m}min`;
}

/** 95 -> "1:35" */
export function fmtClock(sec: number) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function fmtRest(sec: number) {
  if (!sec) return 'OFF';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (!m) return `${s}s`;
  return s ? `${m}min ${s}s` : `${m}min`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function fmtDate(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${sameYear ? '' : ' ' + d.getFullYear()}`;
}

export function fmtTime(ts: number) {
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function fmtDateTime(ts: number) {
  return `${fmtDate(ts)}, ${fmtTime(ts)}`;
}

/** Like the feed: "Today at 7:02 AM", "Yesterday", "Tuesday", or "3 Dec" */
export function fmtRelative(ts: number) {
  const d = new Date(ts);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = new Date(d);
  day.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - day.getTime()) / 86400000);
  if (diff === 0) return `Today at ${fmtTime(ts)}`;
  if (diff === 1) return `Yesterday at ${fmtTime(ts)}`;
  if (diff < 7) return `${DAYS[d.getDay()]} at ${fmtTime(ts)}`;
  return fmtDateTime(ts);
}

export function monthName(m: number) {
  return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m];
}
export function shortMonth(m: number) {
  return MONTHS[m];
}

export function parseNum(s: string): number | undefined {
  const t = s.replace(',', '.').trim();
  if (t === '' || t === '.') return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

/** "1:30" or "90" -> seconds */
/**
 * Microwave-style time entry: the digits typed fill from the right, the last two are seconds,
 * the two before minutes, any before that hours ("2448" → 24:48). Anything but digits is ignored,
 * so the colons are only for show. Returns the text to show and the seconds (undefined if empty).
 */
export function clockEntry(typed: string): { text: string; sec: number | undefined } {
  const d = typed.replace(/\D/g, '').replace(/^0+/, '').slice(0, 6);
  if (!d) return { text: '', sec: undefined };
  const s = Number(d.slice(-2));
  const m = Number(d.slice(-4, -2) || 0);
  const h = Number(d.slice(0, -4) || 0);
  const ss = d.slice(-2).padStart(2, '0');
  const text = h ? `${h}:${d.slice(-4, -2)}:${ss}` : `${m}:${ss}`;
  return { text, sec: h * 3600 + m * 60 + s };
}

export function parseClock(s: string): number | undefined {
  const t = s.trim();
  if (!t) return undefined;
  if (t.includes(':')) {
    const parts = t.split(':').map((p) => Number(p || 0));
    if (parts.some((p) => !Number.isFinite(p))) return undefined;
    return parts.reduce((acc, p) => acc * 60 + p, 0);
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}
