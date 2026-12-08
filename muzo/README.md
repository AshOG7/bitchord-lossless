# AshOG7 Muzo Fast — BitChord add-on

Original standalone implementation of BitChord's JSON addon protocol, connected to Muzo Data's documented API. The existing Monochrome add-on remains separate.

## How to install

1. Visit the new Muzo Fast service's root URL.
2. Create your own free API key at https://data.kouzu.in/.
3. Paste your API key into the local URL generator on the service homepage. This page builds the URL in your browser without transmitting the key.
4. Copy the personalized manifest URL into BitChord → Settings → Sources → Add an addon.
5. Select Lossless FLAC or High AAC in BitChord. Each friend should use their **own** key and add-on URL.

**Private key warning:** Anyone who receives a personalized link can use the Muzo quota attached to that key. The link and any audio requests will also be visible to the hosting service. Rotate exposed keys. No Muzo credentials are committed to GitHub.

## Implementation

- `GET /health` reports server availability.
- `GET /k/<KEY>/manifest.json` declares BitChord-compatible search and stream endpoints.
- `GET /k/<KEY>/search?q=...` searches Muzo's `/api/v1/ytm/search` for songs and caches results.
- `GET /k/<KEY>/stream/:videoId` returns a stream descriptor (without falsely claiming a measured sample rate or bit depth).
- `GET /k/<KEY>/audio/:videoId` gets authorized CDN URLs from Muzo's `/api/v1/stream/lossless` or `/api/v1/stream/aac`, then forwards audio and HTTP Range requests to the client.

A relay is necessary because BitChord's Android addon stream JSON does not include a passthrough field for arbitrary authorization headers, whereas Muzo's CDN requires a Bearer token. The relay does not transcode the audio.

## Free hosting

Deploy the **feature/muzo-fast-addon** branch using Dockerfile `muzo/Dockerfile` on Render's free plan. The existing Monochrome service continues using the main branch and root Dockerfile.

Run `node --test muzo/server.test.mjs` and `node muzo/server.mjs` locally.

## Boundaries

- Actual Muzo streaming requires an individually issued and authorized API key.
- Muzo's request limits apply. Audio relaying uses your Render bandwidth and can be slower than a provider-hosted add-on.
- The external audio catalogue, availability and usage rights are controlled by Muzo and rights holders, not this code.
- This is an independent, unofficial integration; no DRM circumvention or audio quality inflation.
