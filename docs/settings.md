# Settings, data and privacy

Everything lives in `config.json` in the project root, or the path in `PLANE_GAZING_CONFIG`. Without a config file, Contrail runs at the example location (`47.3779, 8.5403`). See `config.example.json` for a starting file.

## Settings in `config.json`

| Key | What it does | Default |
|---|---|---|
| `location` | `lat`, `lon`, `eyeHeightM` (eye height above ground in metres, `0` to `500`, e.g. `11` on a third floor balcony) and optional `alt` (ground elevation in metres above sea level; omit to read it from elevation tiles) | `47.3779, 8.5403`, `eyeHeightM: 1.7` |
| `radiusNm` | How far out planes are shown, up to `250` | `60` |
| `blocked` | Parts of your sky hidden by a building or trees, as `[fromDeg, toDeg, belowDeg]` | `[]` |
| `elevation` | Terrarium elevation tiles for your horizon, or `null` for a flat horizon | Mapterhorn |
| `map` | MapLibre styles (`style` for day, `darkStyle` for dusk and night), or `null` for no streets | OpenFreeMap |
| `airports` | Nearby airports and runways, found automatically or listed by hand | nearest 4 within 40 nm |
| `sources` | Aircraft feeds, ordered by tie-breaking priority; see [`docs/receiver.md`](receiver.md) | `adsb.lol` |
| `upperAir` | Contrail outlook for home: `false`, `true`, or `{ "url": "https://..." }` | `false` |
| `history` | Recorded passes over home: `passKm` (up to `50`), `minElevDeg` (`0` to `90`), `retainDays` (`null` keeps forever) | `8` km, `10`°, forever |
| `lookup` | Route and aircraft details: `url` (`null` turns lookups off), `delayMs`, `timeoutMs` | adsbdb, `500` ms, `8000` ms |
| `dataDir` | Directory for databases and cached files, relative to the project root | `data` |
| `timeZone` | Home's IANA time zone, such as `"Europe/Zurich"`, for alert quiet hours and clock times | the server's own |
| `webPush` | Contact address (`{ "contact": "mailto:..." }` or `https:`) for web push, or `null` to turn it off; see [`docs/alerts.md`](alerts.md) | placeholder |
| `apns` | Apple push key (`keyFile`, `keyId`, `teamId`, `bundleId`), or `null`; see [`docs/alerts.md`](alerts.md) | `null` |

### `elevation` and `map`

An `elevation` object takes `url` (must include `{z}`, `{x}`, `{y}`), optional `type` (`"terrarium"`), `tileSize` (`256` or `512`), `maximumLevel` (`0` to `20`, default `12`), `datum` (`"geoid"` or `"ellipsoid"`, default `"geoid"`) and optional `credit`. Set `"elevation": null` for a flat horizon.

In `map`, giving `style` without `darkStyle` uses `style` day and night. Set `"map": null` to draw planes on a plain background without street tiles.

### `airports`

Use `"auto"` or `{ "auto": true, "maxDistanceNm": 40, "types": ["large_airport", "medium_airport"], "max": 4, "overrides": [] }` to find nearby airports from OurAirports data. `types` accepts `large_airport`, `medium_airport` and `small_airport`; `max` is `1` to `10`.

You can also pass a manual list of airports, or put entries in `overrides` to adjust auto-discovered ones by `icao`. Each airport has `icao`, `name`, `elevFt`, `runways` (a list of `{ "id", "lat", "lon", "hdg" }` for each runway threshold and true heading), optional `landingOptions` (runway ids) and optional `concepts` (runway id to name). Partial entries in `overrides` only need `icao` and the fields you want to replace.

## Environment variables

| Variable | What it does |
|---|---|
| `PLANE_GAZING_CONFIG` | Path to `config.json` |
| `PORT` | HTTP port (default `5173`) |
| `HOST` | Listen address (default `0.0.0.0`; set `127.0.0.1` behind a reverse proxy) |
| `HOME_LAT`, `HOME_LON`, `HOME_ALT` | Override `location` |
| `RADIUS_NM` | Override `radiusNm` |
| `DATA_DIR` | Override `dataDir` |
| `ADSB_LOCAL`, `ADSB_UPSTREAM` | Fallback sources when `config.json` has no `sources` |
| `APNS_KEY_FILE`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID` | Set or override `apns` |
| `SIMULATE` | URL of a running `bench/receiver.js`; see [`docs/receiver.md`](receiver.md) |
| `CORS_ORIGINS` | Comma-separated origins allowed to read `/api/*` when the web app is hosted separately (built with `VITE_API_URL`) |

## Where you stand

`location` is home, where the server watches the sky and records passes. Each phone or browser can stand somewhere else under `Menu`, `Where you stand`:

- Choose `Home` to use the server's location.
- Choose `Here` to follow the device's own position, checked again when you open the app. Phones know it to a few metres; laptops guess from Wi-Fi or their connection, so the app warns when the fix is only approximate.
- Choose `On the map` or paste coordinates or a map link.

Eye height can also be set per device. Near home (within a quarter of `radiusNm`), planes still come from home's watch and only the view moves. Further away, the server watches that place while you look (at most two away places at once) and records nothing there, while home keeps recording passes. Like the compass, `Here` needs the app opened over HTTPS.

On a phone, open `Menu`, `Where you stand`, `Landmarks at home` to name points on your skyline for `Outside` directions. Centre a landmark in the sky view, check the bearing and name it. Landmarks stay on that device.

## Upper air and `Light & sky`

In `Sky timeline`, `Light & sky` estimates when planes at different heights enter Earth's shadow.

With `"upperAir": true`, the server requests pressure-level forecasts from [Open-Meteo](https://open-meteo.com/) for home rounded to a 0.25° grid. It never uses a phone's location for this request. A compatible self-hosted endpoint can be set with `"upperAir": { "url": "https://weather.example/v1/forecast" }`. The contrail estimate assumes humidity relative to liquid water and typical engine efficiency, so actual trails can differ.

## Logbook and sightings

`Spotted it` adds a sighting; tapping again undoes it. Marks of the same aircraft within an hour count as one encounter unless the flight changes. The shared `Logbook` groups sightings into sessions with a 45-minute gap and draws a route diagram from cached OurAirports coordinates (unknown airports keep their codes).

A sighting also remembers whether you stood at home or somewhere else (coordinates rounded to three decimals, about 100 m), only when the device knew its own position to 100 m or better right then. Contrail does not ask for your position when you mark a plane, and a place picked on the map does not count. Sightings without a position say `Place unknown`. `Remove place` in `Logbook` removes it from that sighting on every device (`DELETE /api/sightings/:id/place`).

Browsers cache the shared logbook locally and retry pending changes when back online.

## Data files and backups

All server state lives in `dataDir` (`/var/lib/contrail` on NixOS).

Back up these files:

- `plane-gazing.sqlite` holds recorded passes, sightings, cached lookups and registered alert devices.
- `vapid.pem` holds the web push key pair. Losing it ends every web push subscription until browsers reconnect.

These can be deleted without losing passes or your logbook, but what they recorded does not come back. Back them up as well if you care about it:

- `station.sqlite` holds antenna reception counts, the `Heard` heatmap and 90 days of source health history.
- `tracks.sqlite` holds recorded flight paths and the `Flown` heatmap.

These are made again when they are missing:

- `horizon.json` holds the server's cached horizon around home.
- `airports.csv` and `runways.csv` hold OurAirports data, refreshed monthly.

`simulated/` holds the separate databases used under `SIMULATE`.

Run only one server version at a time against a data directory, and back it up before upgrading.

## What leaves the house

By default the server asks `adsb.lol` for aircraft within `radiusNm` of home (and of an away place while you view one), `adsbdb` for routes and aircraft details, `aviationweather.gov` for METARs of nearby airports, and OurAirports for `airports.csv` and `runways.csv`. The server, the browser and the iPhone app fetch elevation tiles from Mapterhorn. The browser and the app also fetch street tiles from OpenFreeMap and aircraft photos directly from the photo host when you open a plane.

Optional features send home's rounded coordinates to Open-Meteo (`upperAir`) and push notifications to browser push services or Apple (`webPush` and `apns`). See [`docs/alerts.md`](alerts.md) and [`mobile/README.md`](../mobile/README.md) for details.

## NixOS

The NixOS module `services.contrail` accepts `enable`, `address` (default `127.0.0.1`), `port` (default `8730`), `settings`, `environmentFile` and `apnsKeyFile`.

`settings` is written into the world-readable Nix store, so pass `HOME_LAT`, `HOME_LON`, `HOME_ALT` or `RADIUS_NM` through `environmentFile` if you want your coordinates out of the store. `apnsKeyFile` takes the path to the `.p8` key and hands it to the service as a systemd credential.
