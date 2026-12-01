import type { SkyConditionsData, StaticReading } from '@vantage/shared/modules/skyConditions';
import { measurement } from './ModuleValues';

function Reading({ label, reading, digits }: { label: string; reading: StaticReading; digits: number }) {
  return (
    <div>
      <dt className="text-slate-400">{label}</dt>
      <dd className="m-0 mt-0.5 text-slate-200">
        {reading.status === 'disabled' ? 'Turned off' : reading.status === 'unavailable' ? reading.reason : (
          <>
            {measurement(reading.value, reading.unit, digits)}
            <span className="mt-1 block text-xs text-slate-400">
              {reading.year} · {reading.resolutionDegrees}° grid ·{' '}
              <a className="underline" href={reading.sourceUrl} target="_blank" rel="noreferrer">{reading.source}</a>
              {' · '}<a className="underline" href={reading.licenseUrl} target="_blank" rel="noreferrer">{reading.license}</a>
            </span>
          </>
        )}
      </dd>
    </div>
  );
}

export default function SkyConditionsModule({ data }: { data: SkyConditionsData }) {
  return (
    <dl className="m-0 flex flex-col gap-3 text-sm">
      <Reading label="Nighttime light radiance (light pollution proxy)" reading={data.lightPollution} digits={2} />
      <Reading label="Population density" reading={data.population} digits={1} />
    </dl>
  );
}
