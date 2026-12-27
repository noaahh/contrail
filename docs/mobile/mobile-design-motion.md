# Sky follows the phone by default

This replaces revision 3’s drag-first Sky, featured-plane startup, first-pointing opt-in and ban on sensor use outside Find and Identify. The first-run location action still precedes the iOS location request. Starting motion on an authorized device needs no further tap. Keep the existing fast-travel addendum.

## First use and controls

Treat `follow !== false` as enabled everywhere, including Settings. Existing null becomes on without a modal. Preserve explicit false. In Where you stand add “Turn your phone to look around. Drag the sky to pause.” Use the existing “Use my location” action for When In Use. “Use home” asks nothing and allows manual browsing. Existing users with undetermined access see manual Sky and can tap “Follow phone” to open Point. Use title “Follow your phone?”, body “Contrail needs location access to find true north. Your view stays at home.”, actions “Allow location” and “Keep browsing”. Request only on Allow location, preserve the observer. For a non-home observer omit the last sentence. Dismissal leaves manual browsing available. No repeated prompts on launch or first Find.

The live Reanimated rotation and gyro streams use CMMotionManager, with no separate Motion & Fitness authorization dialog for these readings. Do not query activity history to force one. Retain the motion usage description. True north needs location services. iOS may show compass calibration instructions. See [Apple’s true north reference frame](https://developer.apple.com/documentation/coremotion/cmattitudereferenceframe/xtruenorthzvertical). Handle missing readings even with permission granted.

Settings → “Look around with the phone”, hint “Turn your phone to move the sky. Drag to pause.” Off freezes the current view, stops sensors and persists. Keep manual Find directions and Map in place of Identify when off. On clears pause. One quick control on Sky, left inset 16, 12 above the sheet, 44 high, replaces Recentre while enabled. Use a glass circle with amber location.north.fill while active, accessible name “Pause phone following”. Tap pauses. Paused shows “Follow phone” with the same glyph. Tap resumes. This quick control never changes the saved preference. When off keep ordinary Recentre.

## Camera ownership

- An eligible Sky starts from the first trusted bearing, even when the recommendation is behind you. While waiting show the saved manual view or featured framing. If already drawn, blend once over 280 ms along the shortest arc. Never swing to the recommendation and back. Keep the featured summary. For a fresh, visible offscreen target show one inset 44 pt arrow with its name, selected before featured. For a future opening label the arrow “Starts here” only with a valid prediction. Tapping the arrow or summary selects and frames that plane. No vibration.
- Use only saved preference plus a temporary pause. The first drag past 6 pt or recognized pinch snapshots the displayed heading, pitch and field into `view`, releases motion, then runs the existing drag, coast and anchored pinch. No offsets or timer. Hold the frame during touch-down for accurate taps. A cancelled gesture or empty tap without selection resumes its prior state.
- Selecting by any route pauses motion and uses existing fly and plane follow. A drag then releases plane follow. Closing selection resumes motion only if it was active before selection and the user has not manually moved or paused since. “Follow phone” always cancels fly, coast and plane follow, restores 86° field and keeps selection with its edge arrow. Clear a manual pause on a fresh launch, retain across sheets and background interruptions.
- One pose subscription owner at a time. Reuse `usePose`, `attitudeOf` and correction once. In ordinary Sky write the eased level view through `cameraOf(view, frame)` using the uncovered centre. Do not run `phoneCamera` simultaneously. Find and Identify own the original full rear-axis quaternion, roll, screen centre and 80 ms smoothing. Use true pose for error and matches. Restore prior Sky ownership on Done.

## Comfortable Sky

Use the rear axis elevation p, positive upward. Ignore roll. Keep the horizon horizontal. For p ≤ 0° centre the view 23° above the horizon, even at −60°. For positive p use max(23°, p), capped at 78°. This is a browsing view, never an aiming reticle. The bearing label always describes the rendered view. Follow true heading by the shortest wrapped angle.

Freeze heading at p ≤ −70° or p ≥ 75°. On a table also freeze pitch. Use the last stable bearing, or initial manual framing if none. Release below the zenith at 65° or above the downward limit at −60°, after 300 ms stable. Blend back at most 90°/s until caught up, never flip 180° in a frame. Above the upper threshold show “Overhead” instead of a compass word. Ignore roll even lying down.

Smooth on the UI thread with gain 1 − exp(−dt/100 ms) on heading and pitch, using wrapped deltas. When both residuals stay below 0.35° and gyro speed below 1.5°/s for 700 ms, hold the rendered angles exactly. Wake on cumulative displacement from that hold above 1° or gyro above 4°/s for 80 ms. Keep pose observation for wake, stop marking every frame moving, use the existing 10 fps idle sky. Low Power retains following at 30 fps while turning and 5 fps at rest. Direct gestures retain their normal cadence.

### The compass in ordinary Sky

Changed after the design was written. Ordinary Sky asks less of the compass than Find and Identify, because there it is only for looking around and indoors iOS often reports medium accuracy. Sky accepts expo-location's accuracy levels 1 to 3. Only a missing true north, or a sudden jump that the gyro does not confirm, counts as lost. Find and Identify keep the strict check. Otherwise “Compass uncertain” would show much of the time at home.

All values to tune are in one place, `TUNE` in `mobile/src/sky/motion.ts`.

## Suspension and fallback

Unmount ordinary pose and heading listeners on manual pause, plane follow, Map, any large or covering sheet including Logbook, picked preview, fast travel, background or inactive app. Stop before handing off to pointing. On return clear stale trust and acquire fresh samples only if eligible. Never change the saved preference. Respect the travel buttons. A remote fixed Home view is manual. Reduce Motion keeps direct tracking but replaces fly and reacquisition animations with a single settled frame. VoiceOver starts each Sky session paused, with “Follow phone” available explicitly. Adjustable sky actions pause it again.

With denied location use manual Sky and “Location off” in the quick control. Tap shows “Allow location in Settings to follow your phone.” with “Open Settings” and “Cancel”. Missing hardware uses manual Recentre. On lost trust freeze immediately, keep observing for recovery, show “Compass uncertain” after 2 s and let drag take over. Recover after 2 s of continuous trust unless manually paused. No extra delay on top of the existing trust check. If no pose at all after 8 s stop listening and show “Retry compass”. No alerts, lock marks or taps in ordinary Sky.

## Tune on a real iPhone

- On the sofa and at a table check horizon visibility and false turns. Tune 23° floor and −70° hold.
- Raise past overhead and back. Tune 75° hold, 65° release and 90°/s recovery.
- Compare hand tremor with slow intentional pans at a railing. Tune 100 ms smoothing and 0.35° / 1° rest and wake thresholds.
- Test cold launch, calibration and permission recovery. Tune the 2 s uncertainty delay and 8 s retry threshold.
- Measure heat and battery on a stationary balcony session. Tune 10 / 5 fps idle rendering and the 700 ms rest delay.
