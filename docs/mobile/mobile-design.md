# Contrail on iPhone

Open to the sky at home. See one reason to go out, point the phone, put it down. No tabs, launch dashboard, camera, Watch, synthesized narration or account. Portrait. All places and flights in the examples are illustrative.

## What ships

The first build works with the private server and no paid Apple account. The installed web app handles Web Push. Native has no notification request, token registration, alerts controls or background polling. Find starts a local Live Activity where available. Widgets require a signed extension and working data sharing. Verify provisioning separately. The app must run without either extension. Never advertise an unavailable surface.

One navigation stack contains Connect (only without a verified server) and Sky. Sky owns one persistent bottom sheet, either a summary, a selected plane or a large list. Find replaces its controls in place. The top right menu opens Upcoming, Logbook or Settings. The latter two are large native sheets with Done. One sheet presentation at a time. Restore the underlying selection, scroll and view on dismissal. No nested hamburger screens.

Upcoming is the entire native timeline. Logbook is the personal history. Keep recorded but unseen passes, day and hour searches, route diagrams, type statistics, map, receiver, airports, weather, contrail forecast, light tables, landmark editing and alternate viewpoints on the web. They answer research questions and would displace the sky. No MapLibre dependency in this release. No automatic idle sweep or radar disc. A stationary horizon lets you compare the view with the real skyline.

## Measurement and materials

Reference 393 × 852 pt, top safe inset 59, bottom 34. Use actual insets. Background fills all bounds. Controls begin 8 below the safe top. Horizontal margins 16, sheet content 20, vertical rhythm 4, 8, 12, 16, 20, 24, 32. Native grabber 36 × 5 at y 8 within the sheet. Top corners 26, fields and buttons 16, groups 18, pills half height. Buttons 52 high, gap 10, icon controls 44 square, glyph 19 medium. Light status bar with a 110 high dark fade over bright sky. System owns Island, clock and widget chrome.

Use the shared theme at home solar altitude. Columns are phase, lower bound, glass at 84%, panel at 95%, opaque sheet, primary, secondary, background.

|Phase|From|Glass|Panel|Sheet|Ink|Soft|Page|
|---|---|---|---|---|---|---|---|
|Day|6°|#101E34|#0E1C30|#101E33|#F5F8FC|#D3DCEA|#1C3150|
|Golden|−4°|#261916|#221614|#241816|#FBF6F1|#E6D5C6|#2A1C1A|
|Dusk|−12°|#16142C|#141228|#16142B|#F5F3FB|#CDC9E2|#14122A|
|Night|below −12°|#0A0E18|#0A0E18|#0C101B|#F3F5F9|#C3CCDA|#05070D|

Amber #FFC46B, ink on amber #1B2233. One filled primary per surface. Physical navigation lights retain their actual colours. Glass only under floating controls, native regular blur beneath tint. Sheet opaque, hairline ink 16%, secondary fill ink 9%. No bright white flash on launch. Use night until home is known. Crossfade phase 800 ms. The shader follows solar position continuously.

Space Grotesk 600 for display 32/38, heading 24/30, row title 20/25. Inter 400 body 17/23, supporting 15/20, caption 13/18, Inter 600 actions 17/22 and labels 15/20. Tabular timers 22/28 semibold. Sentence case. System fonts on system surfaces. Symbols use ellipsis, location.north.fill, chevron.up, xmark, scope, checkmark, checkmark.circle.fill, airplane, book.closed, clock, gearshape, arrow.clockwise, wifi.slash, bell, and arrow.up rotated toward the target. No emoji.

Use native sheet and navigation springs. Custom settling 280 ms cubic-bezier(.2,.8,.2,1), opacity 150 ms ease-out, touch highlight immediately at 0.86 opacity, release 100 ms. Never animate digits vertically. Keep continuous motion on the UI thread.

## Connect and permissions

Full screen night sky with faint stars and a generic ridge only here. At safe top + 64, inset 24, airplane 32 amber, gap 20, “Contrail”, gap 8, “See the sky over your home.” At 32 below, “Server address”, gap 8, 52 high URL field, placeholder “https://contrail.example.ts.net”, gap 8, “Connect to your tailnet first. Your server supplies the view from home.” Gap 24, full width “Connect”. URL keyboard, paste, clear, no autocorrect, Return submits. Scroll above keyboard. Trim and normalize trailing slash, require HTTPS and a host. Empty disables. Invalid “Enter an HTTPS address.” While checking configuration and compatibility show “Connecting…” with spinner. Timeout or network failure “Can’t reach Contrail. Check your tailnet and the address.” Invalid server “This server doesn’t support the iPhone app.” Keep input and “Try again”. Save only after success, fade to Sky. An empty aircraft feed is a successful connection.

No launch permission prompts. On first Find, show a content sized native sheet, padding 20, title “Point your phone”, body “Hold your phone upright, with the screen facing you. Contrail uses motion and compass readings to guide you. Taps get closer together as you turn toward the plane.” Actions “Use compass” and “Use directions only”, stacked 52. The latter persists. Request motion access if required, then foreground location only if needed for true north. Purpose strings “Contrail uses motion to follow where you point your phone.” and “Contrail uses your location to find true north. Your sky stays set to home.” No precise or background request. Never upload device coordinates. iOS owns prompt titles and buttons. A denial stops further prompts. Use manual guidance if true north cannot be obtained. No separate invented compass permission. Live Activity authorization is system managed. Never block Find on it.

## Sky

At top centre place a 44 high glass bearing pill, e.g. “South west”, with a north needle, accessible name “Facing south west, 225 degrees”. Tap to recentre. At right inset 16 place circular ellipsis, “Menu”. No permanent weather or app name. Status messages occupy a single glass strip 12 below this row, inset 16, padded 12. Show the most actionable problem first.

Draw home stars, moon phase and terrain with depth layers and blocked sectors, projected using the same view as the aircraft. Thin fading observed trails, illuminated silhouettes by day and navigation lights at night. Plane body 16 to 22, minimum hit area 44. Only the featured plane has a resting label, 13 on glass with 8 × 4 padding, 10 below. Never label over a control. Other labels appear on selection. A selected visible aircraft gets a 34 amber ring, 2 stroke, observed path solid and projected segment dashed 5/6, 1.5 wide fading to zero by five minutes. Clip behind terrain. No prediction while turning. A hidden target has no painted aircraft through a hill.

Start facing the featured aircraft if visible, otherwise the opening direction, otherwise last manually saved bearing or south. Vertical field 86°, centred 23° above the horizon in the uncovered area, adjust to keep a visible target inside 40 padding. Drag the scene with the finger, 6 pt slop, map through inverse projection, wrap north, clamp centre pitch −8° to 90°. Release decays velocity by 0.998 per ms, stop below 5 pt/s or at 600 ms. Touch stops inertia immediately. Pinch around the point between fingers, vertical field 32° to 105°, no rotation. Tap within 250 ms and 6 pt selects nearest projected plane, tie goes to nearer aircraft. Tap empty sky dismisses selection. After manual movement show “Recentre” with scope at left 16, 12 above sheet. It and the bearing pill reset zoom and frame selection or featured pass. No automatic return. Offscreen selection shows one 44 high arrow at the inset edge, tap to reframe.

Sheet heights include bottom inset B. The sky remains touchable above the two lower detents without dimming. Keep a single canvas and sheet mounted. Interpolate the projection centre with actual sheet translation, preserving the world point at the visible centre. On selection ease once to frame that plane, then follow until a drag. Close restores prior view unless the user moved it. Large covers to safe top + 8, pauses drawing and sensors, preserves feed. Drag handle or tap summary text to open Upcoming, down or Done restores prior detent. A downward swipe on selection closes to summary. Direct selection from Upcoming returns to that list via “Back” in place of close. Scroll content before collapsing when offset is positive.

- Summary height 156 + B. At y 24, “Iberia A319” left and amber “in 3:41” right, heading. At y 58, “From the south west · halfway up” in supporting type. At y 92, “Upcoming” with chevron and filled “Find plane”, equal widths. Use stable shared recommendation, otherwise earliest qualifying window. While a pass is open show “Look now” and current direction. No automatic target change after selection.
- Selected height 252 + B. At y 24 heading and close. At 60 “Madrid to Zurich · IB631”, at 88 hairline, at 104 “Look south west, about halfway up the sky.”, at 154 “Moving right · 38° up” and at 188 equal “Find plane” and “Spotted it” with checkmark. Before opening use “In 3:41, look south west, about halfway up the sky.” and the shared recommendation reason below. Omit unknown facts, use known endpoint “To Zurich” or “From Madrid”, then callsign or registration or “Route unknown”. Name via shared words, finally “Unknown aircraft”. No raw hex. Hidden but predictable selection frames opening above ridge.
- Upcoming has a 56 header “Upcoming” and Done, then “Times are estimates. Planes can turn.” Rows minimum 80, 20 inset, 12 vertical, name and opening time, next line direction and height, one optional recommendation reason in amber. Sort open first then opening, stable during touch. Include all currently visible planes after predictions under “Also in the sky”, without duplicates, for nonvisual selection. Tap selects. Pull to refresh. Loading “Checking the sky…”, empty “No passes coming up.” Keep visible planes selectable.

## Time and data rules

Use the server home clock and absolute instants, correcting device skew. Use the same window and threshold as the originating alert. Opening equals fix time plus window.start seconds. Sample the same track at start for direction and height. The window bearing and elevation are for best, never substitute them for opening. Use shared eight direction and height words. Once open, use the live vector. Above 70° lead with “Look almost straight overhead.” Avoid unstable compass words at zenith. Never infer visibility from sunlight alone.

Use “in 3:41” at 5 minutes or less for a stable track, “in about 8 min” farther out, “Look now” only with fresh confirmation. Recompute from absolute dates on resume. No negative timer. Keep the same pass identity across revisions, including flight identity and encounter time, never resolve by hex alone. A stale link must never guide to a new flight.

Apply the following overrides everywhere in Sky, Upcoming, selection and Find. Status replaces the time and supporting line. Preserve Done, menu and log access. Suppress invalid actions instead of leaving dead buttons.

|Condition|Copy and behaviour|
|---|---|
|Initial feed|“Checking the sky…” No timer or Find. After 8 s show Retry.|
|No window|“Nothing coming over yet” / “Tap a plane or check back later.” Only Upcoming. If no aircraft at all use “The sky is quiet.”|
|Horizon loading or failed|“Loading the hills…” then “Horizon unavailable. Heights are estimates.” Use flat fallback, no claims of clearance or lock until terrain is verified.|
|Turning|“Turning · timing uncertain” / “Watch the sky to the west.” Use latest direction. Remove future marker and timer. Live visible guidance continues. Restore estimates after two stable fixes.|
|Behind terrain or blocked|“Behind the hills” or “Blocked from home”. With a valid opening show “Look south west in 3:41.” Guide toward the opening with a hollow marker only. Otherwise “No clear view predicted.” No Find or lock.|
|Leaving|“Moving away” while visible. After window closes “That pass has ended.” Keep Spotted it for a known pass and “Back to sky”.|
|Missing target while feed fresh|“Lost track of Iberia A319” / “Last seen at 20:38.” Remove marker, pulses and prediction. Reacquire only same encounter. After 60 s offer “Back to sky”. Never auto-skip. Unknown expired link “That pass is over.” / “See what’s coming next.” with Upcoming.|
|Feed or fix older than 15 s|“Updates delayed · 20:38” using last good time. Freeze, dim and remove prediction, stop guidance. A single stale target uses lost state.|
|Network unavailable or 60 s without feed|“Offline · last update 20:38” / “Check your tailnet.” with Retry. Remove aircraft and forthcoming rows, retain cached terrain and pinned identity. Without cache show “Connect to load your sky.” Background retry at 2, 5, 15 then 30 s while active, immediately on foreground or network recovery. Refresh before resuming guidance.|
|Render failure|“The sky couldn’t load.” Retry and Upcoming still work. Find uses text directions.|

## Find

Pin the encounter on entry. Hide the sheet, other planes, labels, trails, menu and bearing. Retain the same sky. Centre the optical axis at screen centre, vertical field 86°. At safe top + 8 a centred glass pill “Iberia A319 · Look now” or “Iberia A319 · in 3:41”. At bottom inset B + 12, margins 16, glass panel radius 26, padding 16. Heading 24/30, gap 4, supporting 15/20, gap 16, 52 high row with 88 wide “Done” and filled “Spotted it” spanning the rest. No reach to the top required. Keep screen awake while actively guiding, release on background, Done or spotting. Done restores the prior view. Reopening from Activity returns to this exact pass after refresh.

Hold upright with screen toward you. Animate from saved orientation to the rear-axis true heading and tilt on first reliable pose. Use fused attitude quaternion at display cadence, time constant 80 ms, retain roll for projection. Never use flat compass heading as the camera vector. A phone lying flat shows “Raise your phone” / “Point the back toward the sky.” Start guidance when rear pitch exceeds −15° for 300 ms. Stop below −30°. Do not require a second tap on raising. No automatic sensor use outside Find.

Two opposing 1.5 pt white arcs on a 68 circle and a 4 pt centre dot mark aim. Give each a dark 2 pt under-stroke. During search project a 32 amber arrow on a radius of 76 around centre toward target, or replace with the ring around the actual plane when closer than that radius. The arrow remains visible when target is offscreen. Largest tangent error first, “Turn right”, “Turn left”, “Tilt up” or “Tilt down”, then “South west · halfway up”. Change axis only when the other dominates by 4°. Near overhead use tilt and projected arrow, suppress unstable left/right. At exact antipode choose right until direction resolves. A future opening is a hollow dashed ring with “Starts here in 3:41”, never a second aircraft. When aligned early say “Watch here” / “Expected at 20:42 · south west”. Once visible inside threshold use “Look up here” / “Moving right · halfway up”. Amber arcs settle, arrow disappears. No precision claim or automatic sighting.

Drag or pinch in Find immediately stops pulses and sensor control, keeps current projection and exposes “Follow phone” 12 above panel. Manual sky behaves as in Sky. Only that button returns to sensors. Tap another plane never switches target. “Directions only” uses a static target-framed sky and “Face south west” / “Look about halfway up the sky.” No reticle, lock or pulses. Re-enable in Settings.

### Touch language

Use angular separation acos(clamp(dot(unit rear axis, unit aim), −1, 1)) in degrees. Smooth over 100 ms. Use native timestamps and one cancellable deadline, never queue missed beats. Via expo-haptics use ImpactFeedbackStyle.Light for all approach taps. Crossing a band requires 2° hysteresis.

|Error|Spacing|
|---|---|
|Over 90°|1,600 ms|
|Over 45° through 90°|1,100 ms|
|Over 25° through 45°|700 ms|
|Over 15° through 25°|440 ms|
|Over 10° through 15°|260 ms|
|10° or less|Hold for 350 ms then one Medium and one Light 140 ms later, then quiet|

Exit lock beyond 15° for 400 ms. Require 2 s between confirmations. For future directions stop at 15° with no double tap. Never pulse for rough predictions beyond five minutes. A sweep that slows the taps means reverse direction. Hold the phone steady at the double tap and look along its top edge. One successful local save gives one Success notification haptic and changes the button to “Spotted · Undo”. Stop guidance, retain the unobstructed view and Done. Undo resumes only if valid. Respect system haptic suppression, no substitute sound.

Require absolute heading with valid accuracy ≤15°, fresh pose within 500 ms and agreement with gyro rotation. Invalidate immediately on unreliable classification, missing north, or heading jump >25° in 250 ms without corresponding rotation. “Compass uncertain” / “Step away from metal. Face south west.” Freeze camera, show manual cues, stop all pulses, clear lock. Resume after 2 s stable if still following. A steady magnetic bias may be undetectable. If denied show “Compass off” / “Face south west and look halfway up.” with “Open Settings” above panel only when authorization can change. Accurate tilt alone never produces lock. Use cached sighting action even when tracking stops.

In sun use opaque panel, outlined marks and full ink. At night minimize filled area after lock by fading the pill and arcs to 65% after 3 s, retain legible panel and button, restore on movement or touch. Never adjust device brightness.

## Logbook and Settings

Logbook header 56, title and Done. Scroll sessions newest first with shared 45 minute gap, heading “Today · 20:15 to 20:44” or a single time, 24 before each group. Rows min 72 with 20 inset, name and time, route and registration below. Pending rows have “Waiting to sync”. No drill-down. Swipe or accessible action “Remove” asks “Remove this sighting?” with Remove and Cancel. Loading “Opening logbook…”, empty “No sightings yet.” / “Tap Spotted it when you see a plane.” Offline banner “Offline · showing saved sightings.” Without cache “Connect to load your logbook.” Failure “Couldn’t load sightings.” Retry. Keep local rows in every state.

On tap persist a unique sighting ID and snapshot locally before success. Reuse shared one-hour encounter and compatible flight rules, reconcile server IDs, never duplicate on retry. Undo only the current mark. Previously logged shows “Already spotted” with link to Logbook. Offline confirmation “Saved on this phone. Will sync when connected.” Cancel unsent additions on undo, otherwise queue deletion. Storage failure “Couldn’t save. Try again.” Preserve original time and identity on retry. Sync on connection and resume. Partition caches and queues by server.

Settings uses the same header and inset grouped rows 52 high, padding 16, 24 between groups. “Finding planes” contains “Follow phone” (ask on first Find, then remember), “Guidance taps” (on), “Count passes from” (20° default, 0°, 10°, 20°, 30°, 45°, shared web semantics). Footer “Lower planes can hide behind trees and roofs.” “Connection” contains “Server address” and hostname, tap reuses Connect with Cancel and “Save”. If pending, “Sightings will sync when you reconnect to this server.” Never clear pending data. Offline changes to local settings apply immediately. No theme, units, voice, manual calibration, widget, location or refresh toggles. No reference to web alerts in native. It cannot inspect another app’s subscription.

## Live Activity and widgets

Build pure SwiftUI layouts via @expo/ui and expo-widgets. Pass immutable strings, absolute dates and encounter URL from the app. No hooks, network, per-second JS or sensor data inside layouts. Use bounded system timer interval from creation to opening, counts down and stops at zero. Use staleDate at opening, read stale context, and include the absolute opening time even without stale rendering. See [Expo SDK 59 widgets](https://docs.expo.dev/versions/v59.0.0/sdk/widgets.md). If a bridge lacks stale context, retain “Est. 20:42” and bounded zero, never switch to a live claim.

Start one local Activity on entering Find with a verified stable future opening within 5 minutes. If farther away wait while foregrounded. None for already visible, turning, hidden without a clear window, lost, offline or denied. Locking phone preserves it. While foregrounded update on a direction sector change or ≥30 s revision. End immediately on Done, replacement, sighting, cancellation, lost feed, turn or confirmed opening. Reconcile all activities on launch and resume. While suspended no correction or guaranteed dismissal is possible. Staleness is not dismissal. Expired presentation remains until app ends it, user dismisses or iOS removes it. No count-up, “now” or moving pointer from a frozen estimate.

|Surface|Before opening|Stale|
|---|---|---|
|Lock screen, 16 padding, 12 gap|airplane and “Iberia A319” leading, amber “3:41” trailing, “South west · halfway up”, “Est. 20:42 · Open to check”|“Iberia A319” / “Estimated for 20:42” / “Open to check”|
|Compact|airplane and “SW” leading, “3:41” trailing|airplane and “20:42”|
|Minimal|“SW”|airplane|
|Expanded|leading airplane and “Iberia A319”, trailing “3:41”, bottom “South west · halfway up” then “Est. 20:42 · Open to check”|same as lock stale|

Tap anywhere to refresh and Find, lost or expired links use Sky overrides. Never mark from lock screen. Respect system privacy redaction with “Contrail” and airplane only.

Widgets show a dated snapshot. Home small 16 inset “Next at home”, “20:42”, “Iberia A319”, “SW · halfway up”, “As of 20:38”. Medium uses same left column, full direction and “Madrid to Zurich” right. Lock rectangular three lines “Est. 20:42 · SW”, “Iberia A319”, “As of 20:38”. Inline “Est. 20:42 · SW”. No circular family. Monochrome on lock, theme sheet on Home, support tinted rendering. Never show a live position or ticking time. For >5 minutes prefix “Around”, omit turning targets. Supply timeline entries at opening and expiry replacing forecast with “Check the sky” / “Last estimate 20:42”, then “Open Contrail” / “Updated 20:38”. Include day for cross-midnight. Refresh opportunistically from app. Delayed timelines must still read as estimates. Empty “No passes forecast” plus as-of, stale or failed “Open to refresh”, offline “Offline · 20:38”, unconfigured “Connect Contrail”, placeholder redacted shapes. Inline uses first phrase only. Forecast tap opens selection after revalidation, other taps open Sky or Connect.

## Pass alerts

Web Push ships first. Native push is a second tier gated on both signed build capability and server support. Only then add “Pass alerts” to native Settings with the web controls below, same defaults and confirmation. No automatic enrollment. Native permission copy “Allow Contrail to tell you when a plane is worth stepping outside for.” Then “Continue” requests notifications, “Not now” cancels. Denial “Notifications are off for Contrail.” and Open Settings. In this tier only, start an Activity remotely for an eligible pass if supported, silently alongside a single audible alert. Send at most one material correction (sector change or ≥30 s shift) then end at opening or invalidate immediately on turn, loss or cancellation. Never start a second local copy.

Shared delivery uses recommendation reason, visibility, threshold, type filter, quiet hours and rolling cap. One alert per encounter, never for a turning, blocked throughout, stale or already logged pass. Target window opening, suppress late delivery after opening. Title “{name} in about {rounded minutes} min”, under a minute “{name} in under a minute”. Body opening cue then one reason or destination. Use “May pass around 20:48” beyond 5 minutes. Prefer two short sentences, no coordinates, countdown seconds, codes alone or certainty of seeing it. Examples, title / body:

1. “Iberia A319 in about 4 min” / “Look south west, halfway up. Madrid bound.”
2. “Swiss A330 in about 3 min” / “Look east, low in the sky. A new type for you.”
3. “Edelweiss A350 in about 4 min” / “Look north west, high in the sky. Rare over home.”
4. “Lufthansa A320 in under a minute” / “Look west, low in the sky. Heading to Munich.”
5. “Emirates A380 in about 2 min” / “Look almost straight overhead. You’ve seen this plane before.”
6. “KLM 737 · May pass around 20:48” / “Look north, halfway up. Its path may change.”

Web adds no Island, background refresh promise, custom action or native deep link to the notification. Use encounter tag and expiry, store a minimal snapshot with the click target, respect OS preview settings. Never include a private server address in visible text.

## Web on phones

Keep the existing sky, phone drawer, Outside, map and archive. Beyond the drag and snap fixes already underway, add only alerts and the handoff below. No install banner on the sky.

In phone and desktop Menu insert Section id alerts, Eyebrow “Pass alerts”, immediately after Right now and before Where you stand. Use existing Panel width and scroll, 32 px between sections, 12 after eyebrow, 4 between rows. Existing Switch “Alert me on this device”, hint “Only for passes worth stepping outside for.” Label 15, hint 13 soft, amber 48 × 28 track. Body 14 soft, outline Button 44 high radius 12. Show one state below the heading in this precedence:

- Checking “Checking alerts…” No request. If offline “Connect to your tailnet to change alerts.” Retry. Keep saved preferences read-only.
- No server capability “This server doesn’t offer pass alerts.” No controls.
- iPhone browser outside standalone, before checking push APIs, “Add Contrail to your Home Screen” followed by “1. Open this page in Safari.” “2. Tap Share, then Add to Home Screen.” “3. Keep Open as Web App on if shown, then tap Add.” “4. Open Contrail from your Home Screen. Go to Menu, then Pass alerts.” No permission or fake install button.
- Unsupported “This browser can’t receive pass alerts.” For insecure origin “Open Contrail over HTTPS to receive alerts.”
- Denied “Notifications are off for Contrail.” On iPhone “In Settings, open Notifications, choose Contrail and allow notifications.” Desktop “Allow notifications in this site’s browser settings.” Recheck on focus.
- Off or unasked show switch off. Turning on reveals inline “Allow Contrail to send a notification a few minutes before a good pass over home.” Buttons “Continue” and “Not now”. Request permission directly inside Continue click, once only. Dismissal returns off. Already granted skips prompt. Pending “Turning on…” until subscription and server confirmation.
- On show checked switch and following controls. Turning off disables delivery for this destination immediately on server acknowledgement, leaves preferences intact. Failed mutation restores confirmed value, “Couldn’t save changes.” Retry.
- Previously enabled but subscription missing or rejected “This device stopped receiving alerts.” Outline “Reconnect alerts” renews on tap using same consent rules and retains preferences. Distinguish intentional off and transferred subscriptions from failure.

Rows min 48, left label and right native select in current tinted border style. “Alert me” defaults “4 min before”, values 1, 2, 3, 4, 5, 10 minutes. “Minimum height” defaults “20° up”, same choices as Sky. “Quiet hours” Switch on, reveals “From” 22:00 and “Until” 07:00 time inputs in home time, overnight supported, equal times invalid “Choose different times.” “Aircraft types” defaults “All types”, edit inline comma-separated ICAO types, placeholder “A319, A359”, trim and uppercase, empty means all, “Use aircraft type codes.” on invalid input. “At most” defaults “2 per hour”, choices 1, 2, 3, 4, 6. Save selects on change, text on Done or blur. Confirm supported ranges with server and constrain inputs to advertised values. Switching off collapses preferences.

Web notification tap focuses or opens installed web app, resolves encounter and opens Outside pinned, with opening cue, Spotted it and a single outline “Find in iPhone app” below the main actions on iPhone only. This explicit tap opens the registered contrail://find URL with an opaque encounter ID, no server or coordinates. Never automatically redirect or claim installation. Hint “Requires the iPhone app connected to this server.” If still visible after launch attempt keep Outside usable. Revalidate server and encounter natively. Mismatch “This pass belongs to another server.” Offline web shows “Can’t check this pass. Connect to your tailnet.” Retry. Gone “That pass has ended.” with last known name and time, Spotted it if snapshot exists and “Back to sky”. No replacement plane.

Prevent doubles by design. Use one active iPhone alert destination per home on this personal server. Desktop subscriptions remain independent. When enabling the other iPhone channel show “Move pass alerts to this app?” / “Alerts will stop in the other iPhone app.” with “Move alerts” and Cancel before permission. Register new endpoint, then atomically transfer delivery and preferences only after success. On failure retain old route. Deduplicate by home and encounter across the transfer. On next refresh old app shows off and “Pass alerts moved to the iPhone app.” or “Pass alerts moved to the web app.” No automatic fallback. This intentionally supports one alerting iPhone, since the two sandboxes have no shared device identifier.

## Accessibility and sign-off

Scale type with native text styles through the largest accessibility category. Expand detents by measured content. Wrap names before times, stack buttons at accessibility sizes, collapse optional route first. If space runs out use scrollable large sheet and keep actions pinned above bottom inset. Find moves supporting text into a scrolling panel capped at 45% height. Preserve aim area by moving guidance above it if necessary. Hit areas at least 44 × 44 with no overlap. Contrast targets 4.5:1 for text, 3:1 for symbols. Increase Contrast and Reduce Transparency use opaque sheets and solid outlines. Reduce Motion disables inertia, fly-to, trail animation and decorative twinkle, substitutes 100 ms fades. Direct pointing remains functional.

VoiceOver order is status, name and opening cue, Find, Spotted it, Upcoming, menu. Sky is one adjustable element “Sky facing south west”, swipe up or down rotates 15°, custom actions Recentre and Show planes. Upcoming exposes every selectable plane. Find initially announces “Point the back of your phone toward the sky. Faster taps mean closer. Two taps mean look here.” Announce dominant cue and rounded error “Turn right about 30 degrees”, then “Tilt up about 15 degrees” on axis or band change, no more than once every 2 s. Interrupt for lock, loss or unreliable heading. At lock “Look here. Moving right.” Early alignment “Watch here. Expected at 20:42.” With no compass give direction, height and movement, never relative turns. Focus stays on Spotted it, magic tap marks once, escape exits. No per-second announcements. System accessibility speech only.

Test release builds with a recorded busy feed on 60 and 120 Hz hardware.

- During 30 s each of dragging, pinching and pointing, ≥95% frames within one display interval plus 2 ms, no hitch above 50 ms. Input to visual response p95 ≤50 ms, pose to display ≤120 ms, mark to local feedback ≤100 ms. Time with Instruments and high speed video. No network wait on marking.
- Cross north, sweep through zenith, pinch over a star, drag during coast and change detents 20 times. No jumps, duplicate sheets, lost selection or canvas recreation. No sensor work in background. Verify actual haptic spacing within 50 ms and no pending taps after exit.
- Replay a hill crossing with peak in another sector, a turn, delayed fixes, a lost aircraft and a later flight using the same hex. Check all countdowns use opening and all taps preserve identity. At the railing test both unreliable and apparently stable biased headings. Test denied permissions, locked phone past zero, airplane mode, server unreachable with Wi-Fi up, restart with queued mark and retry after lost acknowledgement. One sighting survives.
- Check first build has zero native push prompts and no alerts row. Exercise Safari install, denied and expired subscription, web click with app absent, and transfer failure and success in tier two. Never deliver twice. Inspect actual extension entitlements, truncation, timer expiry and dismissal on hardware.
- Walk through without looking using VoiceOver, then with haptics disabled, largest text, reduced motion and opaque materials. Verify in full sun and after dark with one thumb. Confirm the lock cone feels forgiving without suggesting certainty. Mockups show layout, not sensor accuracy or system delivery.

