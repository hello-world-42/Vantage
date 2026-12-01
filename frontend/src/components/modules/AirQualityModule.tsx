import type { AirQualityData } from '@vantage/shared/modules/airQuality';
import { Facts, measurement, utcTime, ModelAttribution } from './ModuleValues';

export default function AirQualityModule({ data }: { data: AirQualityData }) {
  return <>
    <Facts rows={[
      ['US AQI', measurement(data.usAqi, '', 0)],
      ['PM₂.₅', measurement(data.pm2_5, data.units.pollutants)],
      ['PM₁₀', measurement(data.pm10, data.units.pollutants)],
      ['Ozone', measurement(data.ozone, data.units.pollutants)],
      ['Nitrogen dioxide', measurement(data.nitrogenDioxide, data.units.pollutants)],
    ]} />
    <p className="m-0 mt-3 text-xs text-slate-400">Model valid: {utcTime(data.validAt)}. These are modeled estimates, not local station readings.</p>
    <ModelAttribution airQuality />
  </>;
}
