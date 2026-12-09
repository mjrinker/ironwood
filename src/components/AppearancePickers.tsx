import { ACCENTS, DARK_BACKGROUNDS, LIGHT_BACKGROUNDS, surfaces, type Background } from '../lib/appearance';
import { useSettings } from '../store/settings';
import { Icon } from './Icon';
import { Sheet } from './ui';

const WOOD_SWATCH = 'linear-gradient(135deg, #c98d61 50%, #9a5b33 50%)';

export function AccentSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const accent = useSettings((s) => s.accent);
  const set = useSettings((s) => s.set);
  const custom = accent !== '' && !ACCENTS.some((a) => a.hex.toLowerCase() === accent.toLowerCase());

  return (
    <Sheet open={open} onClose={onClose} title="Accent Color">
      <div className="swatches">
        {ACCENTS.map((a) => {
          const on = a.hex.toLowerCase() === accent.toLowerCase();
          return (
            <button key={a.name} className={'swatch' + (on ? ' on' : '')} onClick={() => set({ accent: a.hex })}>
              <span className="dot" style={{ background: a.hex || WOOD_SWATCH }}>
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
            style={{ background: custom ? accent : 'conic-gradient(#e5484d, #e9a23b, #3fb950, #23897f, #1d83ea, #8b6cf0, #d9467a, #e5484d)' }}
          >
            {custom && <Icon name="check" size={18} stroke={2.6} style={{ color: '#fff' }} />}
          </span>
          <span className="name">Custom</span>
          <input
            type="color"
            className="sr-only"
            value={accent || '#9a5b33'}
            onChange={(e) => set({ accent: e.target.value })}
          />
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
