const $ = id => document.getElementById(id);
let watchId = null, lastNotice = new Map(), lastFetch = 0, stores = [], merchantData = [];
const R_NEAR = 300, R_ARRIVE = 100, SEARCH_RADIUS = 1800;

const CARD_INFO = {
  olive: {name:"Olive", sub:"三井住友カード・登録済み"},
  mufg: {name:"三菱UFJカード", sub:"登録済み・国際ブランドは未設定"},
  jal: {name:"JALカード", sub:"一般カード・Visa"},
  ana: {name:"ANAカード", sub:"一般カード・Visa"}
};
const GENERAL_RULES = {
 olive: [
  "対象のコンビニ・飲食店などの高還元特典は，原則としてクレジットモードでのスマホのVisaタッチ決済が対象です．",
  "カード現物のタッチ決済，IC差し込み，磁気取引，iDは対象外となる特典があります．"
 ],
 mufg: [
  "三菱UFJカードの対象店舗優遇は，クレジットカード決済（差し込み），カード現物のタッチ決済，Apple PayのQUICPayが対象となる案内があります．",
  "Apple PayのMastercardタッチ決済は対象外と案内されています．店舗・サービス別条件を優先します．"
 ],
 jal: [
  "JALカード特約店は，原則としてJALカードによるクレジットカード決済（カード現物・カード番号入力等）が特約店マイルの対象です．",
  "Apple Pay・QUICPay・各種コード決済は原則として特約店マイル対象外（一部特約店を除く）です．カード現物のタッチ決済も店舗により対象外の場合があります．"
 ],
 ana: [
  "ANAカードマイルプラスは加盟店ごとに対象決済方法が異なります．VisaカードのiDは一部店舗で対象外です．",
  "Apple PayのiDが対象になるかは加盟店ごとの条件を確認してください．VisaカードのApple Payが一律対象外という扱いにはしません．"
 ]
};
function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
async function loadMerchants(){const r=await fetch("./merchants.json");if(!r.ok)throw new Error("加盟店データを読み込めません");const j=await r.json();merchantData=j.merchants||[];}
function setStatus(text,on=false){$("status").textContent=text;$("statusDot").classList.toggle("on",on);}
function distanceMeters(a,b){const rad=x=>x*Math.PI/180,R=6371000,dLat=rad(b.lat-a.lat),dLon=rad(b.lon-a.lon),x=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)**2;return 2*R*Math.asin(Math.sqrt(x));}
function matchMerchant(name){const n=(name||"").toLowerCase().replace(/\s/g,"");return merchantData.find(m=>(m.aliases||[]).some(a=>n.includes(a.toLowerCase().replace(/\s/g,""))));}
function statusLabel(status){return ({candidate:"対象候補・要確認",unknown:"店舗条件未確認",confirmed:"公式条件確認済み","not-listed":"対応表に未登録"})[status]||"未確認";}
function statusClass(status){return status==="confirmed"?"confirmed":status==="candidate"?"candidate":"unknown";}
function merchantCards(m){
 return Object.keys(CARD_INFO).map(k=>{
  const p=m.programs?.[k]||{status:"unknown",note:"店舗別条件は未登録です．"};
  return `<div><span class="status ${statusClass(p.status)}">${escapeHtml(CARD_INFO[k].name)}：${statusLabel(p.status)}</span><div class="small muted">${escapeHtml(p.note||"")}</div></div>`;
 }).join("");
}
function renderOwnedCards(){
 $("ownedCards").innerHTML=Object.entries(CARD_INFO).map(([k,v])=>`<div class="card"><strong>${escapeHtml(v.name)}</strong><span>${escapeHtml(v.sub)}</span></div>`).join("");
 $("generalRules").innerHTML=Object.entries(GENERAL_RULES).map(([k,arr])=>`<div class="rule"><strong>${escapeHtml(CARD_INFO[k].name)}</strong><ul>${arr.map(x=>`<li>${escapeHtml(x)}</li>`).join("")}</ul></div>`).join("");
}
function notify(title,body,tag){
 if(!("serviceWorker" in navigator)||Notification.permission!=="granted")return;
 navigator.serviceWorker.ready.then(reg=>reg.showNotification(title,{body,tag}));
}
async function fetchNearby(lat,lon){
 const q=`[out:json][timeout:20];(node(around:${SEARCH_RADIUS},${lat},${lon})[shop];way(around:${SEARCH_RADIUS},${lat},${lon})[shop];node(around:${SEARCH_RADIUS},${lat},${lon})[amenity~"^(restaurant|fast_food|cafe)$"];way(around:${SEARCH_RADIUS},${lat},${lon})[amenity~"^(restaurant|fast_food|cafe)$"];);out center tags;`;
 const res=await fetch("https://overpass-api.de/api/interpreter",{method:"POST",body:q});if(!res.ok)throw new Error("店舗データの取得に失敗しました");
 const data=await res.json(),out=[];
 for(const e of data.elements||[]){const lat2=e.lat??e.center?.lat,lon2=e.lon??e.center?.lon;if(typeof lat2!=="number"||typeof lon2!=="number")continue;
  const name=e.tags?.name||e.tags?.brand||e.tags?.operator||"名称不明の店舗",m=matchMerchant(name+" "+(e.tags?.brand||""));if(!m)continue;
  out.push({id:`${e.type}/${e.id}`,name,brand:m.brand,lat:lat2,lon:lon2,distance:distanceMeters({lat,lon},{lat:lat2,lon:lon2}),merchant:m});
 }
 const unique=new Map();out.sort((a,b)=>a.distance-b.distance).forEach(s=>{if(!unique.has(s.id))unique.set(s.id,s)});stores=[...unique.values()].sort((a,b)=>a.distance-b.distance);renderStores();
}
function renderStores(){
 const el=$("storeList");
 if(!stores.length){el.innerHTML='<p class="muted">周辺で対応表に一致する店舗が見つかりませんでした．店舗データ未登録の可能性もあります．</p>';return;}
 el.innerHTML=stores.slice(0,20).map(s=>`<article class="store"><div class="storetop"><strong>${escapeHtml(s.name)}</strong><span class="tag">${Math.round(s.distance)}m</span></div><div class="small muted">${escapeHtml(s.brand)}</div><div class="condition"><strong>所有カードの特典状況</strong><div>${merchantCards(s.merchant)}</div></div><div class="condition"><strong>支払い方法の確認ポイント</strong><ul><li>Olive：高還元特典はスマホのVisaタッチ決済が基本．</li><li>三菱UFJカード：カード差し込み・カード現物タッチ・Apple PayのQUICPay等，対象サービス条件を確認．</li><li>JALカード：特約店マイルはカード本体でのクレジット決済が基本．Apple Pay等は原則対象外．</li><li>ANAカード：マイルプラスの加盟店別条件でiD／Apple Payの可否を確認．</li></ul><p class="small muted">この店舗の決済条件はまだ公式確認されていません．会計前に加盟店ページを確認してください．</p></div></article>`).join("");
}
async function handlePosition(pos){
 const here={lat:pos.coords.latitude,lon:pos.coords.longitude};$("detail").textContent=`現在地を取得中：精度 約${Math.round(pos.coords.accuracy)}m`;
 if(Date.now()-lastFetch>60000){lastFetch=Date.now();try{await fetchNearby(here.lat,here.lon)}catch(e){$("detail").textContent=e.message}}
 for(const s of stores){const d=distanceMeters(here,{lat:s.lat,lon:s.lon}),key=s.id;
  if(d<=R_NEAR&&!lastNotice.has(key)){lastNotice.set(key,"near");notify(`${s.brand}が近くにあります`,`${Math.round(d)}m先 · 支払い方法とカード別条件をアプリで確認してください．`,`${key}-near`);}
  if(d<=R_ARRIVE&&lastNotice.get(key)!=="arrive"){lastNotice.set(key,"arrive");notify(`${s.brand}に到着しました`,`カード別の特典条件と決済方法を確認してください．未確認の特典は適用を保証しません．`,`${key}-arrive`);}
  if(d>R_NEAR+150)lastNotice.delete(key);
 }
}
async function start(){
 if(!navigator.geolocation){setStatus("位置情報に対応していません");return;}if(!window.isSecureContext){setStatus("HTTPS接続が必要です");return;}
 try{if("Notification"in window&&Notification.permission==="default")await Notification.requestPermission();
  watchId=navigator.geolocation.watchPosition(handlePosition,err=>{$("detail").textContent=`位置情報エラー：${err.message}`;},{enableHighAccuracy:true,maximumAge:10000,timeout:20000});
  $("startBtn").disabled=true;$("stopBtn").disabled=false;setStatus("位置情報を監視中",true);$("detail").textContent="周辺店舗を検索しています．アプリを開いたまま使用してください．";
 }catch(e){setStatus("開始できませんでした");$("detail").textContent=e.message;}
}
function stop(){if(watchId!==null)navigator.geolocation.clearWatch(watchId);watchId=null;$("startBtn").disabled=false;$("stopBtn").disabled=true;setStatus("停止中");$("detail").textContent="位置情報の監視を停止しました．";}
$("startBtn").addEventListener("click",start);$("stopBtn").addEventListener("click",stop);
(async()=>{try{if("serviceWorker"in navigator)await navigator.serviceWorker.register("./sw.js");await loadMerchants();renderOwnedCards();}catch(e){$("detail").textContent=e.message;}})();
