import { ACCENTS, DARK_BACKGROUNDS, LIGHT_BACKGROUNDS, surfaces, type Background } from '../lib/appearance';
import { useSettings } from '../store/settings';
import { Icon } from './Icon';
import { Sheet } from './ui';

const WOOD_SWATCH = 'linear-gradient(135deg, #c98d61 50%, #9a5b33 50%)';

/** The accent, or the secondary accent ('' there is "same as the accent"; Wood is 'wood'). */
export function AccentSheet({ open, onClose, secondary = false }: { open: boolean; onClose: () => void; secondary?: boolean }) {
  const key = secondary ? 'accent2' : 'accent';
  const value = useSettings((s) => s[key]);
  const primary = useSettings((s) => s.accent);
  const set = useSettings((s) => s.set);
  const pick = (v: string) => set({ [key]: v });
  const options = ACCENTS.map((a) => ({ name: a.name, value: secondary && a.hex === '' ? 'wood' : a.hex, swatch: a.hex || WOOD_SWATCH }));
  const custom = value !== '' && value !== 'wood' && !ACCENTS.some((a) => a.hex.toLowerCase() === value.toLowerCase());

  return (
    <Sheet open={open} onClose={onClose} title={secondary ? 'Secondary Accent' : 'Accent Color'}>
      {secondary && <div className="sheet-sub">For small highlights: program week labels and records.</div>}
      <div className="swatches">
        {secondary && (
          <button className={'swatch' + (value === '' ? ' on' : '')} onClick={() => pick('')}>
            <span className="dot" style={{ background: primary || WOOD_SWATCH }}>
              {value === '' && <Icon name="check" size={18} stroke={2.6} style={{ color: '#fff' }} />}
            </span>
            <span className="name">Same</span>
          </button>
        )}
        {options.map((a) => {
          const on = a.value.toLowerCase() === value.toLowerCase();
          return (
            <button key={a.name} className={'swatch' + (on ? ' on' : '')} onClick={() => pick(a.value)}>
              <span className="dot" style={{ background: a.swatch }}>
                {on && <Icon name="check" size={18} stroke={2.6} style={{ color: '#fff' }} />}
              </span>
              <span className="name">{a.name}</span>
            </button>
          );
        })}
        {/* Any color, through the system color picker. */}
        <label className={'swatch' + (custom ? ' on' : '')}>
          <span
            className="dot"
            style={{ background: custom ? value : 'conic-gradient(#e5484d, #e9a23b, #3fb950, #23897f, #1d83ea, #8b6cf0, #d9467a, #e5484d)' }}
          >
            {custom && <Icon name="check" size={18} stroke={2.6} style={{ color: '#fff' }} />}
          </span>
          <span className="name">Custom</span>
          <input type="color" className="sr-only" value={custom ? value : primary || '#9a5b33'} onChange={(e) => pick(e.target.value)} />
        </label>
      </div>
    </Sheet>
  );
}

export function BackgroundSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { bgLight, bgDark, set } = useSettings();
  return (
    <Sheet open={open} onClose={onClose} title="Background">
      <div className="sheet-sub">Light mode</div>
      <BgRow list={LIGHT_BACKGROUNDS} dark={false} value={bgLight} onPick={(id) => set({ bgLight: id })} />
      <div className="sheet-sub" style={{ marginTop: 14 }}>
        Dark mode
      </div>
      <BgRow list={DARK_BACKGROUNDS} dark value={bgDark} onPick={(id) => set({ bgDark: id })} />
    </Sheet>
  );
}

function BgRow({ list, dark, value, onPick }: { list: Background[]; dark: boolean; value: string; onPick: (id: string) => void }) {
  return (
    <div className="swatches">
      {list.map((b) => {
        const c = surfaces(dark, b);
        const on = b.id === value;
        return (
          <button key={b.id} className={'swatch' + (on ? ' on' : '')} onClick={() => onPick(b.id)}>
            <span className="bg-preview" style={{ background: c.bg, borderColor: on ? 'var(--accent)' : c.line }}>
              <span style={{ background: c.bg2 }} />
              <span style={{ background: c.text2, width: '55%', height: 3 }} />
              <span style={{ background: c.text3, width: '35%', height: 3 }} />
            </span>
            <span className="name">{b.name}</span>
          </button>
        );
      })}
    </div>
  );
}
