/** CAMS model output; not a measurement from a nearby monitoring station. */
export interface AirQualityData {
  validAt: string;
  usAqi: number | null;
  pm2_5: number | null;
  pm10: number | null;
  ozone: number | null;
  nitrogenDioxide: number | null;
  units: { pollutants: "μg/m³" };
}
