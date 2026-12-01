import type { ReactNode } from 'react';
import type { ModuleResult } from '@vantage/shared';
import type { SpaceData } from '@vantage/shared/modules/space';
import { Facts, measurement, utcTime } from './ModuleValues';

function Feed<T>({ title, result, children }: {
  title: string;
  result: ModuleResult<T>;
  children: (data: T) => ReactNode;
}) {
  let content: ReactNode;
  switch (result.status) {
    case 'ok': content = children(result.data); break;
    case 'error': content = <p className="m-0 text-sm text-amber-200">{result.message}</p>; break;
    case 'not_applicable': content = <p className="m-0 text-sm text-slate-400">{result.reason}</p>; break;
    case 'disabled': content = <p className="m-0 text-sm text-slate-400">This data source is turned off.</p>; break;
  }
  return (
    <section className="border-b border-white/10 pb-3 last:border-0 last:pb-0">
      <h4 className="m-0 mb-2 text-sm font-semibold text-slate-200">{title}</h4>
      {content}
    </section>
  );
}

function SourceLink({ name, url }: { name: string; url: string }) {
  return <a className="mt-2 inline-block text-xs text-slate-400 underline" href={url} target="_blank" rel="noreferrer">{name}</a>;
}

export default function SpaceModule({ data }: { data: SpaceData }) {
  return (
    <div className="flex flex-col gap-3">
      <Feed title="ISS passes" result={data.satellites}>
        {(satellites) => (
          <>
            <p className="m-0 mb-2 text-xs text-slate-400">
              Visible-pass predictions for the next {satellites.predictionDays} days at sea level.
            </p>
            {satellites.passes.length === 0 ? (
              <p className="m-0 text-sm text-slate-300">No visible ISS passes predicted.</p>
            ) : (
              <ul className="m-0 grid list-none gap-2 p-0 text-sm text-slate-300">
                {satellites.passes.map((pass) => (
                  <li key={pass.startAt}>
                    <span className="block font-medium text-slate-200">{utcTime(pass.startAt)}</span>
                    {pass.startDirection} to {pass.endDirection} · {measurement(pass.maxElevationDeg, '°', 0)} peak elevation · {pass.visibleDurationSeconds} s visible
                  </li>
                ))}
              </ul>
            )}
            <SourceLink name="N2YO" url={satellites.attributionUrl} />
          </>
        )}
      </Feed>

      <Feed title="Upcoming rocket launches" result={data.launches}>
        {(launches) => (
          <>
            {launches.launches.length === 0 ? (
              <p className="m-0 text-sm text-slate-300">No upcoming launches in the current feed.</p>
            ) : (
              <>
                <p className="m-0 mb-2 text-xs text-slate-400">Nearest launch pads in the current feed. Schedule times can change.</p>
                <ul className="m-0 grid list-none gap-2 p-0 text-sm text-slate-300">
                  {launches.launches.map((launch) => (
                    <li key={launch.id}>
                      <span className="block font-medium text-slate-200">{launch.name}</span>
                      <span className="block">{launch.location ?? launch.pad}{launch.distanceKm === null ? '' : ` · ${measurement(launch.distanceKm, 'km', 0)} away`}</span>
                      <span className="block text-xs text-slate-400">{launch.net ? utcTime(launch.net) : 'Time to be announced'} · {launch.status}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <SourceLink name="Launch Library 2 / The Space Devs" url={launches.attributionUrl} />
          </>
        )}
      </Feed>

      <Feed title="Aurora forecast" result={data.aurora}>
        {(aurora) => (
          <>
            <Facts rows={[
              ['Model probability', `${aurora.probabilityPercent}%`],
              ['Forecast time', utcTime(aurora.forecastTime)],
            ]} />
            <p className="m-0 mt-2 text-xs text-slate-400">Nearest NOAA model point. Darkness and cloud cover affect visibility.</p>
            <SourceLink name="NOAA Space Weather Prediction Center" url={aurora.attributionUrl} />
          </>
        )}
      </Feed>
    </div>
  );
}
