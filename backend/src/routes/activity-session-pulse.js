import {db} from '../database.js';
import {emitTableChange} from '../lib/realtime.js';
import {requireAuth} from '../lib/auth.js';
import {createPulseService} from '../lib/activity-session-pulse.mjs';

export function mountActivitySessionPulse(app,{service=createPulseService(db,{emit:emitTableChange}),authenticate=requireAuth,startTimer=true}={}){
 app.post('/api/functions/activity-session-pulse',authenticate,async (req,res)=>{
  res.set('Cache-Control','no-store');
  try{
   const result=await service.pulse(req.user?.id);
   if(result.denied)return res.status(403).json({error:'Conta não disponível.'});
   return res.json({ok:true});
  }catch(error){console.error('activity-session-pulse:',error?.code??'unavailable');return res.status(503).json({error:'Registro de sessão indisponível.'});}
 });
 if(!startTimer)return;
 let pending=false, warnAt=0;
 const timer=setInterval(async()=>{
  if(pending)return;pending=true;
  try{await service.sweepStale();}
  catch(error){if(Date.now()-warnAt>300_000){warnAt=Date.now();console.error('activity-session-sweep:',error?.code??'unavailable');}}
  finally{pending=false;}
 },30_000);
 timer.unref();
 return ()=>clearInterval(timer);
}
