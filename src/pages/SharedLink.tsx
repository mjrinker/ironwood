// /share/:id — a routine or folder someone shared by link: see what's in it, then copy it in.
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Nav, toast } from '../components/ui';
import { packSummary } from '../lib/pack';
import { importLoose, importPlan } from '../lib/packs';
import { openShareLink, type SharedLink as Link } from '../lib/share';
import { cloudEnabled, useSync } from '../lib/sync';
import { PlanView, usePackPlan } from './ImportPack';

export function SharedLink() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const session = useSync((s) => s.session);
  const [link, setLink] = useState<Link | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const plan = usePackPlan(link?.pack ?? null);

  useEffect(() => {
    if (!cloudEnabled) return setError('This copy of Ironwood has no cloud, so it can’t open share links.');
    openShareLink(id).then(setLink, (e: Error) => setError(navigator.onLine ? e.message : 'You’re offline. Open the link again once you’re connected.'));
  }, [id]);

  const add = async () => {
    if (!plan || !link) return;
    setBusy(true);
    try {
      // A single routine goes in with your others; a folder (or a routine with program weeks) gets its own folder.
      if (link.kind === 'routine' && !plan.weeks) {
        await importLoose(plan);
        toast(`Added “${plan.routines[0]?.name ?? link.title}” to your routines`);
      } else {
        const folder = await importPlan(plan);
        toast(`Added ${plan.routines.length} routine${plan.routines.length === 1 ? '' : 's'} to “${folder.name}”`);
      }
      nav('/workout', { replace: true });
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="page no-tabs">
      <Nav back up="/workout" title="Shared With You" />
      {error ? (
        <p className="pad muted">{error}</p>
      ) : link === undefined ? (
        <p className="pad muted">Opening the link…</p>
      ) : link === null ? (
        <div className="empty">
          <Icon name="link" size={40} stroke={1.6} />
          <h3>This link isn't shared any more</h3>
          Whoever shared it has turned it off. Ask them for a new one.
        </div>
      ) : (
        <>
          <div className="pad pack-head">
            <h1>{link.title}</h1>
            <div className="by">{link.mine ? 'Shared by you' : `Shared by ${link.from}`}</div>
            <div className="muted">{packSummary(link.pack)}</div>
            {link.pack.description && <p className="pack-desc">{link.pack.description}</p>}
          </div>
          {plan && (
            <>
              <PlanView plan={plan} warnings={link.warnings} />
              <div className="pad" style={{ margin: '14px 0 28px' }}>
                <button className="btn primary" onClick={add} disabled={busy}>
                  <Icon name="plus" size={20} /> {link.kind === 'routine' ? 'Copy to My Routines' : plan.weeks ? 'Copy Program to My Routines' : 'Copy Folder to My Routines'}
                </button>
                <p className="faint" style={{ fontSize: 13, textAlign: 'center', marginTop: 10 }}>
                  {link.kind === 'routine' && !plan.weeks
                    ? 'It’s your own copy: edit it like any routine.'
                    : `They go in a new folder${plan.weeks ? ' as a program' : ''}. It’s your own copy: edit them like any routine.`}
                  {!session && ' Sign in to keep it in your account on all your devices.'}
                </p>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
