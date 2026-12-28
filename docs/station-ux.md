# Contrail at the desk

What was built differs from this in four ways, decided when it met real numbers:

- The map keeps the whole window, and the sky is only on phones, see [map-first.md](map-first.md). The navigation sits in its corner, above the next pass, and there is no rail.
- Compare is a dense table of every plane, with the chosen one beside it.
- Reception shows the share of known planes that were heard, not a bare count, and puts the planes of this moment on top.
- Signal shows all of it on one page: the message as bits, the two rulers of a pair, the way from home and the spot in the sky. With nothing chosen it shows a position that changes every five seconds.

Open [the study](station-mockup.html), choose a plane and press Trace this plane. Try a position, then Identity. Change the source menu to adsb.lol only. The menu switches fictional scenarios for review only. The study loops example rows and illustrates the steps without decoding bytes or calculating positions.

## One sky, one selection

Open on the familiar sky at Home. Keep the sky large enough to recognise the ridge from the window. A narrow rail replaces the floating flight card. With nothing selected, lead with the next worthwhile pass, countdown, compass direction and whether the plane will still catch the sun. Below it list nearby planes by time to closest approach. Selecting one pins its route, elevation, range, winning source and position age. Keep the next pass visible beneath the scene.

Sky and Map share the rail. Keep the north-up map, range rings, view wedge and tile-free fallback. The radar disc becomes a compact Map shortcut. Archive opens recorded passes. Station opens Signal for the selection, or Compare to pick a plane when available. Load each area on entry. Link out to a configured local `tar1090` for full traffic maps.

Carry the aircraft address and encounter through navigation, with a separate source choice in Signal. Show the callsign for recognition. Restore cameras, scroll, filters and held frames on Back. Archive offers “Passes by this aircraft” explicitly. Opening an old pass shows its recorded snapshot, never today's trace. A departed plane stays pinned with its last time until dismissed. A plane heard without a position can be inspected but has no sky or map marker.

The quiet tab answers “What will cross my window?” and “Did my antenna hear it?” Keep source freshness visible. Update the tab title by minute with the next pass or a stale warning. Never turn the camera, rotate selections or open a panel unattended. Stop hidden drawing and frame subscriptions, mark the break and fetch fresh state on return. Keep speech and Web Push opt-in.

Use the four solar palettes in `core/theme.js`, layered hills and one amber action as on iPhone. Keep data on opaque sheets, with tabular numbers, local dates and explicit units. Use glass only over scenery. Mark selection with a rule as well as colour. Give plots a table equivalent. Keep focus on the chosen control and announce connection changes, never every message.

## Signal

What did this plane send, and why is it there in my sky?

1. Give a third of the width to one receiver's frame stream. A frame is the bytes heard at one instant. Show time to milliseconds, signal level and message kind. With no selection label the stream Sample. Selecting a row holds the list and snapshot while a bounded buffer continues. Hold on keyboard entry too. Resume jumps to newest and reports discarded rows.
2. Use the rest for one message. Explain that Mode S is the radio format and ADS-B lets a plane broadcast information about itself. Group an ADS-B frame into format, aircraft address, payload and error check. Selecting a group highlights the corresponding bits and gives a sentence about their purpose. Expand once for bit offsets, raw integers, units, parity status and copyable hex. Remember that choice. For unknown formats keep the bytes and say what could not be decoded.
3. Start with a position if one exists. A compact position repeats on a grid. For a global airborne position, highlight an even and odd message from this aircraft within 10 seconds. Show both times and grid fractions. Pair overlays the two grids and marks their common solution on a small map. Explain missing, stale or incompatible pairs beside the selected row. Identity and velocity messages answer different questions and link back to a position.
4. Keep the explanatory pair separate from the timestamped aircraft state supplied by `readsb`. Never claim that the tracker used those exact frames. Show coordinates, altitude reference, position age and origin. If another source won the merge, show both positions and label which Contrail drew. A valid tracker position can exist without a visible pair.
5. Put a matching sky crop beside the map. Draw the line from Home and label bearing and ground distance. Show how height above Home and distance determine elevation. Mark the local ridge and say when it hides the plane. Open Sky returns to live time explicitly. Do not promise historical frame playback from a live endpoint.

## Other questions

| View | Reading and interaction |
| --- | --- |
| Archive | When do planes pass here? Start with today in home time. Hourly bars expose peaks and gaps. Brush a span to filter a compact sortable pass list. Switch to ranked bars for route, type or runway and bins for height. Keep unknowns, partial days and recording gaps distinct. Open the existing pass plot and snapshot from a row. Export the filtered rows as CSV or JSON. |
| Compare | Who has this aircraft now? Align pre-merge rows by address with one column per source. Display message age separately from position age, mark the winner and distinguish unheard from heard without coordinates. Sort by disagreement or filter to one source only. Freeze ordering while focused. Select a cell for source details and Signal. |
| Reception | Where above the ridge do we hear little? Unroll the horizon left to right by bearing, with elevation vertically and the skyline over daily grid counts. This matches the sky and exposes low gaps. Filter by days and distance band. Select a sector to inspect counts and a binned signal-versus-distance plot with sample sizes. Show unsampled cells separately. Sparse traffic alone cannot prove an antenna blind spot. |
| Health | Did traffic stop or did the feed fail? Show contact age and polling errors by source. Align message rate and decoder CPU on separate time plots so outages line up. Leave breaks for missing samples. Inspect an interval for exact values. Label session-only trends and restart them after reload unless history exists. |

## Honest states

Gate each section by capabilities. Once shipped, explain a missing capability in place of its chart.

- With only adsb.lol, keep Archive and feed health. Begin Signal at the finished state. No local signal, frame stream or inference about the home antenna.
- For simulation, pin a striped Simulated label in the header and repeat it on detached plots, copied values and the tab title. Explain the built-in terrain model on Reception. Keep real history, logbook, alerts and exports isolated. No real Archive in this mode.
- With hardware, name the receiver and show local measurements only for own sources. If frames fail separately, keep HTTP state visible with its own timestamp.
- On loss of contact, stop the stream and age the last sample. Keep dated coverage. Show any public fallback by name. Without fresh positions, stop drawing live planes. On recovery retain a held selection and offer Resume.
- For a new station show collection start, sample counts and the first usable interval. Use counts before drawing trends. Never draw zero bars for time before collection.

## What moves

Keep upcoming passes and Light & sky in the rail, with weather and contrail forecasts behind a disclosure. Move Tonight's history into Archive. Keep sightings, sessions, places and collection in Logbook, separate from automatic passes. Keep Menu for settings, alerts, landmarks, viewpoint and about. Move receiver diagnostics to Health. Remove Outside and pointing instructions from desktop. Keep existing phone web fallback and alert links. Station always measures from Home, even when browsing another place.

At 1024 px keep a 300 px stream, compact controls and vertical scrolling. On tablet stack the scene above the list and use a short frame list above detail. On phones show the next pass, selected aircraft and source first, then single-column detail. Scroll wide tables locally and keep the simulation label visible. Leave outdoor guidance to the native experience.

## Shipping

1. Add Archive beside Sky and Map using existing passes. Keep today's timeline useful independently.
2. Introduce source capabilities and pre-merge data without changing the interface.
3. Open Station on Compare with HTTP simulation, Reception and Health. Add persistent simulation marking before showing any simulated data.
4. Add Signal and Trace this plane once frame checks pass. Introduce the public state explanation at the same time.
5. Switch the configured address and begin fresh hardware coverage. Compare against adsb.lol from day one.

## Open questions

- Should a pinned aircraft survive a page reload, or only navigation within the tab?
- What does one coverage count represent, and can we distinguish no traffic from no recording for each interval?
- Can the tracker expose the exact position timestamp and altitude reference needed to explain differences between the held frame and the merged sky?
