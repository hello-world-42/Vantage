import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { z } from "zod";
import type { SkyConditionsData, StaticGridKind, StaticReading } from "@vantage/shared/modules/skyConditions";

const bundledDirectory = fileURLToPath(new URL("../../../../data/static/", import.meta.url));
const bundledGrids = new Map<StaticGridKind, Promise<StaticGrid | null>>();
const decompress = promisify(gunzip);
const httpsUrl = z.url({ protocol: /^https$/ });
const gridSchema = z.object({
  version: z.literal(1),
  kind: z.enum(["lightPollution", "population"]),
  width: z.int().positive(),
  height: z.int().positive(),
  west: z.literal(-180),
  north: z.literal(90),
  resolutionDegrees: z.number().positive(),
  source: z.string().trim().min(1),
  sourceUrl: httpsUrl,
  downloadUrl: httpsUrl,
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  year: z.int().min(1900).max(2100),
  unit: z.enum(["nW/cm²/sr", "people/km²"]),
  license: z.string().trim().min(1),
  licenseUrl: httpsUrl,
  method: z.string().trim().min(1),
  generatedAt: z.iso.datetime({ offset: true }),
  values: z.array(z.number().nonnegative().nullable()),
});

type StaticGrid = z.infer<typeof gridSchema>;

export function validateStaticGrid(value: unknown, kind: StaticGridKind): StaticGrid {
  const grid = gridSchema.parse(value);
  const expectedUnit = kind === "lightPollution" ? "nW/cm²/sr" : "people/km²";
  if (grid.kind !== kind || grid.unit !== expectedUnit ||
      grid.width * grid.resolutionDegrees !== 360 ||
      grid.height * grid.resolutionDegrees !== 180 ||
      grid.values.length !== grid.width * grid.height) {
    throw new Error("Static grid type, units or geometry do not match.");
  }
  return grid;
}

function validateCoordinates(lat: number, lng: number) {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
      !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new RangeError("Coordinates are outside the static grid.");
  }
}

export function sampleStaticGrid(grid: StaticGrid, lat: number, lng: number): number | null {
  validateCoordinates(lat, lng);
  const row = Math.min(grid.height - 1, Math.floor((grid.north - lat) / grid.resolutionDegrees));
  const col = Math.floor(((lng === 180 ? -180 : lng) - grid.west) / grid.resolutionDegrees);
  return grid.values[row * grid.width + col] ?? null;
}

async function loadGrid(directory: string, kind: StaticGridKind): Promise<StaticGrid | null> {
  try {
    const compressed = await readFile(join(directory, kind + ".json.gz"));
    const json = await decompress(compressed, { maxOutputLength: 24 * 1024 * 1024 });
    return validateStaticGrid(JSON.parse(json.toString("utf8")), kind);
  } catch {
    // A missing or malformed source leaves the other dataset usable.
    return null;
  }
}

function getGrid(kind: StaticGridKind, directory?: string) {
  if (directory !== undefined) return loadGrid(directory, kind);
  const cached = bundledGrids.get(kind);
  if (cached) return cached;
  const pending = loadGrid(bundledDirectory, kind);
  bundledGrids.set(kind, pending);
  return pending;
}

interface SkyConditionsOptions {
  dataDirectory?: string;
  enabled?: Partial<Record<StaticGridKind, boolean>>;
}

export async function fetchSkyConditions(lat: number, lng: number, options: SkyConditionsOptions = {}) {
  validateCoordinates(lat, lng);
  async function sample(kind: StaticGridKind): Promise<StaticReading> {
    if (options.enabled?.[kind] === false) return { status: "disabled" };
    const grid = await getGrid(kind, options.dataDirectory);
    if (!grid) return { status: "unavailable", reason: "This dataset is unavailable on the server." };
    const value = sampleStaticGrid(grid, lat, lng);
    if (value === null) return { status: "unavailable", reason: "The dataset has no coverage for this location." };
    const { unit, year, resolutionDegrees, source, sourceUrl, license, licenseUrl } = grid;
    return { status: "ok", value, unit, year, resolutionDegrees, source, sourceUrl, license, licenseUrl };
  }
  const [lightPollution, population] = await Promise.all([sample("lightPollution"), sample("population")]);
  const data: SkyConditionsData = { lightPollution, population };
  return { status: "ok" as const, source: "VIIRS / CIESIN–NASA SEDAC", data };
}
