import { useCallback, useEffect, useState } from 'react';
import { ApiError, deleteFavorite, getFavorites } from '../../api/client';
import type { Favorite } from '../../types';

type Status = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Loads the signed-in user's saved locations and supports removing one.
 * `userId` is the signed-in user's id (null for guests); `onUnauthorized` runs when the API says
 * the session is no longer valid.
 */
export function useFavorites(userId: number | null, onUnauthorized: () => void) {
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [attempt, setAttempt] = useState(0);
  const [removing, setRemoving] = useState<ReadonlySet<number>>(new Set());
  const [removeError, setRemoveError] = useState<string | null>(null);

  useEffect(() => {
    if (userId === null) {
      setFavorites([]);
      setStatus('idle');
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    getFavorites(controller.signal)
      .then((list) => {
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
      if (userId === null) return;
      setRemoveError(null);
      setRemoving((prev) => new Set(prev).add(id));
      try {
        await deleteFavorite(id);
        setFavorites((prev) => prev.filter((f) => f.id !== id));
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
        else if (err instanceof ApiError && err.status === 404) setFavorites((prev) => prev.filter((f) => f.id !== id)); // already gone
        else setRemoveError("Couldn't remove that location. Try again.");
      } finally {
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
