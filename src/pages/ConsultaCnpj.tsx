import VistaAberta from './VistaAberta';
import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import DashboardLayout from '@/components/layouts/DashboardLayout';
import { useAuth } from '@/contexts/AuthContext';

type Address = { tipo: string;logradouro: string;numero: string;complemento: string;bairro: string;municipio: string;uf: string;cep: string };
type Result = {endereco: Address;telefones: string[];socios: {nome: string;qualificacao: string}[]};
const streetView = 'https://www.google.com/maps/embed?pb=!4v1796654858044!6m8!1m7!1sUbda5wmh9vvpVEiUEy0GDg!2m2!1d-23.56940048714452!2d-46.60096273728899!3f242.46465!4f0!5f0.7820865974627469';
const key = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
function AddressPanel({address:e,token}:{address:Address;token:string}) {
  const street = e.tipo && !e.logradouro.toLowerCase().startsWith(e.tipo.toLowerCase()+' ') ? [e.tipo,e.logradouro].filter(Boolean).join(' ') : e.logradouro;
  const cep=e.cep.replace(/\D/g,'').replace(/^(\d{5})(\d{3})$/,'$1-$2');
  const city=[e.municipio,e.uf].filter(Boolean).join(' – ');
  const address=[street,e.numero,e.complemento,e.bairro,city,cep&&'CEP '+cep].filter(Boolean).join(', ');
  const relevant=Boolean((street && e.municipio && e.uf)||/^\d{5}-\d{3}$/.test(cep));
  const query=[street,e.numero,e.bairro,city,cep,'Brasil'].filter(Boolean).join(', ');
  const known=['HENRYFORD','AVHENRYFORD','AVENIDAHENRYFORD'].includes(key(e.logradouro))&&e.numero==='354'&&key(e.municipio)==='SAOPAULO'&&key(e.uf)==='SP'&&cep==='03109-000';
  return <section className="rounded-lg border bg-card p-4 space-y-2">
    <h2 className="font-semibold">Endereço cadastral</h2>
    <address className="not-italic font-medium">{address||'Não informado pela BrasilAPI.'}</address>
    {relevant&&<a className="text-primary underline" target="_blank" rel="noopener noreferrer" href={'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(query)}>Abrir no Google Maps</a>}
    {relevant&&(!street||!/^[0-9]/.test(e.numero)||!e.municipio||!e.uf)&&<p className="text-sm text-muted-foreground">Localização aproximada: endereço incompleto.</p>}
    {known&&<>
      <iframe title="Vista de rua da Avenida Henry Ford, 354" src={streetView} loading="lazy" allowFullScreen referrerPolicy="no-referrer" className="mt-2 h-72 w-full rounded-md border-0 sm:h-96" />
      <p className="text-sm text-muted-foreground">Imagem de abril de 2024. O panorama é rotulado como nº 344, mas mostra o nº 354 na fachada. Não confirma o complemento.</p>
    </>}
    {relevant&&<VistaAberta e={e} token={token} hasVerifiedImage={known} />}
  </section>;
}

export default function ConsultaCnpj() {
  const token = useAuth().session?.access_token || '';
  const [allowedToken,setAllowedToken]=useState('');
  const [deniedToken,setDeniedToken]=useState('');
  const [accessError,setAccessError]=useState('');
  const [cnpj,setCnpj]=useState('');
  const [result,setResult]=useState<Result|null>(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    setResult(null);setMessage('');setAccessError('');setBusy(false);setCnpj('');
    if(!token)return;
    const controller=new AbortController();
    fetch('/api/consulta-cnpj/acesso',{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:controller.signal})
      .then(async response=>{
        if(response.status===401||response.status===403){setDeniedToken(token);return;}
        if(!response.ok||!(await response.json()).allowed)throw Error();
        if(!controller.signal.aborted)setAllowedToken(token);
      }).catch(()=>{if(!controller.signal.aborted)setAccessError('Não foi possível verificar o acesso à consulta.');});
    return ()=>controller.abort();
  },[token]);
  if(token&&deniedToken===token)return <Navigate to="/dashboard" replace/>;
  return <DashboardLayout>{!token||allowedToken!==token?<p role="status">{accessError||'Verificando acesso…'}</p>:<div className="mx-auto max-w-3xl space-y-4">
    <header><h1 className="text-2xl font-bold">Consulta de CNPJ</h1><p className="text-muted-foreground">Confira endereço cadastral, telefones e quadro societário.</p></header>
    <form className="rounded-lg border bg-card p-4 space-y-2" onSubmit={async event=>{
      event.preventDefault();if(busy)return;
      setBusy(true);setResult(null);setMessage('Consultando a BrasilAPI…');
      try{
        const r=await fetch('/api/consulta-cnpj',{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({cnpj})});
        const data=await r.json().catch(()=>null);
        if(!r.ok)throw new Error(typeof data?.error==='string'?data.error:data?.error?.message||'Não foi possível concluir a consulta.');
        if(!data?.endereco)throw new Error('A consulta não retornou um resultado válido.');
        setResult(data);setMessage('');
      }catch(error){setMessage((error instanceof Error?error.message:'Falha na consulta.')+' Nenhum dado foi confirmado nesta tentativa.');}
      finally{setBusy(false);}
    }}>
      <label htmlFor="consulta-cnpj">CNPJ do estabelecimento</label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input className="rounded-md border bg-background p-2 sm:flex-1" id="consulta-cnpj" name="cnpj" value={cnpj} onChange={e=>setCnpj(e.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={24} placeholder="00.000.000/0000-00" required />
        <button type="submit" className="rounded-md bg-primary px-4 py-2 text-primary-foreground disabled:opacity-60" disabled={busy}>Consultar</button>
      </div>
    </form>
    <p role="status">{message}</p>
    {result&&<>
      <AddressPanel address={result.endereco} token={token} />
      <section className="rounded-lg border bg-card p-4"><h2 className="font-semibold">Telefones cadastrados</h2><p>{result.telefones.map(n=>n.replace(/^(\d{2})(\d{4,5})(\d{4})$/,'($1) $2-$3')).join(' · ')||'Não informados pela BrasilAPI.'}</p></section>
      <section className="rounded-lg border bg-card p-4"><h2 className="font-semibold">Sócios e administradores cadastrados</h2>{result.socios.length?<ul className="list-disc pl-5">{result.socios.map((p,i)=><li key={i}>{[p.nome,p.qualificacao].filter(Boolean).join(' · ')}</li>)}</ul>:<p>Não informados pela BrasilAPI.</p>}</section>
      <p className="text-sm text-muted-foreground">Fonte: BrasilAPI. Endereço cadastral não comprova a ocupação do imóvel.</p>
    </>}
  </div>}</DashboardLayout>;
}
