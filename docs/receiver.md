# Receiver, map layers, Archive and Station

## Your own receiver

Contrail reads `aircraft.json` from `readsb`, `tar1090`, `dump1090-fa` or `ultrafeeder`, over HTTP (`url`, either the base URL or the full JSON URL) or from disk (`path`, such as `/run/readsb/aircraft.json`).

Per aircraft, the fresher position wins. On a tie, the source listed earlier in `sources` wins, so putting your receiver first lets `adsb.lol` fill in only what your antenna misses.

Each entry in `sources` accepts these options:

| Key | What it does | Default |
|---|---|---|
| `kind` | `"readsb"` for a receiver, or `"adsb-api"` for a public v2 API | required |
| `id` | Unique name shown in the UI | `"local"` or the API host |
| `url` | HTTP base URL or full `aircraft.json` URL (`readsb`), or v2 API base URL (`adsb-api`, e.g. `https://api.airplanes.live/v2`) | `https://api.adsb.lol/v2` for `adsb-api` |
| `path` | Local path to `aircraft.json` (`readsb` only, instead of `url`) | none |
| `stats` | `true`, `false`, or a URL or path for `stats.json` (`readsb` only; provides message rate, noise and decoder load) | `stats.json` next to `aircraft.json` |
| `frames` | Beast TCP address (`tcp://host:port`, `readsb` only) for `Signal` and `GET /api/frames`; connects only while watched | none |
| `intervalMs` | Polling interval in milliseconds, at least `500` | `1000` (`readsb`), `10000` (`adsb-api`) |
| `own` | Whether this source is your own antenna | `true` (`readsb`), `false` (`adsb-api`) |
| `whenIdle` | `"poll"` to keep polling with no viewer, or `"pause"` to wait for one | `"poll"` (`readsb`), `"pause"` (`adsb-api`) |
| `apiKey` | Optional key sent as `x-api-key` | none |
| `simulated` | Set `true` to accept a simulated receiver | `false` |

## Without a receiver

`bench/receiver.js` answers like a Raspberry Pi running `readsb` (both HTTP and Beast TCP on the next port), with made-up planes and a made-up antenna blocked by the hills around your home, plus a stand-in public feed for comparison. Run a second Contrail on it:

```sh
bun bench/receiver.js
SIMULATE=http://localhost:8099 PORT=5174 bun start
```

`SIMULATE` reads home and other settings from `config.json`, takes every plane from the fake receiver, turns off lookups and alerts, marks the page `Simulated planes`, and keeps its data in `simulated/` inside `dataDir`. Real and simulated databases never open each other, and a source not marked `"simulated": true` refuses a simulated receiver.

By default it generates made-up traffic. Pass `--from live` to mirror planes from a running Contrail (use `--url` if not on `http://localhost:5173`), or `--from recording --file ...` to loop a recording made with `bench/record.js`. Other flags are `--port`, `--beast`, `--count`, `--seed` and `--hills 0`.

How loudly and how often the fake receiver hears planes is guesswork and proves nothing about a real antenna. `bun bench/check-readsb.js` feeds its Beast frames into a real `readsb` binary to check that the encoding matches.

## Map layers

A wide window opens on the map. A phone or narrow window opens on the sky.

### `In sight`

Each blue line belongs to a height above sea level. Inside it, a plane at that height clears your hills and `blocked` sectors. Further out, the ground is shaded darker.

A plane in sight from where you stand is drawn filled; one behind a hill is only an outline. Choose a plane to see its straight path ahead as a dashed line, thick where it is well in sight (above `Count passes from` in `Menu`, and clear of the hills). Without elevation data there are no lines and the horizon is flat.

`Horizon` unrolls the same moment below the map, once round from north to north. Point at or click a plane in either view and it is marked in both. Press `Horizon` to hide or show the strip.

### `Heard`

Needs a receiver of your own (or the simulated one). `Share heard` compares your antenna with another source: amber where you hear planes the other source had there, blue where you do not. `Times heard` counts only what your antenna heard. It counts planes beyond `radiusNm` as well.

### `Flown`

Shows where planes have been. Over `1 h` or `24 h`, each flight is drawn as a line coloured by altitude; point at a line for the flight, time and height, or click to keep it marked. Over `7 days`, `30 days` or `All`, it switches to a heatmap of how many flights crossed each area, for all heights or one height band.

From a pass in `Archive`, `Show its way on the map` opens that flight on its own. Choosing a live plane also draws the earlier part of its flight that is already on record.

## Archive

`Archive` holds recorded passes over home (up to the latest 20,000), separate from your personal `Logbook`. Pick a time range (`Today`, `7 days`, `30 days`, `All`), drag across the bar chart to zoom to a span, group by `Aircraft`, `Airline`, `Route`, `Direction`, `Height` or `Hour`, search by callsign, registration or type, sort the table, open any pass snapshot, or download the filtered passes as `CSV` or `JSON`.

For quick day-by-day browsing without leaving the map or sky, `Sky timeline` `History` goes up to 30 days back and shows the latest 500 passes per page (today covers at least the last 12 hours).

## Station

`Station` shows where the planes come from. The antenna pages need a receiver, your own or the simulated one.

### `Health`

Shows contact over time for each source, distinguishing failures, paused periods and times Contrail was not running, along with message rate, planes with a position, planes heard, decoder load and noise floor, plus a table view. Keeps 90 days of per-minute history in `station.sqlite`.

### `Reception`

Unrolls the horizon with your hills and shows how much of the traffic known to another source your antenna hears there, so an empty patch of sky does not look like a blind spot. Live planes sit on top. Below it are signal level against distance and a table by distance band.

### `Signal`

Streams raw Mode S messages as they arrive for one chosen plane or a sample of all planes. Select a message to hold the stream, follow only its plane, and inspect its bits and decoded fields, see how an even and an odd position message fix one location, and see that location on the ground and against your hills. Needs a receiver with `frames`.

### `Storage`

Shows how much disk space recorded flight tracks take in `tracks.sqlite`, broken down by age. From there you can compact old tracks to keep them with fewer points, or delete them. Deleting tracks leaves passes, the logbook, reception, health and the `Flown` heatmap intact. Public feeds pause while nobody has Contrail open, so their tracks have holes; an own receiver records continuously.

## API

| Request | What it returns |
|---|---|
| `GET /api/aircraft` | Live merged aircraft around home (or around `?lat=&lon=`) |
| `GET /api/history?since=&until=&limit=` | Recorded passes over home |
| `GET /api/stats` | Summary counts, busiest hours, top and rare types |
| `GET /api/sightings` | Shared logbook sightings |
| `GET /api/sources` | Configured sources, capabilities, message rate and state |
| `GET /api/planes` | Live planes per source before merging |
| `GET /api/reception?days=7` | Horizon skyline and antenna reception counts (`0` for all) |
| `GET /api/health?span=1h` | Source contact, message rate, noise and decoder load over time |
| `GET /api/tracks?since=&until=&src=&hex=` | Recorded flight tracks |
| `GET /api/frames?hex=&src=` | Live SSE stream of raw Mode S frames |
