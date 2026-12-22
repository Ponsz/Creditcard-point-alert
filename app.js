const $ = id => document.getElementById(id);
const NEAR = 300, ARRIVE = 100, SEARCH_RADIUS = 1800;
let watchId = null, lastFetch = 0, merchants = [], stores = [], notified = new Map();

const rad = d => d * Math.PI / 180;
function distance(a,b){
  const R=6371000, dLat=rad(b.lat-a.lat), dLon=rad(b.lon-a.lon);
  const x=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)**2;
  return 2*R*Math.asin(Math.sqrt(x));
}
function safe(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function match(name){
  const n=(name||"").toLocaleLowerCase().replace(/\s/g,"");
  return merchants.find(m=>m.aliases.some(a=>n.includes(a.toLocaleLowerCase().replace(/\s/g,""))));
}
function verdict(m){
  if(m.olive&&m.mufg)return {label:"Olive・三菱UFJカード両方の対象候補",cls:"both"};
  if(m.olive)return {label:"Olive対象候補",cls:"olive"};
  if(m.mufg)return {label:"三菱UFJカード対象候補",cls:"mufg"};
  return {label:"対象外",cls:""};
}
function showStatus(t,on=false){$("status").textContent=t;$("dot").classList.toggle("on",on);}
async function sendNotice(title,body,tag){
  if(!("Notification" in window)||Notification.permission!=="granted")return;
  try{
    if("serviceWorker" in navigator){
      const reg=await navigator.serviceWorker.ready;
      await reg.showNotification(title,{body,tag,icon:"./icon.svg"});
    }else new Notification(title,{body});
  }catch(e){console.warn("通知を表示できません",e);}
}
function render(){
  const box=$("stores");
  if(!stores.length){box.innerHTML='<div class="empty">周辺で対象候補が見つかりません．店舗データが未登録の可能性もあります．</div>';return;}
  box.innerHTML=stores.slice(0,25).map(s=>{
    const v=verdict(s.merchant);
    return `<div class="store"><div class="storeline"><span class="store-name">${safe(s.name)}</span><span class="distance">${Math.round(s.distance)}m</span></div><div class="store-sub">${safe(s.merchant.brand)} · <span class="badge ${v.cls}">${safe(v.label)}</span></div></div>`;
  }).join("");
}
async function searchStores(lat,lon){
  const q=`[out:json][timeout:20];(node(around:${SEARCH_RADIUS},${lat},${lon})[shop];way(around:${SEARCH_RADIUS},${lat},${lon})[shop];node(around:${SEARCH_RADIUS},${lat},${lon})[amenity~"^(restaurant|fast_food|cafe)$"];way(around:${SEARCH_RADIUS},${lat},${lon})[amenity~"^(restaurant|fast_food|cafe)$"];);out center tags;`;
  const res=await fetch("https://overpass-api.de/api/interpreter",{method:"POST",body:q});
  if(!res.ok)throw new Error("周辺店舗データを取得できませんでした．");
  const data=await res.json(), found=[];
  for(const e of data.elements||[]){
    const pLat=e.lat??e.center?.lat,pLon=e.lon??e.center?.lon;
    if(typeof pLat!=="number"||typeof pLon!=="number")continue;
    const name=e.tags?.name||e.tags?.brand||"名称不明";
    const m=match(name+" "+(e.tags?.brand||""));
    if(!m)continue;
    found.push({id:`${e.type}/${e.id}`,name,lat:pLat,lon:pLon,merchant:m,distance:distance({lat,lon},{lat:pLat,lon:pLon})});
  }
  const uniq=new Map();found.sort((a,b)=>a.distance-b.distance).forEach(s=>{if(!uniq.has(s.id))uniq.set(s.id,s)});
  stores=[...uniq.values()].sort((a,b)=>a.distance-b.distance);render();
  $("updated").textContent="更新 "+new Date().toLocaleTimeString("ja-JP",{hour:"2-digit",minute:"2-digit"});
}
async function onPosition(pos){
  const here={lat:pos.coords.latitude,lon:pos.coords.longitude};
  $("message").textContent=`現在地を取得中（精度 約${Math.round(pos.coords.accuracy)}m）`;
  if(Date.now()-lastFetch>60000){
    lastFetch=Date.now();
    try{await searchStores(here.lat,here.lon)}catch(e){$("message").textContent=e.message}
  }
  for(const s of stores){
    const d=distance(here,{lat:s.lat,lon:s.lon}), state=notified.get(s.id)||"";
    if(d<=NEAR && !state){
      notified.set(s.id,"near");
      await sendNotice(`${s.merchant.brand}が近くにあります`,`${Math.round(d)}m先です．支払いカードの対象条件を確認してください．`,s.id+"-near");
    }
    if(d<=ARRIVE && state!=="arrive"){
      notified.set(s.id,"arrive");
      const v=verdict(s.merchant);
      await sendNotice(`${s.merchant.brand}に到着しました`,`${v.label}．決済前に公式条件を確認してください．`,s.id+"-arrive");
    }
    if(d>NEAR+150)notified.delete(s.id);
  }
}
async function start(){
  if(!window.isSecureContext){showStatus("HTTPS接続が必要です");$("message").textContent="GitHub PagesなどHTTPSのURLで開いてください．";return;}
  if(!navigator.geolocation){showStatus("位置情報を利用できません");return;}
  try{
    if("Notification" in window && Notification.permission==="default"){
      const permission=await Notification.requestPermission();
      if(permission!=="granted")$("message").textContent="通知は許可されませんでした．店舗一覧は引き続き確認できます．";
    }
    watchId=navigator.geolocation.watchPosition(onPosition,err=>{
      $("message").textContent=`位置情報エラー：${err.message}`;
      showStatus("位置情報を取得できません");
    },{enableHighAccuracy:true,maximumAge:10000,timeout:20000});
    $("start").disabled=true;$("stop").disabled=false;showStatus("位置情報を監視中",true);
    $("message").textContent="周辺店舗を検索しています．この画面を開いたまま使用してください．";
  }catch(e){showStatus("開始できませんでした");$("message").textContent=e.message;}
}
function stop(){
  if(watchId!==null)navigator.geolocation.clearWatch(watchId);
  watchId=null;$("start").disabled=false;$("stop").disabled=true;showStatus("停止中");
  $("message").textContent="位置情報の監視を停止しました．";
}
$("start").addEventListener("click",start);$("stop").addEventListener("click",stop);
(async()=>{
  try{const r=await fetch("./merchants.json");const j=await r.json();merchants=j.merchants||[];}
  catch(e){$("message").textContent="店舗対応表を読み込めませんでした．";}
  if("serviceWorker" in navigator){try{await navigator.serviceWorker.register("./sw.js");}catch(e){console.warn(e);}}
})();
