import type { EarthquakeData } from '@vantage/shared/modules/earthquakes';
import { measurement, utcTime } from './ModuleValues';

export default function EarthquakesModule({ data }: { data: EarthquakeData }) {
  return <>
    <p className="m-0 mb-3 text-xs text-slate-400">USGS catalog · M {data.query.minMagnitude}+ · within {data.query.radiusKm} km of the grid center<br />{utcTime(data.query.startTime)} – {utcTime(data.query.endTime)}</p>
    {data.earthquakes.length === 0
      ? <p className="m-0 text-sm text-slate-300">No earthquakes matched this catalog query.</p>
      : <ul className="m-0 flex list-none flex-col gap-3 p-0">{data.earthquakes.slice(0, 5).map((quake) => <li key={quake.id} className="border-t border-white/10 pt-2 text-sm">
        <p className="m-0 text-slate-200">M {measurement(quake.magnitude)} · {quake.place ?? 'Place name unavailable'}</p>
        <p className="m-0 mt-1 text-xs text-slate-400">{utcTime(quake.occurredAt)}<br />{measurement(quake.distanceKm, 'km')} away · {measurement(quake.depthKm, 'km')} deep</p>
        {quake.url && <a className="mt-1 inline-block text-xs text-slate-400 underline" href={quake.url} target="_blank" rel="noreferrer">USGS event details</a>}
      </li>)}</ul>}
    {data.earthquakes.length > 5 && <p className="m-0 mt-3 text-xs text-slate-400">Showing the 5 most recent of {data.earthquakes.length} returned events.</p>}
    {data.possiblyTruncated && <p className="m-0 mt-2 text-xs text-slate-400">The catalog result limit was reached; additional events may exist.</p>}
  </>;
}
