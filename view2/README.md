# csci2370-view2
View 2 research visualization project using real data for 6 California fires: Dixie, North Complex, August Complex, Caldor, Creek, and Castle


Check it out here: https://madisonsansone.github.io/csci2370-view2/


2D baseline: https://madisonsansone.github.io/csci2370-view2/baseline.html

## Base map layers (terrain, Landsat, MTBS perimeter)

Each fire has `data/base_<fire>.json` (scene rectangle, terrain info, Landsat image list, MTBS perimeter in world
units), `data/dem_<fire>.bin` (uint16 elevation in metres, ~60 m AWS Terrain Tiles) and
`data/landsat_<fire>_<year>.jpg` (Landsat 8/9 summer surface-reflectance median composite, Jul 1 - Sep 15, one per
slider year, same colour stretch for every image). Columns start from a level plane under the terrain and show only above the ground, so the noise-floor
and R = 1 lines are flat (1.5x vertical exaggeration).
The scripts that build these files live outside this repo (`view2_prep/`).
