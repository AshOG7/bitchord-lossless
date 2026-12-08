import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {handle} from './server.mjs';
const key='muzo_live_test_1234567890', id='R-hYM3BqTbA';
const json=x=>new Response(JSON.stringify(x),{headers:{'content-type':'application/json'}});
test('BitChord manifest, search, stream and byte-range audio',async()=>{
  const previous=globalThis.fetch;
  const seen=[];
  globalThis.fetch=async (url,opts={})=>{
    seen.push([String(url),opts]);
    if(String(url).includes('/ytm/search')) return json({items:[{videoId:id,title:'Self Aware',artists:[{name:'Temper City'}],duration:'3:01'}]});
    if(String(url).includes('/stream/lossless')) return json({url:'https://cdn.example/muzo/cdn/flac/lossless/'+id});
    if(String(url).includes('/muzo/cdn/')) {
      assert.equal(opts.headers.Authorization,'Bearer '+key);
      assert.equal(opts.headers.Range,'bytes=2-5');
      return new Response('cdef',{status:206,headers:{'content-range':'bytes 2-5/123','content-length':'4','content-type':'audio/flac'}});
    }
    throw Error('unexpected upstream');
  };
  const server=http.createServer(handle());
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const root='http://127.0.0.1:'+server.address().port+'/k/'+key;
  // Use the original fetch to call the local server, keeping upstream stub isolated.
  try {
    const manifest=await previous(root+'/manifest.json').then(r=>r.json());
    assert.equal(manifest.id,'in.ashog7.muzo.fast');
    assert.equal(manifest.settings[0].key,'quality');
    const search=await previous(root+'/search?q=Self+Aware').then(r=>r.json());
    assert.equal(search.tracks[0].id,id);assert.equal(search.tracks[0].duration,181);
    const stream=await previous(root+'/stream/'+id).then(r=>r.json());
    assert.equal(stream.codec,'flac');
    assert.equal('bitDepth' in stream,false);
    const media=await previous(stream.url,{headers:{Range:'bytes=2-5'}});
    assert.equal(media.status,206);
    assert.equal(media.headers.get('content-range'),'bytes 2-5/123');
    assert.equal(await media.text(),'cdef');
    const cached=await previous(root+'/search?q=Self+Aware');
    assert.equal(cached.headers.get('x-cache'),'HIT');
    assert.equal(seen.filter(([u])=>u.includes('/ytm/search')).length,1);
  } finally {await new Promise(resolve=>server.close(resolve));globalThis.fetch=previous;}
});
