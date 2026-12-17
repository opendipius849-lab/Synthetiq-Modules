import {createServer} from 'node:http';
import {request} from 'node:https';
import {lookup} from 'node:dns/promises';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import vm from 'node:vm';
import ipaddr from 'ipaddr.js';
const root = new URL('../', import.meta.url);
const catalogue = JSON.parse(readFileSync(new URL('catalogue.json', root)));
const entry = catalogue.modules.find(x => /^modules\/Synthetiq-Anime-[\w.-]+\.zip$/.test(x.file));
const archive = new URL(entry.file, root);
const unpack = name => execFileSync('unzip', ['-p', decodeURIComponent(archive.pathname), name], {encoding:'utf8'});
const manifest = JSON.parse(unpack('module.json'));
const source = new vm.Script(unpack('index.js'));
function safeURL(value) {
  const u = new URL(value);
  if (u.protocol !== 'https:' || u.port || u.username || u.password) throw Error('Invalid upstream URL');
  return u;
}
const permitted = new Set(manifest.anigo.hosts);
const allowedHeaders = headers => Object.fromEntries(Object.entries(headers || {}).filter(([key]) => /^(accept|content-type|user-agent|origin|referer|range)$/i.test(key)));
async function upstream(value, options = {}, depth = 0) {
  const u = safeURL(value);
  const {address, family} = await lookup(u.hostname);
  if (ipaddr.process(address).range() !== 'unicast') throw Error('Non-public upstream');
  const response = await new Promise((resolve, reject) => {
    const req = request(u, {method: options.method, headers: options.headers, agent:false,
      lookup: (_, opts, cb) => opts.all ? cb(null, [{address,family}]) : cb(null,address,family),
      signal: AbortSignal.timeout(12000)}, resolve);
    req.on('error', reject);
    req.end(options.body || undefined);
  });
  if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location && options.follow) {
    response.destroy();
    if (depth >= 3) throw Error('Too many redirects');
    return upstream(new URL(response.headers.location,u), {...options, method:'GET', body:null}, depth+1);
  }
  return {response, url:u};
}
async function bytes(response, max = 2500000) {
  const chunks = []; let size = 0;
  for await (const chunk of response) {size += chunk.length; if(size > max) throw Object.assign(Error('Upstream response too large'),{size}); chunks.push(chunk);}
  return Buffer.concat(chunks);
}
export function runtime(play = false, transport = upstream) {
  const context = vm.createContext({URL, URLSearchParams, TextDecoder, TextEncoder, atob, btoa, setTimeout, clearTimeout,
    fetchv2: async (value, headers, method, body, opts) => {
      const u = safeURL(value);
      if (!permitted.has(u.hostname) && (!play || !['GET','HEAD'].includes(method))) throw Error('Host not permitted');
      const {response} = await transport(u,{headers:allowedHeaders(headers),method,body});
      const result = {status:response.statusCode, headers:response.headers, contentType:response.headers['content-type']};
      const hint = Math.min(Number(opts?.maxBytesHint) || 2500000, 4194304);
      try { const raw = await bytes(response,hint); result.body = raw.toString(/\brange\b/i.test(Object.keys(headers || {}).join(' ')) ? 'latin1' : 'utf8'); result.bodyBytes = raw.length; }
      catch (error) { result.bodyDropped = true; result.bodyBytes = error.size || 0; }
      return result;
    }});
  source.runInContext(context,{timeout:1000}); return context;
}
const metadata = runtime();
const media = new Map(), byMedia = new Map();
function grant(value, headers = {}, session = '') {
  const url = safeURL(value).href;
  const key = JSON.stringify([session,url,headers]);
  const existing = byMedia.get(key);
  if(existing && media.get(existing)?.expires > Date.now()) return '/media/'+existing;
  const id = randomUUID();
  media.set(id,{url,headers,expires:Date.now()+3600000,session,key}); byMedia.set(key,id);
  while(media.size > 16000) { const first=media.keys().next().value; const record=media.get(first); if(byMedia.get(record.key)===first) byMedia.delete(record.key); media.delete(first); }
  return '/media/'+id;
}
export function rewritePlaylist(body, base, grantURL) {
  return body.split(/\r?\n/).map(line => {
    const trimmed = line.trim();
    if(!trimmed) return line;
    const resolve = ref => grantURL(safeURL(new URL(ref,base)).href);
    return trimmed.startsWith('#') ? line.replace(/\bURI="([^"]+)"/g, (_,ref) => `URI="${resolve(ref)}"`) : resolve(trimmed);
  }).join('\n');
}
const assets = {'/':['public/index.html','text/html; charset=utf-8'], '/style.css':['public/style.css','text/css'], '/app.js':['public/app.js','text/javascript'], '/hero.jpg':['public/hero.jpg','image/jpeg'], '/hls.js':['node_modules/hls.js/dist/hls.min.js','text/javascript']};
const json = (res,status,value) => { res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'}); res.end(JSON.stringify(value)); };
let active = 0;
const server = createServer(async (req,res) => {
  const u = new URL(req.url,'http://localhost');
  if(req.method !== 'GET') return json(res,405,{error:'Method not allowed'});
  res.setHeader('X-Content-Type-Options','nosniff');
  if (u.pathname === "/healthz") return json(res,200,{status:"ok"});
  try {
    if (/^\/posters\/(solo|demon|frieren|chainsaw|titan|jujutsu)\.jpg$/.test(u.pathname)) {
      res.writeHead(200,{"content-type":"image/jpeg"}); return res.end(readFileSync(new URL("public"+u.pathname,import.meta.url)));
    }
    if (Object.hasOwn(assets,u.pathname)) {
      const [file,type] = assets[u.pathname]; const content=readFileSync(new URL(file,import.meta.url));
      res.writeHead(200,{'content-type':type}); return res.end(content);
    }
    if(u.pathname.startsWith('/media/')) {
      const record=media.get(u.pathname.slice(7));
      if(!record || record.expires < Date.now()) return json(res,404,{error:'Playback link expired'});
      const {response,url}=await upstream(record.url,{headers:{...record.headers,...(req.headers.range ? {Range:req.headers.range}: {})},follow:true});
      if(response.statusCode >= 300) {response.destroy(); return json(res,502,{error:'Media source unavailable'});}
      const type = response.headers['content-type'] || '';
      if (/mpegurl/i.test(type) || /\.m3u8$/i.test(url.pathname)) {
        const playlist=(await bytes(response,1000000)).toString('utf8');
        if(!playlist.trimStart().startsWith('#EXTM3U')) return json(res,502,{error:'Invalid media playlist'});
        const body=rewritePlaylist(playlist,url,ref=>grant(ref,record.headers,record.session));
        res.writeHead(200,{'content-type':'application/vnd.apple.mpegurl'}); return res.end(body);
      }
      const out={'content-type': /^text\/vtt/i.test(type) || /\.vtt$/i.test(url.pathname) ? 'text/vtt' : 'application/octet-stream'};
      for(const key of ['content-length','content-range','accept-ranges']) if(response.headers[key]) out[key]=response.headers[key];
      res.writeHead(response.statusCode,out); res.on('close',()=>response.destroy()); response.on('error',()=>res.destroy()); return response.pipe(res);
    }
    if(!['/api/home','/api/search','/api/title','/api/play'].includes(u.pathname)) return json(res,404,{error:'Not found'});
    if(active >= 12) return json(res,503,{error:'Server busy. Please retry.'});
    active++;
    try {
      const id = u.searchParams.get('id') || '';
      const play = u.pathname === '/api/play';
      if((play || u.pathname === '/api/title') && !/^anicrowd:(?:mal:)?[1-9]\d{0,8}$/.test(id)) return json(res,400,{error:'Invalid title ID'});
      if(u.pathname === '/api/home') return json(res,200,{module:manifest.name,version:manifest.version,...await metadata.discoveryHome()});
      if(u.pathname === '/api/search') return json(res,200,await metadata.searchResults((u.searchParams.get('q') || '').slice(0,100)));
      if(!play) {
        const [details,episodes] = await Promise.all([metadata.extractDetails(id),metadata.extractEpisodes(id)]);
        return json(res,200,{details,episodes});
      }
      const ep=u.searchParams.get('ep') || '', lang=u.searchParams.get('lang') || 'sub';
      if(!/^[1-9]\d{0,3}$/.test(ep) || !manifest.anigo.languages.includes(lang)) return json(res,400,{error:'Invalid episode or audio mode'});
      const result=await runtime(true).extractStreamUrl(`${id}:${ep}`,lang);
      if(!result.url) return json(res,502,{error:'No stream found for this episode and audio mode. Try again or switch audio.'});
      const session=randomUUID();
      return json(res,200,{url:grant(result.url,allowedHeaders(result.headers),session), subtitles:(result.subtitles || []).filter(s => /^https:\/\//i.test(s.url || '')).map(s=>({url:grant(s.url,allowedHeaders(s.headers),session),label:s.label,lang:s.lang}))});
    } finally {active--;}
  } catch {if(!res.headersSent) json(res,502,{error:'The source is temporarily unavailable. Please retry.'}); else res.destroy();}
});
if(process.argv[1] && import.meta.url === new URL(process.argv[1],'file:').href) server.listen(Number(process.env.PORT || 3000),'0.0.0.0',()=>console.log('Anime website ready'));
