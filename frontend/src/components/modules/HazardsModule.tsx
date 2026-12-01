import type { HazardsData } from '@vantage/shared/modules/hazards';
import { utcTime } from './ModuleValues';

export default function HazardsModule({ data }: { data: HazardsData }) {
  return <>
    {data.alerts.length === 0
      ? <p className="m-0 text-sm text-slate-300">No active NWS alerts returned for this grid cell.</p>
      : <div className="flex flex-col gap-3">{data.alerts.map((alert) => <details key={alert.id} className="rounded-lg border border-amber-300/20 bg-amber-950/20 p-3 text-sm">
        <summary className="cursor-pointer text-amber-200">{alert.event} · {alert.severity}</summary>
        {alert.headline && <p className="text-slate-200">{alert.headline}</p>}
        <p className="text-xs text-slate-400">{alert.areaDesc}</p>
        <p className="whitespace-pre-wrap text-slate-300">{alert.description}</p>
        {alert.instruction && <p className="whitespace-pre-wrap text-amber-100">{alert.instruction}</p>}
        <p className="text-xs text-slate-400">Effective: {utcTime(alert.effective)}<br />Expires: {utcTime(alert.expires)}</p>
      </details>)}</div>}
    <a className="mt-3 inline-block text-xs text-slate-500 underline" href="https://www.weather.gov/" target="_blank" rel="noreferrer">National Weather Service · US coverage</a>
  </>;
}
