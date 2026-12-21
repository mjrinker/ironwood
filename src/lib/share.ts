// Share links: a private link to a routine or a folder that anyone can open and copy into
// their own routines. The link holds a pack (src/lib/pack.ts) kept in the cloud; see the
// share_links migration.
import { db } from '../db';
import type { Folder, Routine } from '../types';
import { readPack, type Pack } from './pack';
import { packFrom } from './packs';
import { supabase } from './supabase';

export type ShareKind = 'routine' | 'folder';

export interface SharedLink {
  kind: ShareKind;
  title: string;
  from: string;
  mine: boolean;
  updatedAt: number;
  pack: Pack;
  warnings: string[];
}

export const shareUrl = (id: string) => `${location.origin}/share/${id}`;

/** The pack a routine or folder is shared as: no weights of your own, program weeks kept. */
export async function sharePack(kind: ShareKind, id: string): Promise<{ pack: Pack; name: string } | null> {
  if (kind === 'folder') {
    const f = await db.folders.get(id);
    if (!f) return null;
    const ids = (await db.routines.where('folderId').equals(id).toArray()).sort((a, b) => a.order - b.order).map((r) => r.id);
    if (!ids.length) return null;
    return { pack: await packFrom(ids, { title: f.name, weeks: f.weeks ?? null, progression: !!f.progression }), name: f.name };
  }
  const r: Routine | undefined = await db.routines.get(id);
  if (!r) return null;
  const f: Folder | undefined = r.folderId ? await db.folders.get(r.folderId) : undefined;
  // A routine from a program keeps its weeks, so its week-by-week changes come along.
  const weeks = f?.weeks && r.variants?.length ? f.weeks : null;
  return { pack: await packFrom([id], { title: r.name, weeks, progression: !!f?.progression && !!weeks }), name: r.name };
}

/** Make (or refresh) the link for a routine or folder. Returns its URL. */
export async function makeShareLink(kind: ShareKind, id: string): Promise<string> {
  if (!supabase) throw new Error('Share links need an Ironwood account.');
  const made = await sharePack(kind, id);
  if (!made) throw new Error(kind === 'folder' ? 'Add a routine to this folder first.' : 'Routine not found.');
  const { data, error } = await supabase.rpc('share_link', { p_kind: kind, p_source: id, p_content: made.pack });
  if (error) throw new Error(error.message);
  return shareUrl(data as string);
}

export async function stopSharing(id: string): Promise<boolean> {
  if (!supabase) return false;
  const { data, error } = await supabase.rpc('unshare_link', { p_source: id });
  if (error) throw new Error(error.message);
  return !!data;
}

/** What a link holds, read like any import (it came from someone else). Null if it's gone. */
export async function openShareLink(linkId: string): Promise<SharedLink | null> {
  if (!supabase) throw new Error('Share links need an Ironwood account.');
  const { data, error } = await supabase.rpc('get_share_link', { sid: linkId });
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data as { kind: ShareKind; title: string; from: string; mine: boolean; updated_at: string; content: unknown };
  const { pack, warnings } = readPack(row.content);
  return { kind: row.kind, title: row.title, from: row.from, mine: row.mine, updatedAt: new Date(row.updated_at).getTime(), pack: { ...pack, title: row.title }, warnings };
}
