import {resolveVista} from './cnpj-vista-aberta.mjs';
const OWNER_ID = '93a24e77-0bd0-4358-99d9-87ae78650a13';
const OWNER_EMAIL = 'digitaletextilmkt@gmail.com';
const API = 'https://brasilapi.com.br/api/cnpj/v1/';
const LIMIT = 12;
const WINDOW_MS = 60000;
const MAX_RESPONSE = 256 * 1024;
const txt = value => typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0,300) : '';
const normal = value => txt(value).toUpperCase().replace(/[.\s/-]/g,'');
const matchesOwner = user => String(user?.id ?? '') === OWNER_ID && txt(user?.email).toLowerCase() === OWNER_EMAIL;
const cleanHeader = status => Number.isInteger(status) ? status : undefined;

function allowed(req,res,next){
  res.set('Cache-Control','no-store');
  if(!req.user) return res.status(401).json({error:'Entre no Portal para consultar.'});
  if(!matchesOwner(req.user)) return res.status(403).json({error:'Consulta não liberada para esta conta.'});
  return next();
}

async function readJson(response){
  const reader = response.body?.getReader();
  if (!reader) throw new Error('invalid_body');
  const bytes=[];
  let size=0;
  try {
    while(true){
      const {done,value}=await reader.read();
      if(done) break;
      size+=value.byteLength;
      if(size>MAX_RESPONSE) throw new Error('response_size');
      bytes.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(bytes,size).toString('utf8'));
  } catch(error) {
    await reader.cancel().catch(()=>{});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
function selected(raw){
  const phones=[raw.ddd_telefone_1,raw.ddd_telefone_2].map(x=>txt(x).replace(/\D/g,'')).filter(x=>x.length===10||x.length===11);
  return {
    endereco:{
      tipo:txt(raw.descricao_tipo_de_logradouro),logradouro:txt(raw.logradouro),numero:txt(raw.numero),
      complemento:txt(raw.complemento),bairro:txt(raw.bairro),municipio:txt(raw.municipio),uf:txt(raw.uf),cep:txt(raw.cep)
    },
    telefones:[...new Set(phones)],
    socios:(Array.isArray(raw.qsa)?raw.qsa:[]).slice(0,100)
      .map(p=>({nome:txt(p?.nome_socio),qualificacao:txt(p?.qualificacao_socio)})).filter(p=>p.nome)
  };
}

export function mountCnpjPilot(app,{fetchImpl=globalThis.fetch,now=Date.now}={}){
  let started=[];
  let pending=false;
  app.get('/api/consulta-cnpj/acesso',allowed,(_req,res)=>res.json({allowed:true}));
  let vistaAt=0;
  app.post('/api/consulta-cnpj/vista',allowed,async(req,res)=>{
    if(Date.now()-vistaAt<1000)return res.status(429).json({error:'Aguarde antes de consultar outra vista.'});
    vistaAt=Date.now();
    try{return res.json(await resolveVista(req.body));}
    catch{return res.status(503).json({error:'Visualizador indisponível.'});}
  });
  app.post('/api/consulta-cnpj',allowed,async (req,res)=>{
    const id=normal(req.body?.cnpj);
    if(!/^[A-Z0-9]{12}[0-9]{2}$/.test(id)) return res.status(400).json({error:'Informe 14 caracteres. Os dois últimos devem ser números.'});
    const t=now();
    started=started.filter(x=>t-x<WINDOW_MS);
    if(pending||started.length>=LIMIT){
      if(!pending)res.set('Retry-After',String(Math.max(1,Math.ceil((started[0]+WINDOW_MS-t)/1000))));
      return res.status(429).json({error:pending?'Já há uma consulta em andamento.':'Muitas consultas seguidas. Aguarde um minuto.'});
    }
    pending=true;
    started.push(t);
    const signal=AbortSignal.timeout(12000);
    let phase='upstream';
    try {
      const response=await fetchImpl(API+id,{signal,redirect:'error',headers:{Accept:'application/json','User-Agent':'DigitalePortalComercial-CnpjPilot/1.0'}});
      if(!response.ok){
        await response.body?.cancel().catch(()=>{});
        const status=cleanHeader(response.status);
        const messages={400:'A BrasilAPI rejeitou o CNPJ.',403:'A BrasilAPI recusou a requisição do servidor.',404:'A BrasilAPI não encontrou este CNPJ.',429:'A BrasilAPI limitou as requisições. Aguarde antes de tentar novamente.'};
        const code=[400,404,429].includes(status)?status:502;
        return res.status(code).json({error:messages[status]||'A BrasilAPI não concluiu a consulta.',upstream_status:status});
      }
      phase='response';
      const raw=await readJson(response);
      if(normal(raw?.cnpj)!==id) return res.status(502).json({error:'A resposta não corresponde ao CNPJ consultado.'});
      return res.json({fonte:'BrasilAPI',consultadoEm:new Date().toISOString(),...selected(raw)});
    } catch(error) {
      if(signal.aborted||error?.name==='TimeoutError')return res.status(504).json({error:'A BrasilAPI não respondeu a tempo.'});
      return res.status(502).json({error:phase==='response'?'A resposta da BrasilAPI não pôde ser lida.':'O servidor não conseguiu acessar a BrasilAPI.'});
    } finally {
      pending=false;
    }
  });
}
