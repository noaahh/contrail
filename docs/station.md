# Station: the web app as a desk for the data

Concept. Built: steps 1 to 4 of the order below, with the pages Compare, Reception, Signal, Health and Storage, and the Archive. The phone app is for standing outside. The web app becomes a tab that stays open: the live sky as today, plus a place to see how the data comes about. The receiver does not exist yet, so everything has to work without it, and the real one has to fit in later by changing a line of `config.json`.

## The idea in one paragraph

We do not mock inside Contrail. We build a fake receiver: a small program of its own that offers the same outputs as the real thing. The real thing is a Raspberry Pi with a radio stick running `readsb`, which serves `aircraft.json` and `stats.json` over HTTP and the raw messages over TCP in the Beast format. Contrail connects to either in the same way. On the day the hardware arrives, the address changes and no code does.

## The backbone

Four levels. A source joins at the highest detail it has, and everything above its level is the same code for all sources.

```text
level          what it is                              adsb.lol   fake receiver   own receiver
1  frame       raw bytes, time, signal level              -            x              x
2  message     one frame decoded into fields              -            x              x
3  aircraft    the state of a plane, once a second        x            x              x
4  Contrail    merged sky, passes, alerts, logbook        x            x              x
```

adsb.lol starts at level 3, because an API only hands out finished states. So it can never fill the raw views. That is not a gap to hide, it is part of the explanation.

Level 3 always comes from `readsb`, or from the fake in its place. We do not build a second tracker out of raw frames: `readsb` has solved error correction and position decoding. Our own decoder works on levels 1 and 2 only and exists to explain a message.

### What a source can do

Each source says what it offers, and the web app asks for that and never for a kind of source:

```js
{ id: 'garden', kind: 'readsb', own: true, can: { frames: true, reception: true, stats: true } }
```

A view whose ability no source has says what it needs. It does not show an empty chart.

`GET /api/sources` gives that, and whether the source is `simulated`.

### How a plane is heard

The aircraft record (`server/aircraft.js`) stays as it is, so the apps get exactly what they got before. How each plane is heard is a list next to it, which also has the planes that send no position:

```js
{ hex: '4b1805', callsign: 'SWR8',
  level: -18.4,       // dBFS, readsb's rssi
  messages: 1204,     // heard from this plane so far
  heardAt, posAt,     // last message, last position or null
  via: 'adsb_icao' }  // sent by the plane itself, or worked out by others (mlat, tisb)
```

Public APIs derived from `readsb` may carry such fields too, but they describe somebody else's antenna. Only a source that is `own` has this list.

## What has to change in the server

- Done: how each plane is heard is kept, with planes that send no position, apart from the list the sky, passes and alerts read.
- Done: the lists from before the merge can be read, so sources can be compared.
- Done: `sources` in the config takes an optional `frames` address (`tcp://raspberrypi.local:30005`) for `kind: "readsb"`, which sets `can.frames` and enables `/api/frames`.
- Done: coverage was one all-time maximum for each of 12 directions. Next to it there is now a grid by direction, height above the horizon and distance, counted per day (`core/reception.js`, `server/station.js`).

One count is one plane at one look, every 15 seconds. Three numbers are kept per cell: heard, known to another source, and both. Only both out of known says how well the antenna does, since a cell without planes would look deaf otherwise.

```json
"sources": [
  { "id": "garden", "kind": "readsb", "url": "http://raspberrypi.local:8080", "frames": "tcp://raspberrypi.local:30005" },
  { "id": "adsb.lol", "kind": "adsb-api" }
]
```

### API

| Request | What it gives |
|---|---|
| `GET /api/sources` | Built. Each source, what it can do, its state and message rate, how many planes it hears |
| `GET /api/reception?days=` | Built. Coverage grid, level against distance, the skyline, for a span of days |
| `GET /api/reception/ground?days=` | Built. The same counts by where on the ground the planes were, for `Heard` on the map. Packed, see `core/heat.js` |
| `GET /api/compare` | Built. Every plane as each source has it, and where it is in the sky |
| `GET /api/health?span=` | Built. Each source over time: requests, failures, planes, message rate, noise, decoder load |
| `GET /api/tracks?since=&until=&src=&hex=&limit=` | Built. The ways planes took, the latest first, at most 10,000. `data` is packed, see `core/tracks.js` |
| `GET /api/tracks/heat?days=&src=` | Built. How many flights went over each square, by height. Packed, see `core/heat.js` |
| `GET /api/tracks/usage?before=` | Built. How much they take, by age, and what is older than `before` |
| `POST /api/tracks/compact` `{ before }`, `DELETE /api/tracks?before=` | Built. Fewer points, or none, for tracks that ended before a time that has to be given. `more: true` means ask again |
| `GET /api/frames?hex=&src=` | Built. Live SSE stream of raw Mode S frames for one plane, or a sample without `hex`, never all of them |
| `GET /api/history?limit=20000&since=` | Built. The passes. The Archive filters, groups and exports them in the page |

## The fake receiver

`bench/receiver.js`, over HTTP and Beast TCP. It has three exchangeable parts.

1. `bench/planes.js` says what is up there. Made-up traffic (`bench/traffic.js`) is the default, since the same seed gives the same sky. A recording (`bench/record.js`) runs in a loop. The live sky comes from a running Contrail's own `/api/aircraft`, without the planes its own receiver heard, or the fake would feed on itself. Asking there counts as looking, so that server keeps polling adsb.lol at its usual pace.
2. `bench/antenna.js` decides what is heard: level falling with distance, nothing from behind the skyline Contrail has already worked out, some messages lost at random, and some aircraft that send no position.
3. The outputs are `aircraft.json` and `stats.json` over HTTP, and Beast binary frames over TCP on the next port (`--beast`). It also answers like a public API that has the same planes a few seconds late and misses a few, so sources can be compared without asking adsb.lol.

`SIMULATE=http://localhost:8099 PORT=5174 bun start` runs a second Contrail on it, with home from the usual config.

### How we know the fake is right

An encoder and a decoder written together can share the same mistake and still agree. So the frames are checked against others:

- the worked examples in the published decoding guide at mode-s.org
- the real `readsb`, which runs without a radio and accepts Beast frames over the network. Our fake frames go in, and its `aircraft.json` has to show the planes we made up

The second check is the important one. It runs the real software chain before there is any hardware, with only the radio missing.

### What it cannot tell us

- How the real antenna performs. The model hides planes behind the skyline, so comparing heard against expected will agree by design. With the fake this tests the page and proves nothing about reception.
- Real noise, reflections, overlapping messages and wrongly corrected bits.
- How many messages arrive at our location.

### Keeping it apart

Simulated data is marked `simulated` from the source up to the page, which says so all the time. It never reaches the real pass history, coverage, logbook or alerts. A simulated server keeps its data in a directory of its own, its database is marked as simulated, and neither kind of server opens the other's. The fake also says in every answer that it is one, and a source that is not marked as simulated in the config refuses it.

## What the web app gets

A new area next to the sky, loaded only when opened. Working name: Station.

| View | adsb.lol only | Fake receiver | Own receiver |
|---|---|---|---|
| Archive: passes by hour, type, route, height, runway | real | no | real, more complete |
| Compare: who hears which plane, and how old it is | no | works | real |
| Reception: range, level, skyline against what is heard | no | works | real |
| Storage: what the tracks take, compact or delete them | real | works | real |
| Signal: one plane from raw bytes to a point in the sky | no | works | real |
| Health: message rate, gaps, load, last contact | in part | works | real |

Signal is the centre of it. You pick a plane and see its frames arrive. Tapping one splits the bytes into their fields. Two position frames, one even and one odd, become a place on the map, that place becomes a direction from home, and the direction is the point in the sky you know from the other view. Each step shows the real numbers of this plane.

Reception is where Contrail has something of its own: it knows the hills around home, so it can show where the antenna should hear and does not.

`tar1090`, which usually comes with `readsb`, already has a good live map and range plots. We link to it and do not copy it.

As everywhere, rules live in `core/` (decoding, geometry, what a value means in words) and drawing in `src/`. The phone app gets nothing new except, later, one line on a plane: heard by your own antenna.

## What we keep

Signal data goes into a second database, `station.sqlite`, and the tracks into a third, `tracks.sqlite`. They are large and replaceable, while the main one is small and precious, so backups stay quick.

| Data | Kept | Rough size |
|---|---|---|
| Passes, sightings, logbook | for good, as today | small |
| Tracks: the way of every plane, per flight and source | for good, until compacted or deleted on the Storage page, built | about 8 bytes a point, 2 points for a straight stretch |
| Coverage grid per day, by direction and on the ground | for good, built | small |
| Flights over each square per day | for good, also when the tracks are deleted, built | about 5 bytes a square, day and source |
| Summary per source and minute | 90 days, built | under 1 MB a day |
| Summary per plane and minute | 90 days, not built, no page needs it yet | about 10 MB a day |
| Raw frames | 1 to 3 days, on the Pi | about 2 GB a day before compression |

A track keeps a point when the plane was more than 30 m beside, 150 m ahead or behind, or 75 ft above or below the straight line between its neighbours. Compacted, that is 250 m, 600 m and 400 ft. A crash loses at most the last minute.

The other sizes are guesses, assuming 80 planes in range on average and 1,000 messages a second. Raw frames stay on the Pi because `readsb` can write them to compressed files itself (`--dump-beast`).

## Order

1. Archive, done. It needs neither hardware nor the fake, and works on passes that are already recorded.
2. Backbone, done: what a source can do, how a plane is heard, the lists before the merge, `/api/sources`. Nothing visible changed.
3. Fake receiver over HTTP, then Compare, Reception and Health, done.
4. Frames: encoder, decoder, Beast over TCP, `/api/frames` and the check against the real `readsb` (`bench/check-readsb.js`), done, and the Signal page (`src/station/Signal.jsx`, `core/trace.js`).
5. Hardware. Change the address, start on a fresh `station.sqlite`, and compare the first days with adsb.lol.

Each step is useful if the next one never comes.

## Privacy

A range plot is centred on home and gives it away, and so do frames and recordings. Recordings stay out of the repository, as they do now, and screenshots for the README come from made-up traffic only.

## Sources

- readsb, fields of `aircraft.json` and `stats.json`: https://github.com/wiedehopf/readsb/blob/dev/README-json.md
- readsb, options for networking (`--net`), Beast in and out, and `--dump-beast`: https://dyn.manpages.debian.org/unstable/readsb/readsb.1.en.html
- Beast format: https://wiki.jetvision.de/wiki/Mode-S_Beast:Data_Output_Formats
- Decoding guide: https://mode-s.org/decode
