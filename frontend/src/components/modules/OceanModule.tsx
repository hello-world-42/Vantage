import type { OceanData } from '@vantage/shared/modules/ocean';
import { Facts, measurement, utcTime, ModelAttribution } from './ModuleValues';

export default function OceanModule({ data }: { data: OceanData }) {
  return <>
    <Facts rows={[
      ['Wave height', measurement(data.waveHeight, data.units.waveHeight)],
      ['Wave direction', measurement(data.waveDirection, data.units.waveDirection, 0)],
      ['Wave period', measurement(data.wavePeriod, data.units.wavePeriod)],
    ]} />
    <p className="m-0 mt-3 text-xs text-slate-400">Wave model valid: {utcTime(data.validAt)}.</p>
    <ModelAttribution marine />
  </>;
}
