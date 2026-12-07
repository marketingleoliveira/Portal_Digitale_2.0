import {randomUUID} from 'node:crypto';
// Keeps old cached tabs of the original pilot on their previous policy.
const FIRST_PILOT_ID='93a24e77-0bd0-4358-99d9-87ae78650a13';
export const STALE_MS=45_000;
const MIN_WRITE_MS=7_000, MAX_SESSION_MS=10*60*60*1000;
const legacyTables=new Set(['user_activity_sessions','user_presence']);
const stores=new WeakMap();
const validId=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
function markerStore(pool){
 if(!stores.has(pool))stores.set(pool,new Map());
 return stores.get(pool);
}
function remember(pool,id,value){
 const cache=markerStore(pool);
 if(cache.size>=2048&&!cache.has(id))cache.delete(cache.keys().next().value);
 cache.set(id,{value,until:Date.now()+(value?300_000:8000)});
}
export async function isManagedActivityAccount(pool,id){
 if(!validId(id))return false;
 if(id===FIRST_PILOT_ID)return true;
 const old=markerStore(pool).get(id);
 if(old&&old.until>Date.now())return old.value;
 const [rows]=await pool.query('SELECT 1 FROM user_activity_sessions WHERE user_id=? AND portal_pulse_at IS NOT NULL LIMIT 1',[id]);
 const latest=markerStore(pool).get(id);
 if(latest?.value&&latest.until>Date.now())return true;
 remember(pool,id,rows.length>0);
 return rows.length>0;
}
export const isManagedLegacyWrite=async (pool,user,table,row)=>Boolean(
 legacyTables.has(table)&&user?.id&&row?.user_id===user.id&&await isManagedActivityAccount(pool,user.id)
);
const millis=value=>value instanceof Date?value.getTime():Date.parse(value);
const seconds=(a,b)=>Math.max(0,Math.floor((b-a)/1000));

export function pulsePlan(rows,now,mode) {
 const [newest,...other]=rows.filter(row=>row.portal_pulse_at!=null)
   .sort((a,b)=>millis(b.portal_pulse_at)-millis(a.portal_pulse_at));
 const late=row=>!Number.isFinite(millis(row.portal_pulse_at))||
   now-millis(row.portal_pulse_at)>=STALE_MS||now-millis(row.session_start)>=MAX_SESSION_MS;
 const current=newest&&!late(newest)?newest:null;
 const toClose=[...other];
 if(newest&&!current)toClose.push(newest);
 const close=toClose.flatMap(r=>{
   const start=millis(r.session_start),last=millis(r.portal_pulse_at);
   if(!Number.isFinite(start)||!Number.isFinite(last))return [];
   const end=Math.max(start,Math.min(now,last,start+MAX_SESSION_MS));
   return [{row:r,end:new Date(end),duration:seconds(start,end)}];
 });
 return {close,current,insert:mode==='pulse'&&!current,
  update:mode==='pulse'&&current&&now-millis(current.portal_pulse_at)>=MIN_WRITE_MS};
}
export function createPulseService(pool,{now=Date.now,newId=randomUUID,emit=()=>{}}={}){
 const transact=async (mode,userId)=>{
  if(!validId(userId))return {denied:true};
  const c=await pool.getConnection();
  const messages=[];
  let response;
  try{
   await c.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
   await c.beginTransaction();
   const [[profile]]=await c.query('SELECT id, is_active FROM profiles WHERE id=? FOR UPDATE',[userId]);
   if(!profile||(mode==='pulse'&&!profile.is_active)){await c.rollback();return {denied:true};}
   const when=now();const at=new Date(when);
   const [rows]=await c.query('SELECT id,user_id,session_start,session_end,duration_seconds,portal_pulse_at FROM user_activity_sessions WHERE user_id=? AND session_end IS NULL AND portal_pulse_at IS NOT NULL ORDER BY portal_pulse_at DESC',[userId]);
   const plan=pulsePlan(rows,when,mode);
   for(const x of plan.close){
    await c.query('UPDATE user_activity_sessions SET session_end=?,duration_seconds=? WHERE id=? AND user_id=? AND session_end IS NULL AND portal_pulse_at IS NOT NULL',[x.end,x.duration,x.row.id,userId]);
    messages.push(['user_activity_sessions','UPDATE',{...x.row,session_end:x.end,duration_seconds:x.duration}]);
   }
   if(mode==='sweep'){
    if(!plan.current&&plan.close.length){
     const closed=plan.close[0].row;
     const [write]=await c.query('UPDATE user_presence SET is_online=0 WHERE user_id=? AND session_started=? AND is_online=1',[userId,closed.session_start]);
     if(write.affectedRows)messages.push(['user_presence','UPDATE',{user_id:userId,is_online:false,last_seen:closed.portal_pulse_at,session_started:closed.session_start}]);
    }
   }else{
    let session=plan.current;
    if(plan.insert){
     session={id:newId(),user_id:userId,session_start:at,session_end:null,duration_seconds:0,portal_pulse_at:at};
     await c.query('INSERT INTO user_activity_sessions (id,user_id,session_start,session_end,duration_seconds,portal_pulse_at) VALUES (?,?,?,NULL,0,?)',[session.id,userId,at,at]);
     messages.push(['user_activity_sessions','INSERT',session]);
    }else if(plan.update){
     const duration=seconds(millis(session.session_start),when);
     await c.query('UPDATE user_activity_sessions SET portal_pulse_at=?,duration_seconds=? WHERE id=? AND user_id=? AND session_end IS NULL',[at,duration,session.id,userId]);
     session={...session,portal_pulse_at:at,duration_seconds:duration};
     messages.push(['user_activity_sessions','UPDATE',session]);
    }
    if(plan.insert||plan.update){
     await c.query('INSERT INTO user_presence (id,user_id,is_online,last_seen,session_started) VALUES (?,?,1,?,?) ON DUPLICATE KEY UPDATE is_online=1,last_seen=VALUES(last_seen),session_started=VALUES(session_started)',[newId(),userId,at,session.session_start]);
     messages.push(['user_presence','UPDATE',{user_id:userId,is_online:true,last_seen:at,session_started:session.session_start}]);
    }
    response={ok:true};
   }
   await c.commit();
   if(mode==='pulse')remember(pool,userId,true);
  }catch(e){await c.rollback().catch(()=>{});throw e;}
  finally{c.release();}
  for(const event of messages){try{emit(...event);}catch{}}
  return response??{ok:true};
 };
 // The profile row serializes each account; no gap locks across other accounts.
 const handle=async (mode,userId)=>{
  for(let attempt=0;;attempt++){
   try{return await transact(mode,userId);}
   catch(error){
    if(error?.code!=='ER_LOCK_DEADLOCK'||attempt>=2)throw error;
    await new Promise(resolve=>setTimeout(resolve,12+attempt*15+Math.floor(Math.random()*12)));
   }
  }
 };
 const sweepStale=async()=>{
  const before=new Date(now()-STALE_MS);
  const [targets]=await pool.query('SELECT DISTINCT user_id FROM user_activity_sessions WHERE session_end IS NULL AND portal_pulse_at IS NOT NULL AND portal_pulse_at<=? LIMIT 64',[before]);
  const failures=[];
  for(const target of targets){
   try{await handle('sweep',target.user_id);}
   catch(error){failures.push(error);}
  }
  if(failures.length)throw failures[0];
  return {checked:targets.length};
 };
 return {pulse:userId=>handle('pulse',userId),sweepStale};
}
