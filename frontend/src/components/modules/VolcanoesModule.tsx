import type { VolcanoData } from '@vantage/shared/modules/hazardActivity';
import { measurement, utcTime } from './ModuleValues';

export default function VolcanoesModule({ data }: { data: VolcanoData }) {
  return (
    <>
      <p className="m-0 mb-2 text-xs text-slate-400">
        Weekly feed issued {utcTime(data.feedIssuedAt)} · within {data.query.radiusKm} km of the grid center.
      </p>
      {data.stale && (
        <p className="m-0 mb-2 text-xs text-amber-200">The latest available weekly feed is more than 10 days old.</p>
      )}
      {data.reports.length === 0 ? (
        <p className="m-0 text-sm text-slate-300">No volcano activity reports were listed for this area in the weekly feed.</p>
      ) : (
        <ul className="m-0 grid list-none gap-2 p-0 text-sm text-slate-300">
          {data.reports.map((report) => (
            <li key={report.id}>
              <a className="font-medium text-slate-200 underline" href={report.url} target="_blank" rel="noreferrer">{report.name}</a>
              <span className="block">{report.country} · {measurement(report.distanceKm, 'km')} away</span>
              <span className="block text-xs text-slate-400">{report.activity} · {report.reportPeriod}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="m-0 mt-2 text-xs text-slate-400">{data.coverage}</p>
      <a className="mt-2 inline-block text-xs text-slate-400 underline" href={data.attribution.url} target="_blank" rel="noreferrer">{data.attribution.text}</a>
    </>
  );
}
