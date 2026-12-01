import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, deleteFavorite, getFavorites } from '../../api/client';
import type { Favorite } from '../../types';

type Status = 'idle' | 'loading' | 'ready' | 'error';

const listeners = new Set<(userId: number) => void>();
/** Keep the search stars and dashboard in sync after a successful mutation. */
export function notifyFavoritesChanged(userId: number) {
  for (const listener of listeners) listener(userId);
}

/**
 * Loads the signed-in user's saved locations and supports removing one.
 * `onUnauthorized` runs when the API says the session is no longer valid.
 */
export function useFavorites(userId: number | null, onUnauthorized: () => void) {
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [attempt, setAttempt] = useState(0);
  const [removing, setRemoving] = useState<ReadonlySet<number>>(new Set());
  const [removeError, setRemoveError] = useState<string | null>(null);
  const pending = useRef(new Set<number>());
  const identity = useRef({ userId, generation: 0 });
  if (identity.current.userId !== userId) {
    identity.current = { userId, generation: identity.current.generation + 1 };
    pending.current.clear();
  }

  useEffect(() => {
    setRemoving(new Set());
    setRemoveError(null);
  }, [userId]);

  useEffect(() => {
    const refresh = (changedUserId: number) => {
      if (changedUserId === userId) setAttempt((n) => n + 1);
    };
    listeners.add(refresh);
    return () => { listeners.delete(refresh); };
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setFavorites([]);
      setStatus('idle');
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    getFavorites(controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return;
        setFavorites(list);
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
        else setStatus('error');
      });
    return () => controller.abort();
  }, [userId, attempt, onUnauthorized]);

  const remove = useCallback(
    async (id: number) => {
      if (!userId || pending.current.has(id)) return;
      const generation = identity.current.generation;
      pending.current.add(id);
      setRemoveError(null);
      setRemoving((prev) => new Set(prev).add(id));
      try {
        await deleteFavorite(id);
        if (identity.current.generation !== generation) return;
        setFavorites((prev) => prev.filter((f) => f.id !== id));
        notifyFavoritesChanged(userId);
      } catch (err) {
        if (identity.current.generation !== generation) return;
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
        else if (err instanceof ApiError && err.status === 404) setFavorites((prev) => prev.filter((f) => f.id !== id)); // already gone
        else setRemoveError("Couldn't remove that location. Try again.");
      } finally {
        if (identity.current.generation !== generation) return;
        pending.current.delete(id);
        setRemoving((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    },
    [userId, onUnauthorized],
  );

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return { favorites, status, removing, removeError, reload, remove };
}
