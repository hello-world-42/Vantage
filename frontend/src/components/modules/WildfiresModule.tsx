import type { WildfireData } from '@vantage/shared/modules/hazardActivity';
import { measurement, utcTime } from './ModuleValues';

const DISPLAY_LIMIT = 5;

export default function WildfiresModule({ data }: { data: WildfireData }) {
  const detections = data.hotspots.slice(0, DISPLAY_LIMIT);
  return (
    <>
      <p className="m-0 mb-2 text-xs text-slate-400">
        Within {data.query.radiusKm} km of the grid center over the current and previous UTC calendar days.
      </p>
      {detections.length === 0 ? (
        <p className="m-0 text-sm text-slate-300">No satellite fire detections returned for this area.</p>
      ) : (
        <ul className="m-0 grid list-none gap-2 p-0 text-sm text-slate-300">
          {detections.map((detection) => (
            <li key={detection.id}>
              <span className="block font-medium text-slate-200">{utcTime(detection.observedAt)}</span>
              {measurement(detection.distanceKm, 'km')} away · {detection.confidence} confidence
              {detection.fireRadiativePowerMW === null ? '' : ` · ${measurement(detection.fireRadiativePowerMW, 'MW')} radiative power`}
            </li>
          ))}
        </ul>
      )}
      {data.returnedCount > detections.length && (
        <p className="m-0 mt-2 text-xs text-slate-400">Showing the {detections.length} most recent of {data.returnedCount} detections.</p>
      )}
      <p className="m-0 mt-2 text-xs text-slate-400">
        Detections can include other heat sources. Clouds and gaps between satellite passes can hide fires.
      </p>
      <a className="mt-2 inline-block text-xs text-slate-400 underline" href={data.attribution.url} target="_blank" rel="noreferrer">{data.attribution.text}</a>
    </>
  );
}
