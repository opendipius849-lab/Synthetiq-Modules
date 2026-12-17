# Kage — Anime after dark

Kage is a web frontend for the **Synthetiq Anime** module in this repository. It reads the package path from `catalogue.json` rather than maintaining a separate copy of the module. The home screen has a small built-in editorial catalogue so it can still display titles when the upstream catalogue is offline. The watchlist is saved in the browser.

## Run locally

Requires Node.js 22+ and `unzip` on the server.

```sh
cd web
npm ci
npm start
```

Open `http://localhost:3000`. Set `PORT` to change the port. Run `npm test` for the packaged-module metadata test (mocked network) and HLS playlist rewriting tests.

## How playback works

The server loads the checked-in package and implements its `fetchv2` bridge. Search, episode lookup, and Sub/Dub resolution invoke the module's exports. The player uses native HLS where supported and hls.js elsewhere. The server uses short-lived opaque same-origin media links for HLS playlists, segments, and subtitles so the app can forward the module's upstream headers. It does not host episodes or accept arbitrary media URLs from browsers.

Live lookup and playback require outbound HTTPS to the module's providers and their media CDNs. The Arena sandbox cannot reach those hosts, so live playback cannot be verified there. Use this only with sources you have permission to stream. For public hosting, add deployment-level rate limits and resource controls; the module package code must be trusted, as Node's VM is not a security sandbox.

Poster sources: [Jujutsu Kaisen](https://anitrendz.net/news/2023/03/24/jujutsu-kaisen-season-2-drops-key-visual), [Solo Leveling](https://www.amazon.com/clp/B0CWPGKTTT), [Demon Slayer](https://anitrendz.net/news/2024/03/09/demon-slayer-hashira-training-arc-begins-on-may-12-reveals-trailer-and-visual/), [Frieren](https://anitrendz.net/news/2023/08/23/frieren-beyond-journeys-end-reveals-new-key-visual), [Chainsaw Man](https://www.etsy.com/listing/1369860116/denji-x-chainsaw-man-no-frame-premium), [Attack on Titan](https://www.reddit.com/r/attackontitan/comments/gspsjo/attack_on_titan_the_final_season_official_key/). Hero artwork is AI-generated.

## Deploy to Render or another Docker host

**Render:** Create a new Blueprint in the Render dashboard, select this repository, and choose the branch that contains `render.yaml`. Review the service and deploy. Render will issue a public HTTPS URL after the health check passes. The Blueprint uses the free plan, which can sleep when idle, and leaves automatic redeploys off. No app secrets are required.

**Other Docker hosts:** Build from the repository root, not from `web/`. The image needs the root catalogue and the current anime package. The server binds to `0.0.0.0` and honors the host's `PORT`. Point the host's health check to `/healthz`.

```sh
docker build -t kage .
docker run --rm -p 3000:3000 kage
```

`GET /healthz` verifies that the app started and loaded the local catalogue and module; it does not check upstream providers. After deployment, verify search, episode lookup, and playback of a title you're authorized to stream. A healthy service can still have unavailable streams if the host or providers restrict outbound access or playback.
