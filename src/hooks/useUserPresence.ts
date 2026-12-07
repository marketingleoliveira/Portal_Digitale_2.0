import {useEffect} from 'react';
import {useAuth} from '@/contexts/AuthContext';

const HEARTBEAT_MS=10_000;

// Mounted once by App. Closing one browser tab never stops a server session.
export const useUserPresence=()=>{
 const {user,session}=useAuth();
 const userId=user?.id;
 const token=(session as {access_token?:string;accessToken?:string}|null)?.access_token
  || (session as {accessToken?:string}|null)?.accessToken || '';
 useEffect(()=>{
  if(!userId||!token)return;
  let live=true;
  let pending:AbortController|null=null;
  const pulse=async()=>{
   if(!live||pending||!navigator.onLine)return;
   const controller=new AbortController();
   pending=controller;
   const timeout=setTimeout(()=>controller.abort(),8000);
   try{
    await fetch('/api/functions/activity-session-pulse',{
     method:'POST',headers:{Authorization:'Bearer '+token},cache:'no-store',signal:controller.signal
    });
   }catch{ /* The server will not count time that it cannot confirm. */ }
   finally{clearTimeout(timeout);if(pending===controller)pending=null;}
  };
  const visible=()=>{if(!document.hidden)void pulse();};
  const online=()=>{void pulse();};
  const timer=setInterval(pulse,HEARTBEAT_MS);
  document.addEventListener('visibilitychange',visible);
  window.addEventListener('online',online);
  void pulse();
  return ()=>{
   live=false;
   pending?.abort();
   clearInterval(timer);
   window.removeEventListener('online',online);
   document.removeEventListener('visibilitychange',visible);
  };
 },[userId,token]);
};
