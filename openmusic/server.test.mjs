import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { handler } from './server.mjs';

test('BitChord protocol, two keyless MP3 catalogues and independent FLAC archive', async () => {
  const actualFetch = globalThis.fetch;
  const urlLog = [];
  const freeId = '123e4567-e89b-12d3-a456-426614174000';
  globalThis.fetch = async (input) => {
    const url = String(input);
    urlLog.push(url);
    if (url.includes('api.audius.co/v1/tracks/search')) {
      assert.match(url, /app_name=AshOG7BitChord/);
      return new Response(JSON.stringify({ data: [
        {id:'AbCd123',title:'Solar Wind',duration:190,is_streamable:true,user:{name:'Indie A'},artwork:{'480x480':'https://audius.co/a.jpg'}}
      ] }),{status:200});
    }
    if (url.includes('api.freetouse.com/v3/music/tracks/search')) {
      return new Response(JSON.stringify({data:[
        {id:freeId,title:'Sunrise',duration:155,artists:[[1,{name:'Indie B'}]],files:{mp3:'https://cdn.freetouse.com/audio.mp3'}}
      ]}),{status:200});
    }
    if (url.includes('api.freetouse.com/v3/music/tracks/'+freeId)) {
      return new Response(JSON.stringify({data:{id:freeId,title:'Sunrise',files:{mp3:'https://cdn.freetouse.com/audio.mp3'}}}),{status:200});
    }
    if (url.includes('ashog7-bitchord-lossless.onrender.com/search')) {
      return new Response(JSON.stringify({tracks:[
        {id:'160148314053464064',title:'Monochrome Song',artist:'MC',duration:210,format:'flac'}
      ]}),{status:200});
    }
    if (url.includes('ashog7-bitchord-lossless.onrender.com/stream/')) {
      return new Response(JSON.stringify({
        url:'https://tracks.monochrome.st/track/160148314053464064',
        format:'flac',mimeType:'audio/flac',encrypted:false,
        sampleRate:44100,bitDepth:16
      }),{status:200});
    }
    if (url.includes('archive.org/advancedsearch.php')) {
      return new Response(JSON.stringify({response:{docs:[{identifier:'indielive2026',title:'Indie Live',creator:'Artist C'}]}}),{status:200});
    }
    if (url.includes('archive.org/metadata/indielive2026')) {
      return new Response(JSON.stringify({files:[{name:'disc1/song-one.flac',title:'Song One',length:'230'},{name:'cover.jpg'}]}),{status:200});
    }
    throw new Error('Unexpected upstream: '+url);
  };
  const server = http.createServer(handler);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const manifest = await actualFetch(base+'/manifest.json').then(r=>r.json());
    assert.equal(manifest.resources.includes('stream'),true);
    assert.equal(manifest.settings[0].default,'fast');
    assert.ok(!JSON.stringify(manifest).includes('MUZO'));
    const res = await actualFetch(base+'/search?q=sun&source=fast');
    const fast = await res.json();
    assert.equal(fast.tracks.length,2);
    assert.ok(fast.tracks.every(t=>t.format==='mp3'));
    assert.ok(fast.tracks.every(t=>t.audioQuality==='HIGH'));
    assert.equal((await actualFetch(base+'/search?q=sun&source=fast')).headers.get('x-cache'),'HIT');

    const audius = await actualFetch(base+'/stream/au_AbCd123').then(r=>r.json());
    assert.equal(audius.codec,'mp3');
    assert.match(audius.url,/api.audius.co/);
    assert.equal('bitDepth' in audius,false);

    const free = await actualFetch(base+'/stream/ft_'+freeId).then(r=>r.json());
    assert.equal(free.url,'https://cdn.freetouse.com/audio.mp3');
    assert.equal(free.encrypted,false);

    const archiveResults = await actualFetch(base+'/search?q=indie&source=archive').then(r=>r.json());
    assert.equal(archiveResults.tracks.length,1);
    assert.equal(archiveResults.tracks[0].format,'flac');
    const archive = await actualFetch(base+'/stream/'+encodeURIComponent(archiveResults.tracks[0].id)).then(r=>r.json());
    assert.equal(archive.codec,'flac');
    assert.equal(archive.url,'https://archive.org/download/indielive2026/disc1/song-one.flac');
    const monoSearch = await actualFetch(base+'/search?q=monochrome&source=monochrome').then(r=>r.json());
    assert.equal(monoSearch.tracks.length,1);
    assert.equal(monoSearch.tracks[0].id,'mo_160148314053464064');
    const mono = await actualFetch(base+'/stream/mo_160148314053464064').then(r=>r.json());
    assert.equal(mono.url,'https://tracks.monochrome.st/track/160148314053464064');
    assert.equal(mono.format,'flac');
    assert.equal('sampleRate' in mono,false);
    assert.equal('bitDepth' in mono,false);
    const mixed = await actualFetch(base+'/search?q=blend&source=mixed').then(r=>r.json());
    assert.equal(mixed.tracks.length,3);
    assert.ok(mixed.tracks.some(t=>t.id.startsWith('mo_')));
    assert.equal((await actualFetch(base+'/manifest.json').then(r=>r.json())).settings[0].options.some(
      o=>o.value==='monochrome'),true);
    assert.equal((await actualFetch(base+'/stream/bad-track')).status,404);
    assert.equal((await actualFetch(base+'/health').then(r=>r.json())).keyRequired,false);
    assert.equal(urlLog.some(u=>u.includes('muzo')),false);
  } finally {
    globalThis.fetch = actualFetch;
    await new Promise(resolve=>server.close(resolve));
  }
});
