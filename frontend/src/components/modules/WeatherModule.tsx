import type { WeatherData } from '@vantage/shared/modules/weather';
import { Facts, measurement, utcTime, ModelAttribution } from './ModuleValues';

const CONDITIONS: Record<number, string> = {
  0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Rime fog',
  51: 'Light drizzle', 53: 'Moderate drizzle', 55: 'Dense drizzle', 56: 'Light freezing drizzle', 57: 'Dense freezing drizzle',
  61: 'Slight rain', 63: 'Moderate rain', 65: 'Heavy rain', 66: 'Light freezing rain', 67: 'Heavy freezing rain',
  71: 'Slight snow', 73: 'Moderate snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Slight rain showers',
  81: 'Moderate rain showers', 82: 'Violent rain showers', 85: 'Slight snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm with slight hail', 99: 'Thunderstorm with heavy hail',
};

export default function WeatherModule({ data }: { data: WeatherData }) {
  return <>
    <p className="m-0 mb-3 text-sm text-slate-200">{data.weatherCode === null ? 'Conditions unavailable' : CONDITIONS[data.weatherCode] ?? `Weather code ${data.weatherCode}`}</p>
    <Facts rows={[
      ['Temperature', measurement(data.temperature, data.units.temperature)],
      ['Feels like', measurement(data.feelsLike, data.units.temperature)],
      ['Humidity', measurement(data.humidity, data.units.humidity, 0)],
      ['Wind speed', measurement(data.windSpeed, data.units.windSpeed)],
      ['Wind direction', measurement(data.windDirection, data.units.windDirection, 0)],
      [`Precipitation (${data.intervalSeconds / 60} min)`, measurement(data.precipitation, data.units.precipitation)],
      [`Max UV (${data.dailyUvMax.dateUtc} UTC)`, measurement(data.dailyUvMax.index)],
    ]} />
    <p className="m-0 mt-3 text-xs text-slate-400">Model valid: {utcTime(data.validAt)}. UV is the daily forecast maximum.</p>
    <ModelAttribution />
  </>;
}
