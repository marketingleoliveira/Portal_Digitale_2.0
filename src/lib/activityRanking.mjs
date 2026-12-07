export const MAX_SESSION_MS = 10 * 60 * 60 * 1000;
const saoPaulo = new Intl.DateTimeFormat('en-US',{
 timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
});
const parts = ms => Object.fromEntries(saoPaulo.formatToParts(ms).filter(p=>p.type!=='literal').map(p=>[p.type, Number(p.value)]));
export function activityPeriodStart(now,period) {
 const p=parts(now);
 const day=new Date(Date.UTC(p.year,p.month-1,period==='month'?1:p.day));
 if(period==='week')day.setUTCDate(day.getUTCDate()-(day.getUTCDay()+6)%7);
 const wall=day.getTime();
 let instant=wall;
 for(let i=0;i<3;i++){
   const z=parts(instant);
   const asWall=Date.UTC(z.year,z.month-1,z.day,z.hour,z.minute,z.second);
   if(asWall===wall)break;
   instant+=wall-asWall;
 }
 return instant;
}
export function sessionInterval(row,startOfPeriod,now) {
 const from=Date.parse(row?.session_start);
 if(!Number.isFinite(from)||from>=now)return null;
 const first=Math.max(from,startOfPeriod);
 // Open sessions only count time that the session itself actually recorded.
 // The user-level presence ping is not proof for multiple open sessions.
 const recorded=Number(row.duration_seconds);
 const end=row.session_end ? Date.parse(row.session_end)
   : Number.isFinite(recorded)&&recorded>0 ? from+recorded*1000 : from;
 if(!Number.isFinite(end))return null;
 const last=Math.min(end,now,from+MAX_SESSION_MS);
 return last>first?[first,last]:null;
}
export function calculateActivityRanking(profiles, sessions, start, now, limit=3) {
 const eligible=new Map(profiles.map(p=>[p.id,p]));
 const all=new Map();
 for(const s of sessions){
   if(!eligible.has(s.user_id))continue;
   const range=sessionInterval(s,start,now);
   if(!range)continue;
   if(!all.has(s.user_id))all.set(s.user_id,[]);
   all.get(s.user_id).push(range);
 }
 return [...all].map(([id,ranges])=>{
   ranges.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
   let total=0,lastStart=ranges[0][0],lastEnd=ranges[0][1];
   for(const [first,last] of ranges.slice(1)){
     if(first<=lastEnd){lastEnd=Math.max(lastEnd,last);}
     else {total+=lastEnd-lastStart;lastStart=first;lastEnd=last;}
   }
   total+=lastEnd-lastStart;
   return {...eligible.get(id),user_id:id,total_duration:Math.floor(total/1000)};
 }).filter(u=>u.total_duration>0)
   .sort((a,b)=>b.total_duration-a.total_duration||String(a.full_name??'').localeCompare(String(b.full_name??''),'pt-BR')||String(a.user_id).localeCompare(String(b.user_id)))
   .slice(0,limit);
}
