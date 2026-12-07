import { useEffect, useState } from 'react';
type Address = {logradouro:string;numero:string;municipio:string;uf:string;cep:string};
type Vista = {
  status:string;
  point:{lat:number;lon:number;precision:string;source:string}|null;
  photo?:{image:string;info:string;license:string;producer:string;meters:number;date:string|null}|null;
};
export default function VistaAberta({e,token,hasVerifiedImage}:{e:Address;token:string;hasVerifiedImage:boolean}){
  const [view,setView]=useState<Vista|null>(null);
  const [failure,setFailure]=useState(false);
  const [imageFailure,setImageFailure]=useState(false);
  const {logradouro,numero,municipio,uf,cep}=e;
  useEffect(()=>{
    const c=new AbortController();
    setView(null);setFailure(false);setImageFailure(false);
    if(!token)return ()=>c.abort();
    fetch('/api/consulta-cnpj/vista',{method:'POST',cache:'no-store',signal:c.signal,headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
     body:JSON.stringify({logradouro,numero,municipio,uf,cep})})
      .then(async r=>{if(!r.ok)throw new Error();const b=await r.json();if(!c.signal.aborted)setView(b)})
      .catch(()=>{if(!c.signal.aborted)setFailure(true)});
    return ()=>c.abort();
  },[token,logradouro,numero,municipio,uf,cep]);
  if(failure)return <p className="text-sm text-muted-foreground">Não foi possível carregar o mapa agora. Use o link do Google Maps acima.</p>;
  if(!view)return <p role="status" className="text-sm text-muted-foreground">Buscando mapa e imagens disponíveis…</p>;
  const p=view.point;
  if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lon))return <p className="text-sm text-muted-foreground">Sem ponto confirmado na base do visualizador. Use o link do Google Maps acima.</p>;
  const radius=p.precision==='approximate'?.0021:.0009;
  const map=new URL('https://www.openstreetmap.org/export/embed.html');
  map.search=new URLSearchParams({bbox:[p.lon-radius,p.lat-radius,p.lon+radius,p.lat+radius].join(','),layer:'mapnik',marker:[p.lat,p.lon].join(',')}).toString();
  const photo=hasVerifiedImage?null:view.photo;
  return <div className="space-y-2 pt-2">
    <h3 className="font-semibold">{p.precision==='approximate'?'Localização aproximada':'Localização do endereço'}</h3>
    <iframe title="Mapa do endereço cadastral" src={map.href} className="h-64 w-full rounded-md border-0" loading="lazy" referrerPolicy="no-referrer" />
    <p className="text-sm text-muted-foreground">Ponto: {p.source}. Mapa: <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© colaboradores do OpenStreetMap</a>. {p.precision==='approximate'?'O número não foi confirmado.':''}</p>
    {photo&&!imageFailure&&<figure className="space-y-1">
      <img alt="Foto de rua próxima do endereço, não uma fachada confirmada" src={photo.image} loading="lazy" referrerPolicy="no-referrer" onError={()=>setImageFailure(true)} className="max-h-96 w-full rounded-md object-contain" />
      <figcaption className="text-sm text-muted-foreground">Foto do entorno a cerca de {photo.meters} m do ponto; não confirma a fachada. {photo.date?('Captura: '+photo.date.split('-').reverse().join('/')+'. '):''}<a className="underline" href={photo.info} target="_blank" rel="noopener noreferrer">{photo.producer} / Panoramax</a>{' · '}<a className="underline" href={photo.license} target="_blank" rel="noopener noreferrer">Licença</a></figcaption>
    </figure>}
    {!hasVerifiedImage&&(!photo||imageFailure)&&<p className="text-sm text-muted-foreground">{view.status==='provider_unavailable'||imageFailure?'O serviço de fotos não respondeu.':p.precision==='approximate'?'Não exibimos foto ao localizar apenas o entorno do número.':'Nenhuma foto de rua aberta foi encontrada perto do ponto.'}</p>}
  </div>;
}
