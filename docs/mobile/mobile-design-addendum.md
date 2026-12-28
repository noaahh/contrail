# Contrail on iPhone · addendum to revision 3

## Aircraft photos

Assume “images” means the aircraft photos in the web card. The selected record in `core/tracker.js` exposes `photo` as a URL string or nullish value and `metaStatus` for the lookup. The server keeps a separate thumbnail, but the selected record does not expose it. There is no author, licence or photo page field.

- On Sky and Map, place an 80 × 48 pt preview with 10 pt corners immediately before Close or Back, 12 pt from the title block. Centre-crop to fill. Keep name and route together on the left. Make the whole header except Close or Back a single “Flight data” disclosure with a trailing chevron. Tap opens the expanded sheet. Keep the existing action row and sky height.
- In Flight data show the same image below the name and route, before the facts. Use the full inset width (353 pt at reference size), 2:1 frame, radius 16, fit the entire image against the phase tint. Preserve embedded credits. Beneath it, 4 pt gap, secondary 13/18 “Image via {hostname}” using the image URL’s host. This identifies the source only. Never assign authorship to the host, airline or metadata provider.
- No images in the summary, Find, Identify candidates or Logbook. Choosing an Identify result opens the normal selected sheet. A reference photo cannot establish what the plane looks like today.
- Reserve the preview slot while metadata is pending. Use a still tint and small airplane glyph, hidden from accessibility. Load only the selected aircraft after 250 ms of stable selection, immediately on opening Flight data. Share one cached request by HTTPS URL. Discard late results after a selection change. No prefetching nearby planes. Photos load on any connection without being asked for. Ask again after 15 s when the aircraft lookup failed. Never block flight facts or actions. After 8 s or a download failure offer “Retry photo” there only.
- Missing URL after lookup, invalid URL or unavailable metadata removes the preview. Flight data then says “No photo of this aircraft.” in place of the photo and credit. Offline, use cached images only and otherwise omit the area. Keep title and controls anchored. At accessibility sizes or when less than 180 pt remains for text, drop the preview and retain the expanded image. Let text and credit wrap. VoiceOver reads the header once as “{name}, {route}, Flight data, button”. Hide the duplicate preview. Label the expanded image “Photo of {registration}”, falling back to the plane name.

## Moving quickly with Here active

Keep “Moving quickly · positions are approximate”. Test the actual fast-motion flag before the generic pointing eligibility check in both sheet branches and the pointing handler. Here is already active. Never call location setup to resolve speed.

- Chosen plane, Sky or Map. Replace the Find slot with secondary “Flight data”, opening the same expanded sheet. Keep “Spotted it” on the right, amber when available, preserving the existing saved, undo and already-spotted actions. Use equal 52 pt high buttons with a 10 pt gap. Replace steering and countdown copy with “Find resumes when you slow down.” Keep route and current flight facts. Existing lost, ended and offline states take priority.
- Short sheet with no selection. Show a single full-width amber “Sky timeline” with chevron up, 52 pt high. Open Upcoming at the current place with the live aircraft list. Retain the tappable featured name if available, omit the timer and use “Identify resumes when you slow down.” Keep empty, coverage and connection messages when applicable.
- No disabled pointing buttons. Hide Identify in the menu while fast. Exit active pointing, stop taps and retain selection. Apply the same guard to links. Leave the first-run “Use my location” action unchanged. After the existing 10 s below 4 m/s and a fresh observer update, restore normal actions without reopening guidance or dismissing an open detail sheet.

Verify by switching planes during a slow download and by crossing the speed thresholds with each sheet open. No wrong image, repeated permission prompt or displaced sighting action.
