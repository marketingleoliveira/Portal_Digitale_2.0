import {browserVisit} from './prospecting-browser.mjs';
import {containsCnpj as browserContainsCnpj, plain as browserPlain} from './prospecting-verification.mjs';

// DIGITALE_PIXEL_DISCOVERY_V1
import { DatabaseSync } from 'node:sqlite';


// DIGITALE_PIXEL_PERSISTENT_V2


// DIGITALE_PIXEL_V3

let lastPixelReconciliation = 0;

async function reconcilePixel(mysql) {
  if (!process.env.STATE_DIRECTORY?.includes(
      'digitale-pixel-research')) return;

  if (Date.now()-lastPixelReconciliation < 60000) return;

  const [rows] = await mysql.execute(`
    SELECT cnpj FROM prospecting_approved_leads
    UNION
    SELECT cnpj FROM ia_digitale_approved_v2
    UNION
    SELECT cnpj FROM prospecting_auto_deliveries
  `);

  const db = researchDB();

  try {
    db.exec('BEGIN IMMEDIATE');

    const update = db.prepare(`
      UPDATE research
      SET status='approved',
          last_reason='conciliado_aprovacao_existente',
          updated_at=unixepoch()
      WHERE cnpj=? AND status<>'approved'
    `);

    const sdr=new DatabaseSync('/var/cache/pixel-sdr/prospects.sqlite',{readOnly:true});
    try { rows.push(...sdr.prepare("SELECT DISTINCT cnpj FROM prospects").all()); } finally { sdr.close(); }
    let reconciled = 0;

    for (const row of rows) {
      const cnpj = String(row.cnpj || '')
        .replace(/\D/g,'');

      if (cnpj.length===14) {
        reconciled += Number(update.run(cnpj).changes);
      }
    }

    db.exec('COMMIT');
    lastPixelReconciliation = Date.now();

    console.log(JSON.stringify({
      event:'pixel_reconciliation',
      reconciled
    }));

  } catch(error) {
    try { db.exec('ROLLBACK'); } catch {}
    throw error;
  } finally {
    db.close();
  }
}

async function enrichPixel(plan) {
  if (!plan?.pixelCnpj) return plan;

  const db = researchDB();

  try {
    const row = db.prepare(`
      SELECT * FROM research WHERE cnpj=?
    `).get(plan.pixelCnpj);

    if (!row) return plan;

    const control = db.prepare(`
      SELECT available_after
      FROM registry_control WHERE id=1
    `).get();

    const now = Math.floor(Date.now()/1000);

    if (
      Number(row.registry_checked_at || 0)
        < now-604800 &&
      Number(control.available_after || 0)<=now
    ) {
      try {
        // Intervalo técnico entre consultas cadastrais.
        db.prepare(`
          UPDATE registry_control
          SET available_after=unixepoch()+22
          WHERE id=1
        `).run();

        const record = await getPublic(
          'https://brasilapi.com.br/api/cnpj/v1/'+row.cnpj
        );
        const data = JSON.parse(record.body);

        if (String(data.cnpj || '').replace(/\D/g,'')
            !== row.cnpj) {
          throw Error('registry_identity_mismatch');
        }

        const legal = String(data.razao_social || '')
          .trim();

        const trade = String(data.nome_fantasia || '')
          .trim();

        const registryStatus =
          Number(data.situacao_cadastral)===2
          ? 'active'
          : 'not_confirmed_active';

        db.prepare(`
          UPDATE research
          SET legal_name=?,
              trade_name=COALESCE(NULLIF(?,''),trade_name),
              registry_checked_at=unixepoch(),
              registry_status=?,
              registry_reason=NULL,
              updated_at=unixepoch()
          WHERE cnpj=?
        `).run(
          legal,trade,registryStatus,row.cnpj
        );

        const rawCapital=data.capital_social;
        const capital=rawCapital!==null&&rawCapital!==undefined&&rawCapital!==''&&Number.isFinite(Number(rawCapital))&&Number(rawCapital)>=0?Number(rawCapital):null;
        const size=String(data.porte||'').trim();
        const opened=String(data.data_inicio_atividade||'').trim();
        const age=Number.isFinite(Date.parse(opened))?Math.max(0,(Date.now()-Date.parse(opened))/31557600000):null;
        const capPoints=capital===null?0:capital>=1000000?25:capital>=300000?20:capital>=100000?15:capital>=30000?8:3;
        const sizePoints=/DEMAIS/i.test(size)?15:/PEQUENO/i.test(size)?10:/MICRO/i.test(size)?5:0;
        const agePoints=age===null?0:age>=5?10:age>=3?7:age>=1?3:0;
        const commercialScore=(row.fitness_hint?30:0)+capPoints+sizePoints+agePoints;
        db.prepare('UPDATE research SET capital_social=?,company_size=?,opened_at=?,commercial_score=? WHERE cnpj=?').run(capital,size||null,opened||null,commercialScore,row.cnpj);
        const phoneFields=['ddd_telefone_1','ddd_telefone_2'];
        const phoneKnown=phoneFields.every(k=>Object.prototype.hasOwnProperty.call(data,k));
        const phoneAbsent=phoneKnown&&phoneFields.every(k=>data[k]===null||String(data[k]).trim()==='');
        if(phoneAbsent){
          db.exec('BEGIN IMMEDIATE');
          try{
            db.prepare("UPDATE research SET status='rejected',last_reason='telefone_ausente_base_cadastral',updated_at=unixepoch() WHERE cnpj=? AND status='researching'").run(row.cnpj);
            db.prepare("UPDATE attempts SET status='rejected',reason='telefone_ausente_base_cadastral',finished_at=unixepoch() WHERE id=? AND status='running'").run(plan.attemptId);
            db.exec('COMMIT');
          }catch(e){db.exec('ROLLBACK');throw e;}
          return {...plan,phoneRejected:true};
        }
        row.legal_name = legal;
        row.trade_name = trade || row.trade_name;

        console.log(JSON.stringify({
          event:'pixel_registry_enriched',
          cnpj:row.cnpj,
          registryStatus
        }));

      } catch(error) {
        db.prepare(`
          UPDATE research
          SET registry_reason=?
          WHERE cnpj=?
        `).run(
          String(error.message).slice(0,250),
          row.cnpj
        );

        db.prepare(`
          UPDATE registry_control
          SET available_after=MAX(
            available_after,unixepoch()+900
          )
          WHERE id=1
        `).run();
      }
    }

    const clean = value => String(value || '')
      .replace(/["\r\n]/g,' ')
      .trim().slice(0,160);

    const legal = clean(row.legal_name);
    const trade = clean(row.trade_name);
    const city = clean(row.city);

    const cnpj = row.cnpj;
    const formatted = cnpj.replace(
      /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
      '$1.$2.$3/$4-$5'
    );

    const queries = [
      legal ? `"${legal}" ${city} confecção` : '',
      trade ? `"${trade}" ${city} fabricante` : '',
      `"${formatted}"`,
      `"${cnpj}" confecção`
    ].filter(Boolean);

    plan.identityNames = [legal, trade].filter(Boolean);
    plan.q = queries[
      (Math.max(1,row.attempts)-1)%queries.length
    ];

    plan.q += ' -site:inddex.com.br -site:informecadastral.com.br -site:benditoguia.com.br -site:brasilapifacil.com.br';

    db.prepare(`
      UPDATE attempts SET query=? WHERE id=?
    `).run(plan.q,plan.attemptId);

    db.prepare(`
      UPDATE research SET last_query=? WHERE cnpj=?
    `).run(plan.q,row.cnpj);

    return plan;

  } finally {
    db.close();
  }
}

function pixelProviderAvailable(engine) {
  if (!process.env.STATE_DIRECTORY?.includes(
      'digitale-pixel-research')) return true;

  const db = researchDB();

  try {
    const row = db.prepare(`
      SELECT available_after
      FROM providers WHERE engine=?
    `).get(engine);

    return !row ||
      Number(row.available_after)
      <= Math.floor(Date.now()/1000);

  } finally {
    db.close();
  }
}

function pixelProviderFailure(engine,reason) {
  if (!process.env.STATE_DIRECTORY?.includes(
      'digitale-pixel-research')) return;

  const db = researchDB();

  try {
    db.prepare(`
      UPDATE providers
      SET failures=failures+1,
          last_failure=unixepoch(),
          available_after=unixepoch()+
            MIN(3600,300*(failures+1)),
          last_reason=?
      WHERE engine=?
    `).run(String(reason).slice(0,200),engine);

  } finally {
    db.close();
  }
}


function researchDB() {
  const db = new DatabaseSync(
    '/var/lib/digitale-pixel-research/research.sqlite3'
  );
  db.exec('PRAGMA busy_timeout=10000');
  return db;
}

function pixelSearchPlan(cursor, settings, fallback) {

  // Somente o serviço independente possui acesso de escrita.
  if (!process.env.STATE_DIRECTORY?.includes(
    'digitale-pixel-research'
  )) return fallback;

  // Priorizar a fila persistente em todos os ciclos deste serviço.

  const db = researchDB();

  try {
    db.exec('BEGIN IMMEDIATE');

    // Recuperar consultas interrompidas.
    db.exec(`
      UPDATE attempts
      SET status='interrupted',
          reason='interrupted_or_expired',
          finished_at=unixepoch()
      WHERE status='running'
        AND started_at < unixepoch()-1800;

      UPDATE research
      SET status='retry',
          next_attempt_at=unixepoch(),
          last_reason='interrupted_or_expired'
      WHERE status='researching'
        AND last_attempt_at < unixepoch()-1800;
    `);

    const states = settings.states || ['SP'];

    if (!states.length) {
      db.exec('COMMIT');
      return fallback;
    }

    const row = db.prepare(`
      SELECT *
      FROM research
      WHERE status IN ('pending','retry')
        AND next_attempt_at<=unixepoch()
        AND uf IN (${states.map(()=>'?').join(',')})
      ORDER BY fitness_hint DESC,
               CASE WHEN status='pending' THEN 0 ELSE 1 END,
               COALESCE(commercial_score,0) DESC,
               score DESC,
               next_attempt_at,
               cnpj
      LIMIT 1
    `).get(...states);

    if (!row) {
      db.exec('COMMIT');
      return fallback;
    }

    const providers = db.prepare(`
      SELECT engine
      FROM providers
      WHERE available_after<=unixepoch()
      ORDER BY failures, engine
    `).all();

    if (!providers.length) {
      db.exec('COMMIT');
      return fallback;
    }

    const engine =
      providers[row.attempts % providers.length].engine;

    const clean = value => String(value || '')
      .replace(/["\r\n]/g,' ')
      .trim()
      .slice(0,160);

    const name = clean(row.trade_name);
    const legal = clean(row.legal_name);
    const city = clean(row.city);

    const queries = [
      `"${row.cnpj}" confecção`,
      name ? `"${name}" ${city} ${row.uf} confecção` : '',
      legal ? `"${legal}" ${city} ${row.uf}` : '',
      `"${row.cnpj}" ${city} fabricante`
    ].filter(Boolean);

    const q = queries[row.attempts % queries.length];

    db.prepare(`
      UPDATE research
      SET status='researching',
          attempts=attempts+1,
          last_attempt_at=unixepoch(),
          last_engine=?,
          last_query=?,
          updated_at=unixepoch()
      WHERE cnpj=?
    `).run(engine,q,row.cnpj);

    const attempt = db.prepare(`
      INSERT INTO attempts(cnpj,engine,query,status)
      VALUES(?,?,?,'running')
    `).run(row.cnpj,engine,q);

    db.exec('COMMIT');

    console.log(JSON.stringify({
      event:'pixel_persistent_research',
      cnpj:row.cnpj,
      fitness:row.fitness_hint,
      attempt:row.attempts+1,
      engine
    }));

    return {
      q,
      pageno:1,
      engines:engine,
      pixelCnpj:row.cnpj,
      attemptId:Number(attempt.lastInsertRowid)
    };

  } catch(error) {
    try { db.exec('ROLLBACK'); } catch {}
    console.error('pixel_queue_error',error.message);
    return fallback;
  } finally {
    db.close();
  }
}

function finishPixelResearch(plan,result,error) {
  if (!plan?.attemptId) return;

  const db = researchDB();

  try {
    db.exec('BEGIN IMMEDIATE');

    const found = Number(result?.found || 0);
    const recovered = Number(result?.recovered || 0);
    const received = Number(result?.received || 0);
    const checked = Number(result?.checked || 0);

    const reason = error
      ? String(error.message).slice(0,250)
      : found+recovered>0
        ? 'site_encaminhado_identidade_pendente'
        : received===0
          ? 'nenhum_resultado'
          : checked===0
            ? 'nenhum_site_elegivel'
            : 'evidencia_insuficiente_ou_dominio_existente';

    const status = error ? 'technical_failure'
      : found+recovered>0 ? 'forwarded'
      : 'inconclusive';

    db.prepare(`
      UPDATE attempts
      SET status=?,reason=?,received=?,checked=?,
          found=?,engine=?,finished_at=unixepoch()
      WHERE id=?
    `).run(
      status,reason,received,checked,found+recovered,
      plan.engines,plan.attemptId
    );

    // Encaminhamento de site não comprova o CNPJ.
    // Manter candidato disponível para nova pesquisa.
    db.prepare(`
      UPDATE research
      SET status='retry',
          last_reason=?,
          next_attempt_at=unixepoch()+
            CASE
              WHEN ?='forwarded' THEN 86400
              WHEN ?='technical_failure' THEN 900
              ELSE MIN(604800,1800*(1+attempts))
            END,
          updated_at=unixepoch()
      WHERE cnpj=?
    `).run(reason,status,status,plan.pixelCnpj);

    for (const engine of result?.degraded || []) {
      db.prepare(`
        UPDATE providers
        SET failures=failures+1,
            last_failure=unixepoch(),
            available_after=unixepoch()+900,
            last_reason='provider_unavailable'
        WHERE engine=?
      `).run(engine);
    }

    if (!error) {
      db.prepare(`
        UPDATE providers
        SET failures=0,
            available_after=0,
            last_success=unixepoch()
        WHERE engine=?
      `).run(plan.engines);
    }

    db.exec('COMMIT');

    console.log(JSON.stringify({
      event:'pixel_research_finished',
      cnpj:plan.pixelCnpj,
      status,reason,found,received,checked
    }));

  } catch(e) {
    try { db.exec('ROLLBACK'); } catch {}
    console.error('pixel_history_error',e.message);
  } finally {
    db.close();
  }
}


import {hasConfeccaoLegalName} from './prospecting-approval-policy.mjs';
import {DEFAULT_SETTINGS,STATES} from './digitale-ai-settings.mjs';
import crypto from 'node:crypto';
import {getPublic} from './prospecting-verification.mjs';
import {blockedProspectingSource,apparelSearchHint,officialManufacturerPage} from './prospecting-source-quality.mjs';
import {domainOf,excludedDomain} from './prospecting-auto-verification.mjs';
import {contactLinks} from './prospecting-site-pages.mjs';
import {VERIFICATION_POLICY,recoverableCandidate,recoverCandidate} from './prospecting-candidate-recovery.mjs';

const commercialTerms=['confecção de','fábrica de','indústria de confecções de','fabricante de','produção própria de','confecção private label de'];
const paulistaCities=['Americana','Campinas','São José do Rio Preto','Sorocaba','São José dos Campos','Ribeirão Preto','Franca','Birigui','Guarulhos','Osasco','Santo André','São Bernardo do Campo','Indaiatuba','Santa Bárbara d\'Oeste','Nova Odessa','Limeira','Piracicaba','Jundiaí','São Carlos','Araraquara','Bauru','Marília','Presidente Prudente','Brás São Paulo','Cerquilho','Tietê','Ibitinga','Laranjal Paulista','Mogi das Cruzes','Itatiba','Atibaia','Bragança Paulista','Hortolândia','Sumaré','São Roque','Santos'];
export const SEARCH_SPAN=DEFAULT_SETTINGS.states.length*(paulistaCities.length+1)*DEFAULT_SETTINGS.segments.length*commercialTerms.length*3*2;
export function searchPlan(cursor,settings=DEFAULT_SETTINGS) {
  if(!Number.isSafeInteger(cursor)||cursor<0)throw Error('invalid_search_cursor');
  const states=[...new Set(settings.states)].sort();
  let segments=settings.segments.map(s=>s.trim()).filter(Boolean);
  // O CNAE 1412-6/01 cobre peças de vestuário; prioriza o segmento já configurado.
  if(settings.cnaes?.includes('1412601'))segments=[...new Set(['roupas','vestuário','peças de vestuário','moda feminina','moda masculina','moda infantil','camisetas','jeans','alfaiataria',...segments])];
  if(!states.length||!segments.length)throw Error('search_regions_empty');
  // Alterna peças/segmentos antes de repetir dezenas de buscas do mesmo produto.
  const uf=states[cursor%states.length],regionalCursor=Math.floor(cursor/states.length);
  const cities=uf==='SP'?['',...paulistaCities]:[''];
  const city=cities[Math.floor(regionalCursor/segments.length)%cities.length];
  // Priorizacao de confeccionistas de vestuario no ciclo de buscas.
  // Mantem variacao geográfica e de segmentos; nao elimina verificação CNPJ/site.
  const segment=segments[regionalCursor%segments.length];
  const variant=Math.floor(regionalCursor/(cities.length*segments.length));
  const term=commercialTerms[variant%commercialTerms.length];
  // DIGITALE_DISCOVERY_PAGES_V2_2511 — ampliar a pesquisa para paginas 1, 2 e 3.
  // Alterna por bloco de segmentos e por cidade; evita repetir eternamente a pagina 1.
  const page=1+(Math.floor(variant/commercialTerms.length)%3);
  const identityHint='';
  return {q:`${term} ${segment} ${city?city+' ':''}${STATES[uf]}${identityHint}`,pageno:page,engines:['yandex','duckduckgo','yahoo'][
    Math.floor(variant/(commercialTerms.length*3))%3
  ]};
}

// DIGITALE_REGISTRY_DIRECTORY_GUARD_V12
const registryDirectoriesV12 = [
  'cnpjonline.com',
  'consultacnpj.com',
  'consultacnpj.org',
  'consultacnpjfacil.com.br',
  'cnpjob.com.br',
  'radardocnpj.com.br',
  'procuracnpj.com.br',
  'brasilcnpjs.com.br',
  'brasilcnpj.net',
  'achacnpj.com',
  'cnpj.info',
  'cnpja.com',
  'cnpj.biz',
  'hagah.com.br',
  'apontador.com.br'
];

function blockedRegistryDirectoryV12(value) {
  let host;

  try {
    host = new URL(value).hostname;
  } catch {
    host = String(value || '');
  }

  host = host.toLowerCase().replace(/^www\./, '').split(':')[0];

  return registryDirectoriesV12.some(blocked =>
    host === blocked || host.endsWith('.' + blocked)
  );
}

function pixelRelevantResult(result, plan) {
  if (!plan.pixelCnpj) return true;
  const normalize = v => String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  let url;
  try { url = new URL(result.url); } catch { return false; }
  const host = url.hostname.toLowerCase();
  if (/(^|\.)(inddex\.com\.br|informecadastral\.com\.br|benditoguia\.com\.br|brasilapifacil\.com\.br|netshoes\.com\.br|aliexpress\.(com|us)|mercadolivre\.com\.br|shopee\.com\.br|amazon\.com\.br)$/.test(host)) return false;
  const raw = String(result.title||'')+' '+String(result.content||'')+' '+url.pathname;
  if (browserContainsCnpj(raw,plan.pixelCnpj)) return true;
  const text = normalize(raw+' '+host);
  const ignored = new Set(['ltda','eireli','me','epp','industria','comercio','confeccao','confeccoes','moda','fitness','roupas','vestuario','brasil','textil','fabricacao','limitada']);
  return (plan.identityNames||[]).some(name=>{
    const words=normalize(name).split(' ').filter(w=>w.length>=4&&!ignored.has(w));
    return words.length>0 && words.every(w=>text.split(' ').includes(w)||normalize(host).replace(/ /g,'').includes(w));
  });
}

export function discoveryResult(result, targeted=false) {
  // DIGITALE_DISCOVERY_PERFORMANCE_V1
  // Permite indicios comerciais claros, mantendo a verificacao
  // obrigatoria do site oficial antes de criar o candidato.
  const searchText = String(
    (result?.title || '') + ' ' + (result?.content || '')
  );
  const relevantCommercialEvidence =
    /confec[cç][aã]o|fabricante|f[aá]brica de roupas|produ[cç][aã]o pr[oó]pria|private.label|moda fitness|moda feminina|moda masculina|moda infantil|ind[uú]stria do vestu[aá]rio/i
      .test(searchText);

  
  // DIGITALE_FACTORY_DISCOVERY_GUARD_V1
  // O resumo deve indicar atividade de fabricação.
  // A confirmação definitiva ocorre no site e no CNPJ.
  const factoryEvidence =
    /confec[cç][aã]o|confec[cç][oõ]es|fabricante(?:s)?\s+(?:de|em)|f[aá]brica\s+(?:de|da|pr[oó]pria)|fabrica[cç][aã]o|produ[cç][aã]o\s+pr[oó]pria|fabricamos|produzimos|private[\s-]*label|fac[cç][aã]o\s+(?:de|para)|ind[uú]stria\s+(?:de|do)\s+(?:vestu[aá]rio|roupas|confec[cç])/i;

  const clothingEvidence =
    /moda|fitness|vestu[aá]rio|roupas?|lingerie|uniformes?|camisetas?|cal[cç]as?|bermudas?|biqu[ií]nis?|malharia|alfaiataria|jeans|moda praia|beachwear/i;

  if (!targeted && (
    !factoryEvidence.test(searchText) ||
    (!clothingEvidence.test(searchText) && !hasConfeccaoLegalName(searchText))
  )) return null;

if (blockedProspectingSource(result?.url)) return null;
  // Evita lojas internacionais incompatíveis com o CNAE brasileiro.
  const blockedForeignRetailers = [
    'uniqlo.com',
    'mango.com',
    'privalia.com',
    'lefties.com',
    'zara.com',
    'shein.com',
    'hm.com'
  ];

  try {
    const hostname = new URL(result.url)
      .hostname.toLowerCase().replace(/^www\./, '');

    if (blockedForeignRetailers.some(domain =>
      hostname === domain ||
      hostname.endsWith('.' + domain)
    )) return null;
  } catch {
    return null;
  }

  // Mantém apenas resultados com indícios do setor de vestuário.
  if (!targeted &&
    !apparelSearchHint(result?.title || '', result?.content || '') &&
    !relevantCommercialEvidence
  ) return null;

  // Empresas portuguesas não atendem ao cadastro brasileiro exigido.
  try {
    const host = new URL(result.url).hostname.toLowerCase();
    if (host.endsWith('.pt')) return null;
  } catch {
    return null;
  }

  // A pesquisa identifica candidatos potenciais.
  // A comprovação de fabricante ocorre na análise do site,
  // não exclusivamente no título do resultado de busca.
  // Permanecem os bloqueios de fontes e domínios inadequados.
  if (blockedRegistryDirectoryV12(result?.url)) {
    return null;
  }


  // DIGITALE_DISCOVERY_FILTER_V6
  // Bloqueia guias e diretorios, preservando sites de fabricantes.
  const sourceUrl = String(result?.url || '');
  const sourceTitle = String(result?.title || '');

  let source;
  try {
    source = new URL(sourceUrl);
  } catch {
    return null;
  }

  const hostV6 = source.hostname.toLowerCase()
    .replace(/^www\\./, '');

  const pathV6 = source.pathname.toLowerCase();

  const directoryHostsV6 = [
    'americanamoda.com.br',
    'americana.net.br',
    'encontraamericana.com.br',
    'guiadasroupas.com',
    'procuracnpj.com.br'
  ];

  if (directoryHostsV6.some(h =>
    hostV6 === h || hostV6.endsWith('.' + h)
  )) return null;

  const directoryTitleV6 =
    /^(?:encontre|lista de|listagem de|guia comercial|guia de empresas|f[aá]bricas de .{2,70}:?\s*\d+ op[cç][oõ]es|\\d+ f[aá]bricas e fornecedores)/i;

  const directoryPathV6 =
    /\/(?:resultadobusca\.php|guia\/categorias\/|moda-fitness-em-|fabricas-de-biquinis-em-)/i;

  if (directoryTitleV6.test(sourceTitle) ||
      directoryPathV6.test(pathV6)) {
    return null;
  }

  // DIGITALE_DIRECTORY_FILTER_V1
  // Impede que diretorios sejam tratados como sites de fabricantes.
  let discoveryHost;

  try {
    const address = new URL(result?.url || '');
    discoveryHost = address.hostname.toLowerCase()
      .replace(/^www\./, '');
  } catch {
    return null;
  }

  // DIGITALE_DISCOVERY_FILTER_V5
  // Remove diretórios, consultas cadastrais e fontes genéricas.
  // Não altera os critérios de validação de empresas.

  const blockedHostPattern =
    /(?:^|[.-])(?:cnpj|consultaempresa|consultacnpj|buscacnpj|procuracnpj|mei|contabil|cadastroempresa|guiaempresas|listaempresas|acheiempresa|encontraempresas|empresasbrasil|receitafederal)(?:[.-]|$)/i;

  const blockedHostWords = [
    'procuracnpj',
    'cnpjaberto',
    'cnpjtotal',
    'cnpjconsulta',
    'monitorcnpj',
    'encontradiadema',
    'encontracotia',
    'encontrataubate',
    'encontraitapevi',
    'maismei',
    'acheiempresa',
    'consultacnpj',
    'buscacnpj',
    'guiacomercial',
    'catalogodeempresas'
  ];

  if (
    blockedHostPattern.test(discoveryHost) ||
    blockedHostWords.some(word =>
      discoveryHost.includes(word)
    )
  ) {
    return null;
  }

  // DIGITALE_DISCOVERY_DIRECTORY_V7
  const directoryHostsV7 = [
    'encontrasantoandre.com.br',
    'encontraamericana.com.br',
    'americana.net.br',
    'americanamoda.com.br',
    'guiadasroupas.com',
    'procuracnpj.com.br',
    'buscadorncm.com.br'
  ];

  if (directoryHostsV7.some(host =>
    discoveryHost === host ||
    discoveryHost.endsWith('.' + host)
  )) return null;


  // DIGITALE_DIRECTORY_FILTER_V8
  // Descarta agregadores, preservando sites proprios de empresas.
  const directoryHostsV8 = [
    'telelistas.com',
    'cylex.com.br',
    'brasillocais.com',
    'listamais.com.br',
    'apontador.com.br',
    'modafeminina.com.br',
    'guia.santoandre.br',
    'brasilcnpjs.com.br'
  ];

  if (directoryHostsV8.some(host =>
    discoveryHost === host ||
    discoveryHost.endsWith('.' + host)
  )) {
    return null;
  }

  const blockedHosts = [
    'cnpjob.com.br',
    'encontraitapevi.com.br',
    'encontracotia.com',
    'guiacotia.com',
    'guiataubate.com.br',
    'itapevi.net.br',
    'diadema.net.br',
    'prudenteempresas.com.br',
    'contabilivre.com.br',
    'tudoaquitaubate.com.br',
    'mylinq.com.br'
  ];

  if (blockedHosts.some(host =>
    discoveryHost === host ||
    discoveryHost.endsWith('.' + host)
  )) return null;

  // Sites hospedados em plataformas de paginas comerciais
  // nao sao excluidos automaticamente: alguns sao empresas reais.

  // DIGITALE_DISCOVERY_QUALITY_V1
  const title = String(result?.title || '');
  const content = String(result?.content || '');
  const text = title + ' ' + content;

  if (!targeted && !/moda|fitness|vestu[aá]rio|lingerie|biqu[ií]ni|roupa|uniforme|confec[cç]|malharia|t[eê]xtil|fac[cç][aã]o|vestimenta|ind[uú]stria de roupas|fabrica[cç][aã]o de roupas|moda praia|private label|beachwear|swimwear/i.test(text)) {
    return null;
  }

  // Rejeitar páginas claramente informativas, sem bloquear
  // automaticamente os sites comerciais das empresas.
  const editorial = /guia completo|para iniciantes|o que [eé]|significado de|conceito de|conceito e defini[cç][aã]o|tudo o que voc[eê] deve saber|dicion[aá]rio online/i;

  const definition = /^(?:confec[cç][aã]o|moda|vestu[aá]rio)\s*[-–:]\s*(?:dicio|significado|conceito|defini[cç][aã]o)/i;

  if (editorial.test(title) || definition.test(title)) {
    return null;
  }

  try {
    const url = new URL(result.url);

    if (!['http:', 'https:'].includes(url.protocol)
        || url.username || url.password) {
      return null;
    }

    const domain = domainOf(url.href);

    // DIGITALE_DISCOVERY_SOURCE_GUARD_V1
    // Exclui fontes informativas já identificadas nos diagnósticos.
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const path = url.pathname.toLowerCase();

    if (
      (host === 'olympics.com' &&
       /^\/(?:pt\/)?noticias\//.test(path)) ||
      (host === 'aiyellow.com' &&
       path !== '/') ||
      (host.endsWith('.wikidot.com') &&
       /^\/blog:/.test(path))
    ) {
      return null;
    }

    if (excludedDomain(domain)) return null;

    // Artigos e guias não são a página comercial da empresa.
    const articlePath = /\/(?:blog|artigos?|noticias|conteudos?|guias?)\//i;

    if (articlePath.test(url.pathname)
        && editorial.test(title + ' ' + content)) {
      return null;
    }

    url.hash = '';
    return {url: url.href, domain};
  } catch {
    return null;
  }
}

// DIGITALE_PIPELINE_V2_2511 — faster search provider with safe fallbacks.
async function searchWithFallback(endpoint,fetchSearch) {
  const first=endpoint.searchParams.get('engines');
  let lastError,empty;
  const degraded=[];
  for(const engine of [...new Set([first,'yandex','duckduckgo','yahoo'])]) {
    if(!pixelProviderAvailable(engine)) continue;
    const url=new URL(endpoint);url.searchParams.set('engines',engine);
    try {
      const response=await fetchSearch(url,{signal:AbortSignal.timeout(12000)});
      if(!response.ok)throw Error('discovery_http_'+response.status);
      const body=await response.json();
      if(!Array.isArray(body.results))throw Error('discovery_invalid_response');
      const failed=(body.unresponsive_engines||[]).map(e=>String(e[0]).replace(/[^a-z0-9_]/gi,''));
      degraded.push(...failed);
      if(body.results.length)return {body,engine,degraded:[...new Set(degraded)]};
      if(failed.length)throw Error('discovery_provider_unavailable');
      // DIGITALE_SEARCH_UNBLOCK_2511 — resposta valida e vazia nao eh falha;
      // passe imediatamente a proxima consulta, em vez de aguardar timeout do DDG.
      empty={body,engine,degraded:[...new Set(degraded)]};
      // Continuar para as demais fontes disponíveis.
    }catch(error){
      lastError=error;
      degraded.push(engine);
      pixelProviderFailure(engine,error.message);
    }
  }
  if(empty)return empty;
  throw lastError||Error('discovery_provider_unavailable');
}

export async function discoverCandidates(db,cursor,{fetchSearch=fetch,fetchSite=getPublic,settings=DEFAULT_SETTINGS}={}) {
  try {
    await reconcilePixel(db);
  } catch(error) {
    console.error('pixel_reconciliation_error',error.message);
  }

  const plan=await enrichPixel(pixelSearchPlan(
    cursor,settings,searchPlan(cursor,settings)
  )),endpoint=new URL('http://127.0.0.1:8888/search');
  if(plan.phoneRejected)return {found:0,recovered:0,received:0,checked:0,rejected:1,degraded:[],plan};
  endpoint.search=new URLSearchParams({
    q:plan.q,
    engines:plan.engines,
    pageno:String(plan.pageno),
    format:'json',
    language:'pt-BR',
    safesearch:'1'
  });
  try {
  const search=await searchWithFallback(endpoint,fetchSearch);
  let body=search.body;const degraded=search.degraded;plan.engines=search.engine;
  const resultEngines=new Map(body.results.map(result=>[result.url,search.engine]));
  let found=0,recovered=0,checked=0,rejected=0;
  let browserVisits=0;
  // Uma página esgotada não deve consumir ciclos indefinidamente com as mesmas empresas.
  const known=[];
  const existingDomains=new Map();
  for(const result of body.results.slice(0,12)) {
    if (!pixelRelevantResult(result,plan)) continue;
    const candidate=discoveryResult(result,Boolean(plan.pixelCnpj));if(!candidate)continue;
    if(existingDomains.has(candidate.domain))continue;
    const [existing]=await db.execute('SELECT id,status,reason,proof FROM prospecting_auto_candidates WHERE domain=? LIMIT 1',[candidate.domain]);
    existingDomains.set(candidate.domain,existing[0]||null);
    if(existing.length&&!recoverableCandidate(existing[0]))known.push(candidate.domain);
  }
  if(known.length>=1) {
    const broadened=new URL(endpoint);
    broadened.searchParams.set('q',plan.q+' '+[...new Set(known)].slice(0,8).map(domain=>'-site:'+domain).join(' '));
    broadened.searchParams.set('pageno','1');
    broadened.searchParams.set('engines',search.engine);
    try {
      if(!pixelProviderAvailable(search.engine))
        throw Error('provider_cooldown');
      const retry=await fetchSearch(broadened,{signal:AbortSignal.timeout(12000)});
      if(retry.ok){const extra=await retry.json();if(Array.isArray(extra.results)){
        for(const result of extra.results)if(!resultEngines.has(result.url))resultEngines.set(result.url,broadened.searchParams.get('engines'));
        body={...body,results:[...body.results,...extra.results]};
      }}
    }catch{}
  }
  const seen=new Set();
  for(const result of body.results.slice(0,60)) {
    if (!pixelRelevantResult(result,plan)) continue;
    const candidate=discoveryResult(result,Boolean(plan.pixelCnpj));if(!candidate||seen.has(candidate.domain))continue;
    seen.add(candidate.domain);
    if(!existingDomains.has(candidate.domain)){
      const [existing]=await db.execute('SELECT id,status,reason,proof FROM prospecting_auto_candidates WHERE domain=? LIMIT 1',[candidate.domain]);
      existingDomains.set(candidate.domain,existing[0]||null);
    }
    const existing=existingDomains.get(candidate.domain);
    if(existing&&!recoverableCandidate(existing))continue;
    if(checked>=12)break;
    checked++;
    let official=null;
    // Search snippets only nominate a site. Production evidence must be fetched
    // from that exact host before it enters the candidate queue.
    const pagesToCheck=[...new Set([new URL(candidate.url).origin+'/',candidate.url])];
    for(const url of pagesToCheck) {
      try {
        const page=await fetchSite(url);
        if(domainOf(page.url)===candidate.domain&&officialManufacturerPage(page)){official=page;break;}
        if(domainOf(page.url)===candidate.domain)for(const link of contactLinks(page,candidate.domain)){
          if(pagesToCheck.length>=5)break;
          if(!pagesToCheck.includes(link))pagesToCheck.push(link);
        }
      }catch{}
    }
    
    // PIXEL_BROWSER_INTEGRATION_V1
    // Navegacao complementar sem alterar a validacao comercial.
    if (!official && plan.pixelCnpj && fetchSite === getPublic
        && browserVisits < 2) {
      browserVisits++;

      try {
        const rendered = await browserVisit(candidate.url);

        if (
          domainOf(rendered.url) === candidate.domain &&
          officialManufacturerPage(rendered) &&
          browserContainsCnpj(browserPlain(rendered.body), plan.pixelCnpj)
        ) {
          official = rendered;
        }

        console.log(JSON.stringify({
          event: 'pixel_browser_investigation',
          cnpj: plan.pixelCnpj,
          domain: candidate.domain,
          evidence: Boolean(official)
        }));

      } catch (error) {
        console.log(JSON.stringify({
          event: 'pixel_browser_unavailable',
          domain: candidate.domain,
          reason: error.message
        }));
      }
    }

    if(!official || (plan.pixelCnpj && !browserContainsCnpj(browserPlain(official.body),plan.pixelCnpj))){rejected++;continue;}
    const evidence={verification_policy:VERIFICATION_POLICY,discovery:{query:plan.q,engine:resultEngines.get(result.url)||plan.engines,source_url:candidate.url,checked_url:official.url,manufacturer_evidence:true,navigation:official.fonte==='chromium'?'chromium':'http',checked_at:new Date().toISOString()}};
    if(existing){recovered+=await recoverCandidate(db,existing,official,evidence);continue;}
    const [insert]=await db.execute('INSERT IGNORE INTO prospecting_auto_candidates(id,discovery_url,domain,proof) VALUES(?,?,?,?)',[crypto.randomUUID(),official.url,candidate.domain,JSON.stringify(evidence)]);
    found+=Number(insert.affectedRows||0);
  }
  const outcome={found,recovered,received:body.results.length,checked,rejected,degraded,plan};
  finishPixelResearch(plan,outcome,null);
  return outcome;
  } catch(error) {
    finishPixelResearch(plan,null,error);
    throw error;
  }
}
