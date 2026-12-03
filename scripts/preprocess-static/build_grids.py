"""Convert downloaded EPSG:4326 rasters into Vantage's offline quarter-degree grids."""
import argparse
import gzip
import hashlib
import json
import math
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import rasterio
from rasterio.windows import Window

WIDTH, HEIGHT, STEP = 1440, 720, 0.25
SOURCES = {
    "lightPollution": {
        "source": "VIIRS Nighttime Lights V2.2, EOG, Colorado School of Mines",
        "sourceUrl": "https://doi.org/10.3390/rs13050922",
        "downloadUrl": "https://data-geo.baobabtech.app/vnl/v22/2023/average_masked.tif",
        "year": 2023,
        "unit": "nW/cm²/sr",
    },
    "population": {
        "source": "GPWv4 Population Density Revision 11, CIESIN / NASA SEDAC",
        "sourceUrl": "https://doi.org/10.7927/H49C6VHW",
        "downloadUrl": "https://data.naturalcapitalalliance.stanford.edu/download/global/ciesin-nasa-gpw-grdi/ciesen_nasa_gpw_v4_population_density_2020.tif",
        "year": 2020,
        "unit": "people/km²",
    },
}


def quarter_degree_means(raster):
    transform = raster.transform
    if (raster.crs is None or raster.crs.to_epsg() != 4326 or
            transform.b != 0 or transform.d != 0 or transform.a <= 0 or transform.e >= 0 or
            transform.a > STEP or -transform.e > STEP):
        raise ValueError("Expected a north-up WGS84 raster at quarter-degree resolution or finer.")

    lng_edges = transform.c + np.arange(raster.width + 1) * transform.a
    target_lng_edges = -180 + np.arange(WIDTH + 1) * STEP
    grid = np.full((HEIGHT, WIDTH), np.nan)
    for row in range(HEIGHT):
        north = 90 - row * STEP
        south = north - STEP
        first = max(0, math.floor((north - transform.f) / transform.e))
        last = min(raster.height, math.ceil((south - transform.f) / transform.e))
        if first >= last:
            continue

        source_north = transform.f + np.arange(first, last) * transform.e
        overlap_north = np.minimum(source_north, north)
        overlap_south = np.maximum(source_north + transform.e, south)
        # Spherical area is proportional to longitude width times the sine-latitude difference.
        lat_weights = np.maximum(0, np.sin(np.deg2rad(overlap_north)) - np.sin(np.deg2rad(overlap_south)))[:, None]
        values = raster.read(1, window=Window(0, first, raster.width, last - first), masked=True)
        valid = ~np.ma.getmaskarray(values) & np.isfinite(values.data) & (values.data >= 0)
        weighted = (np.where(valid, values.data, 0) * lat_weights).sum(axis=0)
        coverage = (valid * lat_weights).sum(axis=0)

        def longitude_totals(columns):
            integral = np.concatenate(([0], np.cumsum(columns * transform.a)))
            return np.diff(np.interp(target_lng_edges, lng_edges, integral))

        numerator = longitude_totals(weighted)
        denominator = longitude_totals(coverage)
        np.divide(numerator, denominator, out=grid[row], where=denominator > 1e-15)
    return grid


def write_grid(kind, source_path, destination, generated_at):
    with source_path.open("rb") as source:
        checksum = hashlib.file_digest(source, "sha256").hexdigest()
    with rasterio.open(source_path) as raster:
        grid = quarter_degree_means(raster)
    values = [round(float(value), 5) if math.isfinite(value) else None for value in grid.flat]
    payload = {
        "version": 1, "kind": kind, "width": WIDTH, "height": HEIGHT,
        "west": -180, "north": 90, "resolutionDegrees": STEP,
        **SOURCES[kind],
        "sourceSha256": checksum, "license": "CC BY 4.0",
        "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
        "method": "Spherical area-weighted mean over valid source pixels, rounded to five decimals.",
        "generatedAt": generated_at, "values": values,
    }
    destination.mkdir(parents=True, exist_ok=True)
    output = destination / f"{kind}.json.gz"
    output.write_bytes(gzip.compress(json.dumps(payload, separators=(",", ":")).encode("utf-8"), mtime=0))
    print(f"{output}: {sum(value is not None for value in values):,} cells, SHA-256 input {checksum}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--viirs", type=Path, required=True)
    parser.add_argument("--sedac", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=Path("data/static"))
    parser.add_argument("--generated-at", default=datetime.now(timezone.utc).isoformat())
    options = parser.parse_args()
    with rasterio.Env(GDAL_CACHEMAX=512 * 1024**2):
        write_grid("lightPollution", options.viirs, options.output, options.generated_at)
        write_grid("population", options.sedac, options.output, options.generated_at)


if __name__ == "__main__":
    main()
