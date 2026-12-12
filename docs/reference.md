# Contrail reference

How the view behaves, every config key, the sources and the internals. The short version is in the [README](../README.md).

Contrail: your sky, right now. The air traffic over home drawn as the sky you see from where you stand, as an installable web app: the sky's colour from the real sun, the moon and the bright stars where they are, the hills on your horizon worked out from Mapterhorn elevation data, and every plane at its true bearing and elevation. Live ADS-B positions from adsb.lol (and your own receiver, if you have one), routes and photos from adsbdb, looked up once by the server and kept. A plain OpenStreetMap map (OpenFreeMap) shows the traffic from above. No data API keys needed.

```
bun install
cp config.example.json config.json   # then set your location, see "Configuration"
bun run dev                  # Vite dev server with the aircraft feed, http://localhost:5173
bun run build && bun start   # built app + aircraft feed, http://localhost:5173
bun test
```

You stand at home and look around: drag to look, scroll or pinch to zoom, arrow keys and +/- on a keyboard. There is no flying; "Reset view" brings back the default view. The default view keeps the horizon low (the lower fifth of a desktop screen, just above the radar disc on a phone), so most of the screen is sky. The sky shows the planes with plain names ("Swiss A220") on labels that keep clear of the cards and of each other, the ones far away as small crosses along their track (with a stub of contrail when they cruise high by day, and only their red and green lights at night, so they do not pass for stars), and a compass along the horizon. "Next over you" says which plane passes over next, from where and when, with the two or three after it; a pointer at the edge of the screen shows which way to turn when it is out of view. The pill at the top says how the nearby airports are operating and what the wind is doing.

Tap a plane for its card: a photo, where it is going, one sentence about where it is and where it will pass you, "Follow it" and "Spotted it", and the flight data behind "More". The selected plane turns amber, with a dashed line to where it passes closest and when. The small disc in the corner is a top-down view of the traffic around you; tap it for the map: north up, centred on you, drag and scroll or pinch to move and zoom, the planes with their airline and type, the airports with the runways in use and their approach lines, and where you are looking. "Back to you" recentres it, "Back to your view" returns to the sky. "Tonight" is one timeline of what is coming over you and what already passed; "Collection" is what you have spotted, by type, and the types that pass over you that you have not caught yet. The menu holds the settings, kept per browser, your receiver, the airports and weather, and the credits. The logbook ("Spotted it") is kept by the server, shared by every browser; one left in a browser from before is moved there the first time it opens.

Left alone for a while, the view turns slowly to the next plane over you and follows it (menu: "Watch the next plane when idle"); any touch, drag, key or scroll hands control back.

On phones the sky has a sheet at the bottom: it peeks with the next plane, holds the card of a selected plane, and pulled up is Tonight. "I'm outside" is for standing outside with the phone: one plane at a time in large type, which way to turn and how far to look up (from the phone's compass, or in directions from north without one), a countdown, a big "Spotted it", and the plane after it. It keeps the screen on where the browser allows, and can vibrate a minute before a pass. A manual gesture stops following a flight and turns off the phone compass, so they cannot pull the view back. The view draws a frame only when something changed or a plane on screen has moved about a pixel; phones draw at most 30 frames a second and label only the next passes and the selected plane. Low power draws fewer pixels.

The sky view lives in `src/scene.js` (drawing in `src/sky-gl.js` and `src/sky-draw.js`, the map in `src/map-view.js`) and pushes snapshots through `src/store.js` to the React overlay (`src/App.jsx`, `src/ui/`). Its geometry and astronomy are small tested modules: `src/projection.js`, `src/astro.js`, `src/sky-color.js`, `src/horizon.js`, `src/geo.js`, `src/mercator.js`. The words come from small pure modules (`src/words.js`, `src/names.js`, `src/conditions.js`, `src/tonight.js`, `src/collection.js`), the geometry of the edge pointers and the disc from `src/view.js`. The app's name and tagline are in `src/brand.js`. `src/PlaneGazing.jsx` fetches `/api/config`, then starts and tears down the scene; rendering and polling pause while the page is hidden.

## Configuration

The server reads `config.json` from the project root, or the file `PLANE_GAZING_CONFIG` points at, and checks it at startup: a bad value stops the server with a message naming the field. `config.json` is not committed; `config.example.json` is the template. Without any config file the app still runs, centred on the example location. `HOME_LAT`, `HOME_LON`, `HOME_ALT` and `RADIUS_NM` override the basics from the environment. The browser gets the parts it needs from `GET /api/config`.

- `location`: `{ "lat", "lon" }`, where you stand. The ground height comes from the elevation data, so you normally leave `alt` out; given, it is metres above sea level and used instead (on a balcony or a roof, say). `eyeHeightM` (default 1.7, up to 500) is how far your eyes are above that ground.
- `radiusNm`: how far out to show traffic, at most 250.
- `blocked`: directions your garden can't see low traffic, as `[fromDeg, toDeg, belowElevationDeg]`, clockwise from north, e.g. `[[280, 340, 8]]` for a house to the north-west hiding everything under 8° up. They are drawn as a calm silhouette in front of the sky, a tree line with a few roofs made up from the sector's own numbers (the same every time, not the real buildings); planes behind them are drawn faintly and left out of "Next over you". Hills further away need no entry: they come from the elevation data.
- `elevation`: the source of the hills on your horizon, see "Elevation and heights". Default: Mapterhorn, worldwide. `null` for a flat horizon.
- `map`: `{ "style", "darkStyle" }`, the MapLibre style URLs of the map's background, the dark one used at dusk and at night. Default: OpenFreeMap's `positron` and `dark`. Your own `style` without a `darkStyle` is used day and night; `"map": null` shows the map without streets.
- `sources`: where the aircraft come from, see "Aircraft sources". Default: adsb.lol only.
- `airports`: airports whose runway use and weather to show, see "Airports". Default `"auto"`: found near home.
- `dataDir`: where downloaded data (the airport files) and the server's SQLite store (`plane-gazing.sqlite`: lookups, history, logbook) are kept, relative to the project root. Default `data`.
- `history`: `{ "passKm", "minElevDeg", "retainDays" }`, which passes the server records: closest approach within `passKm` (default 8) and at least `minElevDeg` up there (default 10), outside the `blocked` sectors. `retainDays` (default `null`) drops older passes; a pass is a ~200 byte row, so the default keeps them all.
- `lookup`: `{ "url", "delayMs", "timeoutMs" }` for routes and aircraft details, default adsbdb (`https://api.adsbdb.com/v0`), one request every 500 ms at most, 8 s timeout each. `"url": null` turns lookups off.

### Airports

With `"airports": "auto"` (the default) the server finds the airports near home in [OurAirports](https://ourairports.com/data/) open data (public domain). On first start it downloads `airports.csv` and `runways.csv` (about 17 MB) into `dataDir`, then refreshes them every 30 days; offline, or when a refresh fails, it keeps using the copy it has. The server and the traffic come up straight away; the airports appear once the files are read, and their METARs right after.

It picks airports of the given types within `maxDistanceNm` of home that have at least one open, hard-surface runway with both ends positioned in the data, nearest first, with a large airport counting as near as a medium one half as far away, and one without scheduled flights (air bases, airfields) as twice as far again. Per runway end it takes the landing threshold (the end moved by its displaced threshold) and the true heading (worked out from the two ends where the data has none). Landing options are the ends of runways at least 60% as long as the airport's longest. The longer form spells out the defaults:

```json
"airports": { "auto": true, "maxDistanceNm": 40, "types": ["large_airport", "medium_airport"], "max": 4, "overrides": [] }
```

- `types`: any of `large_airport`, `medium_airport`, `small_airport`.
- `max`: how many to show, from 1 to 10. Overrides always show and come first.
- `overrides`: entries by `icao` that replace parts of what the data says, or add an airport the selection left out: `{ "icao": "LSZH", "concepts": { "14": "Nordkonzept" } }` names the landing runways' operating concepts, `"landingOptions"` picks the runways to show the wind for, `"name"` renames it, and `"runways"` (with `"name"` and `"elevFt"` for an airport the data lacks) replaces the runways.

A list instead of `"auto"` uses only the airports given, as written, and downloads nothing; `[]` hides the section. Each is `{ "icao", "name", "elevFt", "runways": [{ "id", "lat", "lon", "hdg" }], "landingOptions", "concepts" }` with the threshold position and true heading per runway end, the runway ends to show the wind for (default: all), and optional names per landing runway.

### Elevation and heights

Positions in the sky view are heights above the WGS84 ellipsoid, which is what aircraft report as `alt_geom`. Elevation models and maps give heights above sea level instead (the geoid). The two differ by the geoid undulation N: about +48 m in Switzerland, -32 m in San Francisco, -107 m south of India. `datum` says which kind a source has: `"geoid"` (above sea level; N is added) or `"ellipsoid"`.

`elevation` is `{ "url", "tileSize", "maximumLevel", "datum", "credit" }`: raster elevation tiles in Terrarium encoding. `url` is an XYZ template, `tileSize` 256 or 512 px, `maximumLevel` the deepest zoom the source has everywhere, `datum` defaults to `"geoid"`. The default is [Mapterhorn](https://mapterhorn.com): keyless, no rate limit, commercial use allowed, 512 px lossless WebP tiles worldwide to z12 (Copernicus GLO-30, a surface model that includes forests and buildings). The sources ask for attribution; the default credit links to [their list](https://mapterhorn.com/attribution). The [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) are an alternative (256 px PNG to z15, heights on the EGM96 geoid, attribution per [Tilezen's list](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)):

```json
"elevation": { "url": "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",
  "tileSize": 256, "maximumLevel": 14, "credit": "Terrain Tiles, Mapzen and others (see github.com/tilezen/joerd)" }
```

The horizon is worked out once per place in the browser (`src/horizon-build.js`, in a worker): about 25 tiles in three rings (z12 within 6 km, z9 within 55 km, z7 out to 205 km, some 5 MB from Mapterhorn), a ray every quarter degree of azimuth out to 200 km, with the earth's curvature and standard refraction (k = 0.13). It is kept in the browser's storage, keyed by place, eye height and source, so later visits fetch nothing; it never goes into the app's files. Without tiles (offline, a source that fails) the horizon is drawn flat and the app says so. Checked against the Säntis seen from the Uetliberg: it comes out at the right bearing (99.5°) and distance (65 km), about 0.15° lower than the bare geometry gives, because the far ring's 400 m pixels round off the summit.

Older configs: `map.baseImagery`, `map.imagery`, `map.terrain` and `map.buildings` were for the 3D view this app used to have. They are ignored with one line in the server log; a Terrarium `map.terrain` is taken as `elevation` when that is not given.

N comes from EGM2008 on a 30' grid (`src/assets/egm2008-30min.bin`, 170 kB; NGA's model, public domain), within 0.5 m of the full model at the points tested in `src/geoid.test.js`. `scripts/build-geoid.py` explains how to rebuild it from the PROJ copy of NGA's grid. Aircraft without `alt_geom` are placed at their barometric `alt_baro` taken as height above sea level: that is pressure altitude, off by about 8 m for each hPa the local pressure differs from 1013 hPa, and further in very hot or cold air.

## Installing on a phone

The app is a PWA: open it in the phone's browser and use "Add to Home Screen" (iOS Safari) or "Install app" (Android Chrome). Installing needs HTTPS (or `localhost`). The service worker (`src/sw.js`) caches only the app shell so it opens quickly; the map's code is cached the first time the map is opened, and live traffic, map and elevation tiles always come from the network.

Run `bun run build && bun start` on a machine that stays on. The Bun process holds the shared polling cache, the lookups and runway observation history, so it must keep running; a static host alone does not provide `/api/*`. Put it behind an HTTPS reverse proxy (Caddy, Tailscale Serve, a Cloudflare tunnel) for phones.

If the web app is hosted on a different origin than the Bun server, build it with `VITE_API_URL=https://planes.example.com bun run build` (the server origin, public and embedded at build time: no credentials) and start the server with `CORS_ORIGINS=https://your-web-app.example.com`. Multiple allowed web origins can be comma-separated.

The phone compass needs HTTPS, so it won't work over plain `http://<laptop>:5173` on the LAN. Settings are local to each browser and are not synced between devices; the logbook and the history are on the server.

The menu's "Airports and weather" section shows which runways the nearby airports are using, read off the traffic itself (planes low near the field, lined up with a runway, descending or climbing, over the last 15 minutes; `server/airports.js`), next to their METAR and the head- and crosswind on each landing runway. The METAR has no runway in it and the ATIS has no free API, hence the traffic. The map draws the runways in use in amber with their approach and departure lines.

## Aircraft sources

The server (`server/feed.js`) polls every source on its own schedule and pushes the merged list to browsers as server-sent events (`GET /api/stream`, at most once a second, with a heartbeat every 15 s; runways and weather only when they change). Browsers fall back to polling `GET /api/aircraft` every 2 s when the stream fails or stalls, e.g. behind a proxy that buffers it, and both stop while the tab is hidden. The snapshot is built once per feed update, not per request, and every open browser shares one set of requests upstream. Sources are listed in `config.json` in order of priority: per aircraft the fresher position wins, the source listed first on a tie. With your receiver first, adsb.lol only fills in what your antenna doesn't hear. Browsers get only the fields the app uses, gzipped when they ask for it (the stream too: one compressed stream per connection, flushed per event). Behind a reverse proxy the stream needs no buffering; it sends `X-Accel-Buffering: no` and `Cache-Control: no-transform` for nginx and Cloudflare.

Public APIs are community services meant for personal use, so an `adsb-api` source only polls while someone is looking: from the first browser (stream open or snapshot requested) until a minute after the last one (`"whenIdle": "pause"`, the default for `adsb-api`; `"poll"` to keep going). A `readsb` receiver always polls. The history is therefore recorded continuously only from sources that keep polling: with adsb.lol alone, passes are recorded while a browser is open. A 429 answer backs off as long as `Retry-After` says, or from 30 s doubling to 10 min, instead of retrying at the usual interval. `apiKey` on an `adsb-api` source is sent as `x-api-key` and never leaves the server.

```json
"sources": [
  { "id": "garden", "kind": "readsb", "url": "http://raspberrypi.local:8080" },
  { "kind": "adsb-api" }
]
```

- `readsb`: your own receiver. `url` is a readsb, tar1090, ultrafeeder or dump1090-fa base URL (`/data/aircraft.json` is appended) or the full URL of an `aircraft.json`; `path` reads one from disk instead (e.g. `/run/readsb/aircraft.json`). The message rate comes from `stats.json` next to it (`"stats": false` to skip, or a URL or path). Polled every second (`intervalMs`). It counts as your antenna (`"own": true`, the default): its aircraft are marked as yours and "Your receiver" shows its coverage. With several, the menu shows the first.
- `adsb-api`: a readsb-style public API queried around home (`{url}/point/{lat}/{lon}/{radiusNm}`). `url` defaults to `https://api.adsb.lol/v2`; `https://api.airplanes.live/v2` works too. Polled every 10 s: adsb.lol rate-limits at roughly one request per 5 to 6 s per IP.

Each source gets an `id` (default `local` for a receiver, the API's host name otherwise) that the snapshot's `sources` list and each aircraft's `src` refer to. Without `sources` in the config, the older env vars still work: `ADSB_LOCAL` (a receiver base URL) adds your receiver in front of adsb.lol, `ADSB_UPSTREAM` replaces the adsb.lol URL.

```
ADSB_LOCAL=http://raspberrypi.local:8080 bun run dev
```

## Routes and aircraft details

The server looks up the route of every callsign and the details of every aircraft in view (`server/lookup.js`), closest to home first, through one queue: a single request at a time with a pause between them, a timeout each, and the app's User-Agent. Answers are kept in the store: routes for a week and aircraft for a month, "not on file" for six hours, and failures are retried after a minute, doubling up to an hour (a 429 pauses the queue). The snapshot carries each aircraft's route (origin and destination codes, cities, coordinates, airline) and owner/model once known; `GET /api/flight/:hex` gives the flight card's details (photo, manufacturer, type, owner, registration), waiting a few seconds for a lookup still in the queue. Browsers no longer call adsbdb themselves.

## History

The server watches every position report for aircraft passing over home (`server/passes.js`), with or without a browser open, and stores one row per pass in `dataDir`: the time of the observed closest approach (between two reports the track is taken as straight, so a 10 s public feed still finds it), hex, callsign, registration, type, route, the distance and bearing at the closest approach, the highest elevation, altitude, and the source that heard it. A pass ends when the aircraft is more than 1 km beyond `passKm` or has not been heard for 2 minutes; one that circles at the edge stays one pass, one that comes back later is a new one. Raw positions are not stored. Your receiver's coverage plot and a summary per day (aircraft heard, your receiver's furthest position) are kept too. Days and hours are the server's local time; set `TZ` if it runs on UTC.

- `GET /api/history?since=<epoch ms>&limit=<n>`: recent passes, newest first (default 50, at most 500), and today's count, with the origin and destination cities where the route is known. "Tonight" shows them.
- `GET /api/stats`: passes per day (last 30 days), top types and airlines, types and registrations seen for the first time this week, rarest types, busiest hours, every type seen with its count and first and last pass (for the collection), and the daily summary.
- `GET /api/config` also says whether the location is still the example one (`exampleLocation`), so the app can say so.
- `GET /api/seen`, `PUT /api/seen/:hex`, `DELETE /api/seen/:hex`: the logbook. `POST /api/seen` with a list imports entries, keeping those already there. Writes need `Content-Type: application/json`, so other web pages cannot make them without CORS.

## Own receiver

Receiver setup on a Raspberry Pi with an RTL-SDR stick (e.g. FlightAware Pro Stick Plus) and a 1090 MHz antenna:

1. Install [readsb](https://github.com/wiedehopf/adsb-wiki/wiki/Building-readsb-from-source) and [tar1090](https://github.com/wiedehopf/tar1090). readsb owns the stick; tar1090 serves `/data/aircraft.json` and `/data/stats.json` on port 8080, which is what a `readsb` source's `url` (or `ADSB_LOCAL`) points at.
2. Optional, to feed Flightradar24 (free Contributor plan while you feed): install `fr24feed` and point it at readsb's Beast output instead of the stick, so only one program decodes the radio: receiver `beast-tcp`, host `127.0.0.1:30005`. See [the wiki's FR24 section](https://github.com/wiedehopf/adsb-wiki/wiki/Raspbian-Lite:-ADS-B-receiver#10-feed-fr24-optional).
3. Open "Your receiver" in the menu: aircraft count, messages per second, and the furthest position heard per direction, handy for comparing antenna spots.

## The sky view

The sky is drawn, not modelled in 3D. A full-screen WebGL pass paints the sky's colour per pixel from a small texture that `src/sky-color.js` computes from the sun's altitude (keyframes that follow the overlay's four phases: day, golden hour, dusk and night, blended smoothly, with a warm glow towards the sun and the Belt of Venus opposite it), dithered against banding, with the sun's disc. A second small shader draws the stars, one point each. The moon, the hills, the blocked sectors, the compass and the planes are drawn on 2D canvases on top. The hills and the moon are redrawn only when the view moves; the planes as often as the fastest of them needs.

The projection (`src/projection.js`) is one family between the rectilinear perspective and the stereographic. The rectilinear one keeps the horizon straight when you look up, which is what a calm sky with a skyline needs, but it stretches everything at the edges of a wide view and cannot show the zenith with the horizon. The stereographic one has no such limits and keeps shapes right everywhere, but bows the horizon as soon as you look up. Renders of both settled it: the view uses the perspective up to an 80° field of view and blends towards the stereographic up to 140°, by the longer side of the visible sky. The default desktop view (96° across) is nearly straight; a phone held upright (76° across, much taller than wide) is about half way, which keeps planes near the zenith in shape without a fisheye horizon. The field of view is measured across the width, so an upright phone still sees a useful sweep of the horizon.

Stars: the 2887 stars brighter than magnitude 5.5 from the Yale Bright Star Catalogue, 5th revised edition (Hoffleit and Warren 1991), as distributed by the SAO Telescope Data Center (`http://tdc-www.harvard.edu/catalogs/bsc5.html`). It is distributed freely by NASA's Astronomical Data Center and the CDS (catalogue V/50) and commonly treated as public domain. Packed by `scripts/build-stars.js` into `src/assets/stars.bin` (17 kB): position, magnitude and colour index. They are placed by sidereal time with precession from J2000 and refraction, sized by magnitude and faded in as the sky darkens. The moon's position and phase come from Meeus's truncated lunar theory (Astronomical Algorithms, chapter 47) with parallax for where you stand. `src/astro.test.js` checks both against PyEphem.

The map (`src/map-view.js`) loads MapLibre GL JS (BSD-3-Clause) the first time it is opened, as its own chunk. Its background is [OpenFreeMap](https://openfreemap.org): free, no key, no registration, no request limits, commercial use allowed, attribution required (shown on the map). The OpenStreetMap Foundation's own tile servers (`tile.openstreetmap.org`) are not used: their policy is for light, interactive use and discourages apps that depend on them. The planes, airports, range rings and your view are drawn by the app over it, the same with or without the background.
