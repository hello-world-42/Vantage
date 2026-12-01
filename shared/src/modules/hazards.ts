export interface HazardAlert {
  id: string;
  event: string;
  headline: string | null;
  severity: string;
  areaDesc: string;
  description: string;
  instruction: string | null;
  effective: string;
  expires: string;
}

export interface HazardsData { alerts: HazardAlert[] }
