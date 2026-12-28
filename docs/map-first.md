# The map first

Concept, not built. The web app opens on the map, and the sky stops being a place of its own on the desktop. It follows from what the two apps are for: the phone answers "where do I look", standing outside. The desk answers "what is going on around me, and what will I get to see".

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
- The chosen plane's way ahead is marked where it is well up in your sky, with the times: in sight from 2:10 to 4:40. The prediction exists already.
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
- One layer at a time over the live planes: `In sight` (the height lines, the default), `Heard` (your antenna's reception on the ground), `Flown` (where planes have been, from the archive).
- Choosing a plane works as it does now and carries over to Archive and Station. `Show it in the sky` there becomes `Show it on the map`.

## What happens to the sky

It goes as a destination on the desktop and stays on phones. The web app on a phone is what everyone without the iPhone app has, and web push alerts open it. Deleting it there would take the outdoor part away from them.

So the map does not save code: the sky's drawing stays for as long as phones in the browser do. What it saves is having two main views on the desktop to design for.

With the sky go, on the desktop only: the radar disc, the pointers at the edge, Reset view, the view that watches a plane by itself, Find this plane and pointing. The stars, the moon and the light are lost there too. That is a real loss, and the reason to take it out last.

## What it takes

- The height lines come from the horizon the browser already has: a rule in `core/`, worked out once per home, and drawn under the planes.
- The scene in `src/scene.js` holds the planes, the sky and the map together. The planes have to come out of it, so that the map can run without starting a sky.
- `Flown` needs something new on the server. Of a pass only the closest point is kept today, not the way it took. Counting planes per square of ground and day, as Reception does for the sky, is enough and stays small.
- The feed ends 40 nautical miles from home by default. With an antenna that hears further, the map should show all of it.

## Order

1. The map opens first, with the height lines, solid and hollow planes, and the chosen plane's time in sight. The sky stays in the navigation.
2. The horizon strip.
3. Live with it. If the sky is not opened any more, take it out of the desktop navigation.
4. `Heard`, then `Flown`.

Step 1 can be undone by changing which view opens. Nothing is removed before step 3.

## Not doing

Traffic of the whole world, playback of other days, airline schedules, filters for everything. Flightradar and `tar1090` have them, and the Station links to `tar1090`.

## Open

- Whether the lines should start at the ridge or at a height above it that is worth going outside for, such as 10°. The ridge is the honest line, 10° the useful one. The lines at 10° are nearly circles where the hills are low.
- Whether the lines are read without an explanation. A label on the line and one sentence on first sight should do, to be seen in use.
