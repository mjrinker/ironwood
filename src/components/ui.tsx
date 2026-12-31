import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { create } from 'zustand';
import { Icon, type IconName } from './Icon';
import { CREDITS, exerciseMedia } from '../data/exerciseMedia';
import type { Exercise } from '../types';
import { clockEntry } from '../lib/format';

/* ---------------- Nav ---------------- */

export function Nav({
  title,
  back,
  up,
  left,
  right,
}: {
  title?: ReactNode;
  back?: boolean | string | (() => void);
  /** Where back goes when there is no earlier screen in this visit. Defaults to the parent path. */
  up?: string;
  left?: ReactNode;
  right?: ReactNode;
}) {
  const nav = useNavigate();
  const location = useLocation();
  const onBack = () => {
    if (typeof back === 'function') back();
    else if (typeof back === 'string') nav(back);
    // The first page of this visit (a shared link, or the return from Google sign-in):
    // going back in history would leave the app, so go up to the parent screen instead.
    else if (location.key === 'default') nav(up ?? (location.pathname.replace(/\/[^/]*\/?$/, '') || '/'), { replace: true });
    else nav(-1);
  };
  return (
    <header className="nav">
      <div className="nav-l">
        {back && (
          <button className="nav-btn" onClick={onBack} aria-label="Back">
            <Icon name="back" size={24} />
          </button>
        )}
        {left}
      </div>
      <div className="nav-title">{title}</div>
      <div className="nav-r">{right}</div>
    </header>
  );
}

/* ---------------- Sheet / Alert / Toast (global) ---------------- */

export interface SheetAction {
  label: string;
  icon?: IconName;
  tag?: ReactNode;
  danger?: boolean;
  onClick: () => void;
}

interface AlertBtn {
  label: string;
  kind?: 'primary' | 'secondary' | 'danger';
  value: string;
}

interface UIState {
  sheet: { title?: string; sub?: string; actions: SheetAction[] } | null;
  alert: { title: string; message?: string; buttons: AlertBtn[]; resolve: (v: string | null) => void } | null;
  toast: string | null;
}

const useUI = create<UIState>(() => ({ sheet: null, alert: null, toast: null }));

export function actionSheet(actions: SheetAction[], title?: string, sub?: string) {
  useUI.setState({ sheet: { actions, title, sub } });
}

export function ask(title: string, message: string | undefined, buttons: AlertBtn[]): Promise<string | null> {
  return new Promise((resolve) => useUI.setState({ alert: { title, message, buttons, resolve } }));
}

export async function confirmDanger(title: string, message: string, label = 'Delete') {
  const r = await ask(title, message, [
    { label, kind: 'danger', value: 'ok' },
    { label: 'Cancel', kind: 'secondary', value: 'cancel' },
  ]);
  return r === 'ok';
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(msg: string) {
  clearTimeout(toastTimer);
  useUI.setState({ toast: msg });
  toastTimer = setTimeout(() => useUI.setState({ toast: null }), 2400);
}

export function GlobalUI() {
  const { sheet, alert, toast: t } = useUI();
  const close = () => useUI.setState({ sheet: null });
  const resolve = (v: string | null) => {
    alert?.resolve(v);
    useUI.setState({ alert: null });
  };
  return (
    <>
      {sheet && (
        <>
          <div className="scrim" onClick={close} />
          <div className="sheet" role="dialog">
            <div className="grabber" />
            {sheet.title && <div className="sheet-title">{sheet.title}</div>}
            {sheet.sub && <div className="sheet-sub">{sheet.sub}</div>}
            {sheet.actions.map((a, i) => (
              <button
                key={i}
                className={'sheet-item' + (a.danger ? ' danger' : '')}
                onClick={() => {
                  close();
                  a.onClick();
                }}
              >
                {a.icon && <Icon name={a.icon} />}
                {a.tag !== undefined && !a.icon && <span className="tag">{a.tag}</span>}
                {a.label}
                {a.tag !== undefined && a.icon && <span className="val">{a.tag}</span>}
              </button>
            ))}
          </div>
        </>
      )}
      {alert && (
        <>
          <div className="scrim" style={{ zIndex: 70 }} onClick={() => resolve(null)} />
          <div className="alert" role="alertdialog">
            <h3>{alert.title}</h3>
            {alert.message && <p>{alert.message}</p>}
            <div className="stack">
              {alert.buttons.map((b) => (
                <button key={b.value} className={'btn ' + (b.kind ?? 'secondary')} onClick={() => resolve(b.value)}>
                  {b.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      {t && <div className="toast">{t}</div>}
    </>
  );
}

/* ---------------- Bottom sheet with custom content ---------------- */

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  if (!open) return null;
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog">
        <div className="grabber" />
        {title && <div className="sheet-title">{title}</div>}
        {children}
      </div>
    </>
  );
}

/* ---------------- Inputs ---------------- */

/** Numeric text input that keeps the raw string while focused (so "12." survives). */
export function NumInput({
  value,
  onChange,
  placeholder,
  decimals = true,
  className = 'cell-input',
  clock,
  enterKeyHint,
  onEnter,
}: {
  enterKeyHint?: 'next' | 'done';
  onEnter?: (el: HTMLInputElement) => void;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  placeholder?: string;
  decimals?: boolean;
  className?: string;
  clock?: { format: (n: number) => string; parse: (s: string) => number | undefined };
}) {
  const fmt = (v: number | undefined) => (v == null ? '' : clock ? clock.format(v) : String(v));
  const [raw, setRaw] = useState(fmt(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setRaw(fmt(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      className={className}
      inputMode={clock ? 'numeric' : decimals ? 'decimal' : 'numeric'}
      value={raw}
      placeholder={placeholder}
      enterKeyHint={enterKeyHint}
      onKeyDown={
        onEnter &&
        ((e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          onEnter(e.currentTarget);
        })
      }
      onFocus={(e) => {
        focused.current = true;
        e.currentTarget.select();
      }}
      onBlur={() => {
        focused.current = false;
        setRaw(fmt(value));
      }}
      onChange={(e) => {
        if (clock) {
          // Times fill from the right as you type, like a microwave; the colon is only for show.
          const el = e.currentTarget;
          const { text, sec } = clockEntry(el.value);
          setRaw(text);
          requestAnimationFrame(() => el.setSelectionRange(text.length, text.length));
          return onChange(sec);
        }
        let s = e.target.value;
        s = s.replace(decimals ? /[^0-9.,]/g : /[^0-9]/g, '');
        setRaw(s);
        if (s.trim() === '') return onChange(undefined);
        const n = Number(s.replace(',', '.'));
        if (n != null && Number.isFinite(n)) onChange(n);
      }}
    />
  );
}

/** A length of time as hours and minutes ("1 h 5 min"), in whole minutes. */
export function DurationInput({ minutes, onChange }: { minutes: number | undefined; onChange: (minutes: number) => void }) {
  const total = Math.max(0, Math.round(minutes ?? 0));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return (
    <div className="dur-in">
      <NumInput value={h} decimals={false} onChange={(v) => onChange(Math.max(0, v ?? 0) * 60 + m)} />
      <span>h</span>
      <NumInput value={m} decimals={false} onChange={(v) => onChange(h * 60 + Math.max(0, v ?? 0))} />
      <span>min</span>
    </div>
  );
}

export function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <button className={'toggle' + (on ? ' on' : '')} role="switch" aria-checked={on} onClick={() => onChange(!on)} />;
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map(([v, l]) => (
        <button key={v} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Exercise avatar ---------------- */

export function initials(name: string) {
  const base = name.replace(/\(.*?\)/g, '').trim();
  const words = base.split(/[\s-]+/).filter((w) => /^[A-Za-z]/.test(w));
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function ExAvatar({ ex, size }: { ex?: Exercise; size?: 'sm' | 'lg' }) {
  const media = exerciseMedia(ex?.id);
  const [failed, setFailed] = useState(false);
  const cls = 'avatar' + (size ? ' ' + size : '');
  if (media && !failed)
    return (
      <div className={cls + ' pic'}>
        <img src={media.frames[1]} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
      </div>
    );
  return <div className={cls}>{ex ? initials(ex.name) : '?'}</div>;
}

/** The exercise's two drawings, shown one after the other like a slow GIF. */
export function ExerciseMotion({ ex }: { ex: Exercise }) {
  const media = exerciseMedia(ex.id);
  const [failed, setFailed] = useState(false);
  if (!media || failed) return null;
  const credit = CREDITS[media.credit];
  return (
    <figure className="ex-motion">
      <div className="frames" role="img" aria-label={`${ex.name}, start and end position`}>
        <img src={media.frames[0]} alt="" decoding="async" onError={() => setFailed(true)} />
        <img src={media.frames[1]} alt="" decoding="async" className="second" />
      </div>
      <figcaption>
        Drawing:{' '}
        <a href={credit.url} target="_blank" rel="noreferrer">
          {credit.name}
        </a>
        ,{' '}
        <a href={credit.licenseUrl} target="_blank" rel="noreferrer">
          {credit.license}
        </a>
      </figcaption>
    </figure>
  );
}
