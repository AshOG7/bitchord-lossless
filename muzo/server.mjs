import http from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const API = 'https://data.kouzu.in/api/v1';
const ID = /^[A-Za-z0-9_-]{11}$/;
const KEY = /^[A-Za-z0-9_-]{12,180}$/;
const searchCache = new Map(), mediaCache = new Map();
const hash = s => createHash('sha256').update(s).digest('hex').slice(0,20);
function send(res,status,value,extra={}) {
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','access-control-allow-origin':'*',...extra});
  res.end(JSON.stringify(value));
}
function parseTime(v) {
  if (typeof v === 'number') return v > 150000 ? Math.round(v/1000) : v;
  if (typeof v === 'string' && /^[0-9]+(:[0-9]{1,2}){1,2}$/.test(v)) return v.split(':').reduce((a,n)=>a*60+Number(n),0);
  const n=Number(v); return Number.isFinite(n) && v!=null ? n : undefined;
}
function tracksFrom(body) {
  const choices=[body?.items,body?.tracks,body?.songs,body?.results?.songs,body?.data?.items,body?.data?.songs,body?.results];
  const rows=choices.find(Array.isArray)||[];
  return rows.slice(0,20).map(t=>{
    const id=String(t?.videoId||t?.id||'');
    if(!ID.test(id)||!t?.title)return null;
    const artist=Array.isArray(t.artists)?t.artists.map(a=>typeof a==='string'?a:a?.name).filter(Boolean).join(', '):String(t.artist||t.artists?.name||'');
    const thumbs=t.thumbnails||[];
    const thumb=Array.isArray(thumbs)?thumbs.slice().sort((a,b)=>(b.width||0)-(a.width||0))[0]?.url:undefined;
    const duration=parseTime(t.durationSeconds??t.duration);
    return {id,title:String(t.title),artist,album:typeof t.album==='string'?t.album:(t.album?.name||''),...(duration!==undefined?{duration}:{}),...(thumb?{artworkURL:thumb}:{}),format:'flac',audioQuality:'LOSSLESS'};
  }).filter(Boolean).slice(0,15);
}
function lookup(cache,id) {const item=cache.get(id);if(item&&item.until>Date.now())return item.value;cache.delete(id);return null;}
function save(cache,id,value,ttl) {if(cache.size>=500)cache.delete(cache.keys().next().value);cache.set(id,{value,until:Date.now()+ttl});}
async function api(path,key) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),10000);
  try {
    const result=await fetch(API+path,{headers:{'X-API-Key':key,'Authorization':'Bearer '+key},signal:controller.signal});
    if(!result.ok)throw Object.assign(new Error('Muzo API unavailable'),{status:result.status});
    return await result.json();
  } finally {clearTimeout(timer);}
}
function sources(data) {
  const value=data?.data||data;
  const urls=[value?.url,...(Array.isArray(value?.urls)?value.urls:[])].filter(Boolean).map(x=>typeof x==='string'?x:x?.url);
  return [...new Set(urls.filter(x=>{try{const u=new URL(x);return u.protocol==='https:'&&u.pathname.startsWith('/muzo/cdn/');}catch{return false;}}))];
}
function page() {
  return '<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>AshOG7 Muzo Fast</title><style>body{font:16px system-ui;background:#101b24;color:white;max-width:580px;margin:8vh auto;padding:20px}main{background:#1c2d38;padding:25px;border-radius:16px}input{padding:14px;width:100%;box-sizing:border-box}button{padding:13px;margin-top:12px;background:#7ce5c0;border:0;border-radius:9px}#out{overflow-wrap:anywhere}</style><main><h1>AshOG7 Muzo Fast</h1><p>Generate a personal BitChord add-on URL using your own Muzo Data API key. The form does not transmit your key; the add-on URL contains it, so keep that link private. Each friend should use their own key.</p><input id="k" type="password" placeholder="Your own Muzo API key"><button id="go">Generate BitChord URL</button><p id="out"></p><p><small>Install in BitChord → Settings → Sources. Free Muzo request limits apply. Unofficial integration. Audio is relayed with HTTP Range support.</small></p></main><script>document.getElementById("go").onclick=()=>{const k=document.getElementById("k").value.trim(),o=document.getElementById("out");if(!/^[A-Za-z0-9_-]{12,180}$/.test(k)){o.textContent="Invalid key format";return}const u=location.origin+"/k/"+k+"/manifest.json";o.textContent=u;let b=document.createElement("button");b.textContent="Copy URL";b.onclick=()=>navigator.clipboard.writeText(u);o.append(document.createElement("br"),b)}</script></html>';
}
async function relay(req,res,key,id,quality) {
  const cacheKey=hash(key)+':'+id+':'+quality;
  let urls=lookup(mediaCache,cacheKey);
  if(!urls) {
    const response=await api('/stream/'+quality+'?id='+encodeURIComponent(id),key);
    urls=sources(response);
    if(!urls.length)throw Error('No CDN URL from Muzo');
    save(mediaCache,cacheKey,urls,180000);
  }
  let lastStatus=502;
  for(const url of urls) {
    try {
      const h={Authorization:'Bearer '+key};
      if(req.headers.range)h.Range=String(req.headers.range);
      if(req.headers['if-range'])h['If-Range']=String(req.headers['if-range']);
      const upstream=await fetch(url,{method:req.method,headers:h,signal:AbortSignal.timeout(25000)});
      if(!upstream.ok && upstream.status!==416){lastStatus=upstream.status;await upstream.body?.cancel();continue;}
      const forwarded={};
      for(const name of ['content-type','content-length','content-range','accept-ranges','etag','last-modified']) {
        const value=upstream.headers.get(name);if(value)forwarded[name]=value;
      }
      forwarded['content-type']||=quality==='aac'?'audio/mp4':'audio/flac';
      forwarded['accept-ranges']||='bytes';
      res.writeHead(upstream.status,forwarded);
      if(req.method==='HEAD'||!upstream.body){await upstream.body?.cancel();res.end();return;}
      try{await pipeline(Readable.fromWeb(upstream.body),res);}catch{res.destroy();}
      return;
    } catch(e) {if(res.headersSent){res.destroy();return;}}
  }
  send(res,lastStatus===401?502:lastStatus,{error:'Muzo CDN unavailable'});
}
export function handle() {
  return async(req,res)=>{
    if(req.method==='OPTIONS'){res.writeHead(204,{'access-control-allow-origin':'*'});res.end();return;}
    if(req.method!=='GET'&&req.method!=='HEAD')return send(res,405,{error:'Method not allowed'});
    const url=new URL(req.url,'http://localhost');
    if(url.pathname==='/health')return send(res,200,{status:'ok',source:'muzo'});
    if(url.pathname==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer'});res.end(page());return;}
    const parts=/^\/k\/([^/]+)\/(manifest\.json|search|stream\/[^/]+|audio\/[^/]+)$/.exec(url.pathname);
    if(!parts||!KEY.test(parts[1]))return send(res,404,{error:'Not found'});
    const [_,key,route]=parts;
    if(route==='manifest.json')return send(res,200,{id:'in.ashog7.muzo.fast',name:'AshOG7 Muzo Fast',version:'1.0.0',resources:['search','stream'],checkValidLossless:0,allowDownloads:0,settings:[{key:'quality',type:'select',default:'lossless',options:[{label:'Lossless FLAC',value:'lossless'},{label:'High AAC',value:'high'}]}]});
    if(route==='search'){
      const q=(url.searchParams.get('q')||'').trim().slice(0,160);
      if(!q)return send(res,400,{error:'Missing q'});
      const ck=hash(key)+':'+q.toLowerCase();
      const hit=lookup(searchCache,ck);
      if(hit)return send(res,200,{tracks:hit},{'x-cache':'HIT'});
      try{
        const data=await api('/ytm/search?q='+encodeURIComponent(q)+'&filter=songs&limit=20',key);
        const tracks=tracksFrom(data);save(searchCache,ck,tracks,600000);
        return send(res,200,{tracks},{'x-cache':'MISS'});
      }catch(e){return send(res,e.status===429?429:502,{error:e.status===429?'Muzo API request quota reached':'Muzo search unavailable'});}
    }
    const m=/^(stream|audio)\/([^/]+)$/.exec(route);
    if(!m||!ID.test(m[2]))return send(res,404,{error:'Invalid track ID'});
    const quality=/aac|high|low|320/i.test(url.searchParams.get('quality')||'')?'aac':'lossless';
    if(m[1]==='stream'){
      const protocol=req.headers['x-forwarded-proto']==='https'?'https':'http';
      const origin=protocol+'://'+req.headers.host;
      return send(res,200,{url:origin+'/k/'+key+'/audio/'+m[2]+'?quality='+quality,format:quality==='aac'?'aac':'flac',codec:quality==='aac'?'aac':'flac',container:quality==='aac'?'m4a':'flac',quality:quality==='aac'?'High AAC':'Lossless FLAC',mimeType:quality==='aac'?'audio/mp4':'audio/flac',manifest:'none',encrypted:false});
    }
    try{return await relay(req,res,key,m[2],quality);}
    catch(e){return send(res,e.status===429?429:502,{error:e.status===429?'Muzo daily quota reached':'Audio unavailable'});}
  };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  http.createServer(handle()).listen(Number(process.env.PORT||8080),'0.0.0.0',()=>console.log('Muzo Fast listening'));
}