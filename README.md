# Contrail

Your sky, right now.

![The sky at dusk over layered ridgelines, with planes and the moon](docs/screenshots/sky-dusk.png)

Contrail shows the planes over your home as the sky you would see if you stepped outside. Look around, see what is coming, tap a plane to learn what it is and where it is going. Then go out on the balcony and find it. On a desk it opens a map instead, with what your hills hide drawn on it.

It started on a balcony in the evening, wondering what was flying over.

## What it does

- Draws your real sky: the colour from the sun, the moon in its phase, the stars where they are, and your own horizon worked out from elevation data.
- Puts every plane at its true bearing and height, with a contrail behind it and its lights on after dusk.
- Says it in plain words: "Iberia A319 in 3:41, from the south west, about halfway up the sky. Madrid bound."
- Highlights a pass worth watching and keeps a timeline of what flew over home.
- Records each sighting in your logbook, with spotting sessions and a diagram of the routes you saw.
- Has a mode for standing outside with your phone: which way to turn, how far to look up, a countdown.
- On a desk, shows a live map that knows your horizon: how far out planes at each height are in sight, which ones a hill hides, and when the one you chose can be seen well.

| One plane | Night | Map |
|---|---|---|
| ![A selected plane with its card and its path across the sky](docs/screenshots/plane.png) | ![The night sky with planes drawn as their lights](docs/screenshots/sky-night.png) | ![The live map with planes, their names and the airports](docs/screenshots/map.png) |

## Watching from the balcony

Tap a plane to see its route, earlier sightings and recorded visits. Choose `Find this plane` to keep following it outside. On a phone, `I'm outside` opens the featured plane. To get directions relative to a landmark, centre it in the sky view and open `Menu` → `Where you stand` → `Landmarks at home`. Check the bearing and give it a name. Landmarks stay on that device.

`Sky timeline` has three views.

- `Upcoming` gives the best projected time and direction to look. The app samples a straight track against your terrain, blocked sectors and minimum elevation. Turns, clouds and gaps in coverage can change what you see.
- `History` shows recorded passes over home. Pick a day, filter by hour and tap a dot or row for the closest recorded position. The archive browses up to 30 days back and shows the latest 500 passes per page. Today's page includes at least the last 12 hours.
- `Light & sky` estimates when planes at different heights enter Earth's shadow. Enable `upperAir` for an optional contrail outlook.

`Spotted it` adds a sighting. Tap again to undo that sighting. Marks of the same aircraft within an hour count as one encounter unless the flight changes. The shared logbook groups sightings into sessions with a 45-minute gap. Its route diagram uses cached airport coordinates from automatic airport discovery. Unknown airports keep their codes.

A sighting also remembers where you stood: at home, or somewhere else as coordinates rounded to three decimals, about 100 m. It is kept only when the device knew its own position just then, to 100 m or better. Contrail does not ask for the position when you mark a plane, and a place picked on the map does not count. Sightings without it say `Place unknown`. `Remove place` in the logbook takes it off one sighting for good, on every device. The server keeps the place in its database like the rest of the logbook, and `DELETE /api/sightings/:id/place` does the same.

On first start the server copies earlier marks to the new sightings table and retains the old table. Back up your data directory before upgrading. An older server will only see the old table. Use one server version at a time. Browsers cache the shared logbook locally and retry pending changes when back online.

## Run it

You need [Bun](https://bun.sh).

```
bun install
cp config.example.json config.json   # set your latitude and longitude
bun run build && bun start           # http://localhost:5173
```

No accounts and no API keys. Open it on your phone over your network and add it to the home screen.

## Settings

Everything lives in `config.json`. Only the location is required.

| Key | What it does | Default |
|---|---|---|
| `location` | `lat`, `lon`, and `eyeHeightM` for how high above the ground you stand, e.g. 11 on a third floor balcony | 1.7 m |
| `radiusNm` | How far out planes are shown | 60 |
| `blocked` | Parts of your sky that a building or trees hide, as `[fromDeg, toDeg, belowDeg]` | none |
| `airports` | Airports and runways nearby, found automatically, or listed by hand | nearest 4 within 40 nm |
| `sources` | Where planes come from, see below | adsb.lol |
| `elevation` | Terrain tiles for your horizon | Mapterhorn |
| `map` | Map style, or `null` for no streets | OpenFreeMap |
| `upperAir` | Enable the estimated contrail outlook for home | `false` |
| `history` | What counts as a pass over you and how long passes are kept | 8 km, kept forever |
| `timeZone` | Home's time zone, such as `"Europe/Zurich"`, for the quiet hours and clock times of alerts | the server's own |
| `webPush` | Contact address for alerts to the web app, or `null` for none, see below | a placeholder |
| `apns` | Push key for alerts to a native iPhone app, see below | none |

With `"upperAir": true`, the server requests pressure-level weather from [Open-Meteo](https://open-meteo.com/) for the home coordinates rounded to a 0.25° grid. It never uses the phone's location for this request. A compatible self-hosted forecast endpoint can be configured with `"upperAir": { "url": "https://weather.example/v1/forecast" }`. The estimate assumes humidity relative to liquid water and typical engine efficiency. Actual trails can differ.

## On a desk

A window wide enough for it opens on the map. The sky is for phones.

- Each blue line belongs to a height above sea level. Inside it, a plane that high is above your hills. The further out, the darker the ground.
- A plane in sight from where you stand is filled, one behind a hill is only an outline.
- Choose a plane and its way on is dashed, thick where it is well in sight: above the height under `Count passes from` in the menu, and clear of the hills. It assumes the plane flies straight on.
- `Horizon` is the same moment as you would see it, once round from north to north. Point at a plane on the map or down there and it is marked in both.
- `In sight`, `Heard` and `Flown` choose what lies under the planes. `In sight` is the blue lines.
- `Heard` shows what your antenna hears, and needs a receiver. Amber is where you hear the planes another source had there, blue where you do not. `Times heard` counts only what you hear.
- `Flown` shows where planes have been. The last hour or day are lines, coloured by height: point at one for who it was and when, click to keep it marked. Further back it is a heatmap of how many flights went over each place, for every height or one. From a pass in the Archive, `Show its way on the map` shows that one flight.

Without elevation data there are no lines, and the horizon is flat.

## Where you stand

`location` is home: where the server watches the sky and records the passes. Each phone or browser can stand somewhere else, under Menu, Where you stand:

- Home, the default.
- Here, the device's own position, read again each time you open the app. Phones know it to a few metres. A laptop guesses from Wi-Fi or its connection and is often far off, so the app says when the position is only approximate.
- On the map, or a pasted pair of coordinates or map link.

Your eye height is set per device as well. Near home, within a quarter of `radiusNm`, the planes still come from home's watch and only the view moves. Further away, the server watches that place too while you look at it, at most two such places at once, and records nothing there. Home keeps being watched meanwhile, so the passes over home are still recorded while you are out. Like the compass, your own position needs the app opened over HTTPS.

Contrail is made to run at home on your own network. It has no logins, so do not put it on the open internet as it is.

## Your own receiver

Out of the box the planes come from [adsb.lol](https://adsb.lol). If you run an ADS-B receiver (readsb, tar1090, dump1090-fa, ultrafeeder), add it as a source and Contrail prefers it:

```json
"sources": [
  { "id": "garden", "kind": "readsb", "url": "http://raspberrypi.local:8080", "frames": "tcp://raspberrypi.local:30005" },
  { "id": "adsb.lol", "kind": "adsb-api" }
]
```

Adding the optional `frames` Beast TCP address exposes raw Mode S frames on `GET /api/frames` (only while a client is listening).

### Without a receiver

`bun bench/receiver.js` is one that does not exist: it answers like a Raspberry Pi running readsb, with made-up planes and a made-up antenna that the hills around home get in the way of, serving both HTTP and Beast frames on the next port. Next to it, a second Contrail can run on it:

```sh
bun bench/receiver.js
SIMULATE=http://localhost:8099 PORT=5174 bun start
```

`SIMULATE` takes home and everything else from your `config.json`, but every plane from there. It looks nothing up, sends no alerts, says "Simulated planes" on the page and keeps its data in `simulated/` inside the data directory. A real history is never mixed with it: neither kind opens the other's database, and a source that turns out to be simulated without saying so in the config is refused. `--from live` hears the planes a running Contrail sees instead of made-up ones, `--from recording` those of `bench/record.js`. How loud and how often it hears them is guesswork and says nothing about a real antenna.

### Archive

`Archive` in the web app has every pass the server recorded, up to the latest 20,000: how many when, by aircraft, airline, route, direction, height or hour, as a list to sort and filter, and as CSV or JSON to take away.

### Station

`Station` in the web app shows where the planes come from. The pages about the antenna need a receiver, your own or the made-up one.

- Compare lists every plane as each source has it, before they are merged: how old the position is, how loud the plane is heard, how far apart the sources put it, and whose position Contrail draws.
- Reception unrolls the horizon with your hills in it and shows how much of the traffic your antenna hears there. It counts against the planes another source knew about, so an empty patch of sky does not look like a deaf one. Below it, level against distance.
- Signal shows the raw messages of a plane as they come. Choose one to see its bits and what they say, how an even and an odd position make one place, and how that place becomes a point in your sky. It needs a receiver with a `frames` address.
- Storage shows how much the recorded ways of planes take. There you can keep old ones with fewer points, or delete them. The heatmap keeps their number.
- Health shows contact, message rate, noise and the load of the decoder over time, and says for each gap whether the source failed, was not asked or Contrail was not running.

What Reception and Health look back on is kept in `station.sqlite` next to the main database, the minutes for 90 days. It can be deleted without losing passes or the logbook. The way of every plane goes to `tracks.sqlite`, one track per flight and source, and stays until you delete it on the Storage page. A public source is only asked while somebody has Contrail open, so its tracks have holes. The data is at `GET /api/sources`, `/api/compare`, `/api/reception?days=7`, `/api/health?span=1h`, `/api/tracks?since=`, and for the heatmaps `/api/reception/ground?days=7` and `/api/tracks/heat?days=7`.

## Alerts on the phone

The server can send a push alert before a plane comes over home, in two ways. `push` in `GET /api/config` says which are available, `{ apns, web, vapidPublicKey, alerts }`, and in `alerts` what a new device starts with, which values are allowed and which ones to offer.

- Web push goes to the web app and needs no account. On an iPhone or iPad (iOS 16.4 or later) that is only the app added to the home screen, and everywhere the app has to be opened over HTTPS. The server makes its key pair on first start and keeps it as `vapid.pem` in the data directory, readable by its own user only. Back it up with the database: a new key ends every subscription until the app is opened again.
- APNs goes to a native iPhone app and is off until the server has a push key from a paid Apple developer account.

```json
"webPush": { "contact": "mailto:you@example.com" },
"apns": { "keyFile": "/run/secrets/contrail-apns.p8", "keyId": "ABCDE12345", "teamId": "ABCDE12345", "bundleId": "ch.example.contrail" }
```

`contact` is a `mailto:` or `https:` address the push services could write to if something goes wrong. They see it with every alert. The default is a placeholder. `"webPush": null` switches web push off. `APNS_KEY_FILE`, `APNS_KEY_ID`, `APNS_TEAM_ID` and `APNS_BUNDLE_ID` set the `apns` values from the environment. Keep that key out of the repository.

An alert goes out about four minutes before the plane comes into view, once per pass and device. There is none for a plane that is turning, that is already in sight or that is already in your logbook. Each device sets its own minimum elevation, lead time, quiet hours, aircraft types and most alerts per hour. A new device starts with 20°, 4 minutes, 22:00 to 07:00 in home's time zone, all types and 2 per hour. While a device wants alerts and is outside its quiet hours, home stays watched as if a browser were open, at the usual polling rate. Alerts travel through the push service of the browser maker (Apple, Google, Mozilla or Microsoft). Web push is encrypted for the browser, APNs alerts can be read by Apple. They name the flight and where to look.

In the web app they are switched on under Pass alerts in the menu. Tapping one opens the app at that pass, by the alert's id. Away from home it first asks whether to show the sky over home or to check from where you are.

| Request | What it does |
|---|---|
| `GET /api/passes` | The passes predicted over home, by the same rules as the web app |
| `PUT /api/devices/:id` | Registers a device or changes its settings |
| `DELETE /api/devices/:id` | Forgets it |
| `GET /api/alerts/:id` | The pass an alert was about, for a day, without the device it went to |
| `PUT /api/devices/:id/activities/:passId` | Hands in the update token of a Live Activity |

Like the rest of the API these have no login. Anyone who can reach the server can register a device and get its alerts, so keep it on your own network or tailnet. Push tokens and subscriptions are stored in the data directory and never sent back or logged. The server only posts to the push services named above.

For these predictions the server works out home's horizon itself, once, from about 25 elevation tiles, the first time it is needed. It keeps it as `horizon.json` in the data directory.

## NixOS

The flake ships the package and a module:

```nix
inputs.contrail.url = "github:noaahh/contrail";
# in the host: imports = [ contrail.nixosModules.default ];
services.contrail = {
  enable = true;
  settings.location = { lat = 47.3779; lon = 8.5403; eyeHeightM = 11; };
};
```

It listens on `127.0.0.1:8730` for a reverse proxy. `environmentFile` takes `HOME_LAT` and `HOME_LON` if your location should stay out of the Nix store. `apnsKeyFile` takes the path of the push key as a string, and the service gets it as a systemd credential.

## Develop

`bun run dev` for the dev server, `bun run test` for the tests. `core/` holds what the web app, the server and a phone app share, as plain modules that touch no browser API. `src/` is the web app and `server/` the server. Every setting is in `config.example.json`.

## Credits

Aircraft positions from adsb.lol, routes and photos from adsbdb, elevation from Mapterhorn, map data from OpenStreetMap through OpenFreeMap, airports from OurAirports, stars from the Yale Bright Star Catalogue.

MIT licensed.
