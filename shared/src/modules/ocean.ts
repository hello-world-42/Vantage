/** Wave model output for the selected environmental grid cell. */
export interface OceanData {
  validAt: string;
  waveHeight: number | null;
  waveDirection: number | null;
  wavePeriod: number | null;
  units: { waveHeight: "m"; waveDirection: "°"; wavePeriod: "s" };
}
