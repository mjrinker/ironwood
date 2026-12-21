// The sheet behind "Share Link" on a routine or folder: makes the link, then copy, share or
// turn it off.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { makeShareLink, stopSharing, type ShareKind } from '../lib/share';
import { cloudEnabled, useSync } from '../lib/sync';
import { Icon } from './Icon';
import { Sheet, toast } from './ui';

export interface ShareTarget {
  kind: ShareKind;
  id: string;
  name: string;
  program?: boolean;
}

export function ShareLinkSheet({ target, onClose }: { target: ShareTarget | null; onClose: () => void }) {
  const nav = useNavigate();
  const session = useSync((s) => s.session);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setUrl(null);
    setError(null);
    if (!target || !session) return;
    let live = true;
    makeShareLink(target.kind, target.id).then(
      (u) => live && setUrl(u),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [target?.kind, target?.id, !!session]); // eslint-disable-line react-hooks/exhaustive-deps

  const what = target?.kind === 'routine' ? 'routine' : target?.program ? 'program' : 'folder';
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copied');
    } catch {
      toast("Couldn't copy; press and hold the link instead");
    }
  };
  const share = () => url && navigator.share?.({ title: target?.name, text: `${target?.name} on Ironwood`, url }).catch(() => undefined);
  const stop = async () => {
    if (!target) return;
    try {
      await stopSharing(target.id);
      toast('Link turned off');
      onClose();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <Sheet open={!!target} onClose={onClose} title="Share Link">
      {!cloudEnabled || !session ? (
        <div className="pad">
          <p className="sheet-sub" style={{ marginTop: 0 }}>Share links live in your Ironwood account. Sign in to make one.</p>
          {cloudEnabled && (
            <button className="btn primary" onClick={() => nav('/account')}>
              Sign In
            </button>
          )}
        </div>
      ) : (
        <div className="pad">
          <p className="sheet-sub" style={{ marginTop: 0 }}>
            Anyone with the link can copy “{target?.name}” into their own routines. Your weights aren't included. Share it again after changes to update the link.
          </p>
          {error ? (
            <div className="tip">{error}</div>
          ) : (
            <div className={'share-url' + (url ? '' : ' wait')} aria-live="polite">
              {url ?? 'Making the link…'}
            </div>
          )}
          <div className="row-btns" style={{ margin: '12px 0 0', padding: 0 }}>
            <button className="btn primary" disabled={!url} onClick={copy}>
              <Icon name="copy" size={18} /> Copy Link
            </button>
            {typeof navigator.share === 'function' && (
              <button className="btn secondary" disabled={!url} onClick={share}>
                <Icon name="share" size={18} /> Share
              </button>
            )}
          </div>
          {url && (
            <button className="share-stop" onClick={stop}>
              Stop sharing this {what}
            </button>
          )}
        </div>
      )}
    </Sheet>
  );
}
