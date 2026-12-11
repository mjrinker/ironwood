// Discover: routine packs from Ironwood and the community. Reads go straight to the packs
// table (anyone can browse); writes go through the database functions in the discover
// migration. Without a cloud build the official packs still show, from the app's own copy.
import { BUILTIN_EXERCISES } from '../data/exercises';
import { OFFICIAL_PACKS, officialPack } from '../data/officialPacks';
import { readPack, type Pack, type PackGoal, type PackLevel } from './pack';
import { supabase } from './supabase';

export interface PackRow {
  id: string;
  author_id: string | null;
  official: boolean;
  author_name: string;
  title: string;
  description: string;
  goal: PackGoal | null;
  level: PackLevel | null;
  days_per_week: number | null;
  weeks: number | null;
  equipment: string[];
  routine_count: number;
  rating_avg: number | null;
  rating_count: number;
  add_count: number;
  report_count: number;
  hidden_at: string | null;
  created_at: string;
}
export type PackDetail = PackRow & { content: unknown };

export type PackSort = 'top' | 'added' | 'new';
export interface PackQuery {
  q?: string;
  level?: PackLevel | null;
  days?: number | null;
  goal?: PackGoal | null;
  sort?: PackSort;
  mine?: string;
}

const COLS = 'id, author_id, official, author_name, title, description, goal, level, days_per_week, weeks, equipment, routine_count, rating_avg, rating_count, add_count, report_count, hidden_at, created_at';

let localOfficial: PackDetail[] | null = null;
/** The official packs from the app itself (no cloud, or offline). */
function officialLocal(): PackDetail[] {
  return (localOfficial ??= OFFICIAL_PACKS.map((p) => ({
    id: p.id,
    author_id: null,
    official: true,
    author_name: 'Ironwood',
    title: p.title,
    description: p.description,
    goal: p.goal,
    level: p.level,
    days_per_week: p.daysPerWeek,
    weeks: null,
    equipment: p.equipment,
    routine_count: p.routines.length,
    rating_avg: null,
    rating_count: 0,
    add_count: 0,
    report_count: 0,
    hidden_at: null,
    created_at: '2026-12-11T00:00:00Z',
    content: officialPack(p, BUILTIN_EXERCISES).pack,
  })));
}

const matches = (p: PackRow, f: PackQuery) => {
  const q = f.q?.trim().toLowerCase();
  return (!q || `${p.title} ${p.description} ${p.author_name}`.toLowerCase().includes(q)) && (!f.level || p.level === f.level) && (!f.days || p.days_per_week === f.days) && (!f.goal || p.goal === f.goal);
};

/** Official packs first, then the community, filtered and sorted. */
export async function listPacks(f: PackQuery): Promise<{ official: PackRow[]; community: PackRow[]; offline?: boolean }> {
  if (!supabase) return { official: officialLocal().filter((p) => matches(p, f)), community: [] };
  let q = supabase.from('packs').select(COLS).limit(100);
  if (f.mine) q = q.eq('author_id', f.mine);
  else q = q.is('hidden_at', null);
  if (f.level) q = q.eq('level', f.level);
  if (f.days) q = q.eq('days_per_week', f.days);
  if (f.goal) q = q.eq('goal', f.goal);
  const term = f.q?.trim().replace(/[%_,()]/g, ' ');
  if (term) q = q.or(`title.ilike.%${term}%,description.ilike.%${term}%,author_name.ilike.%${term}%`);
  if (f.sort === 'new') q = q.order('created_at', { ascending: false });
  else if (f.sort === 'added') q = q.order('add_count', { ascending: false }).order('rating_avg', { ascending: false, nullsFirst: false });
  else q = q.order('rating_avg', { ascending: false, nullsFirst: false }).order('rating_count', { ascending: false }).order('add_count', { ascending: false });
  const { data, error } = await q;
  if (error) {
    if (f.mine) throw new Error(error.message);
    return { official: officialLocal().filter((p) => matches(p, f)), community: [], offline: true };
  }
  const rows = (data ?? []) as PackRow[];
  return { official: rows.filter((p) => p.official), community: rows.filter((p) => !p.official) };
}

export async function getPack(id: string): Promise<PackDetail | null> {
  const local = officialLocal().find((p) => p.id === id);
  if (!supabase) return local ?? null;
  const { data, error } = await supabase.from('packs').select(COLS + ', content').eq('id', id).maybeSingle();
  if (error) {
    if (local) return local;
    throw new Error(error.message);
  }
  // Gone, or hidden from you: the app's built-in copy is only for when the cloud can't be reached.
  return (data as unknown as PackDetail | null) ?? null;
}

/** The pack inside a row, read like any import (it came from someone else). */
export function packOf(row: PackDetail): { pack: Pack; warnings: string[] } {
  const { pack, warnings } = readPack(row.content);
  return { pack: { ...pack, title: row.title, description: row.description || pack.description }, warnings };
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Discover needs an account.');
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export async function myRating(id: string, userId: string | undefined): Promise<number | null> {
  if (!supabase || !userId) return null;
  const { data } = await supabase.from('pack_ratings').select('stars').eq('pack_id', id).eq('user_id', userId).maybeSingle();
  return (data as { stars: number } | null)?.stars ?? null;
}
export const ratePack = (id: string, stars: number | null) => rpc<number | null>('rate_pack', { pid: id, stars });
export const reportPack = (id: string, reason: string) => rpc<boolean>('report_pack', { pid: id, reason });
export const deletePack = (id: string) => rpc<boolean>('delete_pack', { pid: id });
export const setPackHidden = (id: string, hidden: boolean) => rpc<boolean>('set_pack_hidden', { pid: id, hidden });
/** Count an add; failures don't matter to the person adding. */
export const packAdded = (id: string) => {
  if (supabase) void supabase.rpc('pack_added', { pid: id }).then(() => undefined);
};
export async function isAdmin(): Promise<boolean> {
  if (!supabase) return false;
  const { data } = await supabase.rpc('is_admin');
  return data === true;
}
export interface ReportedPack {
  id: string;
  title: string;
  author_name: string;
  report_count: number;
  hidden_at: string | null;
  reasons: string[];
}
export const reportedPacks = () => rpc<ReportedPack[]>('reported_packs', {});

export interface PublishInput {
  id?: string;
  title: string;
  description: string;
  goal?: PackGoal | null;
  level?: PackLevel | null;
  daysPerWeek?: number | null;
  /** Admins: publish a new pack as Ironwood Official. */
  official?: boolean;
  pack: Pack;
}
export const publishPack = (p: PublishInput) =>
  rpc<string>('publish_pack', {
    p: {
      ...(p.id ? { id: p.id } : {}),
      ...(p.official ? { official: true } : {}),
      title: p.title.trim(),
      description: p.description.trim(),
      goal: p.goal ?? null,
      level: p.level ?? null,
      days_per_week: p.daysPerWeek ?? null,
      weeks: p.pack.weeks ?? null,
      equipment: p.pack.equipment ?? [],
      content: { ...p.pack, title: p.title.trim(), description: p.description.trim() || undefined, goal: p.goal ?? undefined, level: p.level ?? undefined, daysPerWeek: p.daysPerWeek ?? undefined },
    },
  });

export const GOAL_LABELS: Record<PackGoal, string> = { strength: 'Strength', hypertrophy: 'Muscle', general: 'General fitness', endurance: 'Endurance' };
export const LEVEL_LABELS: Record<PackLevel, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
