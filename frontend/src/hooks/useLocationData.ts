import { useEffect, useState } from 'react';
import type { LocationResponse } from '@vantage/shared';
import { getLocation } from '../api/client';
import type { MapSelection } from '../types';

export type LocationDataState =
  | { status: 'loading' }
  | { status: 'ready'; data: LocationResponse }
  | { status: 'error' };
export type LocationData = LocationDataState & { reload: () => void };

/** Fetches every dashboard module for the selected point from GET /api/location. */
export function useLocationData(location: MapSelection | null): LocationData {
  const lat = location?.lat;
  const lng = location?.lng;
  const key = location ? `${lat},${lng}` : '';
  const [loaded, setLoaded] = useState<{ key: string; state: LocationDataState } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (lat === undefined || lng === undefined) return;
    const controller = new AbortController();
    let active = true;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    setLoaded({ key, state: { status: 'loading' } });
    // Rapid selections and StrictMode remounts should not each start upstream work.
    const debounce = setTimeout(() => {
      deadline = setTimeout(() => {
        if (active) setLoaded({ key, state: { status: 'error' } });
        controller.abort();
      }, 18_000);
      getLocation(lat, lng, controller.signal)
        .then((data) => {
          if (active && !controller.signal.aborted) setLoaded({ key, state: { status: 'ready', data } });
        })
        .catch(() => {
          if (active && !controller.signal.aborted) setLoaded({ key, state: { status: 'error' } });
        })
        .finally(() => clearTimeout(deadline));
    }, 200);
    return () => {
      active = false;
      clearTimeout(debounce);
      clearTimeout(deadline);
      controller.abort();
    };
  }, [key, lat, lng, attempt]);

  // Until the effect runs for a new point, never show the previous point's data.
  const state: LocationDataState = loaded && loaded.key === key ? loaded.state : { status: 'loading' };
  return { ...state, reload: () => setAttempt((n) => n + 1) };
}
