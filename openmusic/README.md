# AshOG7 Open Music — keyless multi-source BitChord add-on

An independent BitChord add-on **inspired by** fast multi-source music providers. It does **not** use Muzo or user API keys. Monochrome is an **optional legacy bridge** that reuses your existing Monochrome BitChord add-on rather than introducing a new audio CDN.

## Sources

| Source | Audio | API key | Notes |
|---|---|---|---|
| Audius official public read API | MP3 | No (uses `app_name`) | Indie music; individual creators may restrict streaming |
| Free To Use official public API | MP3 | No | Royalty-free music. See https://freetouse.com/license for license conditions |
| Internet Archive Live Music Archive | FLAC recordings (where available) | No | Limited live-performance recordings; source rights and server reliability vary |
| Monochrome (optional) | Source-reported FLAC | No user key | Uses the original `ashog7-bitchord-lossless.onrender.com` add-on. This retains Monochrome's upstream restrictions and may still buffer. |

The default is Fast streaming (two MP3 catalogues), which queries both concurrently. Switch to Archive FLAC, Monochrome only, Fast + Monochrome, or All Sources in the add-on settings. The default Fast mode remains unchanged. **A source returning MP3 is never falsely advertised as FLAC.** Archive file type is based on the actual filename recorded in metadata; the codec is not independently decoded or proven here.

## Install

1. Deploy this branch using `openmusic/Dockerfile` on a separate Render web service.
2. Add the resulting service URL, or its `/manifest.json` URL, in BitChord Settings → Sources → Add Add-on.
3. In the add-on settings, choose `Fast streaming (MP3)`, `Live Music Archive (FLAC)`, `Monochrome (experimental)`, `Fast + Monochrome`, or `Every source`.

Endpoints: `GET /manifest.json`, `GET /search?q=...`, `GET /stream/:id`, `GET /health`.

There is **no** credential input, no user registration, no audio proxy and no transcoding. The app returns direct provider streaming URLs so BitChord can download and seek directly from the provider. This avoids Render bandwidth limits for song data, but delivery speed and range request support remain under each provider's control.

## Limitations

The free keyless catalogues cannot replace Muzo's catalogue of mainstream releases. Search results are only the recordings each independent source actually makes available. Audius' read-only API may change and public rate limits apply. Archive FLAC is not guaranteed for arbitrary titles. Monochrome is not a separate fast CDN and the optional bridge cannot fix its slow audio delivery. Monochrome's official API may restrict third-party playback, so this mode can stop working without notice. We do not bypass DRM or paid-service authentication.

Run tests locally: `node --test openmusic/server.test.mjs`

Check the server: `curl https://YOUR-SERVICE.onrender.com/health`
