# Rebuild the Sky Conditions grids

Vantage samples two offline quarter-degree rasters. Nighttime radiance from VIIRS is a proxy for light pollution. Population density is a 2020 estimate. Each grid preserves zero measurements and uses null for cells with no valid source pixels.

- **Nighttime radiance.** This product was made utilizing VIIRS Nighttime Lights (VNL V2.2) data produced by the Earth Observation Group, Payne Institute for Public Policy, Colorado School of Mines. The 2023 masked-average GeoTIFF is distributed as [a bit-preserving, retiled mirror](https://data-geo.baobabtech.app/vnl). Cite [Elvidge et al. (2021)](https://doi.org/10.3390/rs13050922).
- **Population density.** GPWv4 Population Density Revision 11 (2020), produced by CIESIN at Columbia University and distributed by NASA SEDAC. Cite [CIESIN (2018)](https://doi.org/10.7927/H49C6VHW).

The input datasets are licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The script averages valid pixels weighted by their spherical area within each 0.25° cell and rounds the results to five decimal places. These are the only value transformations. The bundled files include source URLs, license, year, and SHA-256 of the downloaded GeoTIFF.

Run from the project root with Python 3.11 or newer. The raw downloads total roughly 690 MB. Replace the temporary paths if those filenames are in use.

```sh
python3 -m venv /tmp/vantage-raster-env
/tmp/vantage-raster-env/bin/pip install 'rasterio==1.5.2'
curl -fL https://data-geo.baobabtech.app/vnl/v22/2023/average_masked.tif -o /tmp/vantage-viirs.tif
curl -fL https://data.naturalcapitalalliance.stanford.edu/download/global/ciesin-nasa-gpw-grdi/ciesen_nasa_gpw_v4_population_density_2020.tif -o /tmp/vantage-sedac.tif
/tmp/vantage-raster-env/bin/python scripts/preprocess-static/build_grids.py \
  --viirs /tmp/vantage-viirs.tif --sedac /tmp/vantage-sedac.tif \
  --generated-at 2026-11-30T00:19:40.676217+00:00
```

Expected input hashes for the bundled version.

| Input | SHA-256 |
| --- | --- |
| VIIRS | `3bd2599af169fdb5b3facd6cbaf019df578ce454f6da36454c0d9fbed97aaa4d` |
| SEDAC | `46eceadf33806eca8023a3abf9b14555bdc44996f524d7529ef411f074a768e5` |

Ship both `data/static/*.json.gz` files at the repository root alongside the backend. Restart the backend when replacing them. With PostgreSQL configured, apply migration `004_add_location_sources.sql` so the VIIRS and SEDAC switches exist. Existing source settings are preserved by the migration.
