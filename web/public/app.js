const $ = selector => document.querySelector(selector);
const featured = {anilistId:145064,title:'Jujutsu Kaisen Season 2',image:'/posters/jujutsu.jpg',year:'2023',episodeCount:23};
const picks = [featured,
  {anilistId:151807,title:'Solo Leveling',image:'/posters/solo.jpg',year:'2024',episodeCount:12},
  {anilistId:166240,title:'Demon Slayer: Hashira Training Arc',image:'/posters/demon.jpg',year:'2024',episodeCount:8},
  {anilistId:154587,title:'Frieren: Beyond Journey’s End',image:'/posters/frieren.jpg',year:'2023',episodeCount:28},
  {anilistId:127230,title:'Chainsaw Man',image:'/posters/chainsaw.jpg',year:'2022',episodeCount:12},
  {anilistId:110277,title:'Attack on Titan: Final Season',image:'/posters/titan.jpg',year:'2020',episodeCount:16}];
const ref = item => item.anilistId ? `anicrowd:${item.anilistId}` : `anicrowd:mal:${item.malId}`;
let saved = {};
try {saved = JSON.parse(localStorage.getItem('kage.list')) || {};} catch {}
let route='home', live=[], searchId=0, searching=false, current, titleRequest=0, playRequest=0, hls;
const video=$('video');
async function api(path, params={}){
  const res=await fetch('/api/'+path+'?'+new URLSearchParams(params),{signal:AbortSignal.timeout(30000)});
  const data=await res.json(); if(!res.ok) throw new Error(data.error); return data;
}
function saveLabel(item){return saved[ref(item)] ? '✓  In My List' : '+  My List';}
function updateLabels(){ $('#save').textContent=saveLabel(featured); if(current) $('#player-save').textContent=saveLabel(current); }
function toggle(item){const key=ref(item); if(saved[key]) delete saved[key]; else saved[key]=item; try{localStorage.setItem('kage.list',JSON.stringify(saved));}catch{} updateLabels(); if(route==='list') display('list');}
function cards(items, ranked=false){
  $('#grid').replaceChildren(...items.map((item,i)=>{
    const card=document.createElement('button'); card.className='card'; card.type='button';
    const poster=document.createElement('span'); poster.className='poster';
    if(item.image && (/^https:\/\//i.test(item.image) || item.image.startsWith('/posters/'))){
      const img=document.createElement('img'); img.alt=''; img.src=item.image; img.loading='lazy'; img.addEventListener('error',()=>img.remove(),{once:true}); poster.append(img);
    }
    if(ranked){const rank=document.createElement('span'); rank.className='rank'; rank.textContent='#'+String(i+1).padStart(2,'0'); poster.append(rank);}
    const title=document.createElement('strong'); title.textContent=item.title; title.title=item.title;
    const meta=document.createElement('small'); meta.textContent=[item.year,item.format==='MOVIE'?'Movie':'Anime'].filter(Boolean).join('  ·  ');
    card.append(poster,title,meta); card.addEventListener('click',()=>openTitle(item)); return card;
  }));
}
function display(page){
  searchId++; route=page; searching=false;
  $('#hero').hidden=page!=='home'; $('#view-all').hidden=page!=='home';
  $('nav').querySelectorAll('button').forEach(b=>{b.classList.toggle('active',b.dataset.nav===page); if(b.dataset.nav===page)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
  $('#kicker').textContent=page==='list'?'YOUR COLLECTION':'DISCOVER';
  $('#section-title').textContent={home:'Trending Now',browse:'Browse Anime',list:'My List',search:'Search results'}[page];
  const items=page==='list'?Object.values(saved):page==='home'?(live.length?live.slice(0,6):picks):page==='browse'?(live.length?live:picks):[];
  cards(items,page==='home');
  $('#notice').textContent=page==='list'&&!items.length?'Your list is empty. Save a title to find it here.':page==='browse'&&!live.length?'Showing featured picks. Search to look up a specific title.':'';
}
function stopVideo(){hls?.destroy();hls=null;video.pause();video.removeAttribute('src');video.replaceChildren();video.load();video.hidden=true;}
async function openTitle(item, autoplay=false){
  const request=++titleRequest; playRequest++; current=item; stopVideo(); updateLabels();
  $('#player-title').textContent=item.title; $('#episode').replaceChildren(); $('#audio').value='sub'; $('#play').disabled=true;
  $('#player-status').textContent='Loading episodes…'; if(!$('#player').open) $('#player').showModal();
  try{
    const {episodes}=await api('title',{id:ref(item)}); if(request!==titleRequest)return;
    $('#episode').replaceChildren(...episodes.map(({number,title})=>new Option(title,number)));
    $('#play').disabled=!episodes.length; $('#player-status').textContent=episodes.length?'Choose an episode and audio track.':'No aired episodes were returned for this title.';
    if(autoplay && episodes.length) play();
  }catch(error){
    if(request!==titleRequest)return;
    if(item.episodeCount){
      $('#episode').replaceChildren(...Array.from({length:item.episodeCount},(_,i)=>new Option(`Episode ${i+1}`,i+1)));
      $('#play').disabled=false;
      $('#player-status').textContent='Live episode metadata is unavailable. Showing the featured episode list; stream availability may vary.';
      if(autoplay)play();
    }else $('#player-status').textContent=error.message+' Close and reopen the title to retry.';
  }
}
async function play(){
  const request=++playRequest; stopVideo(); $('#play').disabled=true; $('#player-status').textContent='Finding a stream…';
  const fail=message=>{if(request===playRequest){stopVideo();$('#player-status').textContent=message;}};
  try{
    const data=await api('play',{id:ref(current),ep:$('#episode').value,lang:$('#audio').value});
    if(request!==playRequest)return;
    for(const sub of data.subtitles){const track=document.createElement('track');track.kind='subtitles';track.src=sub.url;track.label=sub.label||'Subtitles';track.srclang=sub.lang||'en';track.default=video.children.length===0;video.append(track);}
    video.hidden=false; $('#player-status').textContent='';
    if(video.canPlayType('application/vnd.apple.mpegurl')){video.src=data.url;video.play().catch(()=>{});}
    else if(window.Hls?.isSupported()){
      hls=new Hls();hls.on(Hls.Events.ERROR,(_,error)=>{if(error.fatal)fail('This stream could not be played. Try again or choose another audio track.');});
      hls.on(Hls.Events.MANIFEST_PARSED,()=>video.play().catch(()=>{}));hls.loadSource(data.url);hls.attachMedia(video);
    }else fail('This browser does not support HLS playback.');
  }catch(error){fail(error.message);}finally{if(request===playRequest)$('#play').disabled=false;}
}
video.addEventListener('error',()=>{if(!video.hidden)$('#player-status').textContent='Playback failed. Try again or choose another audio track.';});
$('#player').addEventListener('close',()=>{titleRequest++;playRequest++;stopVideo();});
$('#play').onclick=play; $('#watch').onclick=()=>openTitle(featured,true); $('#save').onclick=()=>toggle(featured); $('#player-save').onclick=()=>toggle(current);
for(const control of [$('#episode'),$('#audio')]) control.addEventListener('change',()=>{playRequest++;stopVideo();$('#play').disabled=!$('#episode').options.length;$('#player-status').textContent='Press Play episode to use the new selection.';});
document.querySelectorAll('[data-nav]').forEach(b=>b.onclick=()=>{display(b.dataset.nav);window.scrollTo(0,0);});
$('#view-all').onclick=()=>{display('browse');window.scrollTo(0,0);};
$('#search').onsubmit=async event=>{
  event.preventDefault(); const q=new FormData(event.currentTarget).get('q').trim(); if(!q)return;
  display('search'); searching=true; window.scrollTo(0,0);
  const id=searchId; $('#section-title').textContent=`Results for “${q}”`; $('#notice').textContent='Searching…';
  const local=picks.filter(x=>x.title.toLowerCase().includes(q.toLowerCase()));
  try{const items=await api('search',{q});if(id!==searchId)return;cards(items.length?items:local);$('#notice').textContent=items.length?'':local.length?'Showing featured matches.':'No results returned. Try another title or retry later.';}
  catch(error){if(id===searchId){cards(local);$('#notice').textContent=error.message;}}
};
updateLabels();display('home');
api('home').then(({sections})=>{
  const seen=new Set(); live=sections.flatMap(x=>x.items).filter(item=>{const id=ref(item); if(seen.has(id))return false;seen.add(id);return true;});
  if(live.length&&!searching&&['home','browse'].includes(route))display(route);
}).catch(()=>{});
