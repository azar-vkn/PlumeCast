# PlumeCast

**Predicting where chimney smoke lands, using site-specific stack and weather data.**

PlumeCast is a light, plain-language web app for Tamil Nadu. A plant enters its
chimney details once; PlumeCast shows where the smoke will come down over the next
two days, when to do smoky work, who may need a warning, whether the chimney is
tall enough, and which chimney may be behind bad air somewhere.

## Run it

```bash
npm install
npm run dev
```

Open <http://localhost:4173/> for the landing page or <http://localhost:4173/map.html> for the map. No API keys are needed. Add `?chimney=example-manali-heater` to open a chimney directly.

## What each tab answers

| Tab | Question | How |
| --- | --- | --- |
| Where it goes | Where does smoke land this hour, and is it within the limit? | Gaussian plume on the hourly forecast; 24-hour average against NAAQS |
| Best time | When should we start a boiler or blow soot? | Lowest-risk 3 hours in the next 24 |
| Warnings | Which schools, hospitals and homes may be affected? | Level at each place, hour by hour; still-air watch within 2 km |
| Chimney height | Is it tall enough? What else matters? | Worst-case weather screening, CPCB guideline, sensitivity charts |
| Find source | Which chimney is behind bad air here? | Runs every listed chimney for that hour and compares its share |

## Method

1. **Stability**: Pasquill-Gifford class A to F from wind, sunlight and cloud.
2. **Wind at the chimney top**: power law, with rural or urban exponents.
3. **Plume rise**: Briggs buoyancy and momentum equations, with stack-tip downwash.
4. **Spread**: Briggs rural and urban curves.
5. **Ground level**: Gaussian plume with reflection from the ground and from the top of the mixed layer.
6. **Terrain**: SRTM ground height raises each receptor towards the plume.
7. **Buildings**: tall neighbours are flagged for downwash. Their effect is **not** added to the numbers.
8. **Limits**: NAAQS 2009 for SO₂, NO₂, PM10, PM2.5 (24 hours) and CO (1 hour).
9. **CPCB height**: `H = 14 Q^0.3` for SO₂ (kg/h), `H = 74 Q^0.27` for dust (tonnes/h), never below 30 m.

## Checked, and not yet checked

| Check | State |
| --- | --- |
| Hand-calculated Gaussian cases, conservation of mass, published curve values | Done, in `src/plumecast/plumecast.test.mjs` |
| Same cases against EPA AERMOD | **Not done** |
| Comparison with CPCB monitoring stations | **Not done** |

PlumeCast is a screening tool. It is least certain in calm air (below 1 m/s), at the
coast when sea breezes turn, and within 100 m of the chimney. Near hills it usually
reads too high: like EPA's older ISC3 model, it lets smoke hit raised ground (up to
chimney-top height) instead of flowing around it.

**The example chimneys are made up.** They sit in real industrial areas, but their
sizes and emissions are illustrative and do not describe any real plant.

## Data

| Data | Source | Licence |
| --- | --- | --- |
| Hourly weather, 48-hour forecast, statewide wind | [Open-Meteo](https://open-meteo.com/) | CC BY 4.0, free for non-commercial use |
| Ground height | SRTM through [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) | Open, attribution |
| Schools, hospitals, settlements (saved snapshot) | OpenStreetMap | ODbL |
| Buildings within 700 m (live lookup) | OpenStreetMap through Overpass | ODbL |
| State boundary | [datameet/maps](https://github.com/datameet/maps) | CC BY 2.5 India |
| Base maps | OpenStreetMap, Esri World Imagery | See the map credits |
| Place search | [Photon](https://photon.komoot.io) | ODbL data |

The places snapshot is in `public/plumecast/places/`. Refresh it with:

```bash
node scripts/build-plumecast-places.mjs
```

The state outlines are in `public/plumecast/geo/india-states.json`, simplified from datameet.

The building lookup needs the local server (`npm run dev` or `npm run preview`).
If it fails, everything else still works and the app says so.

## Code

```
index.html                  the landing page (script: src/plumecast/landing.js)
map.html                    the map
src/plumecast/app.js        state, events, loading
src/plumecast/model/        the physics and the answers, no browser code
src/plumecast/data/         weather, terrain, places, saved chimneys
src/plumecast/map/          Cesium scene, ground zones, wind and smoke, markers
src/plumecast/ui/           panels, timeline, charts, wording
src/app/, src/maps/         start-up, map viewer and base-map switching
server/                     local proxy for OpenStreetMap building lookups
```

PlumeCast started from AgriEye, which was built on Bilawal Sidhu's open-source
[God's Eye View](https://github.com/bilawalsidhu/gods-eye-view). It still uses their
application lifecycle, map viewer, base-map switching, idle rendering, place search
and Overpass proxy. The rest of both projects was removed and remains in the Git history.

Chimneys you add are saved in your own browser (`localStorage`) and are never uploaded.
Their coordinates are sent to Open-Meteo, the terrain tiles and Overpass to fetch data
for that spot.
