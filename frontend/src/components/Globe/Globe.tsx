import { useEffect, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import type { MapSelection } from '../../types';
import { cameraPadding, sameCameraSelection } from './camera';
import {
  PANEL_TRANSITION_MS,
} from '../LocationPanel/layout';

interface GlobeProps {
  selected: MapSelection | null;
  /** When true the dashboard is open and the globe shifts out of its way. */
  panelOpen: boolean;
  onSelect: (selection: MapSelection) => void;
}

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;
// satellite-streets draws land/ocean from a satellite *imagery* layer. If that imagery
// doesn't load, swap to a vector style, e.g. 'mapbox://styles/mapbox/outdoors-v12'.
const MAP_STYLE = 'mapbox://styles/mapbox/outdoors-v12';
// .env.example ships with a placeholder; treat it the same as "not set".
const TOKEN_MISSING = !MAPBOX_TOKEN || MAPBOX_TOKEN.includes('your_public_token');
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3); // matches the panel's CSS easing
// Each half of the zoom pill. `active:` dims the half while it's pressed.
const zoomButtonClass =
  'grid h-11 place-items-center text-white transition-colors duration-100 hover:bg-white/10 active:bg-black/40 active:text-slate-300 ' +
  'disabled:cursor-default disabled:text-slate-500 disabled:hover:bg-transparent focus-visible:outline-offset-[-3px]';

/**
 * Camera padding reserves the area covered by the dashboard. Mapbox centers the
 * globe in the *remaining* area, which is what makes it slide left (desktop) or
 * up (mobile) smoothly without resizing the canvas.
 */
function getPadding(panelOpen: boolean, container: HTMLElement): mapboxgl.PaddingOptions {
  return cameraPadding(panelOpen, container.clientWidth, container.clientHeight);
}

export default function Globe({ selected, panelOpen, onSelect }: GlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markerRef = useRef<mapboxgl.Marker | null>(null);
  const prevPanelOpenRef = useRef(panelOpen);
  const prevSelectedRef = useRef<MapSelection | null>(null);
  const [styleReady, setStyleReady] = useState(false);
  const selectedRef = useRef(selected);
  const [mapError, setMapError] = useState<string | null>(null);
  const [zoomLimits, setZoomLimits] = useState({ canZoomIn: true, canZoomOut: true });

  // Latest values for long-lived map listeners (avoids re-creating the map).
  const onSelectRef = useRef(onSelect);
  const panelOpenRef = useRef(panelOpen);
  useEffect(() => {
    onSelectRef.current = onSelect;
    selectedRef.current = selected;
    panelOpenRef.current = panelOpen;
  });

  // Create the map once.
  useEffect(() => {
    const container = containerRef.current;
    if (!container || TOKEN_MISSING) return;

    mapboxgl.accessToken = MAPBOX_TOKEN;
    let map: mapboxgl.Map;
    try {
      map = new mapboxgl.Map({
        container,
        style: MAP_STYLE,
        projection: 'globe',
        center: [0, 20],
        zoom: 1.6,
        trackResize: false,
      });
    } catch (err) {
      // Typically WebGL being unavailable (hardware acceleration off, blocked, etc.)
      console.error('[Globe] could not create map', err);
      setMapError('Could not start the map. Make sure WebGL / hardware acceleration is enabled in your browser.');
      return;
    }
    map.setPadding(getPadding(panelOpenRef.current, container));
    mapRef.current = map;

    map.on('error', (e) => {
      // Name the failing source/URL so tile problems are diagnosable from the console.
      const evt = e as unknown as { sourceId?: string; error?: { status?: number; url?: string; message?: string } };
      console.error('[Globe] map error', {
        source: evt.sourceId,
        status: evt.error?.status,
        url: evt.error?.url,
        message: evt.error?.message,
      });
      const status = (e.error as { status?: number } | undefined)?.status;
      if (status === 401 || status === 403) {
        setMapError('Mapbox rejected the access token (' + status + '). Check VITE_MAPBOX_TOKEN and any URL restrictions on the token.');
      }
    });

    map.on('style.load', () => {
      setStyleReady(true);
      // Space backdrop: stars + atmosphere glow around the globe.
      map.setFog({
        color: 'rgb(186, 210, 235)',
        'high-color': 'rgb(36, 92, 223)',
        'horizon-blend': 0.02,
        'space-color': 'rgb(5, 6, 15)',
        'star-intensity': 0.7,
      });
    });

    // Grey out a zoom button once the map can't zoom further that way.
    const syncZoomLimits = () => {
      const zoom = map.getZoom();
      setZoomLimits({ canZoomIn: zoom < map.getMaxZoom() - 0.01, canZoomOut: zoom > map.getMinZoom() + 0.01 });
    };
    map.on('zoomend', syncZoomLimits);

    map.on('click', (e) => {
      const { lat, lng } = e.lngLat.wrap(); // normalize longitude into [-180, 180]
      onSelectRef.current({ lat, lng, source: 'click' });
    });

    // Marker opacity unprojects its screen position. Before style readiness or
    // during a globe flight that position can lie outside the visible globe.
    // Detach during camera motion and attach at the settled, valid projection.
    const removeMarker = () => {
      markerRef.current?.remove();
      markerRef.current = null;
    };
    const placeMarker = () => {
      const point = selectedRef.current;
      if (!point || !map.isStyleLoaded() || !container.clientWidth || !container.clientHeight) return;
      removeMarker();
      const position = map.project([point.lng, point.lat]);
      if (!Number.isFinite(position.x) || !Number.isFinite(position.y) || !map.isPointOnSurface(position)) return;
      markerRef.current = new mapboxgl.Marker({ color: '#38bdf8' })
        .setLngLat([point.lng, point.lat]).addTo(map);
    };
    map.on('movestart', removeMarker);
    map.on('moveend', placeMarker);

    // Stop the old flight before updating dimensions and applying the new inset.
    const onResize = () => {
      removeMarker();
      map.stop();
      removeMarker(); // stop can emit moveend
      map.resize();
      if (!map.isStyleLoaded() || !container.clientWidth || !container.clientHeight) return;
      map.easeTo({ padding: getPadding(panelOpenRef.current, container), duration: 0 });
    };
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      markerRef.current?.remove();
      markerRef.current = null;
      map.off('movestart', removeMarker);
      map.off('moveend', placeMarker);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // One effect owns the camera so a new selection and the panel opening
  // (which happen in the same render) never cancel each other's animation.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady || !map.getContainer().clientWidth || !map.getContainer().clientHeight) return;

    const padding = getPadding(panelOpen, map.getContainer());
    const selectionChanged = !sameCameraSelection(selected, prevSelectedRef.current);
    const panelChanged = panelOpen !== prevPanelOpenRef.current;
    prevPanelOpenRef.current = panelOpen;
    prevSelectedRef.current = selected;

    // Selection cleared (dashboard "back"): drop the marker.
    if (!selected && markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
    }

    if (selected && selectionChanged) {
      const center: [number, number] = [selected.lng, selected.lat];
      if (selected.source !== 'click') {
        // search / random / saved can be anywhere on the planet: fly there
        map.flyTo({ center, zoom: Math.max(map.getZoom(), 4.5), padding, easing: easeOutCubic });
      } else {
        map.easeTo({ center, zoom: Math.max(map.getZoom(), 2.5), padding, duration: PANEL_TRANSITION_MS, easing: easeOutCubic });
      }
    } else if (panelChanged) {
      // Panel opened/closed: only the padding changes, so the globe glides left/back to center.
      map.easeTo({ padding, duration: PANEL_TRANSITION_MS, easing: easeOutCubic });
    }
  }, [selected, panelOpen, styleReady]);

  if (TOKEN_MISSING) {
    return (
      <div className="absolute inset-0 grid place-items-center p-6 text-center">
        <p className="max-w-sm text-sm text-slate-400">
          Set <code className="text-sky-300">VITE_MAPBOX_TOKEN</code> to a real public token in the repo-root{' '}
          <code>.env</code> (see <code>.env.example</code>) and restart the dev server to load the globe.
        </p>
      </div>
    );
  }

  return (
    <>
      {/* Wrapper owns the positioning. Mapbox's unlayered CSS sets `position: relative` on the
          map element, which beats Tailwind v4's layered `absolute` and collapses it to 0 height. */}
      <div className="absolute inset-0">
        <div ref={containerRef} className="h-full w-full" />
      </div>

      {/* Zoom control: one upright pill split in half, bottom left, above the Mapbox logo.
          On mobile it rides above the bottom sheet while the sheet is open. */}
      <div
        role="group"
        aria-label="Zoom"
        className={[
          'absolute left-4 z-10 flex w-10 flex-col overflow-hidden rounded-full border border-white/10 bg-[#2f3033]/90 shadow-lg backdrop-blur sm:left-7',
          'bottom-12 transition-[bottom] duration-500 motion-reduce:transition-none',
          panelOpen ? 'max-md:bottom-[calc(50%+0.75rem)]' : '',
        ].join(' ')}
      >
        <button
          type="button"
          aria-label="Zoom in"
          disabled={!zoomLimits.canZoomIn}
          onClick={() => mapRef.current?.zoomIn({ duration: 300 })}
          className={zoomButtonClass}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
        <div aria-hidden="true" className="mx-2 h-px bg-white/15" />
        <button
          type="button"
          aria-label="Zoom out"
          disabled={!zoomLimits.canZoomOut}
          onClick={() => mapRef.current?.zoomOut({ duration: 300 })}
          className={zoomButtonClass}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
            <path d="M5 12h14" />
          </svg>
        </button>
      </div>

      {mapError && (
        <div role="alert" className="pointer-events-none absolute inset-0 grid place-items-center p-6 text-center">
          <p className="max-w-sm rounded-xl border border-red-400/30 bg-red-950/60 p-4 text-sm text-red-200">{mapError}</p>
        </div>
      )}
    </>
  );
}
