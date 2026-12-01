import type { ModuleId } from '@vantage/shared';
import type { WeatherData } from '@vantage/shared/modules/weather';
import type { AirQualityData } from '@vantage/shared/modules/airQuality';
import type { AstronomyData } from '@vantage/shared/modules/astronomy';
import type { EarthquakeData } from '@vantage/shared/modules/earthquakes';
import type { VolcanoData, WildfireData } from '@vantage/shared/modules/hazardActivity';
import type { HazardsData } from '@vantage/shared/modules/hazards';
import type { SpaceData } from '@vantage/shared/modules/space';
import type { SkyConditionsData } from '@vantage/shared/modules/skyConditions';
import type { OceanData } from '@vantage/shared/modules/ocean';
import type { LocationData } from '../../hooks/useLocationData';
import ModuleCard from '../modules/ModuleCard';
import WeatherModule from '../modules/WeatherModule';
import AirQualityModule from '../modules/AirQualityModule';
import AstronomyModule from '../modules/AstronomyModule';
import WildfiresModule from '../modules/WildfiresModule';
import VolcanoesModule from '../modules/VolcanoesModule';
import HazardsModule from '../modules/HazardsModule';
import EarthquakesModule from '../modules/EarthquakesModule';
import OceanModule from '../modules/OceanModule';
import SpaceModule from '../modules/SpaceModule';
import SkyConditionsModule from '../modules/SkyConditionsModule';
import { Facts } from '../modules/ModuleValues';

const MODULE_LABELS: Record<ModuleId, string> = {
  weather: 'Weather & UV',
  airQuality: 'Air quality',
  earthquakes: 'Recent earthquakes',
  wildfires: 'Satellite fire detections',
  volcanoes: 'Volcano activity reports',
  astronomy: 'Astronomy',
  space: 'Space',
  hazards: 'Hazards & alerts',
  ocean: 'Ocean',
  skyConditions: 'Sky conditions',
};
/** Display order. Modules the backend returns that aren't listed here are appended after these. */
const MODULE_ORDER = Object.keys(MODULE_LABELS) as ModuleId[];

function ModuleContent({ id, data }: { id: ModuleId; data: unknown }) {
  switch (id) {
    case 'weather': return <WeatherModule data={data as WeatherData} />;
    case 'airQuality': return <AirQualityModule data={data as AirQualityData} />;
    case 'astronomy': return <AstronomyModule data={data as AstronomyData} />;
    case 'earthquakes': return <EarthquakesModule data={data as EarthquakeData} />;
    case 'wildfires': return <WildfiresModule data={data as WildfireData} />;
    case 'volcanoes': return <VolcanoesModule data={data as VolcanoData} />;
    case 'hazards': return <HazardsModule data={data as HazardsData} />;
    case 'ocean': return <OceanModule data={data as OceanData} />;
    case 'space': return <SpaceModule data={data as SpaceData} />;
    case 'skyConditions': return <SkyConditionsModule data={data as SkyConditionsData} />;
    default: return <p className="m-0 text-sm text-slate-400">This data view is not available yet.</p>;
  }
}

/** Dashboard contents for a selected location: one ModuleCard per module the backend returns. */
export default function LocationDetails({ state }: { state: LocationData }) {
  if (state.status === 'loading') {
    return (
      <div className="flex flex-col gap-3">
        {[0, 1, 2].map((i) => (
          <ModuleCard key={i} title="" loading>
            {() => null}
          </ModuleCard>
        ))}
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <ModuleCard
        title="Location data"
        result={{ status: 'error', message: "Couldn't load data for this location." }}
        onRetry={state.reload}
      >
        {() => null}
      </ModuleCard>
    );
  }

  const present = Object.keys(state.data.modules) as ModuleId[];
  const ids = [...MODULE_ORDER.filter((id) => present.includes(id)), ...present.filter((id) => !MODULE_ORDER.includes(id))];

  return (
    <div className="flex flex-col gap-3">
      <ModuleCard title="Location" result={state.data.location ?? { status: 'not_applicable', reason: 'City and country information is unavailable for this point.' }}>
        {(info) => <Facts rows={[
          ['City / municipality', info.city ?? 'Unavailable'],
          ['Region', info.region ?? 'Unavailable'],
          ['Country', info.country ?? info.countryCode ?? 'Unavailable'],
        ]} />}
      </ModuleCard>
      <p className="m-0 text-xs text-slate-500">
        Environmental data uses a {state.data.cell.sizeDeg}° grid centered at {state.data.cell.lat.toFixed(3)}°, {state.data.cell.lng.toFixed(3)}°. Local conditions and coverage may vary within the cell. All event times below are UTC.
      </p>
      {ids.length === 0 && <p className="m-0 text-sm text-slate-400">No environmental data is available for this location.</p>}
      {ids.map((id) => (
        <ModuleCard key={id} title={MODULE_LABELS[id] ?? id} result={state.data.modules[id]} onRetry={state.reload}>
          {(data) => <ModuleContent id={id} data={data} />}
        </ModuleCard>
      ))}
    </div>
  );
}
