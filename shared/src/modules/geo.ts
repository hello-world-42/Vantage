/** Administrative context returned by reverse geocoding, never inferred from coordinates. */
export interface LocationInfo {
  name: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  countryCode: string | null;
}
