# Contrail

Your sky, right now.

Contrail is two apps on one server, for people who like watching planes. On a phone it draws the sky as you would see it outside, so you know where to look. At a desk it opens a live map that knows your hills, with `Archive` and `Station` for your own receiver's data, though it works without one.

It started on a balcony in the evening, wondering what was flying over.

![The live map around home with a plane selected, its path ahead, the lines that show how far out planes clear the hills, and the horizon strip below](docs/screenshots/map.png)

## On a phone

The iPhone app and the web app on a phone are built for standing outside. They draw the sky from where you stand, with your real hills, sun, moon and stars, and put each plane where you will find it. Tap one for its route, let the phone guide you to it, and add it to your logbook with `Spotted it`. The iPhone app also turns the sky with the phone and has widgets.

See [`mobile/README.md`](mobile/README.md) to try or build the iPhone app.

| Sky | Find plane | Logbook |
|---|---|---|
| ![The iPhone app showing the dusk sky over layered hills with planes and the next pass](docs/screenshots/app-sky.png) | ![Find plane in the iPhone app, with the plane inside the aiming ring and a button to log it](docs/screenshots/app-plane.png) | ![The logbook in the iPhone app, with counts, filters by type and a ticket for each plane](docs/screenshots/app-logbook.png) |

## At a desk

A wide window opens on the map with the `Horizon` strip unrolled below it. Under the live planes you choose one of three layers. `In sight` shows how far out planes at each height clear your hills. `Heard` shows what your antenna hears of the planes another source knows. `Flown` shows where planes have been, as lines for a day and as a heatmap further back.

`Archive` has every recorded pass over home, to filter, sort and export. `Station` shows where the data comes from, down to the bits of a single radio message. The three pictures below show made-up planes from the simulated receiver.

![The map with the Flown layer, a heatmap of how many flights went over each place](docs/screenshots/flown.png)

![The map with the Heard layer showing where the antenna hears planes compared with another source](docs/screenshots/heard.png)

![The Station Signal page decoding a raw Mode S message into bits, position rulers, distance from home and elevation over the hills](docs/screenshots/signal.png)

## Run it

You need [Bun](https://bun.sh).

```sh
bun install
cp config.example.json config.json   # set your latitude and longitude
bun run build && bun start           # http://localhost:5173
```

No accounts and no API keys. Open it on your phone over your local network and add it to the home screen.

Contrail has no logins and is meant for your home network or tailnet. Do not put it on the open internet.

## Your own receiver

Out of the box the planes come from [adsb.lol](https://adsb.lol). If you run `readsb`, `tar1090`, `dump1090-fa` or `ultrafeeder`, add it to `sources` in `config.json` and Contrail prefers it:

```json
"sources": [
  { "id": "garden", "kind": "readsb", "url": "http://raspberrypi.local:8080", "frames": "tcp://raspberrypi.local:30005" },
  { "id": "adsb.lol", "kind": "adsb-api" }
]
```

Contrail has not been run with a real antenna yet, only with the made-up receiver and a check of its frames against a real `readsb`. Without hardware, `bun bench/receiver.js` and `SIMULATE=http://localhost:8099 PORT=5174 bun start` run a separate instance on made-up planes; see [`docs/receiver.md`](docs/receiver.md).

## More

- [`docs/settings.md`](docs/settings.md) covers `config.json`, environment variables, standing away from home, `upperAir`, the logbook, backups and what leaves the house.
- [`docs/receiver.md`](docs/receiver.md) covers receivers, the simulated receiver, map layers, `Archive`, `Station` and the API.
- [`docs/alerts.md`](docs/alerts.md) covers web push, APNs, the alert API and privacy.
- [`mobile/README.md`](mobile/README.md) covers the iPhone app.

## NixOS

The flake ships the package and a NixOS module:

```nix
inputs.contrail.url = "github:noaahh/contrail";
# in the host: imports = [ contrail.nixosModules.default ];
services.contrail = {
  enable = true;
  settings.location = { lat = 47.3779; lon = 8.5403; eyeHeightM = 11; };
};
```

It listens on `127.0.0.1:8730` for a reverse proxy. See [`docs/settings.md`](docs/settings.md) for `environmentFile` and `apnsKeyFile`.

## Develop

Run `bun run dev` for the dev server and `bun run test` for the tests. `core/` holds the code shared by the web app (`src/`), the server (`server/`) and the iPhone app (`mobile/`).

## Credits

Aircraft positions from adsb.lol, routes and photos from adsbdb, elevation from Mapterhorn, map data from OpenStreetMap through OpenFreeMap, airports from OurAirports, airport weather from aviationweather.gov, and stars from the Yale Bright Star Catalogue.

MIT licensed.
