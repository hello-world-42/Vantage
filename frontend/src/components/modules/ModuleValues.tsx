import type { ReactNode } from 'react';

export function measurement(value: number | null | undefined, unit = '', digits = 1): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(digits)}${unit ? ` ${unit}` : ''}` : 'Unavailable';
}

/** Explicit UTC prevents the viewer's timezone from being mistaken for the clicked location. */
export function utcTime(value: string | null | undefined): string {
  if (!value) return 'No event available';
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? `${date.toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', hour12: false })} UTC`
    : 'Unavailable';
}

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="m-0 flex flex-col gap-2 text-sm">
    {rows.map(([label, value]) => <div key={label} className="flex items-start justify-between gap-4">
      <dt className="text-slate-400">{label}</dt>
      <dd className="m-0 text-right text-slate-200">{value}</dd>
    </div>)}
  </dl>;
}

export function ModelAttribution({ marine = false, airQuality = false }: { marine?: boolean; airQuality?: boolean }) {
  return <p className="m-0 mt-3 text-xs text-slate-500">
    Model data: <a className="underline" href={`https://open-meteo.com/en/docs/${airQuality ? 'air-quality-api' : marine ? 'marine-weather-api' : ''}`} target="_blank" rel="noreferrer">Open-Meteo{marine ? ' Marine' : ''}</a>
    {' · '}<a className="underline" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
    {airQuality && <>{' · '}<a className="underline" href="https://confluence.ecmwf.int/display/CKB/CAMS+European+air+quality+forecasts" target="_blank" rel="noreferrer">CAMS ENSEMBLE data provider</a></>}
    {' Values unchanged; fields and timestamps formatted.'}
  </p>;
}
