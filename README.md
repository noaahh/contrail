# Contrail

Your sky, right now.

![The sky at dusk over layered ridgelines, with planes and the moon](docs/screenshots/sky-dusk.png)

Contrail shows the planes over your home as the sky you would see if you stepped outside. Look around, see what is coming, tap a plane to learn what it is and where it is going. Then go out on the balcony and find it.

It started on a balcony in the evening, wondering what was flying over.

## What it does

- Draws your real sky: the colour from the sun, the moon in its phase, the stars where they are, and your own horizon worked out from elevation data.
- Puts every plane at its true bearing and height, with a contrail behind it and its lights on after dusk.
- Says it in plain words: "Iberia A319 in 3:41, from the south west, about halfway up the sky. Madrid bound."
- Tells you what comes next, what passed tonight, and keeps a collection of what you have spotted.
- Has a mode for standing outside with your phone: which way to turn, how far to look up, a countdown.
- Opens a simple live map when you want the overview.

| One plane | Night | Map |
|---|---|---|
| ![A selected plane with its card and its path across the sky](docs/screenshots/plane.png) | ![The night sky with planes drawn as their lights](docs/screenshots/sky-night.png) | ![The live map with planes, their names and the airports](docs/screenshots/map.png) |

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
| `history` | What counts as a pass over you and how long passes are kept | 8 km, kept forever |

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
  { "id": "garden", "kind": "readsb", "url": "http://raspberrypi.local:8080" },
  { "id": "adsb.lol", "kind": "adsb-api" }
]
```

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

It listens on `127.0.0.1:8730` for a reverse proxy. `environmentFile` takes `HOME_LAT` and `HOME_LON` if your location should stay out of the Nix store.

## Develop

`bun run dev` for the dev server, `bun test` for the tests. Every setting is in `config.example.json`.

## Credits

Aircraft positions from adsb.lol, routes and photos from adsbdb, elevation from Mapterhorn, map data from OpenStreetMap through OpenFreeMap, airports from OurAirports, stars from the Yale Bright Star Catalogue.

MIT licensed.
