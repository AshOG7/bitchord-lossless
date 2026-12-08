# AshOG7 Open Music — keyless multi-source BitChord add-on

An independent BitChord add-on **inspired by** fast multi-source music providers. It does **not** use Muzo, Monochrome, third-party tokens, or user API keys.

## Sources

| Source | Audio | API key | Notes |
|---|---|---|---|
| Audius official public read API | MP3 | No (uses `app_name`) | Indie music; individual creators may restrict streaming |
| Free To Use official public API | MP3 | No | Royalty-free music. See https://freetouse.com/license for license conditions |
| Internet Archive Live Music Archive | FLAC recordings (where available) | No | Limited live-performance recordings; source rights and server reliability vary |

The default is Fast streaming (two MP3 catalogues), which queries both concurrently. Switch to Archive FLAC or Both in the add-on settings. **A source returning MP3 is never falsely advertised as FLAC.** Archive file type is based on the actual filename recorded in metadata; the codec is not independently decoded or proven here.

## Install

1. Deploy this branch using `openmusic/Dockerfile` on a separate Render web service.
2. Add the resulting service URL, or its `/manifest.json` URL, in BitChord Settings → Sources → Add Add-on.
3. In the add-on settings, choose `Fast streaming (MP3)`, `Live Music Archive (FLAC)`, or `Both catalogues`.

Endpoints: `GET /manifest.json`, `GET /search?q=...`, `GET /stream/:id`, `GET /health`.

There is **no** credential input, no user registration, no audio proxy and no transcoding. The app returns direct provider streaming URLs so BitChord can download and seek directly from the provider. This avoids Render bandwidth limits for song data, but delivery speed and range request support remain under each provider's control.

## Limitations

The free keyless catalogues cannot replace Muzo's catalogue of mainstream releases. Search results are only the recordings each independent source actually makes available. Audius' read-only API may change and public rate limits apply. Archive FLAC is not guaranteed for arbitrary titles. We do not bypass DRM or paid-service authentication.

Run tests locally: `node --test openmusic/server.test.mjs`

Check the server: `curl https://YOUR-SERVICE.onrender.com/health`
