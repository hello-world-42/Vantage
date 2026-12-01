import type { AstronomyData } from '@vantage/shared/modules/astronomy';
import { Facts, measurement, utcTime } from './ModuleValues';

const PHASES = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];

export default function AstronomyModule({ data }: { data: AstronomyData }) {
  return <>
    <Facts rows={[
      ['Sunrise', utcTime(data.sunrise)], ['Sunset', utcTime(data.sunset)],
      ['Civil dawn', utcTime(data.dawn)], ['Civil dusk', utcTime(data.dusk)],
      ['Solar noon', utcTime(data.solarNoon)],
      ['Moonrise', utcTime(data.moonrise)], ['Moonset', utcTime(data.moonset)],
      ['Moon illuminated', measurement(data.moonIlluminatedFraction === null ? null : data.moonIlluminatedFraction * 100, '%', 0)],
      ['Moon phase (approx.)', data.moonPhase === null ? 'Unavailable' : PHASES[Math.round(data.moonPhase * 8) % 8]],
    ]} />
    {data.moonAlwaysUp && <p className="m-0 mt-3 text-xs text-slate-400">The Moon stays above the horizon throughout this UTC date.</p>}
    {data.moonAlwaysDown && <p className="m-0 mt-3 text-xs text-slate-400">The Moon stays below the horizon throughout this UTC date.</p>}
    <p className="m-0 mt-3 text-xs text-slate-400">Calculated estimates for {data.dateUtc}; all event times are UTC. A rise or set may not occur, especially near the poles. Moon illumination calculated at {utcTime(data.calculatedAt)}.</p>
    <a className="mt-3 inline-block text-xs text-slate-500 underline" href="https://github.com/mourner/suncalc" target="_blank" rel="noreferrer">SunCalc calculations</a>
  </>;
}
