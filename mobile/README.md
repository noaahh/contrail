# Contrail for iPhone

A native app for your own Contrail server. It has its own screens and its own sky, and shares only `core/` with the web app: the tracker, the geometry, the hills and the words. The design is in `docs/mobile/`.

You need a Contrail server that the iPhone reaches over HTTPS, for example on your tailnet. The app asks for its address on first start. A server that is older than the app works too: what it does not offer is left out.

`mobile/` is not part of a workspace. It has its own `package.json` and `bun.lock`, and Metro reads `../core` from the repository, so keep the whole checkout.

```sh
cd mobile
bun install
```

## Try it in Expo Go

Install Expo Go for SDK 58 on the iPhone and run:

```sh
npx expo start --go
```

Scan the code with the camera. Expo Go has no MapLibre and no widgets: the streets come from a web view there, with MapLibre’s browser library from jsDelivr (its version and hash are in `src/map/page.ts`), and nothing in the app mentions widgets or the Live Activity.

## Build it with a free Apple ID

This needs a Mac with Xcode, CocoaPods and a cable. A paid developer account is not needed.

1. Open Xcode, go to `Settings`, then `Accounts`, and add your Apple ID. It gets a personal team.
2. Find the team's ID, ten letters and digits. Xcode shows it in the `Signing & Capabilities` of any project that uses the team, and `Keychain Access` shows it as the organisational unit of your `Apple Development` certificate.
3. On the iPhone, switch on `Settings`, `Privacy & Security`, `Developer Mode`, and restart it.
4. Connect the iPhone, unlock it and trust the Mac.
5. Build. The bundle identifier has to be one that nobody else uses:

   ```sh
   export CONTRAIL_BUNDLE_ID=com.example.yourname.contrail
   export CONTRAIL_APPLE_TEAM_ID=ABCDE12345
   npx expo run:ios --device --configuration Release
   ```

6. The first time, iOS does not trust the app. Allow it in `Settings`, `General`, `VPN & Device Management`, under your Apple ID.

An app signed with a free Apple ID stops opening after 7 days. Connect the iPhone and run the last command again. Your settings and marks stay, as long as you do not delete the app. Apple also limits how many apps and identifiers a free Apple ID may have at a time, so keep the same `CONTRAIL_BUNDLE_ID`.

| Variable | Default | What it is |
|---|---|---|
| `CONTRAIL_BUNDLE_ID` | `app.contrail.mobile` | The app's identifier |
| `CONTRAIL_APPLE_TEAM_ID` | none, Xcode asks | The team that signs it |
| `CONTRAIL_APP_GROUP` | `group.` and the bundle identifier | What the app shares with its widgets |
| `CONTRAIL_EXTENSIONS` | on | `0` leaves out the widgets and the Live Activity |

If Xcode cannot sign the widgets or the app group for your team, build with `CONTRAIL_EXTENSIONS=0`. Everything else stays the same. After changing any of these variables, run `npx expo prebuild --platform ios --clean` first. The `ios/` folder is generated and is not committed.

The app has no push entitlement and no background modes.

## Work on it from another machine

A debug build loads its code over the network, so the code can live on a machine without Xcode. Build once on the Mac without `--configuration Release`, then start Metro where the code is:

```sh
REACT_NATIVE_PACKAGER_HOSTNAME=name-the-iphone-can-reach npx expo start --dev-client
```

Open the app and enter `http://name-the-iphone-can-reach:8081`. The iPhone has to reach that port, over the same network or a tailnet. A new build is only needed when a native package or `app.config.ts` changes.

`eas.json` has a `simulator` profile that builds for the iOS simulator without an Apple account. EAS uploads the repository, `core/` included.

## What leaves the phone

- Your position stays on the phone while you are at home. Away from home the app sends it to your own server while you look, so that the server can watch that sky. `Spotted it` sends the place of that sighting to your server.
- Elevation and map tile requests naturally reveal the rough area to those tile services, as on the web.
- The photo of a chosen plane comes straight from the photo's own site, which sees the phone's address and which photo it asked for. The app keeps the photo afterwards.

There are no analytics.

## Checks

```sh
bun run test        # unit tests
bun run typecheck
bun run boot        # exports the iOS bundle and starts it with stubs in place of the native modules
```

`bun run boot` starts the bundle as it would be in Expo Go and in a build of your own. It finds imports that need a missing module, and nothing about how things look.

The browser build is only there to look at the screens. It runs them against `test/serve.ts`, a made-up server with invented flights over an invented place:

```sh
npx expo export -p web
CHROME=/path/to/chrome-headless-shell bun test/shots.ts shots             # every screen
CHROME=/path/to/chrome-headless-shell bun test/shots.ts shots flight map  # some of them
```

`WAIT` is how many milliseconds each screen gets to load, `DPR` the pixel density and `LANES` how many browsers run at once, one unless you say more. The browser draws with the processor, so it says nothing about speed, and it has no Core Motion, haptics, widgets or real location. Those need an iPhone.
