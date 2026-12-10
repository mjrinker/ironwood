// A list you reorder by dragging each row's handle. Works with touch, mouse and pen.
// The keyboard works too: focus a handle and press the up or down arrow.

import { useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

interface Drag {
  from: number;
  to: number;
  startY: number;
  dy: number;
  rowH: number;
}

export function DragList<T>({ items, keyOf, render, onMove, label }: {
  items: T[];
  keyOf: (item: T) => string;
  render: (item: T) => ReactNode;
  onMove: (from: number, to: number) => void;
  /** For the handle's accessible name: "Move <label>". */
  label: (item: T) => string;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const start = (e: React.PointerEvent, i: number) => {
    const row = ref.current?.children[i] as HTMLElement | undefined;
    if (!row) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ from: i, to: i, startY: e.clientY, dy: 0, rowH: row.getBoundingClientRect().height });
  };
  const moveTo = (e: React.PointerEvent) => {
    if (!drag) return;
    const dy = e.clientY - drag.startY;
    const to = Math.max(0, Math.min(items.length - 1, drag.from + Math.round(dy / drag.rowH)));
    setDrag({ ...drag, dy, to });
  };
  const end = () => {
    if (drag && drag.to !== drag.from) onMove(drag.from, drag.to);
    setDrag(null);
  };

  const shift = (i: number) => {
    if (!drag || i === drag.from) return 0;
    if (drag.from < i && i <= drag.to) return -drag.rowH;
    if (drag.to <= i && i < drag.from) return drag.rowH;
    return 0;
  };

  return (
    <div ref={ref} className={'drag-list' + (drag ? ' dragging' : '')}>
      {items.map((item, i) => (
        <div
          key={keyOf(item)}
          className={'drag-row' + (drag?.from === i ? ' lifted' : '')}
          style={{ transform: `translateY(${drag?.from === i ? drag.dy : shift(i)}px)` }}
        >
          <div className="grow">{render(item)}</div>
          <button
            className="drag-handle"
            aria-label={`Move ${label(item)}`}
            onPointerDown={(e) => start(e, i)}
            onPointerMove={moveTo}
            onPointerUp={end}
            onPointerCancel={() => setDrag(null)}
            onKeyDown={(e) => {
              const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1;
              if (to < 0 || to >= items.length) return;
              e.preventDefault();
              onMove(i, to);
              requestAnimationFrame(() => (ref.current?.children[to]?.querySelector('.drag-handle') as HTMLElement | null)?.focus());
            }}
          >
            <Icon name="reorder" />
          </button>
        </div>
      ))}
    </div>
  );
}
