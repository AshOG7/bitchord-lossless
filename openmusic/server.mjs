import http from 'node:http';
import { pathToFileURL } from 'node:url';

const AUDIUS = 'https://api.audius.co/v1';
const FREE = 'https://api.freetouse.com/v3';
const ARCHIVE = 'https://archive.org';
// The user's existing Monochrome add-on, not another music CDN.
const MONOCHROME_ADDON = 'https://ashog7-bitchord-lossless.onrender.com';
const ID_MONO = /^[A-Za-z0-9_-]{1,90}$/;
const APP = 'AshOG7BitChord';
const QUERY_LIMIT = 100;
const cache = new Map();
const cacheLimit = 250;
const ID_AUDIO = /^[A-Za-z0-9_-]{2,64}$/;
const ID_FREE = /^[a-f0-9-]{36}$/i;

const send = (res, status, value, headers = {}) => {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    ...headers
  });
  res.end(JSON.stringify(value));
};
const getCached = key => {
  const item = cache.get(key);
  if (item && item.expires > Date.now()) return item.value;
  cache.delete(key);
  return null;
};
const putCached = (key, value, ttl = 300000) => {
  if (cache.size >= cacheLimit) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expires: Date.now() + ttl });
};
async function getJSON(url, timeout = 3400) {
  const response = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': 'AshOG7-BitChord-Keyless/1.0' },
    signal: AbortSignal.timeout(timeout)
  });
  if (!response.ok) throw new Error('Upstream HTTP ' + response.status);
  return response.json();
}
function httpsUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' ? url.toString() : null;
  } catch { return null; }
}
function seconds(v) {
  const n = Number(v);
  if (Number.isFinite(n) && n > 0) return Math.round(n);
  if (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v)) {
    const [m, s] = v.split(':').map(Number);
    return m * 60 + s;
  }
  return undefined;
}
function metadata(title, artist, format, duration, artworkURL) {
  return {
    title: String(title || '').slice(0, 250),
    artist: String(artist || '').slice(0, 200),
    format,
    audioQuality: format === 'flac' ? 'LOSSLESS' : 'HIGH',
    ...(duration ? { duration } : {}),
    ...(httpsUrl(artworkURL) ? { artworkURL: httpsUrl(artworkURL) } : {})
  };
}
async function fromAudius(query) {
  const url = AUDIUS + '/tracks/search?query=' + encodeURIComponent(query) +
    '&app_name=' + APP + '&limit=15';
  const result = await getJSON(url);
  const rows = Array.isArray(result?.data) ? result.data : [];
  return rows.filter(t =>
    t && ID_AUDIO.test(String(t.id || '')) && t.title && t.is_streamable !== false &&
    t.access?.stream !== false && t.is_delete !== true
  ).slice(0, 12).map(t => ({
    id: 'au_' + t.id,
    ...metadata(t.title, t.user?.name || t.user?.handle || '', 'mp3',
      seconds(t.duration), t.artwork?.['480x480'] || t.artwork?.['150x150'])
  }));
}
function freeArtists(artists) {
  if (!Array.isArray(artists)) return '';
  return artists.map(row => Array.isArray(row) ? row[1]?.name : row?.name)
    .filter(Boolean).join(', ');
}
async function fromFreeToUse(query) {
  const result = await getJSON(FREE + '/music/tracks/search?query=' +
    encodeURIComponent(query) + '&limit=15');
  const rows = Array.isArray(result?.data) ? result.data : [];
  return rows.filter(t => t && ID_FREE.test(String(t.id || '')) &&
    t.title && !t.is_premium && httpsUrl(t.files?.mp3))
    .slice(0, 12).map(t => ({
      id: 'ft_' + t.id,
      ...metadata(t.title, freeArtists(t.artists), 'mp3',
        seconds(t.duration), t.thumbnails?.md || t.thumbnails?.sm)
    }));
}
function archiveId(identifier, filename) {
  return 'ia_' + Buffer.from(JSON.stringify([identifier, filename])).toString('base64url');
}
function archiveParts(value) {
  try {
    if (!/^ia_[A-Za-z0-9_-]{4,700}$/.test(value)) return null;
    const parts = JSON.parse(Buffer.from(value.slice(3), 'base64url').toString('utf8'));
    if (!Array.isArray(parts) || parts.length !== 2) return null;
    const [identifier, filename] = parts;
    if (typeof identifier !== 'string' || !/^[A-Za-z0-9._-]{1,120}$/.test(identifier)) return null;
    if (typeof filename !== 'string' || filename.length > 280 ||
      filename.includes('..') || filename.startsWith('/') || !/\.flac$/i.test(filename)) return null;
    return { identifier, filename };
  } catch { return null; }
}
function archiveAudioURL(identifier, filename) {
  return ARCHIVE + '/download/' + encodeURIComponent(identifier) + '/' +
    filename.split('/').map(encodeURIComponent).join('/');
}
async function fromArchive(query) {
  const safe = query.replace(/[^\p{L}\p{N} -]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 70);
  if (!safe) return [];
  const params = new URLSearchParams();
  params.set('q', 'mediatype:audio AND collection:etree AND (title:"' + safe +
    '" OR creator:"' + safe + '")');
  params.append('fl[]', 'identifier');
  params.append('fl[]', 'title');
  params.append('fl[]', 'creator');
  params.set('rows', '4');
  params.set('output', 'json');
  const search = await getJSON(ARCHIVE + '/advancedsearch.php?' + params.toString(), 3200);
  const docs = Array.isArray(search?.response?.docs) ? search.response.docs : [];
  const results = await Promise.allSettled(docs.map(async doc => {
    if (!/^[A-Za-z0-9._-]{1,120}$/.test(String(doc?.identifier || ''))) return [];
    const item = await getJSON(ARCHIVE + '/metadata/' + encodeURIComponent(doc.identifier), 2800);
    const files = Array.isArray(item?.files) ? item.files : [];
    const artist = Array.isArray(doc.creator) ? doc.creator.join(', ') : doc.creator || 'Live Music Archive';
    return files.filter(f => f && typeof f.name === 'string' &&
      /\.flac$/i.test(f.name) && !/\.meta\.|\.spectrogram\./i.test(f.name))
      .slice(0, 5).map(f => ({
        id: archiveId(doc.identifier, f.name),
        ...metadata(f.title || doc.title || f.name, artist, 'flac', seconds(f.length),
          ARCHIVE + '/services/img/' + encodeURIComponent(doc.identifier))
      }));
  }));
  return results.flatMap(r => r.status === 'fulfilled' ? r.value : []).slice(0, 12);
}
async function fromMonochrome(query) {
  // Optional bridge to the existing add-on; it retains its original upstream.
  const result = await getJSON(MONOCHROME_ADDON + '/search?q=' +
    encodeURIComponent(query), 6000);
  const rows = Array.isArray(result?.tracks) ? result.tracks : [];
  return rows.filter(t => t && ID_MONO.test(String(t.id || '')) && t.title)
    .slice(0, 12).map(t => ({
      id: 'mo_' + t.id,
      ...metadata(t.title, t.artist, t.format === 'mp3' ? 'mp3' : 'flac',
        seconds(t.duration), t.artworkURL)
    }));
}
async function monochromeStream(id) {
  const result = await getJSON(
    MONOCHROME_ADDON + '/stream/' + encodeURIComponent(id), 7000);
  // Do not relay audio bytes or fabricate sample rate / bit depth.
  const url = httpsUrl(result?.url);
  if (!url || result?.encrypted !== false || result?.manifest === 'dash') return null;
  const format = result?.format === 'mp3' ? 'mp3' : 'flac';
  return {
    url, format, codec: format, container: format,
    mimeType: format === 'mp3' ? 'audio/mpeg' : 'audio/flac',
    quality: 'Source reported ' + format.toUpperCase(),
    manifest: 'none', encrypted: false
  };
}
function toStream(url, format) {
  return {
    url,
    format,
    codec: format,
    container: format,
    mimeType: format === 'flac' ? 'audio/flac' : 'audio/mpeg',
    quality: format === 'flac' ? 'Lossless FLAC' : 'MP3',
    manifest: 'none',
    encrypted: false
  };
}
async function resolveStream(id) {
  if (id.startsWith('mo_') && ID_MONO.test(id.slice(3))) {
    return monochromeStream(id.slice(3));
  }
  if (id.startsWith('au_') && ID_AUDIO.test(id.slice(3))) {
    return toStream(AUDIUS + '/tracks/' + encodeURIComponent(id.slice(3)) +
      '/stream?app_name=' + APP, 'mp3');
  }
  if (id.startsWith('ft_') && ID_FREE.test(id.slice(3))) {
    const result = await getJSON(FREE + '/music/tracks/' + encodeURIComponent(id.slice(3)));
    const track = result?.data;
    if (!track || track.is_premium) return null;
    const url = httpsUrl(track.files?.mp3);
    return url ? toStream(url, 'mp3') : null;
  }
  const parts = archiveParts(id);
  return parts ? toStream(archiveAudioURL(parts.identifier, parts.filename), 'flac') : null;
}
function manifest() {
  return {
    id: 'in.ashog7.keyless-music',
    name: 'AshOG7 Open Music',
    version: '1.1.0',
    description: 'No-key music sources with optional Monochrome bridge. Monochrome playback can still buffer and depends on a restricted upstream.',
    author: 'AshOG7',
    contentType: 'music',
    types: ['track'],
    resources: ['search', 'stream', 'settings'],
    checkValidLossless: false,
    allowDownloads: false,
    settings: [{
      key: 'source',
      title: 'Music catalogue',
      type: 'select',
      default: 'fast',
      options: [
        { label: 'Fast streaming (MP3)', value: 'fast' },
        { label: 'Live Music Archive (FLAC)', value: 'archive' },
        { label: 'Both original catalogues', value: 'all' },
        { label: 'Monochrome (experimental)', value: 'monochrome' },
        { label: 'Fast + Monochrome', value: 'mixed' },
        { label: 'Every source (including Monochrome)', value: 'everything' }
      ]
    }]
  };
}
const home = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AshOG7 Open Music</title><style>body{font:16px system-ui;margin:6vh auto;max-width:640px;background:#111a25;color:#eee;padding:24px}main{border:1px solid #33465e;padding:22px;border-radius:16px}button{padding:12px 18px;background:#82dbbc;border:0;border-radius:8px;cursor:pointer}p{line-height:1.65}code{overflow-wrap:anywhere}</style></head><body><main><h1>AshOG7 Open Music</h1><p>Keyless BitChord music source. Audius and Free To Use offer MP3 audio; Live Music Archive offers some FLAC files. Optional Monochrome mode uses your existing add-on and may buffer. No Muzo key is required.</p><p><code id="link"></code></p><button onclick="navigator.clipboard.writeText(location.origin)">Copy add-on URL</button><p>Add URL in BitChord → Settings → Sources → Add Add-on. Use Music catalogue settings to select the sources.</p><small>Independent artist and licensed archival catalogues only. Not a replacement for commercial chart music.</small></main><script>document.getElementById("link").textContent=location.origin</script></body></html>';
export function handler(req, res) {
  return respond(req, res).catch(err => {
    console.error('Request error', err?.message || err);
    if (!res.headersSent) send(res, 502, { error: 'Source temporarily unavailable' });
    else res.destroy();
  });
}
async function respond(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*' });res.end();return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, { error: 'Method not allowed' });
  }
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/health') {
    return send(res, 200, { status: 'ok', version: '1.1.0', keyRequired: false });
  }
  if (url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? '' : home);return;
  }
  if (url.pathname === '/manifest.json') return send(res, 200, manifest());
  if (url.pathname === '/search') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, QUERY_LIMIT);
    if (!q) return send(res, 400, { error: 'Search query is required' });
    const source = ['fast', 'archive', 'all', 'monochrome', 'mixed', 'everything'].includes(url.searchParams.get('source')) ?
      url.searchParams.get('source') : 'fast';
    const cacheKey = source + ':' + q.toLowerCase();
    const cached = getCached(cacheKey);
    if (cached) return send(res, 200, { tracks: cached }, { 'x-cache': 'HIT' });
    const jobs = [];
    if (['monochrome', 'mixed', 'everything'].includes(source)) jobs.push(fromMonochrome(q));
    if (['fast', 'all', 'mixed', 'everything'].includes(source)) jobs.push(fromAudius(q), fromFreeToUse(q));
    if (['archive', 'all', 'everything'].includes(source)) jobs.push(fromArchive(q));
    const outcomes = await Promise.allSettled(jobs);
    for (const outcome of outcomes) {
      if (outcome.status === 'rejected') console.warn('Catalogue search failed:', outcome.reason?.message || 'unknown');
    }
    const tracks = outcomes.flatMap(outcome => outcome.status === 'fulfilled' ? outcome.value : []).slice(0, 25);
    putCached(cacheKey, tracks, tracks.length ? 300000 : 40000);
    return send(res, 200, { tracks }, { 'x-cache': 'MISS' });
  }
  const path = /^\/stream\/([^/]+)$/.exec(url.pathname);
  if (path) {
    if (path[1].length > 750) return send(res, 400, { error: 'Invalid track ID' });
    const stream = await resolveStream(decodeURIComponent(path[1]));
    return stream ? send(res, 200, stream) : send(res, 404, { error: 'Track unavailable' });
  }
  return send(res, 404, { error: 'Not found' });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  http.createServer(handler).listen(Number(process.env.PORT || 8080), '0.0.0.0',
    () => console.log('AshOG7 Open Music listening'));
}
