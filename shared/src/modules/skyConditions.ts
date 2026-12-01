export type StaticGridKind = "lightPollution" | "population";

export type StaticReading =
  | { status: "ok"; value: number; unit: string; year: number; resolutionDegrees: number;
      source: string; sourceUrl: string; license: string; licenseUrl: string }
  | { status: "unavailable"; reason: string }
  | { status: "disabled" };

export type SkyConditionsData = Record<StaticGridKind, StaticReading>;
