import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { GeocodeResult } from '@vantage/shared';
import { ApiError, createFavorite, geocode } from '../../api/client';
import { useAuth } from '../../hooks/useAuth';
import { useAuthModal } from '../../hooks/useAuthModal';
import { notifyFavoritesChanged, useFavorites } from '../favorites/useFavorites';

interface SearchProps {
  onSelect: (result: GeocodeResult) => void;
}

type Status = 'idle' | 'loading' | 'ready' | 'error';

const MIN_CHARS = 2;
const DEBOUNCE_MS = 250;
// favorite_locations persists six decimal places; geocoding can return finer precision.
const coordinateKey = (lat: number, lng: number) => `${lat.toFixed(6)},${lng.toFixed(6)}`;

export default function Search({ onSelect }: SearchProps) {
  const { user, initializing, invalidateSession } = useAuth();
  const { openAuth } = useAuthModal();
  const { favorites } = useFavorites(user?.id ?? null, invalidateSession);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  const [saveError, setSaveError] = useState<string | null>(null);
  const pendingSaves = useRef(new Map<string, AbortController>());
  const userRef = useRef(user?.id);
  userRef.current = user?.id;
  const listId = useId();
  const skipNextSearch = useRef(false); // set when we fill the input from a chosen result

  const trimmed = query.trim();
  const hasQuery = trimmed.length >= MIN_CHARS;

  useEffect(() => {
    setSaved(new Set());
    setSaving(new Set());
    pendingSaves.current.clear();
    setSaveError(null);
    return () => {
      for (const controller of pendingSaves.current.values()) controller.abort();
      pendingSaves.current.clear();
    };
  }, [user?.id]);

  useEffect(() => {
    // Once the server confirms a save, the shared list also handles later removals.
    setSaved((previous) => new Set([...previous].filter((key) => !favorites.some((f) => coordinateKey(f.latitude, f.longitude) === key))));
  }, [favorites]);

  // Debounced lookup; in-flight requests are aborted when the query changes.
  useEffect(() => {
    if (skipNextSearch.current) {
      skipNextSearch.current = false;
      return;
    }
    if (trimmed.length < MIN_CHARS) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setStatus('loading');
      try {
        const found = await geocode(trimmed, controller.signal);
        if (controller.signal.aborted) return;
        setResults(found);
        setActive(-1);
        setStatus('ready');
      } catch {
        if (controller.signal.aborted) return;
        setResults([]);
        setStatus('error');
      }
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed]);

  function choose(result: GeocodeResult) {
    skipNextSearch.current = result.name.trim() !== trimmed;
    setQuery(result.name);
    setOpen(false);
    setActive(-1);
    onSelect(result);
  }

  const placeKey = (result: GeocodeResult) => coordinateKey(result.lat, result.lng);
  const isSaved = (result: GeocodeResult) => saved.has(placeKey(result)) || favorites.some((f) => coordinateKey(f.latitude, f.longitude) === placeKey(result));

  async function save(result: GeocodeResult) {
    if (!user) { openAuth('login'); return; }
    const key = placeKey(result);
    if (pendingSaves.current.has(key) || isSaved(result)) return;
    const userId = user.id;
    const controller = new AbortController();
    pendingSaves.current.set(key, controller);
    setSaving(new Set(pendingSaves.current.keys()));
    setSaveError(null);
    try {
      await createFavorite({ label: result.name, latitude: result.lat, longitude: result.lng }, controller.signal);
      if (controller.signal.aborted || userRef.current !== userId) return;
      setSaved((prev) => new Set(prev).add(key));
      notifyFavoritesChanged(userId);
    } catch (error) {
      if (controller.signal.aborted || userRef.current !== userId) return;
      if (error instanceof ApiError && error.status === 401) { invalidateSession(); openAuth('login'); }
      else setSaveError("Couldn't save that location. Try again.");
    } finally {
      if (pendingSaves.current.get(key) === controller) pendingSaves.current.delete(key);
      if (!controller.signal.aborted && userRef.current === userId) setSaving(new Set(pendingSaves.current.keys()));
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const count = results.length;
    if (e.key === 'ArrowDown' && count) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % count);
    } else if (e.key === 'ArrowUp' && count) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i <= 0 ? count - 1 : i - 1));
    } else if (e.key === 'Enter' && open && count) {
      e.preventDefault();
      choose(results[active >= 0 ? active : 0]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  const currentStatus: Status = hasQuery ? status : 'idle';
  const showList = open && currentStatus === 'ready' && results.length > 0;
  const message =
    !open || !hasQuery
      ? null
      : currentStatus === 'loading'
        ? 'Searching…'
        : currentStatus === 'error'
          ? 'Search is unavailable right now.'
          : currentStatus === 'ready' && results.length === 0
            ? 'No places found.'
            : null;

  return (
    <div className="relative" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 shadow-lg backdrop-blur focus-within:border-sky-400/60 focus-within:ring-2 focus-within:ring-sky-400/30">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-slate-400" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          type="text"
          role="combobox"
          aria-label="Search for a place"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-haspopup="grid"
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          placeholder="Search a place…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim() !== trimmed) {
              setResults([]);
              setActive(-1);
              setStatus('idle');
            }
            setSaveError(null);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setQuery('');
              setResults([]);
              setStatus('idle');
            }}
            className="grid size-6 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-white/10 hover:text-slate-200"
          >
            ×
          </button>
        )}
      </div>

      {(showList || message) && (
        <div className="absolute inset-x-0 top-full mt-2 overflow-hidden rounded-xl border border-white/10 bg-slate-950/90 shadow-xl backdrop-blur">
          {message && (
            <p role="status" className="px-3 py-2.5 text-sm text-slate-400">
              {message}
            </p>
          )}
          {showList && (
            <ul id={listId} role="grid" aria-label="Search results" className="max-h-72 overflow-y-auto py-1">
              {results.map((r, i) => (
                <li
                  key={r.id}
                  id={`${listId}-${i}`}
                  role="row"
                  aria-selected={i === active}
                  // mousedown (not click) so the input's blur doesn't close the list first
                  onMouseDown={(e) => {
                    if ((e.target as Element).closest('button')) return;
                    e.preventDefault();
                    choose(r);
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={`flex cursor-pointer items-center gap-2 px-3 py-2 ${i === active ? 'bg-sky-400/15' : ''}`}
                >
                  <div role="gridcell" className="min-w-0 flex-1">
                    <div className="truncate text-sm text-slate-100">{r.name}</div>
                    {r.context && <div className="truncate text-xs text-slate-400">{r.context}</div>}
                  </div>
                  <div role="gridcell"><button
                    type="button"
                    aria-label={isSaved(r) ? `${r.name} is saved` : `Save ${r.name}`}
                    aria-pressed={isSaved(r)}
                    disabled={initializing || saving.has(placeKey(r)) || isSaved(r)}
                    onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
                    onClick={(e) => { e.stopPropagation(); void save(r); }}
                    className="grid size-8 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-white/10 hover:text-amber-200 disabled:opacity-60"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill={isSaved(r) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.75" aria-hidden="true"><path d="m12 3 2.8 5.7 6.3.9-4.6 4.4 1.1 6.3-5.6-3-5.6 3 1.1-6.3L3 9.6l6.2-.9Z" /></svg>
                  </button></div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {saveError && <p role="alert" className="mt-2 rounded-lg bg-slate-950/90 px-3 py-2 text-xs text-red-300">{saveError}</p>}
    </div>
  );
}
