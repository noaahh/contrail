# Pass alerts

The server can send a push alert before a plane comes into view over home, through web push or Apple's APNs.

## Setup

Web push goes to the web app and needs no account. The app has to be opened over HTTPS, and on an iPhone or iPad (iOS 16.4 or later) it only works when added to the Home Screen.

APNs goes to a native iPhone app and stays off until you give the server a push key from a paid Apple developer account. The current iPhone app build in [`mobile/README.md`](../mobile/README.md) has no push entitlement yet; tapping a web push alert on an iPhone offers `Find in iPhone app` to open the pass there.

```json
"timeZone": "Europe/Zurich",
"webPush": { "contact": "mailto:you@example.com" },
"apns": { "keyFile": "/run/secrets/contrail-apns.p8", "keyId": "ABCDE12345", "teamId": "ABCDE12345", "bundleId": "ch.example.contrail" }
```

`webPush.contact` is a `mailto:` or `https:` address shown to push services with every alert. The default is a placeholder. Set `"webPush": null` to switch web push off.

On first start the server creates its web push key pair as `vapid.pem` in `dataDir`, readable only by its own user; see [`docs/settings.md`](settings.md) for backups.

`APNS_KEY_FILE`, `APNS_KEY_ID`, `APNS_TEAM_ID` and `APNS_BUNDLE_ID` set the `apns` values from the environment. Keep the `.p8` key out of the repository.

For server-side pass predictions, Contrail builds home's horizon once from elevation tiles the first time it is needed and caches it in `horizon.json`.

## When an alert goes out

An alert goes out before the plane comes into sight, once per pass and device. There is none for a plane that is turning, already in sight, or already in your logbook.

Each device sets its own preferences, starting with these defaults:

| Setting | Default | What it controls |
|---|---|---|
| `minElev` | `20`° | Minimum elevation above the horizon (`0` to `90`) |
| `leadS` | `240` s | How early to alert before the plane comes into sight (`60` to `900`) |
| `quietHours` | `22:00` to `07:00` | Quiet window in home's `timeZone`, or `null` for none |
| `types` | all | List of ICAO aircraft type codes, or `null` for all |
| `maxPerHour` | `2` | Most alerts sent to that device in an hour (`1` to `60`) |

While any device wants alerts and is outside its quiet hours, home stays watched at the usual polling rate even with no browser open.

In the web app, switch alerts on under `Menu`, `Pass alerts`. Tapping an alert opens that pass by its id. Away from home, the app asks whether to show the sky over home or check from where you are.

## API

| Request | What it does |
|---|---|
| `GET /api/config` | Reports available channels (`push.apns`, `push.web`), `push.vapidPublicKey`, and alert defaults and ranges |
| `GET /api/passes` | Passes predicted over home by the same rules as the web app |
| `PUT /api/devices/:id` | Registers a device or updates its settings |
| `DELETE /api/devices/:id` | Forgets a device |
| `GET /api/alerts/:id` | The pass an alert was about, kept for a day, without the device it went to |
| `PUT /api/devices/:id/activities/:passId` | Submits the update token of a Live Activity |

## Privacy and access

Like the rest of the API, these routes have no login. Anyone who can reach the server can register a device and receive alerts, so keep Contrail on your own network or tailnet.

Push tokens and subscriptions are stored in `plane-gazing.sqlite` and never sent back or logged. The server only posts to the push services of Apple, Google, Mozilla and Microsoft. Web push payloads are encrypted for the browser; APNs alerts can be read by Apple. They name the flight and where to look.
