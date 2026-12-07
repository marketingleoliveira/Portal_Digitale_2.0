import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/local/client';
import {activityPeriodStart,calculateActivityRanking,MAX_SESSION_MS,sessionInterval} from '@/lib/activityRanking.mjs';

type Profile={id:string;full_name:string;avatar_url:string|null;region?:string|null};
type Session={id:string;user_id:string;session_start:string;session_end:string|null;duration_seconds:number|null};
type Ranked=Profile&{user_id:string;total_duration:number};

export function useActivityRanking(period:'week'|'month'){
 const [ranking,setRanking]=useState<Ranked[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState(false);
 useEffect(()=>{
  let live=true, pending=false, dirty=false;
  let periodStart=activityPeriodStart(Date.now(),period);
  let profiles:Profile[]=[];
  let sessions=new Map<string,Session>();
  let newerRows=new Map<string,Session|null>();
  let subscription:ReturnType<typeof supabase.channel>|null=null;
  const recalculate=()=>{
   if(!live)return;
   const now=Date.now();
   const start=activityPeriodStart(now,period);
   if(start!==periodStart){periodStart=start;dirty=true;void refresh();}
   if(!dirty)return;
   dirty=false;
   setRanking(calculateActivityRanking(profiles,sessions.values(),start,now));
  };
  const refresh=async()=>{
   if(!live||pending)return;
   pending=true;
   newerRows=new Map();
   const cutoff=activityPeriodStart(Date.now(),period);
   const startIso=new Date(cutoff).toISOString();
   const lookback=new Date(cutoff-MAX_SESSION_MS).toISOString();
   const columns='id, user_id, session_start, session_end, duration_seconds';
   try{
    const [p,r,closed,open]=await Promise.all([
     supabase.from('profiles').select('id, full_name, avatar_url, region').eq('is_active',true),
     supabase.from('user_roles').select('user_id, role'),
     supabase.from('user_activity_sessions').select(columns).gte('session_end',startIso).gte('session_start',lookback),
     supabase.from('user_activity_sessions').select(columns).is('session_end',null).gte('session_start',lookback)
    ]);
    if(!live)return;
    if(p.error||r.error||closed.error||open.error)throw new Error('ranking_fetch');
    const eligible=new Set((r.data??[]).filter(row=>row.role!=='dev').map(row=>row.user_id));
    profiles=(p.data??[]).filter(row=>eligible.has(row.id));
    sessions=new Map([...(closed.data??[]),...(open.data??[])].map(row=>[row.id,row]));
    for(const [id,row] of newerRows){if(row)sessions.set(id,row);else sessions.delete(id);}
    setError(false);
    dirty=true;
    recalculate();
   }catch{if(live)setError(true);}
   finally {pending=false;if(live)setLoading(false);}
  };
  subscription=supabase.channel('activity-ranking-corrected-'+period)
   .on('postgres_changes',{event:'*',schema:'public',table:'user_activity_sessions'},(event:any)=>{
    if(!live)return;
    const row:Session|undefined=event.new;
    const id=(event.eventType==='DELETE'?event.old?.id:row?.id) as string|undefined;
    if(!id)return;
    const now=Date.now();
    const activePeriod=activityPeriodStart(now,period);
    const shouldKeep=event.eventType!=='DELETE'&&row&&sessionInterval(row,activePeriod,now);
    if(shouldKeep&&row){sessions.set(id,row);if(pending)newerRows.set(id,row);dirty=true;}
    else {const removed=sessions.delete(id);if(pending)newerRows.set(id,null);if(removed)dirty=true;}
   }).subscribe();
  void refresh();
  const reload=setInterval(refresh,30000);
  const rerank=setInterval(recalculate,1000);
  return ()=>{live=false;clearInterval(reload);clearInterval(rerank);if(subscription)void supabase.removeChannel(subscription);};
 },[period]);
 return {ranking,loading,error};
}
