'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

export type LinkPickerItem = {
  id: string;
  label: string;
  /** Short secondary text on the right (for example a date or status). */
  meta?: string;
  /** Full text for tooltip/accessibility (defaults to label + meta). */
  title?: string;
};

type Props = {
  label: string;
  ariaLabel: string;
  placeholder: string;
  items: LinkPickerItem[];
  onPick: (id: string) => void | Promise<unknown>;
  emptyLabel?: string;
  disabled?: boolean;
};

/**
 * Compact link control: renders only a small button until opened, then a
 * searchable, scrollable picker. Keeps long titles out of native <select>
 * menus and out of always-visible row chrome.
 */
export function LinkPicker({
  label,
  ariaLabel,
  placeholder,
  items,
  onPick,
  emptyLabel = 'No matches',
  disabled = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    function onPointerDown(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => `${item.label}\n${item.meta ?? ''}`.toLowerCase().includes(q));
  }, [items, query]);

  function pick(id: string) {
    setOpen(false);
    void onPick(id);
  }

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        disabled={disabled || items.length === 0}
        onClick={() => {
          if (!open) setQuery('');
          setOpen(!open);
        }}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="rounded border border-dashed border-gray-300 px-2 py-0.5 text-xs text-gray-600 transition hover:border-gray-500 hover:text-black disabled:opacity-40"
      >
        {label}
      </button>
      {open && (
        <div
          className="absolute left-0 top-full z-30 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded border bg-white p-2 shadow-lg"
          role="dialog"
          aria-label={ariaLabel}
        >
          <input
            ref={inputRef}
            className="w-full rounded border px-2 py-1 text-xs"
            placeholder={placeholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && filtered.length > 0) {
                e.preventDefault();
                pick(filtered[0].id);
              }
            }}
            aria-label={placeholder}
          />
          <ul className="mt-1 max-h-56 space-y-0.5 overflow-y-auto">
            {filtered.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => pick(item.id)}
                  title={item.title ?? `${item.label}${item.meta ? ` · ${item.meta}` : ''}`}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-gray-100 focus:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.meta && <span className="shrink-0 text-[11px] text-gray-500">{item.meta}</span>}
                </button>
              </li>
            ))}
            {filtered.length === 0 && (
              <li className="px-2 py-2 text-xs text-gray-500">{emptyLabel}</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
