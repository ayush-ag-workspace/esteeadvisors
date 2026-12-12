import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { MOBILE_QUERY, useMediaQuery } from '../../lib/useMediaQuery';
import styles from './MultiSelect.module.css';

export interface MultiSelectOption {
  value: string;
  label: string;
  description?: string;
}

export interface MultiSelectProps {
  /** Accessible name, e.g. "Select stocks". */
  label: string;
  options: readonly MultiSelectOption[];
  /** Selected values, in selection order. */
  value: readonly string[];
  onChange: (next: string[]) => void;
  /** Chips shown before collapsing into "+N" (desktop / mobile). */
  maxVisibleChips?: { desktop: number; mobile: number };
  placeholder?: string;
  /** Caps the rendered option list for very large N; type to narrow. */
  maxResults?: number;
  /** Maximum number of selected values; further options are disabled. */
  maxSelected?: number;
}

/**
 * A generic, accessible multi-select: chips with "+N" overflow, a searchable
 * checkbox list, and keyboard support (↑ ↓ Enter Esc, Backspace removes the
 * last chip). On mobile the list opens as a bottom sheet.
 */
export function MultiSelect({
  label,
  options,
  value,
  onChange,
  maxVisibleChips = { desktop: 3, mobile: 2 },
  placeholder = 'Select…',
  maxResults = 100,
  maxSelected = Infinity,
}: MultiSelectProps) {
  const id = useId();
  const listId = `${id}-list`;
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selected = useMemo(() => new Set(value), [value]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) => o.label.toLowerCase().includes(q) || o.description?.toLowerCase().includes(q),
    );
  }, [options, query]);
  const shown = matches.length > maxResults ? matches.slice(0, maxResults) : matches;

  const chipLimit = isMobile ? maxVisibleChips.mobile : maxVisibleChips.desktop;
  const visibleChips = value.slice(0, chipLimit);
  const hiddenCount = value.length - visibleChips.length;

  const atLimit = value.length >= maxSelected;
  /** Options that "Select all" would add: every search match not yet selected, up to the limit. */
  const selectable = matches.filter((o) => !selected.has(o.value));
  const selectAll = () => {
    const room = Math.max(0, maxSelected - value.length);
    onChange([...value, ...selectable.slice(0, room).map((o) => o.value)]);
    refocusSearch();
  };
  const clearAll = () => {
    onChange([]);
    refocusSearch();
  };
  /** Keeps keyboard focus inside the popover after an action button disables itself. */
  const refocusSearch = () => {
    if (!isMobile) inputRef.current?.focus();
  };
  const allMatchesSelected = selectable.length === 0;
  const toggle = (v: string) => {
    if (selected.has(v)) onChange(value.filter((x) => x !== v));
    else if (!atLimit) onChange([...value, v]);
  };
  const remove = (v: string) => onChange(value.filter((x) => x !== v));
  const close = (restoreFocus = false) => {
    setOpen(false);
    setQuery('');
    if (restoreFocus) toggleRef.current?.focus();
  };

  // Close on an outside click/tap, or on Escape wherever focus is. Escape is handled at
  // document level because Select all / Clear all disable themselves after use,
  // and a disabled button drops focus to <body>, outside the popover.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close(true);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // Focus search on desktop (on mobile it would pop the keyboard over the sheet), and lock page scroll behind the sheet.
  useEffect(() => {
    if (!open) return;
    setActive(0);
    if (!isMobile) inputRef.current?.focus();
    if (!isMobile) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open, isMobile]);

  useEffect(() => setActive(0), [query]);

  // Keep the keyboard-highlighted option in view.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open]);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActive((i) => Math.min(shown.length - 1, i + 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive((i) => Math.max(0, i - 1));
        break;
      case 'Enter':
        e.preventDefault();
        if (shown[active]) toggle(shown[active].value);
        break;
      case 'Backspace':
        if (query === '' && value.length > 0) remove(value[value.length - 1]);
        break;
    }
  };

  return (
    <div className={styles.root} ref={rootRef}>
      <div
        className={`${styles.control} ${open ? styles.controlOpen : ''}`}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <div className={styles.chips}>
          {visibleChips.map((v) => (
            <span key={v} className={styles.chip}>
              <span className={styles.chipText}>{v}</span>
              <button
                type="button"
                className={styles.chipRemove}
                aria-label={`Remove ${v}`}
                onClick={(e) => {
                  e.stopPropagation();
                  remove(v);
                }}
              >
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
                  <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
            </span>
          ))}
          {hiddenCount > 0 && (
            <span className={`${styles.chip} ${styles.more}`} title={value.slice(chipLimit).join(', ')}>
              +{hiddenCount}
            </span>
          )}
          {value.length === 0 && <span className={styles.placeholder}>{placeholder}</span>}
        </div>
        <button
          ref={toggleRef}
          type="button"
          className={styles.toggle}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-label={`${label}: ${value.length} selected`}
          onClick={(e) => {
            e.stopPropagation();
            if (open) close();
            else setOpen(true);
          }}
        >
          <svg className={styles.chevron} width="14" height="14" viewBox="0 0 14 14" aria-hidden>
            <path d="M3 5.25 7 9.25l4-4" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      {open && (
        <>
          {isMobile && <div className={styles.backdrop} onClick={() => close()} />}
          <div className={styles.popover} role="dialog" aria-label={label}>
            <div className={styles.sheetHeader}>
              <span>{label}</span>
              <button type="button" className={styles.done} onClick={() => close(true)}>
                Done
              </button>
            </div>
            <div className={styles.searchRow}>
              <svg className={styles.searchIcon} width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                <circle cx="7" cy="7" r="5" stroke="currentColor" strokeWidth="1.6" fill="none" />
                <path d="m11 11 3.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              <input
                ref={inputRef}
                className={styles.search}
                type="text"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded="true"
                aria-controls={listId}
                aria-activedescendant={shown[active] ? `${id}-opt-${active}` : undefined}
                placeholder="Search symbol or company"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <div className={styles.actions}>
              <span>
                {atLimit ? `Limit of ${maxSelected} reached` : `${value.length} of ${options.length} selected`}
              </span>
              <span className={styles.actionButtons}>
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={selectAll}
                  disabled={allMatchesSelected || atLimit}
                  title={query.trim() ? `Select all ${matches.length} matching stocks` : 'Select every stock'}
                >
                  {query.trim() ? 'Select matches' : 'Select all'}
                </button>
                <span className={styles.actionDivider} aria-hidden />
                <button type="button" className={styles.linkButton} onClick={clearAll} disabled={value.length === 0}>
                  Clear all
                </button>
              </span>
            </div>
            <ul ref={listRef} id={listId} className={styles.list} role="listbox" aria-multiselectable="true" aria-label={label}>
              {shown.map((option, index) => {
                const isSelected = selected.has(option.value);
                const disabled = !isSelected && atLimit;
                return (
                  <li
                    key={option.value}
                    id={`${id}-opt-${index}`}
                    data-index={index}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={disabled || undefined}
                    className={`${styles.option} ${index === active ? styles.optionActive : ''} ${disabled ? styles.optionDisabled : ''}`}
                    onMouseDown={(e) => e.preventDefault() /* keep focus in the search box */}
                    onMouseMove={() => index !== active && setActive(index)}
                    onClick={() => toggle(option.value)}
                  >
                    <span className={`${styles.checkbox} ${isSelected ? styles.checked : ''}`} aria-hidden>
                      {isSelected && (
                        <svg width="10" height="10" viewBox="0 0 10 10">
                          <path d="M1.8 5.2 4 7.3l4.2-4.6" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      )}
                    </span>
                    <span className={styles.optionLabel}>{option.label}</span>
                    {option.description && <span className={styles.optionDescription}>{option.description}</span>}
                  </li>
                );
              })}
            </ul>
            {shown.length === 0 && <div className={styles.noResults}>No stocks match “{query}”</div>}
            {matches.length > shown.length && (
              <div className={styles.hint}>
                Showing {shown.length} of {matches.length}. Type to narrow the list.
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
