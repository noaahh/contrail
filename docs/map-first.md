# The map first

All five steps are built. The web app opens on the map, and the desktop has no sky any more: it was decided to take it out at once instead of living with both first. It follows from what the two apps are for: the phone answers "where do I look", standing outside. The desk answers "what is going on around me, and what will I get to see".

## Why the map

- At a desk nobody compares the drawn sky with the real one. The phone app does that, and better.
- The sky shows one direction at a time. Most planes are out of the picture, so it needs pointers, a radar disc and a view that turns by itself. The map has everything in it at once.
- Archive, Compare and Reception are all about places around home. They can be layers of a map, and can never be layers of a sky.

What speaks against it: the sky is what sets Contrail apart, and a map alone is a small Flightradar or a second `tar1090`. So a map is only worth it if it knows something they do not.

## What this map knows

It knows your horizon. For every spot around home it can work out how high a plane has to be there for you to see it over the hills. That gives lines on the map, one for each height: inside the 1500 m line even a plane on approach is in sight, outside the 4000 m line only the high ones are.

At the example location a plane at 1500 m comes into sight between 8 and 95 km away depending on the direction, 22 km in the middle case. At 4000 m it is 26 to 195 km. The hills decide this, so it looks different for every home.

From the same calculation:

- A plane in sight from home is drawn solid, one behind a hill hollow. When it comes out from behind the hill, it fills.
- The chosen plane's way ahead is marked where it is well in sight, above the height passes count from, with the times. It uses the same prediction as the passes.
- The same lines are what an antenna at that height could hear at best. With a receiver, what it does hear can be held against them.

## The screen

```text
Map | Archive | Station                              weather
next over you                                        chosen plane
                      the map
                      home in the middle
                                                     layers, timeline, logbook, menu
the horizon, once round: hills, planes, the chosen one's way across
```

- The horizon strip is what stays of the sky. It is the drawing Reception already uses, with the planes of the moment. Point at a plane in one and it lights up in the other. It can be folded away.
- One layer at a time over the live planes: `In sight` (the height lines, the default), `Heard` (your antenna's reception on the ground), `Flown` (where planes have been).
- Choosing a plane works as it does now and carries over to Archive and Station. `Show it in the sky` there becomes `Show it on the map`.

## What happens to the sky

It goes as a destination on the desktop and stays on phones. The web app on a phone is what everyone without the iPhone app has, and web push alerts open it. Deleting it there would take the outdoor part away from them.

So the map does not save code: the sky's drawing stays for as long as phones in the browser do. What it saves is having two main views on the desktop to design for.

With the sky went, on the desktop only: the radar disc, the pointers at the edge, Reset view, the view that watches a plane by itself, Find this plane, landmarks and pointing. The stars, the moon and the light are lost there too, and that is a real loss.

What decides is `src/sky-first.js`: a narrow window or a phone on its side gets the sky, anything else the map. The sky is a view of its own in `src/sky-view.js`, with the same interface as the map, and a desktop never loads it. To have it back, change that one rule.

## Where planes have been

Built. Every plane's way is stored, not only of those that come over (`server/tracks.js`, `core/tracks.js`).

- One track per flight and source, so that what your antenna heard can be drawn apart from what adsb.lol knew.
- Only the points that matter: a new one when it turns, climbs or changes speed. A straight stretch needs two.
- In a file of its own, `tracks.sqlite`, kept for good. The Storage page of the Station compacts or deletes what is older than a time you choose. Nothing is deleted by itself.

`Flown` draws them in place of the height lines, coloured by height, for an hour or a day. For longer spans the lines were a tangle, so it is a heatmap: how many flights went over each square of 1.7 km, for every height or one. The server adds up finished flights by day, and the sums stay when the tracks are deleted. A pass in the Archive shows its own. The chosen live plane shows what is on record of its flight, also from before the page was opened.

Later: how far your antenna follows planes in each direction.

## Order

1. Done: the map opens first, with the height lines, filled and hollow planes, and the chosen plane's time in sight.
2. Done: the horizon strip, and no sky on the desktop.
3. Done: Signal, see [station.md](station.md).
4. Done: the tracks are stored, and `Flown` draws them.
5. Done: `Heard`, your antenna's reception on the ground, in squares of 3.3 km. Amber where it hears what another source had there, blue where it does not. It counts everything the antenna hears, also beyond the radius.

Next: the planes themselves. The feed ends 40 nautical miles from home by default. With an antenna that hears further, the map should show all of it.

## Not doing

Traffic of the whole world, playback of other days, airline schedules, filters for everything. Flightradar and `tar1090` have them, and the Station links to `tar1090`.

## Open

- The lines start at the ridge, which is the honest line. Whether 10° above it would be more useful is to be seen in use. At 10° they are nearly circles where the hills are low.
- Whether the lines are understood with the one sentence above the horizon strip.
