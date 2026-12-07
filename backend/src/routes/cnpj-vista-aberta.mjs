import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';

const INDEX = '/var/lib/portal-digitale/geografia/cnpj-vista.sqlite';
const PANORAMAX = 'https://api.panoramax.xyz/api/search';
const licenses = new Set([
  'https://creativecommons.org/licenses/by-sa/4.0/',
  'https://creativecommons.org/licenses/by/4.0/',
  'https://creativecommons.org/publicdomain/zero/1.0/'
]);
const imageHosts = new Set(['panoramax.openstreetmap.fr','panoramax.mapcomplete.org','panoramax.ign.fr']);
const short = (v,max=100) => typeof v === 'string' ? v.trim().slice(0,max) : '';
const fold = v => short(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const rad = n => n*Math.PI/180;
export function distance(a,b) {
 const q=Math.sin(rad(b.lat-a.lat)/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(rad(b.lon-a.lon)/2)**2;
 return 12742000*Math.asin(Math.sqrt(Math.min(1,q)));
}
function good(p){return Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180;}
export function pickPoint(rows,house) {
 const valid=rows.filter(good);
 const exact=valid.filter(r=>String(r.house)===house);
 if(exact.length){
  if(exact.some(a=>exact.some(b=>distance(a,b)>55)))return {precision:'ambiguous'};
  const {lat,lon}=exact[0];return {lat,lon,precision:'number'};
 }
 const near=valid.filter(x=>Number.isInteger(Number(x.house))&&Math.abs(Number(x.house)-Number(house))<=35)
   .sort((a,b)=>Math.abs(Number(a.house)-Number(house))-Math.abs(Number(b.house)-Number(house)));
 if(near.length&&good(near[0]))return {lat:near[0].lat,lon:near[0].lon,precision:'approximate'};
 return {precision:'unavailable'};
}
export function locateAddress(address,index=process.env.CNPJ_VISTA_INDEX||INDEX){
 const uf=fold(address?.uf),city=fold(address?.municipio),cep=short(address?.cep).replace(/\D/g,'');
 const street=fold(short(address?.logradouro).replace(/^(?:RUA|R|AVENIDA|AV|ALAMEDA|TRAVESSA|ESTRADA)\.?\s+/i,''));
 const digits=short(address?.numero);
 if(!/^[A-Z]{2}$/.test(uf)||!city||!street||!/^\d{8}$/.test(cep)||!/^\d{1,6}$/.test(digits)||Number(digits)<1)return {precision:'unavailable'};
 if(!existsSync(index))return {precision:'unavailable'};
 const house=String(Number(digits));
 const db=new DatabaseSync(index,{readOnly:true});
 try{
  const exact=db.prepare('SELECT house,lat,lon FROM coords WHERE uf=? AND city=? AND cep=? AND street=? AND house=? LIMIT 30').all(uf,city,cep,street,house);
  if(exact.length)return pickPoint(exact,house);
  const near=db.prepare('SELECT house,lat,lon FROM coords WHERE uf=? AND city=? AND cep=? AND street=? AND CAST(house AS INTEGER) BETWEEN ? AND ? ORDER BY abs(CAST(house AS INTEGER)-?) LIMIT 12').all(uf,city,cep,street,Number(house)-35,Number(house)+35,Number(house));
  return pickPoint(near,house);
 }finally{db.close();}
}
function safeURL(value,hosts){
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&hosts.has(u.hostname)?u.href:'';}catch{return '';}
}
export function pickPhoto(features,point){
 if(point.precision!=='number'||!good(point))return null;
 const out=[];
 for (const item of Array.isArray(features)?features.slice(0,30):[]){
  const coords=item?.geometry?.coordinates;
  if(item?.geometry?.type!=='Point'||!Array.isArray(coords)||coords.length<2)continue;
  const cam={lat:coords[1],lon:coords[0]};
  if(!good(cam))continue;
  const meters=distance(cam,point);
  if(meters>45)continue;
  const props=item.properties||{};
  if(props['geovisio:visibility']&&!['public','anyone'].includes(props['geovisio:visibility']))continue;
  const asset=item.assets?.sd||item.assets?.thumb;
  if(!['image/jpeg','image/png','image/webp'].includes(asset?.type))continue;
  const href=safeURL(asset.href,imageHosts);
  const license=(item.links||[]).find(l=>l.rel==='license')?.href;
  const producer=short(props['geovisio:producer'],120);
  const id=short(item.id,50);
  if(!href||!licenses.has(license)||!producer||!/^[\da-f-]{36}$/i.test(id))continue;
  const date=/^\d{4}-\d{2}-\d{2}T/.test(props.datetime||'')?props.datetime.slice(0,10):null;
  out.push({image:href,license,producer,date,meters:Math.round(meters),info:'https://explore.panoramax.fr/?pic='+encodeURIComponent(id)});
 }
 return out.sort((a,b)=>a.meters-b.meters)[0]||null;
}
const cache=new Map();
export async function nearbyPhoto(point,{fetcher=globalThis.fetch,useCache=true}={}){
 if(point.precision!=='number'||!good(point))return null;
 const id=[point.lat.toFixed(6),point.lon.toFixed(6)].join(',');
 const old=useCache&&cache.get(id);
 if(old&&old.until>Date.now())return old.photo;
 const dLat=47/111195,dLon=dLat/Math.cos(rad(point.lat));
 const u=new URL(PANORAMAX);
 u.search=new URLSearchParams({bbox:[point.lon-dLon,point.lat-dLat,point.lon+dLon,point.lat+dLat].join(','),limit:'15'});
 const response=await fetcher(u,{signal:AbortSignal.timeout(5300),redirect:'error',headers:{Accept:'application/geo+json, application/json','User-Agent':'DigitalePortal20-VistaRua/0.1'}});
 if(!response.ok)throw Error('imagery_unavailable');
 const raw=await response.json();
 const photo=pickPhoto(raw.features,point);
 if(useCache){if(cache.size>=150)cache.delete(cache.keys().next().value);cache.set(id,{photo,until:Date.now()+60*60*1000});}
 return photo;
}
export async function resolveVista(address,options={}){
 const point=locateAddress(address,options.index);
 if(!good(point))return {point:null,status:point.precision};
 const coords={...point,source:'IBGE CNEFE 2022'};
 if(point.precision!=='number')return {point:coords,status:'approximate',photo:null};
 try{
  const photo=await nearbyPhoto(point,options);
  return {point:coords,status:photo?'photo':'no_coverage',photo};
 }catch{
  return {point:coords,status:'provider_unavailable',photo:null};
 }
}
