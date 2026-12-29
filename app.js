/* NVPrint3d Comercial — versão independente (PWA estático, pt-BR)
   Dados salvos localmente no navegador (localStorage). Cada conta só vê os
   próprios produtos, vendas e ajustes. Sem servidor próprio, sem Muse. */
'use strict';

/* ---------- utilidades ---------- */
const $ = id => document.getElementById(id);
const BRL = v => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const hojeISO = () => new Date().toISOString().slice(0, 10);
const hojeLocalISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
/* URL de foto segura p/ entrar em src="...": foto vem de backup importado,
   Drive e API de imagem (dado não confiável). Só http(s), data:image e blob;
   qualquer outro esquema (javascript:, data:text/html...) vira vazio, e o
   resultado ainda passa por esc() p/ aspas não quebrarem o atributo. */
const APP_VERSAO = 56;
const RECURSOS_APP = ['nvfoto-leitura', 'sync-sem-perder-venda'];
/* v51 Etapa A fotos: SÓ LEITURA de referência nvfoto:<id> (foto separada
   no IndexedDB/Drive). Escrita NÃO muda: foto nova continua data: base64
   como hoje. Referência nunca é apagada por estar em branco/offline. */
const FOTOS_DB_NOME = 'nvprint3d_fotos_db';
const FOTO_PLACEHOLDER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
function idFotoReferencia(f) { const m = /^nvfoto:([A-Za-z0-9_-]+)$/.exec(String(f ?? '').trim()); return m ? m[1] : ''; }
function ehReferenciaFoto(f) { return !!idFotoReferencia(f); }
function nomeArquivoFotoDrive(id) { return 'nvfoto-' + id + '.json'; }
function urlFotoSegura(u) {
  const s = String(u ?? '').trim();
  if (ehReferenciaFoto(s)) return FOTO_PLACEHOLDER; /* válida; hidratação troca pelo data: real */
  if (/^https?:\/\/[^\s"'<>]+$/i.test(s)) return esc(s);
  if (/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(s)) return esc(s);
  if (/^blob:[^\s"'<>]+$/i.test(s)) return esc(s);
  return '';
}
function atributosImgFoto(f) {
  const id = idFotoReferencia(f);
  return id ? 'src="' + FOTO_PLACEHOLDER + '" data-nvfoto="' + esc(id) + '"'
            : 'src="' + urlFotoSegura(f) + '"';
}
const fotosCacheMemoria = new Map();
const fotosResolvendo = new Map();
let fotosDbPromise = null;
function abrirFotosDb() {
  if (fotosDbPromise) return fotosDbPromise;
  fotosDbPromise = new Promise((res, rej) => {
    try {
      const idb = (typeof indexedDB !== 'undefined') ? indexedDB : (typeof window !== 'undefined' ? window.indexedDB : null);
      if (!idb) return rej(new Error('IndexedDB indisponível'));
      const req = idb.open(FOTOS_DB_NOME, 1);
      req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains('fotos')) db.createObjectStore('fotos'); };
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error || new Error('IndexedDB erro'));
    } catch (e) { rej(e); }
  }).catch(e => { fotosDbPromise = null; throw e; });
  return fotosDbPromise;
}
async function carregarFotoLocal(id) {
  if (fotosCacheMemoria.has(id)) return fotosCacheMemoria.get(id);
  try {
    const db = await abrirFotosDb();
    const valor = await new Promise((res, rej) => {
      const req = db.transaction('fotos', 'readonly').objectStore('fotos').get(id);
      req.onsuccess = () => res(req.result || null); req.onerror = () => rej(req.error);
    });
    const dataUrl = typeof valor === 'string' ? valor : (valor && (valor.dataUrl || valor.foto)) || null;
    if (dataUrl && /^data:image\//i.test(dataUrl)) { fotosCacheMemoria.set(id, dataUrl); return dataUrl; }
  } catch (e) { /* sem IndexedDB: segue p/ Drive/placeholder */ }
  return null;
}
async function salvarFotoLocal(id, dataUrl) {
  if (!id || !/^data:image\//i.test(String(dataUrl || ''))) return false;
  fotosCacheMemoria.set(id, dataUrl);
  try {
    const db = await abrirFotosDb();
    await new Promise((res, rej) => {
      const req = db.transaction('fotos', 'readwrite').objectStore('fotos').put(dataUrl, id);
      req.onsuccess = () => res(true); req.onerror = () => rej(req.error);
    });
    return true;
  } catch (e) { return false; }
}
/* Resolve nvfoto: 1x por sessão (cache de promessa): memória → IndexedDB
   → baixar nvfoto-<id>.json do appDataFolder e guardar local. Offline/sem
   arquivo devolve null e a referência continua intacta no produto. */
function resolverFoto(f) {
  const id = idFotoReferencia(f);
  if (!id) return Promise.resolve(urlFotoSegura(f) ? String(f).trim() : null);
  if (fotosCacheMemoria.has(id)) return Promise.resolve(fotosCacheMemoria.get(id));
  if (fotosResolvendo.has(id)) return fotosResolvendo.get(id);
  const promessa = (async () => {
    const local = await carregarFotoLocal(id);
    if (local) return local;
    try {
      const drive = (typeof NVDrive !== 'undefined' && NVDrive) || (typeof window !== 'undefined' && window.NVDrive);
      if (drive && drive.baixarFoto) {
        const baixada = await drive.baixarFoto(id);
        const dataUrl = typeof baixada === 'string' ? baixada : (baixada && (baixada.dataUrl || baixada.foto)) || null;
        if (dataUrl && /^data:image\//i.test(dataUrl)) { await salvarFotoLocal(id, dataUrl); return dataUrl; }
      }
    } catch (e) { /* offline: placeholder, referência preservada */ }
    return null;
  })();
  fotosResolvendo.set(id, promessa);
  return promessa;
}
function hidratarFotosNoDom(raiz) {
  try {
    const base = raiz || (typeof document !== 'undefined' ? document : null);
    if (!base || !base.querySelectorAll) return Promise.resolve(0);
    const imgs = [...base.querySelectorAll('img[data-nvfoto]')];
    return Promise.all(imgs.map(async img => {
      const id = img.dataset ? img.dataset.nvfoto : img.getAttribute('data-nvfoto');
      const dataUrl = await resolverFoto('nvfoto:' + id);
      if (dataUrl) { img.src = dataUrl; return 1; }
      img.title = 'Foto aguardando baixar (sem internet ou arquivo ainda não chegou)';
      return 0;
    })).then(r => r.reduce((a, b) => a + b, 0));
  } catch (e) { return Promise.resolve(0); }
}
function mostrarMsg(el, texto, tipo) {
  if (!el) return;
  el.innerHTML = texto ? `<div class="${tipo || 'aviso'}">${esc(texto)}</div>` : '';
}
async function sha256(texto) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* ---------- ajuda contextual “?” + venda por metro ----------
   Textos centralizados: cada botão “?” só guarda a chave em data-ajuda.
   Rolo (contact/plástico adesivo): preço/custo continuam sendo do ROLO;
   precoMetro/custoMetro são por metro e, quando vendePorMetro está ativo,
   o estoque é contado em METROS (pode ser 0,5 m, 1,25 m...). Produto
   normal continua inteiro, sem nenhuma mudança. */
function numeroFlexivel(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  const n = parseFloat(String(v ?? '').trim().replace(/\s/g, '').replace(',', '.'));
  return isFinite(n) ? n : 0;
}
function arredondarQtd(v) { return Math.round((numeroFlexivel(v) || 0) * 1000) / 1000; }
function formatarQtd(v, unidade) {
  const n = arredondarQtd(v);
  const txt = Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
  return unidade ? txt + ' ' + unidade : txt;
}
const REGRA_MEDIDA_VERSAO = 55; /* v55: reconciliação única de medida (cadastrados + futuros) */
/* v50: gate de migração automática — regra de versão MENOR que a gravada
   no produto não reaplica (aparelho com código velho não desfaz migração
   nova; carimbo nunca rebaixa). Regra atual/futura (>= carimbo) pode rodar,
   sempre idempotente. */
function migracaoMedidaPermitida(p, versaoRegra) {
  const gravada = parseInt(p && p.regraMedidaVersao) || 0;
  return (parseInt(versaoRegra) || REGRA_MEDIDA_VERSAO) >= gravada;
}
function detectarRoloMetro(nome, unidadeNota) {
  const unidade = String(unidadeNota || '').trim().toUpperCase();
  const n = String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  /* v48 (revisão Antigravity): fita que vende FECHADA nunca vira metro,
     mesmo RL com dimensão CMxM (ex.: dupla face 1,2CMX30M RL).
     Contact/plástico adesivo e cetim NÃO estão na lista: continuam metro. */
  if (/\b(?:ADESIVA|CREPE|ISOLANTE|EMPACOTAMENTO|DUPLA\s+FACE|DUREX|GOMADA|MASKING|SILVER\s+TAPE)\b/.test(n)) return null;
  /* v49 (MARCO reverteu a v47, Antigravity estava certo): fita de cetim
     com unidade UN/UNIDADE (15MM 10M Cinderela) NÃO vira metro sozinha;
     vende o rolo fechado por unidade e, se precisar, ele muda no Editar.
     Cetim RL/ROLO (22/38MM 50M) continua metro, como contact. */
  const ehCetim = /\bFITA\s+DE\s+CETIM\b/.test(n);
  if (!(unidade === 'RL' || unidade === 'ROLO' || /\bROLO\b/.test(n))) return null;
  /* Fita de empacotamento/adesiva em PCT.C/04-10 (48MMX40M) é vendida por
     rolo dentro do pacote, não cortada por metro: pacote c/N no nome sem
     unidade RL/ROLO na nota nunca vira metro (v46). */
  if (unidade !== 'RL' && unidade !== 'ROLO' && /\b(?:CX|PCT|CT|CAIXA|PACOTE)\.?\s*C\s*\/\s*\d{1,4}\b/.test(n)) return null;
  /* Largura x comprimento: 45CMX10M, 45CM X 25M, 38MM X 50M, 38MM 50M
     (fita de cetim RL: largura em MM e comprimento isolado após a largura). */
  let m = n.match(/(\d+(?:[.,]\d+)?)\s*(CM|MM)\s*(?:X|[-/])?\s*(\d+(?:[.,]\d+)?)\s*M\b/);
  let larguraCm = 0, comprimentoMetros = 0;
  if (m) {
    larguraCm = m[2] === 'MM' ? numeroFlexivel(m[1]) / 10 : numeroFlexivel(m[1]);
    comprimentoMetros = numeroFlexivel(m[3]);
  } else if (ehCetim) {
    return null; /* cetim exige largura NNMM + comprimento explícitos */
  } else {
    /* comprimento isolado (ex.: ROLO 50M), só com a exigência RL/ROLO acima */
    m = n.match(/\b(\d+(?:[.,]\d+)?)\s*M\b/);
    if (!m) return null;
    comprimentoMetros = numeroFlexivel(m[1]);
  }
  if (!(comprimentoMetros > 0) || comprimentoMetros > 1000 || larguraCm > 200) return null;
  return { larguraCm, comprimentoMetros };
}
function comprimentoRoloDe(p) { return Math.max(0, numeroFlexivel(p && p.comprimentoRoloMetros)); }
function ehProdutoMetro(p) { return !!(p && p.vendePorMetro && comprimentoRoloDe(p) > 0); }
/* Rolo detectado (sugestão) também exibe preço/metro derivado como principal. */
function ehRoloMetro(p) { return !!(p && (p.vendePorMetro || p.sugestaoMetro) && comprimentoRoloDe(p) > 0); }
function custoMetroDe(p) {
  if (!p) return 0;
  const comp = comprimentoRoloDe(p);
  if (comp > 0 && numeroFlexivel(p.custo) > 0) return numeroFlexivel(p.custo) / comp;
  return Math.max(0, numeroFlexivel(p.custoMetro));
}
function precoMetroAutomaticoDe(p) { const c=comprimentoRoloDe(p); return c>0&&numeroFlexivel(p&&p.preco)>0?Math.round(numeroFlexivel(p.preco)/c*100)/100:0; }
function precoMetroDe(p) { if(!p)return 0; const salvo=Math.max(0,numeroFlexivel(p.precoMetro)); if(p.precoMetroManual&&salvo>0)return salvo; const auto=precoMetroAutomaticoDe(p); return auto>0?auto:salvo; }
/* ---------- preço por medida (v40): unidade, metro, cm, kg, g, L, ml, pct ----------
   Generaliza o rolo/metro: preco/custo continuam sendo da EMBALAGEM inteira;
   precoMedida = preco da embalagem ÷ quantidadeEmbalagem (na medida escolhida),
   editável como manual (prevalece). Estoque é contado NA medida escolhida.
   Campos antigos do metro (vendePorMetro/comprimentoRoloMetros/precoMetro/...)
   são espelhados quando a medida é m, para aparelho ainda em v39 não quebrar. */
const MEDIDAS_PRECO = {
  un: { simbolo: 'un', nome: 'unidade', fracionada: false },
  m: { simbolo: 'm', nome: 'metro', fracionada: true },
  cm: { simbolo: 'cm', nome: 'centímetro', fracionada: true },
  kg: { simbolo: 'kg', nome: 'quilo', fracionada: true },
  g: { simbolo: 'g', nome: 'grama', fracionada: true },
  L: { simbolo: 'L', nome: 'litro', fracionada: true },
  ml: { simbolo: 'ml', nome: 'mililitro', fracionada: true },
  pct: { simbolo: 'pct', nome: 'pacote/caixa', fracionada: false }
};
const CONVERSAO_MEDIDA = { g: ['kg', 1000], kg: ['g', 0.001], ml: ['L', 1000], L: ['ml', 0.001], cm: ['m', 100], m: ['cm', 0.01] };
function medidaValida(m) { return MEDIDAS_PRECO[m] ? m : ''; }
function medidaPrecoDe(p) {
  if (!p) return '';
  const m = medidaValida(p.medidaPreco);
  if (m) return m;
  if ((p.vendePorMetro || p.sugestaoMetro) && comprimentoRoloDe(p) > 0) return 'm';
  return '';
}
function quantidadeEmbalagemDe(p) {
  if (!p) return 0;
  if (medidaPrecoDe(p) === 'm' && comprimentoRoloDe(p) > 0) return comprimentoRoloDe(p);
  return Math.max(0, numeroFlexivel(p.quantidadeEmbalagem));
}
/* Ativa p/ vender/estoque na medida. Sugestão de rolo (estoque ainda em rolos)
   só exibe o preço/metro, não vende cortado. Unidade c/ 1 = produto normal. */
function ehProdutoMedida(p) {
  const m = medidaPrecoDe(p);
  if (!m || !(quantidadeEmbalagemDe(p) > 0)) return false;
  if (p.sugestaoMetro && !p.vendePorMetro) return false;
  if (m === 'un' && quantidadeEmbalagemDe(p) <= 1) return false;
  return true;
}
function ehMedidaExibicao(p) { return ehProdutoMedida(p) || ehRoloMetro(p); }
function medidaFracionada(m) { return !!(MEDIDAS_PRECO[m] && MEDIDAS_PRECO[m].fracionada); }
function ehMedidaFracionada(p) { return ehProdutoMedida(p) && medidaFracionada(medidaPrecoDe(p)); }
function simboloMedida(m) { return MEDIDAS_PRECO[m] ? MEDIDAS_PRECO[m].simbolo : 'un'; }
function nomeMedida(m) { return MEDIDAS_PRECO[m] ? MEDIDAS_PRECO[m].nome : 'unidade'; }
function simboloEstoque(p) { return ehProdutoMedida(p) ? simboloMedida(medidaPrecoDe(p)) : 'un.'; }
function arredondarPrecoMedida(v, m) {
  const casas = (m === 'g' || m === 'ml' || m === 'cm') ? 10000 : 100;
  return Math.round(numeroFlexivel(v) * casas) / casas;
}
function BRLMedida(v) {
  const n = numeroFlexivel(v);
  const casas = Math.abs(n) > 0 && Math.abs(n) < 1 ? 4 : 2;
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: casas });
}
function precoMedidaAutomaticoDe(p) {
  const q = quantidadeEmbalagemDe(p), m = medidaPrecoDe(p);
  return q > 0 && numeroFlexivel(p && p.preco) > 0 ? arredondarPrecoMedida(numeroFlexivel(p.preco) / q, m) : 0;
}
function precoMedidaDe(p) {
  if (!p) return 0;
  if (medidaPrecoDe(p) === 'm') return precoMetroDe(p);
  const salvo = Math.max(0, numeroFlexivel(p.precoMedida));
  if (p.precoMedidaManual && salvo > 0) return salvo;
  const auto = precoMedidaAutomaticoDe(p);
  return auto > 0 ? auto : salvo;
}
function custoMedidaDe(p) {
  if (!p) return 0;
  if (medidaPrecoDe(p) === 'm') return custoMetroDe(p);
  const q = quantidadeEmbalagemDe(p);
  if (q > 0 && numeroFlexivel(p.custo) > 0) return numeroFlexivel(p.custo) / q;
  return Math.max(0, numeroFlexivel(p.custoMedida));
}
function nomeEmbalagemDe(p) { const m = medidaPrecoDe(p); return m === 'm' ? 'rolo' : m === 'un' ? 'embalagem/caixa' : 'embalagem'; }
/* Secundário do card/etiqueta: caixa c/N, rolo de X m, embalagem de X medida. */
function textoEmbalagemSecundaria(p) {
  const m = medidaPrecoDe(p), q = quantidadeEmbalagemDe(p);
  if (m === 'un') return 'embalagem/caixa c/' + formatarQtd(q) + ': ' + BRL(p.preco);
  return nomeEmbalagemDe(p) + ' ' + formatarQtd(q, simboloMedida(m)) + ': ' + BRL(p.preco);
}
function textoConversaoMedida(p) {
  const m = medidaPrecoDe(p), conv = CONVERSAO_MEDIDA[m], preco = precoMedidaDe(p);
  if (!conv || !(preco > 0)) return '';
  return '= ' + BRLMedida(arredondarPrecoMedida(preco * conv[1], conv[0])) + '/' + simboloMedida(conv[0]);
}
/* v48: preço por medida manual fora da faixa 0,5–2x do derivado
   (embalagem ÷ quantidade) pode ser erro de escala (preço do rolo
   inteiro gravado como preço/metro). Valor é MANTIDO, só alerta. */
function alertaErroEscalaPrecoMedida(p) {
  if (!p || !ehMedidaExibicao(p)) return '';
  const q = quantidadeEmbalagemDe(p), pm = precoMedidaDe(p), derivado = precoMedidaAutomaticoDe(p);
  if (!(q > 1) || !(pm > 0) || !(derivado > 0)) return '';
  const razao = pm / derivado;
  if (razao >= 0.5 && razao <= 2) return '';
  /* v50: menos ruído — razão >2 pode ser piso mínimo de balcão legítimo
     (giz R$ 0,50/un vs derivado R$ 0,18). Só alerta se o preço por medida
     está colado no preço da embalagem (>= 40% dela) ou a diferença é
     grande (>= R$ 0,50). Razão <0,5 continua alertando sempre. */
  if (razao > 2 && pm <= 0.9 && pm < numeroFlexivel(p.preco) * 0.4) return ''; /* piso mínimo de balcão R$ 0,90 */
  if (razao > 2 && !(pm >= numeroFlexivel(p.preco) * 0.4 || (pm - derivado) >= 0.5)) return '';
  const simb = simboloMedida(medidaPrecoDe(p));
  return 'Possível erro de escala: preço por ' + nomeMedida(medidaPrecoDe(p)) + ' ' + BRLMedida(pm) + '/' + simb +
    ' está ' + razao.toFixed(1).replace('.', ',') + 'x o derivado da embalagem (' + BRL(p.preco) + ' ÷ ' + formatarQtd(q, simb) +
    ' = ' + BRLMedida(derivado) + '/' + simb + '). Confira no Editar — o valor foi mantido.';
}
function precoPrincipalTexto(p) {
  return ehMedidaExibicao(p) && precoMedidaDe(p) > 0
    ? BRLMedida(precoMedidaDe(p)) + '/' + simboloMedida(medidaPrecoDe(p))
    : BRL(p ? p.preco : 0);
}

/* ---------- % sobre o custo (markup) x margem sobre o preço ----------
   % sobre o custo = ((preço/custo)-1)x100: quanto foi jogado em cima do custo.
   Margem sobre o preço = ((preço-custo)/preço)x100: quanto sobra de cada venda.
   Ex.: custo R$ 5,29, preço R$ 14,72 -> 178,3% sobre o custo; margem 64,1%.
   A % é individual de cada produto (margemPct/margemMetroPct no cadastro) e a
   tela sempre mostra a % recalculada do preço atual: se o custo mudar numa
   nota nova, o preço de venda NÃO muda sozinho, só a % exibida muda. */
function percentualSobreCusto(preco, custo) {
  const p = numeroFlexivel(preco), c = numeroFlexivel(custo);
  return c > 0 && p > 0 ? ((p / c) - 1) * 100 : null;
}
function margemSobrePreco(preco, custo) {
  const p = numeroFlexivel(preco), c = numeroFlexivel(custo);
  return p > 0 ? ((p - c) / p) * 100 : null;
}
function precoPorPercentualCusto(custo, pct) {
  const c = numeroFlexivel(custo), pc = numeroFlexivel(pct);
  return c > 0 ? Math.round(c * (1 + pc / 100) * 100) / 100 : null;
}
function formatarPercentualNumero(v) {
  return v == null || !isFinite(v) ? '' : (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');
}
function formatarPercentual(v) {
  return v == null || !isFinite(v) ? '—' : formatarPercentualNumero(v) + '%';
}
function percentualDigitadoValido(txt) {
  return /^-?\d+([.,]\d*)?$/.test(String(txt == null ? '' : txt).trim());
}

/* v44/v46: caixa/pacote com N UNIDADES (CX.C/50UND, PCT.C/50, CX.C/12)
   é medida "un" com quantidade N na embalagem — nunca "pct" com
   quantidade N, e nunca só "unidade grande + pacote pequeno" sem medida.
   Auditoria v46 (320 produtos): 167 pacotes sem medida estavam com
   preco/custo POR UNIDADE (papel PCT.C/50: R$ 0,90/folha, pacote
   R$ 21,90; caneta CX.C/12: R$ 4,90/un, caixa R$ 51,90) e o preço
   unitário divergia do derivado pacote/N em 162 (preço manual mínimo/
   arredondado legítimo). Correção: preco/custo voltam a ser da
   EMBALAGEM (precoPacote/custoPacote), medida un qtd N, e o preço
   unitário atual é preservado como MANUAL (nunca recalculado, nunca
   dividido duas vezes). Só o estado errado do giz v44 (medida pct/un
   com precoMedida já dividido de novo) deriva o preço/un da embalagem.
   Produto já em medida correta fica intocado; rodar 2x não muda nada. */
function nomeTemUnidadesExplicitas(nome) {
  const n = ' ' + (nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase() + ' ';
  const m = n.match(/\bC\s*\/\s*(\d{1,4})\s*(?:UND|UNIDADES|UN)\b/);
  return m ? parseInt(m[1]) : 0;
}
function corrigirMedidaPacoteErrada(p) {
  if (!p || p.tipo === '3d') return false;
  const explicito = nomeTemUnidadesExplicitas(p.nome);
  const n = Math.max(1, parseInt(p.unidadesPacote) || 1) > 1 ? parseInt(p.unidadesPacote) : explicito;
  if (!(n > 1)) return false;
  const precoPacote = numeroFlexivel(p.precoPacote), custoPacote = numeroFlexivel(p.custoPacote);
  if (!(precoPacote > 0) || !(custoPacote > 0)) return false;
  const medida = medidaValida(p.medidaPreco), qtdEmb = numeroFlexivel(p.quantidadeEmbalagem);
  /* escala unitária = preco/custo atuais são da UNIDADE, não da embalagem.
     Se o preço já é o da embalagem, não divide de novo (idempotente). */
  const custoAtual = numeroFlexivel(p.custo), precoAtual = numeroFlexivel(p.preco);
  const custoUnitarioEscala = Math.abs(custoAtual - custoPacote / n) < 0.011;
  const precoUnitarioEscala = precoAtual > 0 && Math.abs(precoAtual - precoPacote) > 0.011 && precoAtual < precoPacote;
  if (!precoUnitarioEscala) return false;
  if (!custoUnitarioEscala && !(custoAtual > 0 && custoAtual < custoPacote)) return false;
  const estadoErrado = (medida === 'pct' || medida === 'un') && qtdEmb === n;
  const semMedida = !medida && (p.pacoteConvertido || parseInt(p.unidadesPacote) > 1 || explicito === n);
  if (!estadoErrado && !semMedida) return false;
  const precoMedidaSalvo = Math.max(0, numeroFlexivel(p.precoMedida));
  const precoErrado = arredondarPrecoMedida(precoAtual / n, 'un');
  const manualLegitimo = !!p.precoMedidaManual && precoMedidaSalvo > 0 && Math.abs(precoMedidaSalvo - precoErrado) > 0.004;
  p.unidadesPacote = n;
  p.medidaPreco = 'un';
  p.quantidadeEmbalagem = n;
  p.preco = precoPacote;
  /* custo manual por unidade divergente da nota é preservado escalado;
     o normal (escala da nota) volta a ser o custo da embalagem. */
  p.custo = (p.custoManual && !custoUnitarioEscala && custoAtual > 0)
    ? Math.round(custoAtual * n * 10000) / 10000 : custoPacote;
  if (numeroFlexivel(p.custoNota) > 0 && Math.abs(numeroFlexivel(p.custoNota) - custoPacote / n) < 0.011) p.custoNota = custoPacote;
  if (manualLegitimo) {
    p.precoMedida = precoMedidaSalvo; p.precoMedidaManual = true;
    p.avisoCorrecaoMedida = 'Medida corrigida para unidade (embalagem c/' + n + '): seu preço manual de ' + BRLMedida(precoMedidaSalvo) + '/un foi preservado — confira no Editar.';
  } else if (estadoErrado && precoMedidaSalvo > 0) {
    /* giz v44: precoMedida salvo já era a divisão errada (0,90/50=0,02) */
    p.precoMedida = arredondarPrecoMedida(precoPacote / n, 'un'); p.precoMedidaManual = false;
    p.avisoCorrecaoMedida = 'Preço corrigido: embalagem c/' + n + ' unidades, ' + BRL(precoPacote) + ' ÷ ' + n + ' = ' + BRLMedida(p.precoMedida) + '/un.';
  } else {
    /* v46 geral: preço unitário atual preservado como manual */
    p.precoMedida = precoAtual; p.precoMedidaManual = true;
    p.avisoCorrecaoMedida = 'Preço por unidade preservado: embalagem/caixa c/' + n + ' por ' + BRL(precoPacote) + ' e a unidade continua ' + BRLMedida(precoAtual) + '/un (manual) — confira no Editar.';
  }
  p.custoMedida = p.custo / n;
  const pct = percentualSobreCusto(p.preco, p.custo);
  p.margemPct = pct == null ? null : Math.round(pct * 10) / 10;
  const pctUn = percentualSobreCusto(p.precoMedida, p.custoMedida);
  p.margemMedidaPct = pctUn == null ? null : Math.round(pctUn * 10) / 10;
  p.pacoteConvertido = true;
  return true;
}
/* v49: desfaz a autocorreção da v47/v48 — cetim UN/UNIDADE convertido
   automaticamente p/ metro volta a unidade normal ao abrir. NÃO desfaz
   configuração de propósito: precoMedidaManual/precoMetroManual (preço
   por metro definido pela Flávia) ou pacoteManual (salvou no Editar com
   a medida) mantêm o metro; só para de autocorrigir novos. Estoque não
   é mexido (conversão automática com estoque>0 era só sugestão). */
function reverterCetimUnAutomatico(p) {
  if (!p || p.tipo === '3d') return false;
  const n = String(p.nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  if (!/\bFITA\s+DE\s+CETIM\b/.test(n)) return false;
  const unidade = String(p.unidadeNota || '').trim().toUpperCase();
  if (unidade === 'RL' || unidade === 'ROLO' || /\bROLO\b/.test(n)) return false;
  if (!(medidaValida(p.medidaPreco) === 'm' || p.vendePorMetro || p.sugestaoMetro)) return false;
  if (p.precoMedidaManual || p.precoMetroManual || p.pacoteManual) return false;
  p.medidaPreco = ''; p.quantidadeEmbalagem = 0;
  p.vendePorMetro = false; p.sugestaoMetro = false; p.comprimentoRoloMetros = 0;
  p.precoMetro = 0; p.precoMetroManual = false; p.custoMetro = 0;
  p.precoMedida = 0; p.precoMedidaManual = false; p.custoMedida = 0;
  p.margemMedidaPct = null; p.margemMetroPct = null;
  p.avisoCorrecaoMedida = 'Fita de cetim voltou a vender por unidade (rolo fechado): a conversão automática para metro foi desfeita. Se quiser vender cortada, defina a medida metro no Editar.';
  return true;
}

/* v54: cetim/contact RL com comprimento explícito que caiu em medida
   un/pct com quantidade = comprimento (ex.: cetim 22MM 50M ROLO virou
   R$ 0,95/un embalagem c/50, enquanto o 38MM ficou R$ 1,58/m) volta a
   metro: preço/custo do ROLO preservados, preço/m derivado dele.
   Preço por medida manual de propósito é mantido como preço/m manual.
   Cetim UN 15MM 10M não entra (detectarRoloMetro exige RL/ROLO) e
   pacote legítimo (quantidade != comprimento, ou sem RL) não é tocado. */
function corrigirRoloMetroMedidaErrada(p) {
  if (!p || p.tipo === '3d') return false;
  const medida = medidaValida(p.medidaPreco);
  if (medida !== 'un' && medida !== 'pct') return false;
  const det = detectarRoloMetro(p.nome, p.unidadeNota);
  if (!det) return false;
  const qtd = numeroFlexivel(p.quantidadeEmbalagem);
  if (!(qtd > 0) || Math.abs(qtd - det.comprimentoMetros) > 0.001) return false;
  const precoPacote = numeroFlexivel(p.precoPacote), custoPacote = numeroFlexivel(p.custoPacote);
  /* preco/custo na escala da unidade (precoPacote guardado ao lado) voltam
     a ser do rolo; já na escala do rolo, ficam como estão. */
  if (precoPacote > 0 && numeroFlexivel(p.preco) > 0 && numeroFlexivel(p.preco) < precoPacote) p.preco = precoPacote;
  if (custoPacote > 0 && numeroFlexivel(p.custo) > 0 && numeroFlexivel(p.custo) < custoPacote && !p.custoManual) p.custo = custoPacote;
  if (numeroFlexivel(p.custoNota) > 0 && custoPacote > 0 && Math.abs(numeroFlexivel(p.custoNota) - custoPacote / det.comprimentoMetros) < 0.011) p.custoNota = custoPacote;
  const manual = !!p.precoMedidaManual && numeroFlexivel(p.precoMedida) > 0;
  const precoManual = manual ? numeroFlexivel(p.precoMedida) : 0;
  p.medidaPreco = 'm';
  p.quantidadeEmbalagem = det.comprimentoMetros;
  p.comprimentoRoloMetros = det.comprimentoMetros;
  if (numeroFlexivel(p.estoque) > 0) { p.sugestaoMetro = true; p.vendePorMetro = false; }
  else { p.vendePorMetro = true; p.sugestaoMetro = false; }
  p.sugestaoPacote = false;
  p.unidadesPacote = 1;
  if (manual) {
    p.precoMedida = precoManual; p.precoMedidaManual = true;
    p.precoMetro = precoManual; p.precoMetroManual = true;
  } else {
    p.precoMedidaManual = false; p.precoMetroManual = false;
    p.precoMetro = precoMetroAutomaticoDe(p);
    p.precoMedida = p.precoMetro;
  }
  p.custoMetro = custoMetroDe(p);
  p.custoMedida = p.custoMetro;
  p.avisoCorrecaoMedida = 'Medida corrigida para metro: rolo de ' + formatarQtd(det.comprimentoMetros, 'm') + ' por ' + BRL(p.preco) +
    ' = ' + BRLMedida(p.precoMedida) + '/m' + (manual ? ' (seu preço manual foi mantido como preço/metro)' : '') + ' — confira no Editar.';
  return true;
}
/* v55: RECONCILIAÇÃO ÚNICA de medida — mesma regra para produto já
   cadastrado (qualquer estado gravado nas v46-v54, inclusive carimbado
   54 sem corrigir), importação NF-e futura, reimportação e cadastro
   manual novo. Causa raiz dos casos repetidos: várias autocorreções
   parciais disputando (pacote x metro x formulário), cada uma carimbando
   a versão mesmo sem corrigir, e a correção de leitura não subindo ao
   Drive (outro aparelho devolvia o estado errado). Prioridade:
   1) rolo RL/ROLO com comprimento = metro, sempre;
   2) pacote com marcador no nome + evidência (unidade da nota de
      embalagem, importado, unidadesPacote/precoPacote gravados ou já
      em un/pct) = unidade c/N do marcador EXTERNO (DP.C/100 vence o
      C/7 do envelope Panini);
   3) pct c/N vira un c/N; medida sem quantidade infere ou limpa;
      un c/1 é produto normal (formulário não polui o cadastro).
   Medida fracionada escolhida (kg/g/L/ml/cm) é respeitada. Preço
   manual plausível é preservado; preço derivado da quantidade errada
   (pm x qtdAntiga ≈ preço da embalagem) é recalculado. Estoque nunca
   é multiplicado aqui. Idempotente. */
function reconciliarMedidaProduto(p, opcoes) {
  if (!p || p.tipo === '3d') return false;
  const op = opcoes || {};
  const foto = () => JSON.stringify([p.medidaPreco, p.quantidadeEmbalagem, p.preco, p.custo, p.precoMedida, !!p.precoMedidaManual,
    p.unidadesPacote, p.precoPacote, p.custoPacote, !!p.vendePorMetro, !!p.sugestaoMetro, p.comprimentoRoloMetros, p.avisoCorrecaoMedida || '']);
  const antes = foto();
  reverterCetimUnAutomatico(p);
  const medida = medidaValida(p.medidaPreco);
  const qtd = numeroFlexivel(p.quantidadeEmbalagem);
  const precoPacote = numeroFlexivel(p.precoPacote), custoPacote = numeroFlexivel(p.custoPacote);
  const pmSalvo = Math.max(0, numeroFlexivel(p.precoMedida));
  const det = detectarRoloMetro(p.nome, p.unidadeNota);
  if (det) {
    const comp = det.comprimentoMetros;
    const estrutural = medida !== 'm' || Math.abs(qtd - comp) > 0.001 || (parseInt(p.unidadesPacote) || 1) !== 1;
    if (precoPacote > 0 && numeroFlexivel(p.preco) > 0 && numeroFlexivel(p.preco) < precoPacote * 0.99) p.preco = precoPacote;
    if (custoPacote > 0 && numeroFlexivel(p.custo) > 0 && numeroFlexivel(p.custo) < custoPacote * 0.99 && !p.custoManual) p.custo = custoPacote;
    if (numeroFlexivel(p.custoNota) > 0 && custoPacote > 0 && Math.abs(numeroFlexivel(p.custoNota) - custoPacote / comp) < 0.011) p.custoNota = custoPacote;
    const derivado = numeroFlexivel(p.preco) > 0 ? arredondarPrecoMedida(numeroFlexivel(p.preco) / comp, 'm') : 0;
    const manualPlausivel = !!p.precoMedidaManual && pmSalvo > 0 && derivado > 0 &&
      pmSalvo / derivado >= 0.5 && pmSalvo / derivado <= 2 &&
      !(qtd > 0 && Math.abs(qtd - comp) > 0.001 && Math.abs(pmSalvo * qtd - numeroFlexivel(p.preco)) <= Math.max(0.05, numeroFlexivel(p.preco) * 0.05));
    p.medidaPreco = 'm'; p.quantidadeEmbalagem = comp; p.comprimentoRoloMetros = comp;
    if (numeroFlexivel(p.estoque) > 0 && !p.vendePorMetro) { p.sugestaoMetro = true; }
    else { p.vendePorMetro = true; p.sugestaoMetro = false; }
    p.sugestaoPacote = false; p.unidadesPacote = 1;
    if (manualPlausivel) { p.precoMedida = pmSalvo; p.precoMedidaManual = true; p.precoMetro = pmSalvo; p.precoMetroManual = true; }
    else if (estrutural || !p.precoMedidaManual) {
      p.precoMedidaManual = false; p.precoMetroManual = false;
      p.precoMetro = precoMetroAutomaticoDe(p); p.precoMedida = p.precoMetro;
    }
    p.custoMetro = custoMetroDe(p); p.custoMedida = p.custoMetro;
    if (estrutural) p.avisoCorrecaoMedida = 'Medida corrigida para metro: rolo de ' + formatarQtd(comp, 'm') + ' por ' + BRL(p.preco) +
      ' = ' + BRLMedida(p.precoMedida) + '/m' + (manualPlausivel ? ' (seu preço manual foi mantido como preço/metro)' : '') + ' — confira no Editar.';
    return foto() !== antes;
  }
  if (medida && medida !== 'un' && medida !== 'pct') {
    /* kg/g/L/ml/cm/m escolhidos: só infere quantidade que falta */
    if (!(qtd > 0)) {
      const inferida = medida === 'm' ? comprimentoRoloDe(p) : Math.max(0, parseInt(p.unidadesPacote) || 0);
      if (inferida > 0) p.quantidadeEmbalagem = inferida;
      else { p.medidaPreco = ''; p.precoMedida = 0; p.precoMedidaManual = false; p.custoMedida = 0; }
    }
    return foto() !== antes;
  }
  let alvo = Math.max(0, parseInt(op.quantidadePacoteForcada) || 0);
  if (!alvo) alvo = detectarUnidadesPacote(p.nome);
  const unidadeNota = String(p.unidadeNota || '').trim().toUpperCase();
  const evidencia = alvo > 1 && (!!op.quantidadePacoteForcada ||
    ['CX', 'PCT', 'PE', 'FD', 'RL', 'PT', 'CT', 'BL', 'DP', 'CJ', 'BO', 'ET', 'PR', 'DZ'].includes(unidadeNota) ||
    /^Importado NF-e/.test(p.descricao || '') || (parseInt(p.unidadesPacote) || 1) > 1 ||
    precoPacote > 0 || ((medida === 'un' || medida === 'pct') && qtd > 1));
  if (!(alvo > 1) && (parseInt(p.unidadesPacote) || 1) > 1 && precoPacote > 0) alvo = parseInt(p.unidadesPacote);
  if (alvo > 1 && (evidencia || (parseInt(p.unidadesPacote) || 1) === alvo)) {
    /* sem medida e estoque >0: estoque pode estar em pacotes — quem
       decide é a sugestão do conversor, não multiplicar aqui. */
    if (!medida && numeroFlexivel(p.estoque) > 0 && !op.quantidadePacoteForcada) return foto() !== antes;
    const estrutural = medida !== 'un' || Math.abs(qtd - alvo) > 0.001;
    const precoAtual = numeroFlexivel(p.preco), custoAtual = numeroFlexivel(p.custo);
    const escalaUnidade = precoPacote > 0 && precoAtual > 0 && precoAtual < precoPacote * 0.99;
    if (escalaUnidade) p.preco = precoPacote;
    if (custoPacote > 0 && custoAtual > 0 && custoAtual < custoPacote * 0.99 && !p.custoManual) p.custo = custoPacote;
    if (numeroFlexivel(p.custoNota) > 0 && custoPacote > 0 && Math.abs(numeroFlexivel(p.custoNota) - custoPacote / alvo) < 0.011) p.custoNota = custoPacote;
    const derivado = numeroFlexivel(p.preco) > 0 ? arredondarPrecoMedida(numeroFlexivel(p.preco) / alvo, 'un') : 0;
    const pmCandidato = escalaUnidade ? precoAtual : pmSalvo; /* preco atual e da unidade, precoPacote ao lado */
    const derivadoDaQtdErrada = qtd > 0 && Math.abs(qtd - alvo) > 0.001 && pmSalvo > 0 &&
      Math.abs(pmSalvo * qtd - numeroFlexivel(p.preco)) <= Math.max(0.05, numeroFlexivel(p.preco) * 0.05);
    const manualPlausivel = pmCandidato > 0 && derivado > 0 && !derivadoDaQtdErrada &&
      ((escalaUnidade && !(pmSalvo > 0 && Math.abs(pmSalvo - precoAtual / alvo) < 0.004)) || (!!p.precoMedidaManual && pmCandidato / derivado >= 0.5 && pmCandidato / derivado <= 2));
    p.medidaPreco = 'un'; p.quantidadeEmbalagem = alvo; p.unidadesPacote = alvo;
    p.vendePorMetro = false; p.sugestaoMetro = false; p.comprimentoRoloMetros = 0;
    p.precoPacote = numeroFlexivel(p.preco); if (custoPacote > 0 || !(pmSalvo > 0) || numeroFlexivel(p.custo) >= pmSalvo) p.custoPacote = numeroFlexivel(p.custo); /* nao inventa custoPacote de custo unitario */
    p.pacoteConvertido = true; p.sugestaoPacote = false;
    if (manualPlausivel) { p.precoMedida = pmCandidato; p.precoMedidaManual = true; }
    else if (estrutural || !p.precoMedidaManual || derivadoDaQtdErrada) { p.precoMedida = derivado; p.precoMedidaManual = false; }
    p.custoMedida = alvo > 0 ? numeroFlexivel(p.custo) / alvo : 0;
    if (estrutural) p.avisoCorrecaoMedida = 'Medida corrigida para unidade: embalagem c/' + alvo + ' por ' + BRL(p.preco) +
      ' = ' + BRLMedida(p.precoMedida) + '/un' + (manualPlausivel ? ' (preço por unidade preservado)' : '') + ' — confira no Editar.';
    return foto() !== antes;
  }
  if (medida === 'pct' && qtd > 1) {
    p.medidaPreco = 'un'; p.unidadesPacote = Math.round(qtd);
    p.precoPacote = numeroFlexivel(p.preco); if (custoPacote > 0 || !(pmSalvo > 0) || numeroFlexivel(p.custo) >= pmSalvo) p.custoPacote = numeroFlexivel(p.custo); /* nao inventa custoPacote de custo unitario */
    if (!p.precoMedidaManual) p.precoMedida = arredondarPrecoMedida(numeroFlexivel(p.preco) / qtd, 'un');
    p.custoMedida = numeroFlexivel(p.custo) / qtd;
    p.avisoCorrecaoMedida = 'Medida corrigida: pacote c/' + formatarQtd(qtd) + ' vende por unidade — confira no Editar.';
    return foto() !== antes;
  }
  if (medida && !(qtd > 0)) {
    const inferida = Math.max(0, parseInt(p.unidadesPacote) || 0);
    if (inferida > 1) { p.quantidadeEmbalagem = inferida; p.precoPacote = numeroFlexivel(p.preco); if (custoPacote > 0 || !(pmSalvo > 0) || numeroFlexivel(p.custo) >= pmSalvo) p.custoPacote = numeroFlexivel(p.custo); /* nao inventa custoPacote de custo unitario */ }
    else { p.medidaPreco = ''; p.quantidadeEmbalagem = 0; p.precoMedida = 0; p.precoMedidaManual = false; p.custoMedida = 0; }
    return foto() !== antes;
  }
  if (medida === 'un' && qtd <= 1) {
    /* un c/1 = produto normal; limpa a poluição do formulário */
    p.medidaPreco = ''; p.quantidadeEmbalagem = 0; p.precoMedida = 0; p.precoMedidaManual = false; p.custoMedida = 0;
    if ((parseInt(p.unidadesPacote) || 1) <= 1) { p.precoPacote = 0; }
    return foto() !== antes;
  }
  return foto() !== antes;
}
function normalizarProdutoMetro(p, opcoes) {
  if (!p) return p;
  /* v50 gate: produto já migrado por regra mais nova que este código
     não sofre migração automática velha nem rebaixa o carimbo. */
  if (migracaoMedidaPermitida(p, REGRA_MEDIDA_VERSAO)) {
    if (reconciliarMedidaProduto(p, opcoes)) p._medidaReconciliada = true;
    corrigirMedidaPacoteErrada(p);
  }
  p.regraMedidaVersao = Math.max(parseInt(p.regraMedidaVersao) || 0, REGRA_MEDIDA_VERSAO);
  p.sugestaoPacote = !!p.sugestaoPacote;
  p.vendePorMetro = !!p.vendePorMetro;
  p.sugestaoMetro = !!p.sugestaoMetro;
  p.comprimentoRoloMetros = comprimentoRoloDe(p);
  if (p.precoMetroManual == null) p.precoMetroManual = numeroFlexivel(p.precoMetro) > 0 && Math.abs(numeroFlexivel(p.precoMetro)-precoMetroAutomaticoDe(p))>0.004;
  /* migração v39 -> v40: rolo/metro vira medida m, sem perder manual */
  let medida = medidaValida(p.medidaPreco);
  if (!medida && (p.vendePorMetro || p.sugestaoMetro) && p.comprimentoRoloMetros > 0) {
    medida = 'm';
    p.quantidadeEmbalagem = p.comprimentoRoloMetros;
    p.precoMedida = precoMetroDe(p);
    p.precoMedidaManual = !!p.precoMetroManual;
    p.custoMedida = custoMetroDe(p);
    if (p.margemMedidaPct == null) p.margemMedidaPct = p.margemMetroPct != null ? p.margemMetroPct : null;
  }
  p.medidaPreco = medida;
  p.quantidadeEmbalagem = quantidadeEmbalagemDe(p);
  if (p.precoMedidaManual == null) p.precoMedidaManual = numeroFlexivel(p.precoMedida) > 0 && Math.abs(numeroFlexivel(p.precoMedida)-precoMedidaAutomaticoDe(p))>0.00004;
  p.precoMedidaManual = !!p.precoMedidaManual;
  if (medida === 'm') {
    /* espelho legado p/ aparelho em v39 */
    if (!p.sugestaoMetro) p.vendePorMetro = true;
    p.comprimentoRoloMetros = p.quantidadeEmbalagem;
    if (numeroFlexivel(p.precoMedida) > 0 && p.precoMedidaManual) { p.precoMetro = numeroFlexivel(p.precoMedida); p.precoMetroManual = true; }
    else if (p.precoMetroManual && numeroFlexivel(p.precoMetro) > 0) { p.precoMedida = numeroFlexivel(p.precoMetro); p.precoMedidaManual = true; }
    p.precoMetro = precoMetroDe(p);
    p.precoMedida = p.precoMetro;
    p.precoMetroManual = !!p.precoMedidaManual;
    p.custoMetro = custoMetroDe(p);
    p.custoMedida = p.custoMetro;
    const pctM = percentualSobreCusto(p.precoMedida, p.custoMedida);
    p.margemMedidaPct = pctM == null ? (p.margemMedidaPct != null ? p.margemMedidaPct : null) : Math.round(pctM * 10) / 10;
    p.margemMetroPct = p.margemMedidaPct;
  } else if (medida) {
    p.vendePorMetro = false; p.sugestaoMetro = false;
    p.comprimentoRoloMetros = 0; p.precoMetro = 0; p.precoMetroManual = false; p.custoMetro = 0;
    p.precoMedida = precoMedidaDe(p);
    p.custoMedida = custoMedidaDe(p);
    const pct = percentualSobreCusto(p.precoMedida, p.custoMedida);
    p.margemMedidaPct = pct == null ? (p.margemMedidaPct != null ? p.margemMedidaPct : null) : Math.round(pct * 10) / 10;
  } else {
    p.quantidadeEmbalagem = Math.max(0, numeroFlexivel(p.quantidadeEmbalagem));
    p.precoMedida = Math.max(0, numeroFlexivel(p.precoMedida));
    p.custoMedida = Math.max(0, numeroFlexivel(p.custoMedida));
    if (p.margemMedidaPct === undefined) p.margemMedidaPct = null;
    p.precoMetro = precoMetroDe(p);
    p.custoMetro = custoMetroDe(p);
  }
  if (ehProdutoMedida(p)) p.estoque = arredondarQtd(numeroFlexivel(p.estoque)); /* negativo é rombo real (v42), não zerar */
  return p;
}
const normalizarProdutoMedida = normalizarProdutoMetro;
/* Migração segura dos já importados: só marca a sugestão e preenche
   comprimento/custo por metro. NÃO mexe em preço de venda nem estoque. */
function aplicarSugestaoMetro(p) {
  if (!p) return false;
  if (!migracaoMedidaPermitida(p, REGRA_MEDIDA_VERSAO)) return false; /* v50 gate */
  if (reconciliarMedidaProduto(p)) { normalizarProdutoMetro(p); return true; } /* v55 */
  if (ehProdutoMetro(p)) return false;
  if (medidaValida(p.medidaPreco) && medidaValida(p.medidaPreco) !== 'm') return false; /* medida já escolhida (un/kg/...) não vira metro */
  const det = detectarRoloMetro(p.nome, p.unidadeNota);
  if (!det) return false;
  let mudou = false;
  if (!(numeroFlexivel(p.estoque) > 0)) { /* estoque 0: ativar não muda semântica (0 m = 0) */
    if (!p.vendePorMetro) { p.vendePorMetro = true; mudou = true; }
    if (p.sugestaoMetro) { p.sugestaoMetro = false; mudou = true; }
  } else if (!p.sugestaoMetro) { p.sugestaoMetro = true; mudou = true; }
  if (!comprimentoRoloDe(p)) { p.comprimentoRoloMetros = det.comprimentoMetros; mudou = true; }
  /* preço/metro manual já definido (precoMetro ou precoMedida) é preservado */
  if (p.precoMedidaManual && numeroFlexivel(p.precoMedida) > 0 && !p.precoMetroManual) { p.precoMetro = numeroFlexivel(p.precoMedida); p.precoMetroManual = true; mudou = true; }
  if (!p.precoMetroManual) { const pm=precoMetroDe(p); if (Math.abs(numeroFlexivel(p.precoMetro)-pm)>0.004){p.precoMetro=pm;mudou=true;} }
  const cm = custoMetroDe(p);
  if (Math.abs(numeroFlexivel(p.custoMetro) - cm) > 0.000001) { p.custoMetro = cm; mudou = true; }
  normalizarProdutoMetro(p);
  return mudou;
}
function estoqueTextoProduto(p) {
  return formatarQtd(p.estoque || 0, simboloEstoque(p));
}
const AJUDAS = {
  inicio: ['Início — central de pendências', 'Mostra o que precisa de atenção hoje: vendas, contas, fiado, reposição e orçamentos. Toque num card para ir direto à aba certa.'],
  catalogo: ['Catálogo', 'Todos os produtos, com preço, estoque e foto. Daqui você vende, edita, imprime etiqueta e marca produtos para mudar preço em massa.'],
  estoque: ['Estoque', 'Ajuste manual, lista de reposição e histórico de tudo que entrou ou saiu do estoque.'],
  vendas: ['Vendas — carrinho', 'Monte a venda com um ou vários produtos, confira desconto, pagamento e troco, e finalize: o estoque baixa de uma vez.'],
  orcamentos: ['Orçamentos', 'Monte o preço para o cliente sem baixar estoque. Se aprovar, converta em venda e aí sim o estoque baixa.'],
  contas: ['Contas', 'Contas a pagar, fiado a receber e o fluxo previsto dos próximos 30 dias.'],
  caixa: ['Caixa do dia', 'Confira o dinheiro da gaveta contra o que o app registrou no dia. Fiado só entra quando o cliente paga.'],
  calculos3d: ['Cálculos 3D', 'Preços base do filamento/máquina e calculadora do custo e preço sugerido de cada peça impressa.'],
  relatorio: ['Relatório', 'Vendas do período, lucro estimado, produtos que mais vendem, parados, margens e exportação para planilha.'],
  ajustes: ['Ajustes', 'Conta logada, operadores, importação de nota, imagens, backup e sincronização com o Drive.'],
  bloquearVendaSemEstoque: ['Bloquear venda sem estoque', 'DESLIGADO por enquanto: os produtos foram cadastrados com estoque zerado (notas do ano todo, sem saber o estoque atual), então a venda é permitida e o estoque fica NEGATIVO, mostrando o rombo para regularizar depois. Quando o estoque estiver conferido/regularizado, ligue aqui: aí produto sem estoque volta a bloquear a venda.'],
  estoqueNegativo: ['Estoque negativo para regularizar', 'Produtos que venderam com estoque zerado/insuficiente e ficaram negativos. Confira a prateleira e corrija em Estoque > Ajuste manual (ou Editar o produto) para o valor real.'], 
  buscarProduto: ['Buscar produto', 'Digite parte do nome, marca, categoria ou código de barras para filtrar a lista.'],
  buscarFoto: ['Buscar por foto', 'Tire ou escolha uma foto e o app compara as cores com as fotos já cadastradas para achar o produto parecido.'],
  identificarFoto: ['Identificar pela foto', 'Abre um cadastro novo já com a foto (e o código de barras, se der para ler). Confira nome, preço e estoque antes de salvar.'],
  lerCodigo: ['Ler código de barras', 'Usa a câmera para ler o código e achar o produto no catálogo. Também dá para digitar o código.'],
  novoProduto: ['Novo produto', 'Cadastra um produto novo: nome, preço, estoque, foto e, se for rolo, a venda por metro.'],
  filtrosCatalogo: ['Filtros do catálogo', 'Todos, só Impressão 3D, só Outros, só os que precisam repor, ou uma categoria.'],
  selecionarTudo: ['Selecionar tudo', 'Marca todos os produtos da lista filtrada de uma vez, para excluir, etiquetar ou mudar preço em massa.'],
  excluirMarcados: ['Excluir marcados', 'Apaga os produtos marcados nas caixinhas. Pede confirmação e não apaga vendas já registradas.'],
  etiquetasMarcados: ['Etiquetas dos marcados', 'Imprime uma etiqueta de preço de cada produto marcado, 3 por linha na folha A4.'],
  precoMarcados: ['Preço dos marcados', 'Muda o preço de todos os marcados de uma vez, sempre com prévia antes → depois e confirmação. São duas contas diferentes: “Aumentar preço atual em % (reajuste)” joga a % em cima do preço de hoje (ex.: preço R$ 10,90 + 35% = R$ 14,72); “Definir % sobre o custo” forma o preço pelo custo (ex.: custo R$ 5,29 + 35% = R$ 7,14). Confira a base na prévia antes de confirmar.'],
  venderProduto: ['Vender', 'Coloca o produto no carrinho. Produto em pacote pergunta unidade ou pacote; rolo por metro pergunta quantos metros ou o rolo inteiro.'],
  editarProduto: ['Editar', 'Abre o cadastro para corrigir nome, preço, estoque, foto e a venda por metro do rolo.'],
  etiquetaProduto: ['Etiqueta', 'Imprime etiquetas de preço deste produto. Em rolo por metro, sai o preço do rolo e o preço por metro.'],
  excluirProduto: ['Excluir produto', 'Apaga este produto do catálogo, com confirmação. Vendas antigas continuam no relatório.'],
  removerFotoInternet: ['Remover foto da internet', 'Apaga só a foto automática vinda da internet. Foto tirada por vocês nunca é apagada.'],
  medidaPreco: ['Vende/mostra preço por', 'Escolha a medida do preço principal no catálogo: unidade, metro, centímetro, quilo, grama, litro, mililitro ou pacote/caixa. Informe quanto vem na embalagem nessa medida e o app divide o preço da embalagem: contact R$ 112,35 o rolo de 10 m = R$ 11,24/m; pacote de 500 g a R$ 20,00 = R$ 0,04/g (o mesmo que R$ 40,00/kg); caixa com 12 a R$ 30,00 = R$ 2,50/un. O estoque passa a ser contado nessa medida e dá para vender fração (0,5 kg, 1,25 m, 250 ml). Unidade com quantidade 1 é o produto normal de sempre.'],
  quantidadeEmbalagem: ['Quantidade na embalagem', 'Quanto vem na embalagem fechada, na medida escolhida: rolo 10 (m), pacote 500 (g) ou 0,5 (kg), garrafa 1 (L) ou 1000 (ml), caixa 12 (un). Preço por medida = preço da embalagem ÷ essa quantidade.'],
  precoMedida: ['Preço por medida', 'Calculado sozinho: preço da embalagem ÷ quantidade na embalagem. Pode editar: vira MANUAL e não muda ao trocar o preço da embalagem. “Recalcular da embalagem” volta ao automático. A conversão equivalente aparece ao lado (g ↔ kg, ml ↔ L, cm ↔ m).'],
  percentualMedida: ['% sobre o custo por medida', 'A % jogada em cima do custo por medida (custo da embalagem ÷ quantidade). Digitou a %, o preço por medida recalcula; digitou o preço por medida, a % recalcula.'],
  vendePorMetro: ['Vende por metro', 'Para contact e plástico adesivo em rolo: informe o comprimento do rolo, o preço de venda por metro e o estoque em metros. Dá para vender 0,5 m, 1,25 m etc. e o estoque baixa em metros.'],
  comprimentoRolo: ['Comprimento do rolo', 'Quantos metros tem o rolo fechado. Ex.: contact 45 cm x 10 m = 10. O custo por metro é o custo do rolo dividido por esse número.'],
  percentualCusto: ['% sobre o custo', 'É a % jogada em cima do custo para formar o preço, só deste produto. Ex.: custo R$ 5,29 e preço R$ 14,72 = 178,3% sobre o custo. Digitou a % (ou o custo), o preço recalcula; digitou o preço, a % recalcula. Não confundir com a margem sobre o preço de venda (nesse exemplo, 64,1%): a margem é quanto sobra de cada R$ 100 vendidos. Se o custo mudar numa nota nova, o preço não muda sozinho — só a % exibida muda; para mudar o preço, edite a % aqui.'],
  custoNota: ['Custo da nota 🔒', 'Valor que veio na NF-e mais nova, travado para conferência: ninguém altera sem querer. Para corrigir o custo usado, toque em “Destravar para alterar manualmente”, edite o custo e salve — o app guarda que foi manual e mostra a diferença para a nota. “Voltar ao custo da nota” desfaz. Nota nova atualiza o custo da nota; se o custo estiver manual, o usado não é sobrescrito e a divergência aparece aqui.'],
  percentualMetro: ['% sobre o custo/metro', 'A mesma % jogada, mas do metro cortado: preço por metro comparado ao custo por metro (custo do rolo ÷ comprimento). Digitou a %, o preço por metro recalcula; digitou o preço por metro, a % recalcula. O preço do rolo inteiro tem a % dele, separada.'],
  precoMetro: ['Preço por metro', 'Calculado sozinho: preço do rolo ÷ comprimento (rolo de R$ 149,80 com 10 m = R$ 14,98/m; 25 m divide por 25). Pode editar: vira manual e não muda ao trocar o preço do rolo. “Recalcular do rolo” volta ao automático.'],
  custoMetro: ['Custo por metro', 'Calculado sozinho: custo do rolo ÷ comprimento. Serve para saber a margem do metro vendido.'],
  estoqueProduto: ['Estoque', 'Quantidade disponível. Produto normal é em unidades; rolo com “Vende por metro” é em metros (1 rolo de 10 m = 10).'],
  estoqueMinimo: ['Estoque mínimo', 'Quando o estoque chegar nesse número, o produto aparece no aviso “Repor”. Zero desliga o aviso.'],
  estoqueIdeal: ['Estoque ideal', 'Alvo de compra da reposição inteligente. Zero = o app usa o mínimo ou o giro de 30 dias.'],
  unidadesPacote: ['Unidades por pacote', 'Ex.: caixa com 12 canetas = 12. O preço principal do catálogo é por unidade e a embalagem/caixa c/12 fica ao lado com o preço fechado; o estoque conta em unidades e dá para vender a unidade ou a embalagem inteira. 1 = vende o pacote inteiro.'],
  precoPacote: ['Preço do pacote', 'Preço de vender a caixa/pacote fechado, além do preço da unidade.'],
  fotosProduto: ['Fotos do produto', 'A primeira foto é a principal. Foto tirada por vocês nunca é trocada por busca automática.'],
  ajusteEstoque: ['Ajuste manual de estoque', 'Entrada, saída, perda, devolução ou correção de contagem. Confira a prévia antes → depois; saída e perda nunca deixam negativo. Rolo por metro aceita quantidade fracionada, ex.: 0,5.'],
  reposicao: ['Reposição inteligente', 'Sugere quanto comprar pelo estoque ideal, ou pelo maior entre mínimo e giro de 30 dias. Dá para editar e mandar no WhatsApp.'],
  historicoEstoque: ['Histórico de movimentação', 'Tudo que entrou ou saiu do estoque, com data, antes → depois, motivo e quem fez.'],
  adicionarCarrinho: ['Adicionar ao carrinho', 'Escolha o produto, o tipo (unidade, pacote, metro ou rolo) e a quantidade. Metro aceita fração, ex.: 0,5.'],
  carrinho: ['Carrinho', 'Confira itens e quantidades. Os botões − e + ajustam; em metro, andam de 0,5 em 0,5.'],
  descontoVenda: ['Desconto', 'Valor em reais tirado do total desta venda. Deixe vazio para não dar desconto.'],
  pagamentoVenda: ['Forma de pagamento', 'Pix, dinheiro, cartão ou fiado. Fiado fica em aberto em Contas, com vencimento.'],
  recebidoVenda: ['Valor recebido', 'Quanto o cliente entregou em dinheiro; o app calcula o troco.'],
  clienteVenda: ['Cliente', 'Opcional. Nome, CPF e WhatsApp ficam só na conta de vocês e ajudam no fiado e no comprovante.'],
  finalizarVenda: ['Finalizar venda', 'Fecha a venda, baixa o estoque de todos os itens e grava no relatório com o operador deste aparelho.'],
  limparCarrinho: ['Limpar carrinho', 'Esvazia o carrinho sem vender nada. Não mexe no estoque.'],
  novoOrcamento: ['Novo orçamento', 'Adicione itens com preço editável só neste orçamento. Rolo por metro aceita quantidade fracionada. Não baixa estoque.'],
  salvarOrcamento: ['Salvar orçamento', 'Guarda o orçamento com cliente, desconto, validade e observação para enviar ou converter depois.'],
  orcamentosSalvos: ['Orçamentos salvos', 'WhatsApp, imprimir/PDF, aprovar, recusar ou converter aprovado em venda.'],
  fluxoPrevisto: ['Fluxo previsto', 'Fiado a receber menos contas confirmadas a pagar nos próximos 30 dias. Conta a confirmar fica fora até vocês confirmarem.'],
  contasReceber: ['Contas a receber — fiado', 'Saldo de cada fiado, recebimento parcial com histórico e lembrete no WhatsApp.'],
  novaConta: ['Nova conta', 'Cadastre conta a pagar. “A confirmar” fica fora dos totais até vocês conferirem que é de vocês mesmo.'],
  contasCadastradas: ['Contas cadastradas', 'Confirme ou ignore conta a confirmar; marque pago só depois de confirmar.'],
  fechamentoCaixa: ['Fechamento de caixa', 'Confira Pix, dinheiro e cartões do dia, lance sangrias e informe o dinheiro contado. Fechar o mesmo dia atualiza, sem duplicar.'],
  sangria: ['Sangria / despesa', 'Dinheiro que saiu da gaveta: pagou frete, retirou para o banco etc. Sai do dinheiro esperado.'],
  precosBase3d: ['Preços base 3D', 'Filamento por kg, máquina por hora, montagem, margem, perda e embalagem usados na calculadora.'],
  calculadora3d: ['Calculadora da peça', 'Peso e tempo da peça viram custo e preço sugerido. Dá para salvar como produto.'],
  painelRelatorio: ['Painel', 'Vendas de hoje e do mês, fiado aberto, valor do estoque e exportação para planilha.'],
  gerarRelatorio: ['Gerar relatório', 'Escolha o período e, se quiser, o operador. Mostra total, lucro estimado, ABC, parados e margens.'],
  registrarVenda: ['Registrar venda', 'Venda rápida de um produto só, sem passar pelo carrinho. Rolo por metro aceita fração.'],
  vendasRegistradas: ['Vendas registradas', 'Histórico das vendas, com itens, cliente, operador e fiado. Excluir devolve o estoque.'],
  contaLogada: ['Conta logada', 'Nome, e-mail, papel e estado do Drive. A proprietária é mnvteste@gmail.com, de Marco e Flávia.'],
  canaisVenda: ['Canais de venda', 'Feiras e lugares onde vocês vendem, um por linha. Aparecem na hora de vender.'],
  operadores: ['Operadores', 'Marco e Flávia na mesma conta Google, sem senha nova. Cada aparelho guarda quem está usando, para saber quem vendeu.'],
  importarNfe: ['Importar nota fiscal', 'XML da NF-e é o certo: código de barras, custo e duplicatas exatos. PDF/DANFE é reserva e pede conferência.'],
  imagensProdutos: ['Imagens dos produtos', 'Melhor fonte: ZIP oficial de imagens da Reval (logado no site dela, Painel do Cliente > Download de imagem) — o app casa pelo código Reval da nota, mostra prévia e só aplica com sua confirmação. Também aceita pasta/arquivos nomeados pelo código de barras e busca por EAN exato nas bases abertas (cobertura baixa em papelaria). Nada entra sozinho e foto sua nunca é trocada.'],
  backup: ['Backup', 'Foto diária dos dados na pasta “NVPrint3D Backup” do Drive, últimos 30 dias + 1 backup mensal guardado por 12 meses, sem sobrescrever. Dá para restaurar e baixar arquivo mensal.'],
  conflitoSync: ['Conflito de sincronização', 'Se os dois aparelhos alterarem ao mesmo tempo, uma versão perde a disputa e fica guardada neste aparelho. O Início mostra alerta vermelho: baixe o backup para conferir se tinha venda/alteração perdida e só marque “Já revisei” depois. “Liberar espaço” avisa antes de apagar conflito não revisado.'],
  abaixoCusto: ['Abaixo do custo', 'Aviso amarelo no carrinho/orçamento quando o preço (já com o desconto rateado) fica menor que o custo do item. Não bloqueia a venda: é para conferir antes de fechar.'],
  qtdRapida: ['Quantidade rápida', 'Botões 0,25 / 0,5 / 1 preenchem a quantidade fracionada; “1 embalagem” vende a embalagem inteira pelo preço exato da embalagem (sem erro de arredondamento do preço por medida). O campo aceita vírgula e ponto: 1,25 = 1.25.'],
  servidorDrive: ['Servidor / Google Drive', 'Onde os dados sincronizam entre celular e PC. Deixe no Google Drive da conta mnvteste.'],
  statusSalvamento: ['Status de salvamento', 'Mostra se já salvou no Drive ou se está aguardando envio. Toque para sincronizar na hora.'],
  operadorTopo: ['Operador deste aparelho', 'Quem está vendendo neste aparelho. Toque para trocar entre Marco e Flávia.'],
};
function botaoAjuda(chave) {
  const a = AJUDAS[chave];
  if (!a) return '';
  return '<button type="button" class="btn-ajuda" data-ajuda="' + esc(chave) + '" aria-label="Ajuda: ' + esc(a[0]) + '" title="O que é isto?">?</button>';
}
let ultimoBotaoAjuda = null;
function abrirAjuda(chave, origem) {
  const a = AJUDAS[chave];
  if (!a || typeof document === 'undefined' || !document.body || !document.createElement) return null;
  fecharAjuda();
  ultimoBotaoAjuda = origem || null;
  const fundo = document.createElement('div');
  fundo.id = 'modalAjuda'; fundo.className = 'modal-ajuda-fundo';
  fundo.innerHTML = '<div class="modal-ajuda" role="dialog" aria-modal="true" aria-label="' + esc(a[0]) + '">' +
    '<button type="button" class="modal-ajuda-fechar" data-fechar-ajuda aria-label="Fechar ajuda">×</button>' +
    '<h2>' + esc(a[0]) + '</h2><p>' + esc(a[1]) + '</p>' +
    '<button type="button" class="btn" data-fechar-ajuda>Entendi</button></div>';
  fundo.onclick = e => {
    if (e.target === fundo || (e.target.closest && e.target.closest('[data-fechar-ajuda]'))) fecharAjuda();
  };
  document.body.appendChild(fundo);
  const fechar = fundo.querySelector ? fundo.querySelector('.modal-ajuda-fechar') : null;
  if (fechar && fechar.focus) fechar.focus();
  return fundo;
}
function fecharAjuda() {
  const el = typeof document !== 'undefined' && document.getElementById && document.getElementById('modalAjuda');
  if (el && el.remove) el.remove();
  if (ultimoBotaoAjuda && ultimoBotaoAjuda.focus) ultimoBotaoAjuda.focus();
  ultimoBotaoAjuda = null;
}
/* Coloca o “?” ao lado das opções fixas da tela. As listas dinâmicas
   (catálogo, carrinho...) já nascem com botaoAjuda() no HTML delas. */
function instalarAjudaContextual() {
  if (typeof document === 'undefined' || !document.querySelectorAll) return 0;
  let colocados = 0;
  const colocar = (el, chave) => {
    if (!el || !AJUDAS[chave] || el.dataset && el.dataset.ajudaInstalada) return;
    if (el.dataset) el.dataset.ajudaInstalada = chave;
    if (el.insertAdjacentHTML) { el.insertAdjacentHTML('afterend', botaoAjuda(chave)); colocados++; }
  };
  const porId = {
    btnBuscarFoto: 'buscarFoto', btnIdentificarFoto: 'identificarFoto', btnLerCodigo: 'lerCodigo', btnNovoProduto: 'novoProduto',
    btnAplicarAjusteEstoque: 'ajusteEstoque', btnReposicaoWhats: 'reposicao', btnAdicionarCarrinho: 'adicionarCarrinho',
    btnFinalizarVenda: 'finalizarVenda', btnLimparCarrinho: 'limparCarrinho', btnOrcAdicionarItem: 'novoOrcamento',
    btnSalvarOrcamento: 'salvarOrcamento', btnAdicionarConta: 'novaConta', btnSalvarCaixa: 'fechamentoCaixa',
    btnAdicionarSangria: 'sangria', btnSalvarPrecos3d: 'precosBase3d', btnCalcular: 'calculadora3d',
    btnGerarRelatorio: 'gerarRelatorio', btnRegistrarVenda: 'registrarVenda', btnSalvarAjustes: 'canaisVenda',
    btnAdicionarOperador: 'operadores', btnImportarNfe: 'importarNfe', btnPastaImagens: 'imagensProdutos', btnZipImagens: 'imagensProdutos',
    btnAtivarPastaBackup: 'backup', btnDriveConectar: 'servidorDrive', statusSalvamento: 'statusSalvamento',
    btnOperadorTopo: 'operadorTopo', buscaTexto: 'buscarProduto'
  };
  Object.entries(porId).forEach(([id, chave]) => colocar($(id), chave));
  const titulos = {
    'aba-inicio': 'inicio', 'aba-catalogo': 'catalogo', 'aba-estoque': 'estoque', 'aba-vendas': 'vendas',
    'aba-orcamentos': 'orcamentos', 'aba-contas': 'contas', 'aba-caixa': 'caixa', 'aba-precificacao': 'calculos3d',
    'aba-relatorio': 'relatorio', 'aba-ajustes': 'ajustes'
  };
  const porRotulo = {
    pVendePorMetro: 'vendePorMetro', pMedidaPreco: 'medidaPreco', pComprimentoRolo: 'quantidadeEmbalagem', pPrecoMetro: 'precoMedida',
    pPercentualCusto: 'percentualCusto', pPercentualMetro: 'percentualMedida', pCustoNota: 'custoNota',
    pEstoque: 'estoqueProduto', pEstoqueMinimo: 'estoqueMinimo', pEstoqueIdeal: 'estoqueIdeal',
    pUnidadesPacote: 'unidadesPacote', pPrecoPacote: 'precoPacote', ajusteQtd: 'ajusteEstoque',
    carrinhoDesconto: 'descontoVenda', carrinhoPagamento: 'pagamentoVenda', carrinhoRecebido: 'recebidoVenda',
    clienteNome: 'clienteVenda', orcDesconto: 'novoOrcamento', contaSituacao: 'novaConta',
    caixaContado: 'fechamentoCaixa', sangriaValor: 'sangria', relOperador: 'gerarRelatorio',
    ajCanais: 'canaisVenda', operadorNome: 'operadores', selServidor: 'servidorDrive'
  };
  Object.entries(porRotulo).forEach(([id, chave]) => {
    const rotulo = document.querySelector ? document.querySelector('label[for="' + id + '"]') : null;
    colocar(rotulo || $(id), chave);
  });
  const porTitulo = [
    ['Ajuste manual de estoque', 'ajusteEstoque'], ['Reposição inteligente', 'reposicao'],
    ['Histórico de movimentação', 'historicoEstoque'], ['Adicionar produto', 'adicionarCarrinho'],
    ['Carrinho', 'carrinho'], ['Novo orçamento', 'novoOrcamento'], ['Orçamentos salvos', 'orcamentosSalvos'],
    ['Fluxo previsto', 'fluxoPrevisto'], ['Contas a receber', 'contasReceber'], ['Nova conta', 'novaConta'],
    ['Contas cadastradas', 'contasCadastradas'], ['Sangrias', 'sangria'], ['Fechamentos salvos', 'fechamentoCaixa'],
    ['Seus preços base', 'precosBase3d'], ['Calculadora da peça', 'calculadora3d'], ['Painel', 'painelRelatorio'],
    ['Registrar venda', 'registrarVenda'], ['Vendas registradas', 'vendasRegistradas'], ['Conta logada', 'contaLogada'],
    ['Canais de venda', 'canaisVenda'], ['Operadores', 'operadores'], ['Importar nota fiscal', 'importarNfe'],
    ['Imagens dos produtos', 'imagensProdutos'], ['Backup', 'backup'], ['Servidor de armazenamento', 'servidorDrive'],
    ['Fotos do produto', 'fotosProduto']
  ];
  document.querySelectorAll('h2, h3').forEach(h => {
    const achado = porTitulo.find(([txt]) => (h.textContent || '').includes(txt));
    if (achado && h.insertAdjacentHTML && !(h.dataset && h.dataset.ajudaInstalada)) {
      if (h.dataset) h.dataset.ajudaInstalada = achado[1];
      h.insertAdjacentHTML('beforeend', ' ' + botaoAjuda(achado[1])); colocados++;
    }
  });
  Object.entries(titulos).forEach(([id, chave]) => {
    const painel = $(id);
    const h = painel && painel.querySelector ? painel.querySelector('h2') : null;
    if (h && h.insertAdjacentHTML && !(h.dataset && h.dataset.ajudaInstalada)) {
      if (h.dataset) h.dataset.ajudaInstalada = chave;
      h.insertAdjacentHTML('beforeend', ' ' + botaoAjuda(chave)); colocados++;
    }
  });
  return colocados;
}

/* ---------- armazenamento ---------- */
const DB_KEY = 'nvprint3d_comercial_db_v1';
const SESSAO_KEY = 'nvprint3d_comercial_sessao_v1';
function carregarDB() {
  try { return JSON.parse(localStorage.getItem(DB_KEY)) || { usuarios: [], donoId: null, linkPagamento: '' }; }
  catch (e) { return { usuarios: [], donoId: null, linkPagamento: '' }; }
}
let salvamentoLocalFalhou=false;
function ehErroQuota(e){return !!e&&(e.name==='QuotaExceededError'||e.code===22||e.code===1014);}
function chavesLocalStorage(){const ks=[];try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k)ks.push(k);}if(!ks.length)Object.keys(localStorage).forEach(k=>ks.push(k));}catch(e){}return ks;}
function backupsConflitoLocais(){const lista=[];try{chavesLocalStorage().filter(k=>k.startsWith('nvprint3d_conflito_backup_')).forEach(k=>{let d=null;try{d=JSON.parse(localStorage.getItem(k)||'null');}catch(e){}lista.push({chave:k,guardadoEm:(d&&d.guardadoEm)||null,vencedor:(d&&d.vencedor)||null,revisadoEm:(d&&d.revisadoEm)||null});});}catch(e){}return lista;}
function conflitosNaoRevisados(){return backupsConflitoLocais().filter(c=>!c.revisadoEm);}
function marcarConflitoRevisado(chave){try{const d=JSON.parse(localStorage.getItem(chave)||'null');if(!d)return false;d.revisadoEm=new Date().toISOString();localStorage.setItem(chave,JSON.stringify(d));return true;}catch(e){return false;}}
function baixarBackupConflito(chave){try{const txt=localStorage.getItem(chave);if(!txt||typeof document==='undefined')return false;const blob=new Blob([txt],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='backup-conflito-nvprint3d.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);return true;}catch(e){return false;}}
function limparBackupsConflitoLocais(soRevisados){let n=0;backupsConflitoLocais().forEach(c=>{if(soRevisados&&!c.revisadoEm)return;try{localStorage.removeItem(c.chave);n++;}catch(e){}});return n;}
/* opcoes.semMarcarSujo: migração/autocorreção de leitura grava a cópia
   local SEM marcar dirty nem agendar upload (v48: sem dirty fantasma
   pós-sync gerando conflito artificial entre aparelhos). A correção é
   determinística: o outro aparelho aplica a mesma ao abrir; ela sobe
   junto na próxima alteração real. */
function salvarDB(opcoes) {
  const u = (typeof usuarioAtual === 'function') ? usuarioAtual() : null;
  const semSujo = !!(opcoes && opcoes.semMarcarSujo) || !!window.__nvAplicandoRemoto;
  if (u && u.drive && u.drive.auto && !semSujo) { u.drive.dirty = true; u.drive.localUpdatedAt = new Date().toISOString(); }
  const texto=JSON.stringify(db); let ok=true;
  try{localStorage.setItem(DB_KEY,texto);}catch(e){
    if(ehErroQuota(e)){limparBackupsConflitoLocais(true);try{localStorage.setItem(DB_KEY,texto);}catch(e2){ok=false;}}
    else ok=false;
  }
  salvamentoLocalFalhou=!ok;
  if(!ok&&typeof mostrarAvisoEspaco==='function')mostrarAvisoEspaco();
  if (u && u.drive && u.drive.auto && !semSujo) { if (window.NVDrive) NVDrive.agendarAuto(); atualizarStatusDrive(); }
  if (typeof atualizarStatusSalvamento === 'function') atualizarStatusSalvamento();
  return ok;
}
function medirEspacoLocal(){
  let total=0,conflito=0;try{chavesLocalStorage().forEach(k=>{const b=(k.length+(localStorage.getItem(k)||'').length)*2;total+=b;if(k.startsWith('nvprint3d_conflito_backup_'))conflito+=b;});}catch(e){}
  let fotos=0;try{(db.usuarios||[]).forEach(u=>(u.produtos||[]).forEach(p=>(p.fotos||[]).forEach(f=>{if(typeof f==='string'&&f.startsWith('data:'))fotos+=f.length*2;})));}catch(e){}
  return {totalBytes:total,conflitoBytes:conflito,fotosBytes:fotos,dbBytes:(()=>{try{return (localStorage.getItem(DB_KEY)||'').length*2;}catch(e){return 0;}})()};
}
async function liberarEspacoAparelho(){
  const conflitos=limparBackupsConflitoLocais(); let cachesApagados=0;
  try{if(typeof caches!=='undefined'){const ks=await caches.keys();for(const k of ks){if(await caches.delete(k))cachesApagados++;}}}catch(e){}
  return {conflitos,cachesApagados};
}
function mostrarAvisoEspaco(){
  try{const el=document.getElementById('avisoEspaco');if(el){el.style.display='';el.innerHTML='⚠ <strong>Memória cheia neste aparelho:</strong> a alteração ficou na tela e será enviada ao Drive, mas não coube na cópia local. Vá em <strong>Ajustes &gt; Espaço neste aparelho &gt; Liberar espaço</strong> (apaga só cache e backup de conflito, nunca seus produtos/vendas) e não feche o app antes de sincronizar.';}}catch(e){}
}
async function liberarEspacoAparelhoUI(){
  const naoRev=conflitosNaoRevisados().length;
  if(naoRev&&!confirm('⚠ Há '+naoRev+' backup(s) de conflito de sincronização NÃO revisado(s) neste aparelho — pode conter venda/alteração que perdeu a disputa entre aparelhos. Liberar espaço APAGA esse backup para sempre. Baixe/revise antes no Início, ou confirme só se tem certeza. Continuar e apagar?'))return;
  if(!confirm('Liberar espaço neste aparelho? Apaga só o cache do app e backup(s) de conflito local. Produtos, vendas e dados do Drive NÃO são apagados.'))return;
  const r=await liberarEspacoAparelho(); const ok=salvarDB();
  const el=$('msgEspaco'); if(el)el.innerHTML='<div class="ok">✅ Espaço liberado: '+r.cachesApagados+' cache(s) e '+r.conflitos+' backup(s) de conflito apagados. Seus dados continuam aqui e no Drive.'+(ok?' Cópia local salva.':' Ainda não coube a cópia local: sincronize com o Drive e libere espaço do celular.')+'</div>';
  atualizarCardEspaco();
}
function atualizarCardEspaco(){
  const el=$('infoEspaco'); if(!el)return; const m=medirEspacoLocal(); const mb=b=>(b/1048576).toFixed(2).replace('.',',')+' MB';
  el.textContent='Cópia local dos dados: '+mb(m.dbBytes)+' · fotos dentro dela: '+mb(m.fotosBytes)+' · backup de conflito: '+mb(m.conflitoBytes)+' · total do app neste aparelho: '+mb(m.totalBytes)+'. O catálogo mostra 40 produtos por vez para não travar o celular; fotos novas são reduzidas para até 800px.';
}
let db = carregarDB();
let sessao = null; // { usuarioId }
try { sessao = JSON.parse(localStorage.getItem(SESSAO_KEY)); } catch (e) {}
function usuarioAtual() { return sessao ? db.usuarios.find(u => u.id === sessao.usuarioId) : null; }
/* Uso particular: a conta proprietária é só mnvteste@gmail.com.
   Marco e Flávia usam essa mesma conta no dia a dia, com operadores
   internos separados por aparelho. Flávia pode entrar com o e-mail dela
   para consultar a conta dela, mas proprietária é só a mnvteste. */
const EMAIL_PROPRIETARIO = 'mnvteste@gmail.com';
function ehProprietario(u) {
  u = u || usuarioAtual();
  return !!(u && String(u.email || '').trim().toLowerCase() === EMAIL_PROPRIETARIO);
}
function normalizarProprietario() {
  if (!db || !Array.isArray(db.usuarios)) return null;
  let proprietario = null;
  for (const u of db.usuarios) {
    if (!u) continue;
    u.email = String(u.email || '').trim().toLowerCase();
    if (ehProprietario(u)) { u.papel = 'proprietario'; proprietario = u; }
    else if (u.papel === 'dono' || u.papel === 'proprietario' || u.papel === 'cliente') u.papel = 'usuario';
    else if (!u.papel) u.papel = 'usuario';
    u.plano = 'ilimitada'; u.planoAte = null; u.planoSolicitado = null;
  }
  db.donoId = proprietario ? proprietario.id : null;
  return proprietario;
}
function ehDono() { return ehProprietario(); } // compatibilidade interna
function novoUsuario(nome, email, senhaHash, papel) {
  return {
    id: uid(), nome, email: String(email || '').trim().toLowerCase(), senhaHash, papel: String(email || '').trim().toLowerCase() === EMAIL_PROPRIETARIO ? 'proprietario' : 'usuario', googleSub: null, provedor: senhaHash ? 'email' : 'google',
    ativo: true, criadoEm: hojeISO(), ultimoAcesso: null, plano: 'ilimitada', planoAte: null, termosAceitosEm: null, planoSolicitado: null,
    servidor: 'local', drive: { auto: true, dirty: false, baseRevision: 0, fileId: null, lastSyncAt: null, localUpdatedAt: null, conectadoAntes: false },
    ajustes: { bloquearVendaSemEstoque: false, pla: 120, petg: 80, maquina: 5, montagem: 10, margem: 1.5, margemRevenda: 100, perda: 15, embalagem: 1.5, canais: ['Feira da Lua', 'Hidrolândia', 'Abadia', 'Encomenda'] },
    produtos: [], vendas: [], vendasExcluidas: [], carrinho: [], orcamentos: [], contasPagar: [], movimentacoesEstoque: [], fechamentosCaixa: [], operadores: [{ id: 'op-marco', nome: 'Marco', cor: '#0d9488', ativo: true, criadoEm: hojeISO() }, { id: 'op-flavia', nome: 'Flávia', cor: '#db2777', ativo: true, criadoEm: hojeISO() }], nfeImportadas: [], ultimaImportacaoNfe: null
  };
}
function novoProduto(d, opcoes) {
  return normalizarProdutoMetro({ id: uid(), nome: d.nome || '', tipo: d.tipo || '3d', filamento: d.filamento || 'PLA', peso: +d.peso || 0, tempo: +d.tempo || 0, codigo: d.codigo || '', codigoAlternativo: d.codigoAlternativo || '', categoria: d.categoria || '', preco: +d.preco || 0, custo: +d.custo || 0, estoque: +d.estoque || 0, estoqueMinimo: d.estoqueMinimo != null ? Math.max(0, numeroFlexivel(d.estoqueMinimo)) : 0, estoqueIdeal: d.estoqueIdeal != null ? Math.max(0, numeroFlexivel(d.estoqueIdeal)) : 0, unidadesPacote: Math.max(1, parseInt(d.unidadesPacote) || 1), custoPacote: +d.custoPacote || 0, precoPacote: +d.precoPacote || 0, margemPct: d.margemPct != null ? d.margemPct : null, margemMetroPct: d.margemMetroPct != null ? d.margemMetroPct : null,
    custoNota: Math.max(0, numeroFlexivel(d.custoNota)), custoNotaFornecedor: d.custoNotaFornecedor || '', custoNotaData: d.custoNotaData || '', custoNotaNF: d.custoNotaNF || '',
    custoManual: !!d.custoManual, custoOrigem: d.custoOrigem || (numeroFlexivel(d.custoNota) > 0 && !d.custoManual ? 'nota' : 'manual'), fornecedor: d.fornecedor || '', codigoFornecedor: d.codigoFornecedor || '', marca: d.marca || '', ncm: d.ncm || '', cest: d.cest || '', cfop: d.cfop || '', unidadeNota: d.unidadeNota || '', observacaoNota: d.observacaoNota || '', descricao: d.descricao || '', fotos: d.fotos || [], vendePorMetro: !!d.vendePorMetro, sugestaoMetro: !!d.sugestaoMetro, comprimentoRoloMetros: Math.max(0, numeroFlexivel(d.comprimentoRoloMetros)), precoMetro: Math.max(0, numeroFlexivel(d.precoMetro)), precoMetroManual: d.precoMetroManual != null ? !!d.precoMetroManual : numeroFlexivel(d.precoMetro)>0, custoMetro: Math.max(0, numeroFlexivel(d.custoMetro)), medidaPreco: medidaValida(d.medidaPreco), quantidadeEmbalagem: Math.max(0, numeroFlexivel(d.quantidadeEmbalagem)), precoMedida: Math.max(0, numeroFlexivel(d.precoMedida)), precoMedidaManual: d.precoMedidaManual != null ? !!d.precoMedidaManual : undefined, custoMedida: Math.max(0, numeroFlexivel(d.custoMedida)), margemMedidaPct: d.margemMedidaPct != null ? d.margemMedidaPct : null, avisoCorrecaoMedida: d.avisoCorrecaoMedida || '', pacoteConvertido: !!d.pacoteConvertido, pacoteManual: !!d.pacoteManual, sugestaoPacote: !!d.sugestaoPacote, regraMedidaVersao: d.regraMedidaVersao || REGRA_MEDIDA_VERSAO }, opcoes);
}

/* ---------- autenticação ---------- */
async function entrar() {
  const email = $('loginEmail').value.trim().toLowerCase();
  const senha = $('loginSenha').value;
  const u = db.usuarios.find(x => x.email === email);
  if (!u) return mostrarMsg($('msgLogin'), 'E-mail não encontrado neste aparelho. Entre pelo Google acima ou crie sua conta abaixo.', 'erro');
  if (!u.ativo) return mostrarMsg($('msgLogin'), 'Sua conta está bloqueada. Fale com o administrador.', 'erro');
  if (!u.senhaHash) return mostrarMsg($('msgLogin'), 'Esta conta entra pelo Google. Toque em "Entrar pelo Google" acima.', 'erro');
  if (u.senhaHash !== await sha256(senha)) return mostrarMsg($('msgLogin'), 'Senha incorreta.', 'erro');
  u.ultimoAcesso = new Date().toISOString(); normalizarProprietario();
  sessao = { usuarioId: u.id };
  localStorage.setItem(SESSAO_KEY, JSON.stringify(sessao));
  salvarDB();
  mostrarTelaApp();
}
async function criarContaGratis() {
  const nome = $('gratisNome').value.trim(), email = $('gratisEmail').value.trim().toLowerCase(), senha = $('gratisSenha').value;
  if (!nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || senha.length < 4)
    return mostrarMsg($('msgGratis'), 'Preencha nome, um e-mail válido e uma senha com pelo menos 4 caracteres.', 'erro');
  if (!$('gratisAceite').checked)
    return mostrarMsg($('msgGratis'), 'Para criar a conta, aceite os termos de uso e a privacidade.', 'erro');
  if (db.usuarios.some(u => u.email === email))
    return mostrarMsg($('msgGratis'), 'Já existe uma conta com este e-mail neste aparelho. Entre com sua senha acima.', 'erro');
  const u = novoUsuario(nome, email, await sha256(senha));
  u.plano = 'ilimitada'; u.planoAte = null; // uso particular, sem limites
  u.termosAceitosEm = new Date().toISOString();
  u.ultimoAcesso = new Date().toISOString();
  db.usuarios.push(u); normalizarProprietario();
  sessao = { usuarioId: u.id };
  localStorage.setItem(SESSAO_KEY, JSON.stringify(sessao));
  salvarDB();
  mostrarTelaApp();
}
/* Entrar pelo Google: sem criar senha. Conta nova nasce ilimitada com o
   aceite registrado; conta que já existe (neste aparelho ou no Drive dela)
   é reconhecida pelo e-mail verificado e entra direto, já sincronizando. */
async function entrarComGoogle() {
  if (!window.NVDrive || !NVDrive.configurado())
    return mostrarMsg($('msgLogin'), 'Login pelo Google ainda não configurado. Entre com e-mail e senha.', 'erro');
  // Aceite ANTES de abrir o Google: sem marcar, avisa na tela e destaca a
  // caixinha (nunca trava em silêncio). Aceite já dado neste aparelho vale.
  const caixa = $('googleAceite'), rotulo = $('labelGoogleAceite');
  let aceiteSalvo = false;
  try { aceiteSalvo = !!localStorage.getItem('nvprint3d_google_aceite'); } catch (e) {}
  if (caixa && !caixa.checked && !aceiteSalvo) {
    mostrarMsg($('msgLogin'), 'Falta um passo: marque a caixinha de aceite dos termos logo abaixo do botão e toque em "Entrar pelo Google" de novo.', 'erro');
    if (rotulo) { rotulo.style.outline = '3px solid #dc2626'; rotulo.style.background = '#fef2f2'; }
    if (caixa.scrollIntoView) caixa.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (caixa.focus) caixa.focus();
    return;
  }
  if (rotulo) { rotulo.style.outline = ''; rotulo.style.background = ''; }
  try { localStorage.setItem('nvprint3d_google_aceite', new Date().toISOString()); } catch (e) {}
  const botao = $('btnGoogle'), textoBotao = botao ? botao.innerHTML : '';
  if (botao) { botao.disabled = true; botao.textContent = 'Abrindo o Google…'; }
  try {
    mostrarMsg($('msgLogin'), 'Abrindo o login do Google… escolha sua conta na janela que abrir.', 'aviso');
    const g = await NVDrive.entrarComGoogle();
    let u = db.usuarios.find(x => x.googleSub === g.sub) || db.usuarios.find(x => x.email === g.email);
    if (u && u.googleSub && u.googleSub !== g.sub)
      return mostrarMsg($('msgLogin'), 'Este e-mail já está ligado a outra conta Google neste aparelho.', 'erro');
    if (u && !u.ativo)
      return mostrarMsg($('msgLogin'), 'Sua conta está bloqueada. Fale com o administrador.', 'erro');
    if (!u) {
      // outro aparelho? baixa a conta do Drive dela antes de criar uma vazia
      const r = await NVDrive.baixarPorEmail(g.email);
      if (!r && !$('googleAceite').checked)
        return mostrarMsg($('msgLogin'), 'Primeiro acesso: marque o aceite dos termos abaixo do botão do Google e toque em "Entrar pelo Google" de novo.', 'aviso');
      const dados = r && r.dados;
      u = novoUsuario((dados && dados.usuario && dados.usuario.nome) || g.nome, g.email,
        (dados && dados.usuario && dados.usuario.senhaHash) || '', 'usuario');
      u.plano = 'ilimitada'; u.planoAte = null; // campo plano antigo é ignorado
      u.termosAceitosEm = (dados && dados.usuario && dados.usuario.termosAceitosEm) || new Date().toISOString();
      if (dados) {
        u.produtos = (dados.produtos || []).map(normalizarProdutoMetro); u.vendasExcluidas = Array.isArray(dados.vendasExcluidas) ? dados.vendasExcluidas : []; vendasExcluidasDe(u); u.vendas = (dados.vendas || []).filter(v => v && !u.vendasExcluidas.some(x => x.id === v.id)); u.orcamentos = dados.orcamentos || []; u.contasPagar = dados.contasPagar || []; u.movimentacoesEstoque = dados.movimentacoesEstoque || []; u.fechamentosCaixa = dados.fechamentosCaixa || []; u.operadores = dados.operadores || []; garantirOperadores(u);
        if (dados.ajustes) u.ajustes = dados.ajustes;
        const d = garantirDrive(u);
        d.baseRevision = r.revision; d.fileId = r.fileId; d.dirty = false; d.lastSyncAt = new Date().toISOString();
      }
      db.usuarios.push(u);
    }
    u.googleSub = g.sub;
    if (!u.senhaHash) u.provedor = 'google';
    u.plano = 'ilimitada'; u.planoAte = null; u.planoSolicitado = null; // uso particular: sempre ilimitada
    normalizarProprietario(); // mnvteste vira proprietária; demais não
    if (!u.termosAceitosEm) u.termosAceitosEm = new Date().toISOString();
      u.ultimoAcesso = new Date().toISOString();
    u.servidor = 'drive';
    const d = garantirDrive(u); d.auto = true; d.conectadoAntes = true;
    sessao = { usuarioId: u.id };
    localStorage.setItem(SESSAO_KEY, JSON.stringify(sessao));
    localStorage.setItem(DB_KEY, JSON.stringify(db));
    mostrarMsg($('msgLogin'), '', '');
    mostrarTelaApp(); // sincroniza ao abrir: token do login já vale p/ o Drive
  } catch (e) {
    mostrarMsg($('msgLogin'), 'Não consegui entrar pelo Google: ' + (e && e.message || e) + ' Toque em "Entrar pelo Google" para tentar de novo.', 'erro');
  } finally {
    if (botao) { botao.disabled = false; botao.innerHTML = textoBotao; }
  }
}
function sair() {
  sessao = null; localStorage.removeItem(SESSAO_KEY);
  $('telaApp').classList.add('escondido'); $('telaLogin').classList.remove('escondido');
  $('btnSair').classList.add('escondido'); $('topoUsuario').textContent = '';
  const st = $('statusSalvamento'); if (st) st.classList.add('escondido');
}
function mostrarTelaApp() {
  const u = usuarioAtual();
  if (!u) return;
  $('telaLogin').classList.add('escondido');
  $('telaApp').classList.remove('escondido');
  $('btnSair').classList.remove('escondido');
  normalizarProprietario();
  $('topoUsuario').textContent = ehProprietario(u) ? 'Marco e Flávia (Proprietários)' : u.nome;
  garantirOperadores(u);
  atualizarTopoOperador();
  atualizarStatusSalvamento();
  agendarBackupMeiaNoite();
  carregarAjustesNaTela();
  mostrarAba('inicio');
  if (typeof setTimeout === 'function') setTimeout(sincronizarAoAbrir, 500);
  renderizarCatalogo();
}

/* ---------- navegação entre abas ---------- */
function mostrarAba(nome) {
  document.querySelectorAll('#abas button').forEach(b => b.classList.toggle('ativa', b.dataset.aba === nome));
  document.querySelectorAll('#telaApp .painel').forEach(p => p.classList.add('escondido'));
  const painel = $('aba-' + nome);
  if (painel) painel.classList.remove('escondido');
  if (nome === 'inicio') renderizarInicio();
  if (nome === 'estoque') renderizarEstoque();
  if (nome === 'caixa') renderizarCaixa();
  if (nome === 'relatorio') renderizarRelatorio();
  if (nome === 'vendas') renderizarVendas();
  if (nome === 'catalogo') atualizarBadgeCarrinho();
  if (nome === 'precificacao' || nome === 'ajustes') { carregarAjustesNaTela(); atualizarCardImagensAjustes(); renderizarOperadores(); }
  if (nome === 'orcamentos') renderizarOrcamentos();
  if (nome === 'contas') renderizarContas();
  if (nome === 'nfe') { const u = usuarioAtual(); const el = $('resultadoNfe'); if (u && el) { el.innerHTML = botoesNfeHTML(u); ligarBotoesNfe(el); } }
}

/* ---------- catálogo ---------- */
let produtoEditandoId = null;
let fotosTemporarias = [];
/* Categoria automática pelo nome (qualquer tipo de produto, não só 3D).
   Usuário pode trocar no cadastro; filtro usa esta categoria. */
const REGRAS_CATEGORIA = [
  ['Impressão 3D', ['FILAMENTO','PLA','PETG','ABS','TPU','IMPRESSORA 3D','BICO EXTRUSOR','MESA PEI','RESINA 3D']],
  ['Papelaria', ['CANETA','LAPIS','LAPISEIRA','CADERNO','BORRACHA','APONTADOR','REGUA','COLA','TESOURA','PAPEL','ETIQUETA','ESPIRAL','FICHARIO','MOCHILA','ESTOJO','MARCADOR','PINCEL','TINTA GUACHE','MASSA DE MODELAR','GIZ','CORRETIVO','GRAMPEADOR','CLIPS','PASTA','ENVELOPE','CARTOLINA','EVA','FITA ADESIVA','FITA DUPLA','FITA PARA EMPACOTAMENTO','DUREX','PLASTICO PARA PLASTIFICACAO','GLITTER','SACO ADESIVADO','SACO ZIP','SACO POLI','GRAMPO','LIVRO','PALHETA','QUADRO BRANCO','AGENDA','BLOCO DE NOTAS','POST-IT']],
  ['Calçados', ['CHINELO','TENIS','SAPATO','SANDALIA','BOTA','SAPATILHA','CROCS','PAPETE','MOCASSIM']],
  ['Vestuário', ['BLUSA','CAMISETA','CAMISA','CALCA','VESTIDO','SAIA','SHORT','BERMUDA','JAQUETA','CASACO','MEIA','CUECA','CALCINHA','PIJAMA','BONE','CHAPEU','LUVA','CACHECOL','MOLETOM','REGATA','TOP','BIQUINI','SUNGA']],
  ['Brinquedos', ['BRINQUEDO','BONECA','BONECO','CARRINHO','PELUCIA','QUEBRA-CABECA','QUEBRA CABECA','LEGO','BOLA','PIAO','IOIO','SLIME','SQUISHY','FIDGET','POP IT','ARTICULADO']],
  ['Beleza e cuidados', ['SHAMPOO','CONDICIONADOR','SABONETE','PERFUME','BATOM','ESMALTE','CREME','PROTETOR SOLAR','DESODORANTE','ESCOVA DE DENTE','PASTA DE DENTE','MAQUIAGEM','BASE FACIAL','MASCARA CAPILAR']],
  ['Casa e cozinha', ['PANELA','PRATO','COPO','CANECA','GARRAFA','TALHER','FACA','COLHER','GARFO','TOALHA','LENCOL','TRAVESSEIRO','ALMOFADA','VELA','LUMINARIA','ABAJUR','ORGANIZADOR','POTE','TIGELA','ASSADEIRA','FRIGIDEIRA']],
  ['Eletrônicos', ['FONE','CARREGADOR','CABO USB','MOUSE','TECLADO','CELULAR','SMARTWATCH','RELOGIO DIGITAL','CAIXA DE SOM','POWER BANK','PENDRIVE','CARTAO DE MEMORIA','LAMPADA LED','FITA LED']],
  ['Alimentos', ['CHOCOLATE','BALA','BISCOITO','BOLACHA','CAFE','ACUCAR','ARROZ','FEIJAO','MACARRAO','REFRIGERANTE','SUCO','BOMBOM','PIRULITO']],
  ['Ferramentas', ['CHAVE DE FENDA','CHAVE PHILLIPS','ALICATE','MARTELO','FURADEIRA','PARAFUSO','PREGO','TRENA','NIVEL','SERROTE','LIXA']],
  ['Religiosos', ['JESUS','NOSSA SENHORA','CRUZ','CRUCIFIXO','TERCO','SANTO','SANTA','ANJO','BIBLIA','PRESÉPIO','PRESEPIO']],
  ['Decoração', ['QUADRO','VASO','PORTA-RETRATO','ENFEITE','ESTATUA','ESCULTURA','PLACA DECORATIVA','RELOGIO DE PAREDE']],
];
function detectarCategoria(nome) {
  const n = ' ' + (nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ') + ' ';
  // Palavra inteira: 'PLA' não pode casar dentro de PLASTYLINE/PLASTICO
  // (espiral/fita de papelaria estavam caindo em Impressão 3D).
  for (const [categoria, palavras] of REGRAS_CATEGORIA)
    if (palavras.some(w => n.includes(' ' + w.replace(/-/g, ' ') + ' '))) return categoria;
  return 'Outros';
}
let filtroTipoCatalogo = 'todos'; // todos | 3d | outro
let filtroCategoriaCatalogo = '';
const produtosSelecionados = new Set();
let precoMarcadosPct = '';
let precoMarcadosModo = 'aumentar'; // aumentar = % sobre preço atual | margem = % sobre custo
function aplicarPrecoSelecionados() {
  const u = usuarioAtual(); if (!u) return;
  const marcados = u.produtos.filter(p => produtosSelecionados.has(p.id));
  if (!marcados.length) return alert('Nenhum produto marcado. Marque as caixinhas (ou Selecionar tudo) e depois aplique a %.');
  const pct = parseFloat(String(precoMarcadosPct).replace(',', '.'));
  if (!isFinite(pct)) return alert('Digite a porcentagem. Ex.: 10, 20, 40 ou 50.');
  const exemplos = marcados.slice(0, 3).map(p => {
    const base = precoMarcadosModo === 'margem' ? (p.custo || 0) : (p.preco || 0);
    const novo = base * (1 + pct / 100);
    const metro = ehProdutoMedida(p) ? ' · ' + simboloMedida(medidaPrecoDe(p)) + ' ' + BRLMedida(precoMedidaDe(p)) + ' → ' + BRLMedida(arredondarPrecoMedida((precoMarcadosModo === 'margem' ? custoMedidaDe(p) : precoMedidaDe(p)) * (1 + pct / 100), medidaPrecoDe(p))) + '/' + simboloMedida(medidaPrecoDe(p)) : '';
    const baseTxt = precoMarcadosModo === 'margem'
      ? 'base: custo ' + BRL(base) + ' + ' + pct + '%'
      : 'base: preço atual ' + BRL(base) + ' ' + (pct >= 0 ? '+' : '−') + ' ' + Math.abs(pct) + '%';
    return '• ' + p.nome + ': ' + BRL(p.preco) + ' → ' + BRL(Math.round(novo * 100) / 100) + ' (' + baseTxt + ')' + metro;
  }).join('\n');
  const rotulo = precoMarcadosModo === 'margem'
    ? ('definir ' + pct + '% sobre o custo (preço = custo + ' + pct + '%)')
    : ('aumentar o preço atual em ' + pct + '% (reajuste sobre o preço de hoje, NÃO sobre o custo)');
  if (!confirm('Aplicar ' + rotulo + ' em ' + marcados.length + ' produto(s) marcados?\n' + exemplos + (marcados.length > 3 ? '\n• …e mais ' + (marcados.length - 3) : ''))) return;
  let semCusto = 0;
  marcados.forEach(p => {
    if (precoMarcadosModo === 'margem') {
      if (!(p.custo > 0)) { semCusto++; return; }
      p.preco = Math.round(p.custo * (1 + pct / 100) * 100) / 100;
      if ((p.unidadesPacote || 1) > 1) p.precoPacote = ehProdutoMedida(p) && medidaPrecoDe(p) === 'un' ? p.preco : Math.round(p.preco * p.unidadesPacote * 100) / 100; /* v46: preco já é da embalagem, não multiplica de novo */
      if (ehProdutoMedida(p) && p.precoMedidaManual) p.precoMedida = arredondarPrecoMedida(custoMedidaDe(p) * (1 + pct / 100), medidaPrecoDe(p)); if (ehProdutoMedida(p)) normalizarProdutoMetro(p);
    } else {
      p.preco = Math.round((p.preco || 0) * (1 + pct / 100) * 100) / 100;
      if (p.precoPacote > 0) p.precoPacote = Math.round(p.precoPacote * (1 + pct / 100) * 100) / 100;
      if (ehProdutoMedida(p) && p.precoMedidaManual && precoMedidaDe(p) > 0) p.precoMedida = arredondarPrecoMedida(precoMedidaDe(p) * (1 + pct / 100), medidaPrecoDe(p)); if (ehProdutoMedida(p)) normalizarProdutoMetro(p);
    }
  });
  marcados.forEach(p => { p.margemPct = percentualSobreCusto(p.preco, p.custo) == null ? null : Math.round(percentualSobreCusto(p.preco, p.custo) * 10) / 10; if (ehProdutoMedida(p)) { p.margemMedidaPct = percentualSobreCusto(precoMedidaDe(p), custoMedidaDe(p)) == null ? null : Math.round(percentualSobreCusto(precoMedidaDe(p), custoMedidaDe(p)) * 10) / 10; p.margemMetroPct = p.margemMedidaPct; } });
  salvarDB(); renderizarCatalogo();
  alert('Preços atualizados em ' + (marcados.length - semCusto) + ' produto(s).' + (semCusto ? ' ' + semCusto + ' sem custo cadastrado ficaram como estavam (modo margem precisa do custo).' : ''));
}
function excluirSelecionados() {
  const u = usuarioAtual(); if (!u) return;
  const marcados = u.produtos.filter(p => produtosSelecionados.has(p.id));
  if (!marcados.length) return alert('Nenhum produto marcado. Marque a caixinha dos produtos que quer excluir.');
  const nomes = marcados.slice(0, 5).map(p => '• ' + p.nome).join('\n');
  if (!confirm('Excluir ' + marcados.length + ' produto(s) marcados?\n' + nomes + (marcados.length > 5 ? '\n• …e mais ' + (marcados.length - 5) : '') + '\n\nIsso não apaga vendas já registradas.')) return;
  const ids = new Set(marcados.map(p => p.id));
  marcados.forEach(p => registrarMovimentacaoEstoque(u, p, -(p.estoque || 0), 'ajuste', 'Produto excluído do catálogo', 'exclusão de produto', null, p.estoque || 0, 0));
  u.produtos = u.produtos.filter(p => !ids.has(p.id));
  produtosSelecionados.clear();
  salvarDB(); renderizarCatalogo();
}
function fotoPrincipal(p) { return (p.fotos && p.fotos[0]) || ''; }
/* Foto manual = data:URL (câmera/galeria reduzida no aparelho).
   Foto automática/da internet = http(s):// e/ou fotoFonte gravada.
   É assim que dá para remover só as erradas sem tocar nas manuais. */
function fotoEhAutomatica(f) { return /^https?:\/\//i.test(String(f || '')); }
function produtoTemFotoAutomatica(p) { return !!(p && ((p.fotos || []).some(fotoEhAutomatica) || p.fotoFonte)); }
function contarFotosAutomaticas(u) { return (u.produtos || []).filter(produtoTemFotoAutomatica).length; }
function removerImagensAutomaticas(u) {
  let produtos = 0, fotos = 0;
  (u.produtos || []).forEach(p => {
    const antes = (p.fotos || []).length;
    const mantidas = (p.fotos || []).filter(f => !fotoEhAutomatica(f));
    if (mantidas.length !== antes || p.fotoFonte) {
      fotos += antes - mantidas.length; produtos++;
      p.fotos = mantidas; delete p.fotoFonte; delete p.fotoBuscaTentadaEm;
    }
  });
  return { produtos, fotos };
}
function removerFotoAutomaticaProduto(id) {
  const u = usuarioAtual(); const p = u && u.produtos.find(x => x.id === id); if (!p) return;
  if (!confirm('Remover a foto automática (da internet) de "' + p.nome + '"? Foto tirada por você não é apagada.')) return;
  p.fotos = (p.fotos || []).filter(f => !fotoEhAutomatica(f));
  delete p.fotoFonte; delete p.fotoBuscaTentadaEm;
  salvarDB(); renderizarCatalogo();
}
/* Clicar na imagem abre maior (lightbox) — catálogo, vendas, cadastro. */
async function abrirImagemGrande(src, legenda) {
  if (!src || typeof document === 'undefined' || !document.body) return;
  if (ehReferenciaFoto(src)) { const resolvida = await resolverFoto(src); if (!resolvida) return; src = resolvida; }
  fecharImagemGrande();
  const fundo = document.createElement('div');
  fundo.id = 'lightboxFoto'; fundo.className = 'lightbox-foto';
  fundo.innerHTML = '<button class="lightbox-fechar" aria-label="Fechar">×</button>' +
    '<img src="' + urlFotoSegura(src) + '" alt="">' +
    (legenda ? '<div class="lightbox-legenda">' + esc(legenda) + '</div>' : '');
  fundo.onclick = fecharImagemGrande;
  document.body.appendChild(fundo);
}
function fecharImagemGrande() {
  const el = typeof document !== 'undefined' && document.getElementById && document.getElementById('lightboxFoto');
  if (el && el.remove) el.remove();
}
function imgAmpliavel(p) {
  const f = fotoPrincipal(p);
  return f ? `<img loading="lazy" decoding="async" ${atributosImgFoto(f)} alt="" class="img-ampliavel" data-ampliar="${esc(p.nome)}" title="Toque para ver maior">`
           : '<div style="width:76px;height:76px;background:#eee;border-radius:8px"></div>';
}
/* Estoque mínimo: alerta antes de faltar. Sem o campo, mínimo é 0. */
function estoqueMinimoDe(p) { return p.estoqueMinimo != null ? Math.max(0, numeroFlexivel(p.estoqueMinimo)) : 0; }
/* v42: cadastro importado zerado (estoque real desconhecido) não pode
   travar o balcão. Bloqueio DESLIGADO por padrão; venda permitida deixa
   o estoque NEGATIVO (rombo visível, nunca zera em silêncio) até a
   regularização. Quando o estoque estiver certo, ligar em Ajustes. */
function bloquearVendaSemEstoque(u) { return !!(u && u.ajustes && u.ajustes.bloquearVendaSemEstoque); }
function produtosEstoqueNegativo(u) { return (u && u.produtos || []).filter(p => numeroFlexivel(p.estoque) < 0); }
function itensEstoqueInsuficiente(u, itens) {
  const porProduto = {};
  (itens || []).forEach(item => {
    const p = u.produtos.find(x => x.id === item.produtoId); if (!p) return;
    porProduto[p.id] = arredondarQtd((porProduto[p.id] || 0) + unidadesDoItem(p, item));
  });
  return Object.entries(porProduto).map(([id, pedidas]) => {
    const p = u.produtos.find(x => x.id === id);
    return { p, pedidas, depois: arredondarQtd(numeroFlexivel(p.estoque) - pedidas) };
  }).filter(x => x.depois < 0);
}
function avisoEstoqueInsuficienteHTML(u, itens) {
  if (bloquearVendaSemEstoque(u)) return '';
  const lista = itensEstoqueInsuficiente(u, itens);
  return lista.length ? '<p class="aviso">⚠ <strong>Estoque insuficiente — venda permitida, estoque ficará negativo:</strong> ' +
    lista.map(x => esc(x.p.nome) + ' ' + estoqueTextoProduto(x.p) + ' → ' + formatarQtd(x.depois, simboloEstoque(x.p))).join(' · ') +
    '. Regularize depois em Estoque &gt; Ajuste manual.</p>' : '';
}
function precisaRepor(p) { const m = estoqueMinimoDe(p); return numeroFlexivel(p.estoque) < 0 || (m > 0 && (p.estoque || 0) <= m); }
/* valor do estoque sempre por UNIDADE: se preco/custo ainda for do pacote
   (produto antigo nao convertido), divide pelas unidades do pacote */
function precoUnitarioEstoque(p) { if (ehProdutoMedida(p)) return precoMedidaDe(p); const up = Math.max(1, parseInt(p.unidadesPacote) || 1); return (up > 1 && p.precoPacote > 0 && Math.abs((p.preco||0) - p.precoPacote) < 0.01) ? p.preco / up : (p.preco || 0); }
function custoUnitarioEstoque(p) { if (ehProdutoMedida(p)) return custoMedidaDe(p); const up = Math.max(1, parseInt(p.unidadesPacote) || 1); return (up > 1 && p.custoPacote > 0 && Math.abs((p.custo||0) - p.custoPacote) < 0.01) ? p.custo / up : (p.custo || 0); }
let filtroReporCatalogo = false;
let filtroNegativoCatalogo = false;
/* Conversão automática dos pacotes importados ANTES da função existir
   (foto do Marco: caixa c/12 com estoque 1 e preço da caixa R$ 53,87).
   Roda ao abrir o catálogo, uma única vez por produto: estoque vira
   unidades, custo e preço por unidade, preço do pacote preservado ao
   lado. Edição manual no cadastro (pacoteManual) é respeitada. */
function converterPacotesAutomatico(u) {
  let converteu = 0;
  (u.produtos || []).forEach(p => {
    if (p.tipo === '3d' || p.pacoteManual || p.pacoteConvertido) return;
    if (!migracaoMedidaPermitida(p, REGRA_MEDIDA_VERSAO)) return; /* v50 gate */
    if (!(p.descricao || '').startsWith('Importado NF-e')) return;
    if (detectarRoloMetro(p.nome, p.unidadeNota)) return; /* v55: rolo e metro, nunca pacote */
    if (medidaValida(p.medidaPreco)) return; /* v55: reconciliacao cuida */
    if ((p.unidadesPacote || 1) > 1) { p.pacoteConvertido = true; return; }
    /* v48: nota em UN/UNID/PC é unidade avulsa (nome CX.C/12 é só o
       produto) — não converter por cima da importação. PE é a unidade
       de pacote da Reval e continua convertendo. */
    if (['UN', 'UNID', 'UNIDADE', 'PC'].includes(String(p.unidadeNota || '').trim().toUpperCase())) return;
    const un = detectarUnidadesPacote(p.nome);
    if (un <= 1) return;
    /* v48: estoque >0 pode já estar em unidades — não multiplicar em
       silêncio. Fica sugestão p/ conferir no Editar (como sugestaoMetro);
       os 167 já convertidos na v46 têm pacoteConvertido e não voltam. */
    if (numeroFlexivel(p.estoque) > 0) {
      if (!p.sugestaoPacote) {
        p.sugestaoPacote = true;
        p.avisoCorrecaoMedida = 'Pacote c/' + un + ' detectado com estoque ' + formatarQtd(p.estoque) + ': não multipliquei o estoque sozinho. Confira no Editar se o estoque está em pacotes ou unidades e salve.';
        converteu++;
      }
      return;
    }
    const custoPacote = (p.custoPacote > 0 && Math.abs(p.custoPacote - p.custo) > 0.001) ? p.custoPacote : (p.custo || 0);
    const precoPacote = p.precoPacote > 0 ? p.precoPacote : (p.preco || 0);
    p.unidadesPacote = un;
    p.custoPacote = custoPacote;
    p.custo = custoUnitario(custoPacote, un);
    const estoqueAntesConv = p.estoque || 0;
    p.estoque = estoqueAntesConv * un;
    registrarMovimentacaoEstoque(u, p, p.estoque - estoqueAntesConv, 'ajuste', 'Conversão de pacote para unidade (c/' + un + ')', 'conversão automática', null, estoqueAntesConv, p.estoque);
    p.precoPacote = precoPacote > 0 ? precoPacote : precoSugerido(custoPacote, p.margemPct != null ? p.margemPct : margemRevenda(u));
    p.preco = precoPacote > 0 ? Math.round((precoPacote / un) * 100) / 100 : precoSugerido(p.custo, p.margemPct != null ? p.margemPct : margemRevenda(u));
    p.categoria = detectarCategoria(p.nome);
    p.pacoteConvertido = true;
    converteu++;
  });
  return converteu;
}
let catalogoLimite=40,catalogoAssinatura='';
const CATALOGO_PAGINA=40;
function renderizarCatalogo() {
  const u = usuarioAtual(); if (!u) return;
  /* SEM busca automática de imagem: a v21 aplicava foto ilustrativa por
     nome sem conferir e errou (50 fotos). Busca só manual, com revisão. */
  atualizarBadgeCarrinho();
  // Pacotes antigos (CX.C/12 etc.) convertem sozinhos p/ unidade
  const converteuPacotes = converterPacotesAutomatico(u);
  // Categoria automática p/ produtos antigos/importados sem categoria
  let preencheu = false, medidaCorrigida = converteuPacotes > 0;
  u.produtos.forEach(p => { if (corrigirMedidaPacoteErrada(p)) { normalizarProdutoMetro(p); medidaCorrigida = true; } const certa = detectarCategoria(p.nome); if (!p.categoria || (p.tipo !== '3d' && p.categoria === 'Impressão 3D' && certa !== 'Impressão 3D')) { p.categoria = certa; preencheu = true; } if (aplicarSugestaoMetro(p)) medidaCorrigida = true; if (p._medidaReconciliada) { medidaCorrigida = true; delete p._medidaReconciliada; } });
  /* v55: correção de medida SOBE ao Drive uma vez (determinística e
     carimbada); só categoria continua sem dirty fantasma (v48). Sem
     isso o outro aparelho devolvia o estado errado no próximo sync. */
  if (medidaCorrigida && !window.__nvAplicandoRemoto) salvarDB();
  else if (preencheu || medidaCorrigida) salvarDB({ semMarcarSujo: true });
  const termo = ($('buscaTexto').value || '').toLowerCase();
  const categorias = [...new Set(u.produtos.map(p => p.categoria).filter(Boolean))].sort();
  const qtd3d = u.produtos.filter(p => p.tipo === '3d').length;
  const qtdOutros = u.produtos.length - qtd3d;
  const barra = $('filtroCatalogo');
  if (barra) {
    barra.innerHTML = `
      <div class="linha" style="flex-wrap:wrap;gap:6px;margin:10px 0">
        <button class="btn ${filtroTipoCatalogo==='todos'?'':'sec'} peq" data-filtro-tipo="todos">Todos (${u.produtos.length})</button>
        <button class="btn ${filtroTipoCatalogo==='3d'?'':'sec'} peq" data-filtro-tipo="3d">Impressão 3D (${qtd3d})</button>
        <button class="btn ${filtroTipoCatalogo==='outro'?'':'sec'} peq" data-filtro-tipo="outro">Outros produtos (${qtdOutros})</button>
        <button class="btn ${filtroReporCatalogo?'perigo':'sec'} peq" id="btnFiltroRepor">⚠ Repor (${u.produtos.filter(precisaRepor).length})</button>
        <button class="btn ${filtroNegativoCatalogo?'perigo':'sec'} peq" id="btnFiltroNegativo">🔴 Estoque negativo (${produtosEstoqueNegativo(u).length})</button>${botaoAjuda('estoqueNegativo')}${botaoAjuda('filtrosCatalogo')}
        <select id="filtroCategoria" style="width:auto">
          <option value="">Todas as categorias</option>
          ${categorias.map(c=>`<option value="${esc(c)}" ${c===filtroCategoriaCatalogo?'selected':''}>${esc(c)} (${u.produtos.filter(p=>p.categoria===c).length})</option>`).join('')}
        </select>
      </div>
      <div class="linha" style="flex-wrap:wrap;gap:6px;align-items:center">
        <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="selecionarTodosProdutos"> Selecionar tudo (da lista filtrada)</label>${botaoAjuda('selecionarTudo')}
        <button class="btn peq perigo" id="btnExcluirSelecionados">Excluir marcados (<span id="qtdSelecionados">${produtosSelecionados.size}</span>)</button>${botaoAjuda('excluirMarcados')}
        <button class="btn sec peq" id="btnEtiquetasSelecionados">🏷 Imprimir etiquetas dos marcados</button>${botaoAjuda('etiquetasMarcados')}
      </div>
      <div class="linha" style="flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px">
        <strong>Preço dos marcados:</strong>
        <select id="precoMarcadosModo" style="width:auto">
          <option value="aumentar" ${precoMarcadosModo==='aumentar'?'selected':''}>Aumentar preço atual em % (reajuste)</option>
          <option value="margem" ${precoMarcadosModo==='margem'?'selected':''}>Definir % sobre o custo (preço = custo + %)</option>
        </select>
        <input id="precoMarcadosPct" type="number" step="any" placeholder="%" value="${esc(precoMarcadosPct)}" style="width:80px">
        <span>%</span>
        <button class="btn peq" id="btnPrecoSelecionados">Aplicar % nos marcados</button>${botaoAjuda('precoMarcados')}
        <span class="meta">Marque 1, alguns ou Selecionar tudo. Ex.: 10, 20, 40, 50.</span>
      </div>`;
    barra.querySelectorAll('[data-filtro-tipo]').forEach(b => b.onclick = () => { filtroTipoCatalogo = b.dataset.filtroTipo; renderizarCatalogo(); });
    const btnRepor = $('btnFiltroRepor'); if (btnRepor) btnRepor.onclick = () => { filtroReporCatalogo = !filtroReporCatalogo; renderizarCatalogo(); };
    const btnNeg = $('btnFiltroNegativo'); if (btnNeg) btnNeg.onclick = () => { filtroNegativoCatalogo = !filtroNegativoCatalogo; renderizarCatalogo(); };
    const selCat = $('filtroCategoria'); if (selCat) selCat.onchange = () => { filtroCategoriaCatalogo = selCat.value; renderizarCatalogo(); };
    const btnExc = $('btnExcluirSelecionados'); if (btnExc) btnExc.onclick = excluirSelecionados;
    const btnEtq = $('btnEtiquetasSelecionados'); if (btnEtq) btnEtq.onclick = () => {
      const marcados = u.produtos.filter(p => produtosSelecionados.has(p.id));
      if (!marcados.length) return alert('Marque os produtos nas caixinhas para imprimir as etiquetas (ou use o botão Etiqueta em cada produto).');
      imprimirEtiquetas(marcados, 1);
    };
    const inpPct = $('precoMarcadosPct'); if (inpPct) inpPct.oninput = () => { precoMarcadosPct = inpPct.value; };
    const selModo = $('precoMarcadosModo'); if (selModo) selModo.onchange = () => { precoMarcadosModo = selModo.value; };
    const btnPreco = $('btnPrecoSelecionados'); if (btnPreco) btnPreco.onclick = aplicarPrecoSelecionados;
  }
  const lista = u.produtos.filter(p =>
    (!filtroReporCatalogo || precisaRepor(p)) && (!filtroNegativoCatalogo || numeroFlexivel(p.estoque) < 0) &&
    (filtroTipoCatalogo === 'todos' || (filtroTipoCatalogo === '3d' ? p.tipo === '3d' : p.tipo !== '3d')) &&
    (!filtroCategoriaCatalogo || p.categoria === filtroCategoriaCatalogo) &&
    (!termo || (p.nome + ' ' + p.categoria + ' ' + (p.marca || '') + ' ' + (p.ncm || '') + ' ' + (p.descricao || '') + ' ' + (p.codigo || '') + ' ' + (p.codigoAlternativo || '') + ' ' + (p.codigoFornecedor || '')).toLowerCase().includes(termo)));
  const assinatura=[termo,filtroTipoCatalogo,filtroCategoriaCatalogo,filtroReporCatalogo?'repor':'',filtroNegativoCatalogo?'negativo':''].join('|');
  if(assinatura!==catalogoAssinatura){catalogoAssinatura=assinatura;catalogoLimite=CATALOGO_PAGINA;}
  const listaVisivel=lista.slice(0,catalogoLimite);
  const chkTodos = $('selecionarTodosProdutos');
  if (chkTodos) {
    chkTodos.checked = lista.length > 0 && lista.every(p => produtosSelecionados.has(p.id));
    chkTodos.onchange = () => {
      if (chkTodos.checked) lista.forEach(p => produtosSelecionados.add(p.id));
      else lista.forEach(p => produtosSelecionados.delete(p.id));
      renderizarCatalogo();
    };
  }
  const el = $('listaProdutos');
  if (!lista.length) { el.innerHTML = '<p class="sub">Nenhum produto neste filtro. Toque em “+ Novo produto” ou troque o filtro acima.</p>'; return; }
  el.innerHTML = listaVisivel.map(p => `
    <div class="produto">
      <input type="checkbox" data-selecionar="${p.id}" ${produtosSelecionados.has(p.id)?'checked':''} style="width:22px;height:22px;align-self:center" title="Marcar produto">
      ${imgAmpliavel(p)}
      <div class="info">
        <strong>${esc(p.nome)}</strong> ${p.fotos && p.fotos.length > 1 ? `<span class="meta">· ${p.fotos.length} fotos</span>` : ''}
        ${ehMedidaExibicao(p) && precoMedidaDe(p) > 0 ? `<div class="preco">${BRLMedida(precoMedidaDe(p))}<span class="meta">/${simboloMedida(medidaPrecoDe(p))}</span></div><div class="meta">${textoEmbalagemSecundaria(p)} · custo ${BRLMedida(custoMedidaDe(p))}/${simboloMedida(medidaPrecoDe(p))}${textoConversaoMedida(p) ? ' · ' + textoConversaoMedida(p) : ''}${p.sugestaoMetro ? ' · confira o estoque em metros em Editar' : ''}</div>` : `<div class="preco">${BRL(p.preco)}${(p.unidadesPacote||1)>1?' <span class="meta">/ unidade</span>':''}</div>${ehMedidaExibicao(p) ? '<div class="meta">' + nomeEmbalagemDe(p) + ' de ' + formatarQtd(quantidadeEmbalagemDe(p), simboloMedida(medidaPrecoDe(p))) + ' · custo ' + BRLMedida(custoMedidaDe(p)) + '/' + simboloMedida(medidaPrecoDe(p)) + ' · defina o preço da embalagem</div>' : ''}`}
        ${numeroFlexivel(p.custo) > 0 && numeroFlexivel(p.preco) > 0 ? `<div class="meta">custo ${BRL(p.custo)} · +${formatarPercentual(percentualSobreCusto(p.preco, p.custo))} sobre o custo${ehProdutoMedida(p) && precoMedidaDe(p) > 0 && custoMedidaDe(p) > 0 ? ' · ' + simboloMedida(medidaPrecoDe(p)) + ' +' + formatarPercentual(percentualSobreCusto(precoMedidaDe(p), custoMedidaDe(p))) : ''}</div>` : ''}
        ${p.avisoCorrecaoMedida?`<div class="meta">⚠ ${esc(p.avisoCorrecaoMedida)}</div>`:''}${alertaErroEscalaPrecoMedida(p)?`<div class="meta" style="color:#b91c1c;font-weight:700">🔴 ${esc(alertaErroEscalaPrecoMedida(p))}</div>`:''}${(p.unidadesPacote||1)>1?`<div class="meta">Pacote c/${p.unidadesPacote}: ${BRL(p.precoPacote||(ehProdutoMedida(p)&&medidaPrecoDe(p)==='un'?p.preco:0))} · custo un. ${BRLMedida(ehProdutoMedida(p) ? custoMedidaDe(p) : p.custo)} · custo pacote ${BRL(p.custoPacote||(ehProdutoMedida(p)&&medidaPrecoDe(p)==='un'?p.custo:p.custo*p.unidadesPacote))}</div>`:''}
        <div class="meta">${esc(p.categoria || '')}${p.marca ? ' · ' + esc(p.marca) : ''}${p.codigo ? ' · cód. barras ' + esc(p.codigo) : ''}${p.codigoAlternativo ? ' · pacote ' + esc(p.codigoAlternativo) : ''} · ${p.tipo === '3d' ? 'Impressão 3D' : 'Outros produtos'} · ${p.tipo === '3d' ? esc(p.filamento) + ' ' + (p.peso || 0) + 'g · ' + (p.tempo || 0) + 'h · ' : ''}Estoque: <span class="${numeroFlexivel(p.estoque) < 0 || precisaRepor(p) ? 'estoque-baixo' : ''}">${estoqueTextoProduto(p)}${numeroFlexivel(p.estoque) < 0 ? ' 🔴 NEGATIVO — regularizar' : ''}${precisaRepor(p) ? ' ⚠ repor (mín. ' + formatarQtd(estoqueMinimoDe(p), simboloEstoque(p)) + ')' : ''}${estoqueIdealDe(p) ? ' · ideal ' + formatarQtd(estoqueIdealDe(p), simboloEstoque(p)) : ''}${(p.unidadesPacote||1)>1?' (≈'+(p.estoque/p.unidadesPacote).toFixed(1).replace('.',',')+' pacotes)':''}</span></div>
      </div>
      <div class="linha">
        <button class="btn peq" data-vender="${p.id}">🛒 Vender</button>${botaoAjuda('venderProduto')}
        <button class="btn sec peq" data-editar="${p.id}">Editar</button>${botaoAjuda('editarProduto')}
        <button class="btn sec peq" data-etiqueta="${p.id}">🏷 Etiqueta</button>${botaoAjuda('etiquetaProduto')}
        ${produtoTemFotoAutomatica(p) ? `<button class="btn sec peq" data-remover-foto-auto="${p.id}">Remover foto da internet</button>${botaoAjuda('removerFotoInternet')}` : ''}
        <button class="btn peq perigo" data-excluir="${p.id}">Excluir</button>${botaoAjuda('excluirProduto')}
      </div>
    </div>`).join('') + (lista.length>listaVisivel.length?`<div class="card" style="text-align:center"><p class="sub">Mostrando ${listaVisivel.length} de ${lista.length} produtos (leve para o celular).</p><button class="btn" id="btnMostrarMaisCatalogo">Mostrar mais ${Math.min(CATALOGO_PAGINA,lista.length-listaVisivel.length)}</button></div>`:`<p class="sub" style="text-align:center">Mostrando ${listaVisivel.length} de ${lista.length} produtos.</p>`);
  const btnMais=$('btnMostrarMaisCatalogo'); if(btnMais)btnMais.onclick=()=>{catalogoLimite+=CATALOGO_PAGINA;renderizarCatalogo();};
  el.querySelectorAll('[data-selecionar]').forEach(c => c.onchange = () => {
    if (c.checked) produtosSelecionados.add(c.dataset.selecionar); else produtosSelecionados.delete(c.dataset.selecionar);
    const q = $('qtdSelecionados'); if (q) q.textContent = produtosSelecionados.size;
    const ct = $('selecionarTodosProdutos'); if (ct) ct.checked = lista.every(p => produtosSelecionados.has(p.id));
  });
  el.querySelectorAll('[data-vender]').forEach(b => b.onclick = () => venderRapido(b.dataset.vender));
  el.querySelectorAll('[data-remover-foto-auto]').forEach(b => b.onclick = () => removerFotoAutomaticaProduto(b.dataset.removerFotoAuto));
  el.querySelectorAll('[data-editar]').forEach(b => b.onclick = () => abrirFormProduto(b.dataset.editar));
  el.querySelectorAll('[data-etiqueta]').forEach(b => b.onclick = () => {
    const p = u.produtos.find(x => x.id === b.dataset.etiqueta); if (!p) return;
    const copias = prompt('Quantas etiquetas de "' + p.nome + '" (' + BRL(p.preco) + ')?', '1');
    if (copias === null) return;
    imprimirEtiquetas([p], Math.max(1, parseInt(copias) || 1));
  });
  el.querySelectorAll('[data-excluir]').forEach(b => b.onclick = () => {
    if (!confirm('Excluir este produto?')) return;
    const excluido = u.produtos.find(p => p.id === b.dataset.excluir);
    if (excluido) registrarMovimentacaoEstoque(u, excluido, -(excluido.estoque || 0), 'ajuste', 'Produto excluído do catálogo', 'exclusão de produto', null, excluido.estoque || 0, 0);
    u.produtos = u.produtos.filter(p => p.id !== b.dataset.excluir);
    produtosSelecionados.delete(b.dataset.excluir);
    salvarDB(); renderizarCatalogo();
  });
  hidratarFotosNoDom(el);
}
/* ---------- vendas / carrinho ----------
   No catálogo, "🛒 Vender" vai montando o carrinho (salvo na conta,
   sincroniza pelo Drive). Na aba Vendas ajusta quantidade, soma tudo
   e finaliza: uma venda só no relatório, estoque baixa de uma vez. */
function carrinhoDe(u) { if (!Array.isArray(u.carrinho)) u.carrinho = []; return u.carrinho; }
function unidadesDoItem(p, item) {
  if (item.tipo === 'pacote') return item.qtd * (p.unidadesPacote || 1);
  if (item.tipo === 'rolo' || item.tipo === 'embalagem') return arredondarQtd(item.qtd * quantidadeEmbalagemDe(p));
  return arredondarQtd(item.qtd);
}
function precoDoItem(p, item) {
  if (item.precoUnit != null) return item.precoUnit;
  if (item.tipo === 'pacote') return p.precoPacote || 0;
  if (item.tipo === 'metro' || item.tipo === 'medida') return precoMedidaDe(p);
  if (item.tipo === 'unidade' && ehProdutoMedida(p) && medidaPrecoDe(p) === 'un') return precoMedidaDe(p); /* v46: preco é da embalagem */
  return p.preco || 0; /* unidade normal, rolo ou embalagem inteira */
}
function custoDoItem(p, item) {
  if (!p) return 0;
  if (item.tipo === 'metro' || item.tipo === 'medida') return custoMedidaDe(p);
  if (item.tipo === 'rolo' || item.tipo === 'embalagem') return numeroFlexivel(p.custo);
  if (item.tipo === 'pacote') return numeroFlexivel(p.custoPacote) > 0 ? numeroFlexivel(p.custoPacote) : custoUnitarioEstoque(p) * (p.unidadesPacote || 1);
  return custoUnitarioEstoque(p);
}
/* Itens cujo preço efetivo (desconto rateado) fica abaixo do custo. */
function itensAbaixoDoCusto(u, itens, desconto) {
  const lista = (itens || []).map(item => {
    const p = u.produtos.find(x => x.id === item.produtoId);
    const preco = item.precoUnit != null ? item.precoUnit : (p ? precoDoItem(p, item) : 0);
    return { item, p, preco, custo: p ? custoDoItem(p, item) : 0 };
  }).filter(x => x.p && x.custo > 0);
  const subtotal = lista.reduce((s, x) => s + x.preco * x.item.qtd, 0) +
    (itens || []).filter(i => !lista.some(x => x.item === i)).reduce((s, i) => s + (i.precoUnit || 0) * i.qtd, 0);
  const fator = subtotal > 0 ? Math.max(0, 1 - Math.min(subtotal, Math.max(0, desconto || 0)) / subtotal) : 1;
  return lista.filter(x => x.preco * fator < x.custo - 0.004)
    .map(x => ({ nome: x.p.nome, precoEfetivo: Math.round(x.preco * fator * 100) / 100, custo: x.custo }));
}
function avisoAbaixoDoCustoHTML(u, itens, desconto) {
  const abaixo = itensAbaixoDoCusto(u, itens, desconto);
  return abaixo.length ? '<p class="aviso">⚠ <strong>Abaixo do custo:</strong> ' +
    abaixo.map(x => esc(x.nome) + ' sai a ' + BRL(x.precoEfetivo) + ' e custa ' + BRL(x.custo)).join(' · ') +
    '. Confira o preço/desconto antes de fechar.</p>' : '';
}
function rotuloTipoItem(p, item) {
  if (item.tipo === 'pacote') return 'pacote c/' + (p.unidadesPacote || 1);
  if (item.tipo === 'metro' || item.tipo === 'medida') return formatarQtd(item.qtd, simboloMedida(item.medida || medidaPrecoDe(p)));
  if (item.tipo === 'rolo') return formatarQtd(item.qtd) + ' rolo(s) de ' + formatarQtd(comprimentoRoloDe(p), 'm');
  if (item.tipo === 'embalagem') return formatarQtd(item.qtd) + ' embalagem(ns) de ' + formatarQtd(quantidadeEmbalagemDe(p), simboloMedida(medidaPrecoDe(p)));
  return formatarQtd(item.qtd) + ' un.';
}
function itemFracionario(p, item) {
  return item && (item.tipo === 'metro' || (item.tipo === 'medida' && medidaFracionada(item.medida || medidaPrecoDe(p))));
}
function totalCarrinho(u) {
  return carrinhoDe(u).reduce((s, item) => {
    const p = u.produtos.find(x => x.id === item.produtoId);
    return p ? s + precoDoItem(p, item) * item.qtd : s;
  }, 0);
}
function atualizarBadgeCarrinho() {
  const u = usuarioAtual(); const b = $('badgeCarrinho'); if (!b) return;
  const n = u ? carrinhoDe(u).reduce((s, i) => s + (itemFracionario(u.produtos.find(x => x.id === i.produtoId) || {}, i) ? 1 : i.qtd), 0) : 0;
  b.textContent = n ? '(' + n + ' · ' + BRL(totalCarrinho(u)) + ')' : '';
}
function adicionarAoCarrinho(id, tipo, qtd) {
  const u = usuarioAtual(); if (!u) return 'Entre na conta primeiro.';
  const p = u.produtos.find(x => x.id === id);
  if (!p) return 'Produto não encontrado.';
  if (bloquearVendaSemEstoque(u) && (p.estoque || 0) <= 0) return 'Produto sem estoque: ' + p.nome;
  if (tipo === 'metro' || tipo === 'rolo') {
    if (!ehProdutoMetro(p)) return '"' + p.nome + '" ainda não vende por metro: abra Editar, escolha a medida Metro, informe a quantidade na embalagem e o preço.';
    if (tipo === 'metro' && !(precoMedidaDe(p) > 0)) return 'Falta definir o preço por metro de "' + p.nome + '" em Editar.';
  } else if (tipo === 'medida' || tipo === 'embalagem') {
    if (!ehProdutoMedida(p)) return '"' + p.nome + '" ainda não vende por medida: abra Editar, escolha a medida e a quantidade na embalagem.';
    if (tipo === 'medida' && !(precoMedidaDe(p) > 0)) return 'Falta definir o preço por ' + nomeMedida(medidaPrecoDe(p)) + ' de "' + p.nome + '" em Editar.';
  } else if (tipo === 'pacote' && !((p.unidadesPacote || 1) > 1 && p.precoPacote > 0)) tipo = ehProdutoMedida(p) ? 'medida' : 'unidade';
  else if (tipo !== 'pacote') tipo = ehProdutoMedida(p) ? (medidaPrecoDe(p) === 'm' ? 'metro' : 'medida') : 'unidade';
  const frac = tipo === 'metro' || (tipo === 'medida' && medidaFracionada(medidaPrecoDe(p)));
  qtd = frac ? arredondarQtd(numeroFlexivel(qtd)) : Math.max(1, parseInt(qtd) || 1);
  if (!(qtd > 0)) return 'Informe uma quantidade maior que zero' + (frac ? ' em ' + simboloMedida(medidaPrecoDe(p)) + ' (ex.: 0,5).' : '.');
  const carrinho = carrinhoDe(u);
  const jaNoCarrinho = carrinho.filter(i => i.produtoId === id)
    .reduce((s, i) => s + unidadesDoItem(p, i), 0);
  const pedidas = unidadesDoItem(p, { tipo, qtd });
  if (bloquearVendaSemEstoque(u) && arredondarQtd(jaNoCarrinho + pedidas) > arredondarQtd(p.estoque))
    return 'Estoque insuficiente de "' + p.nome + '": tem ' + estoqueTextoProduto(p) + (jaNoCarrinho ? ' e já há ' + formatarQtd(jaNoCarrinho, simboloEstoque(p)) + ' no carrinho.' : '.');
  const existente = carrinho.find(i => i.produtoId === id && i.tipo === tipo && i.precoUnit == null);
  if (existente) existente.qtd = arredondarQtd(existente.qtd + qtd);
  else carrinho.push({ produtoId: id, tipo, qtd, medida: (tipo === 'medida' || tipo === 'embalagem') ? medidaPrecoDe(p) : undefined });
  salvarDB(); atualizarBadgeCarrinho();
  return null;
}
function venderRapido(id) {
  const u = usuarioAtual();
  const p = u.produtos.find(x => x.id === id);
  if (!p) return alert('Produto não encontrado.');
  if (bloquearVendaSemEstoque(u) && (p.estoque || 0) <= 0) return alert('Produto sem estoque.');
  let tipo = 'unidade', qtd = 1;
  if (ehProdutoMetro(p)) {
    const escolha = prompt('Vender "' + p.nome + '":\n• digite os METROS cortados (ex.: 0,5 ou 1,25) a ' + BRL(precoMetroDe(p)) + '/m\n• ou digite ROLO para o rolo inteiro de ' + formatarQtd(comprimentoRoloDe(p), 'm') + ' por ' + BRL(p.preco) + '\nEstoque: ' + estoqueTextoProduto(p), '1');
    if (escolha === null) return;
    if (/rolo/i.test(escolha)) tipo = 'rolo';
    else { tipo = 'metro'; qtd = numeroFlexivel(escolha); if (!(qtd > 0)) return alert('Informe os metros, ex.: 0,5 ou 1,25 — ou digite ROLO.'); }
  } else if (p.sugestaoMetro) {
    const escolha = prompt('Preço por metro: ' + BRL(precoMetroDe(p)) + '/m (rolo ' + BRL(p.preco) + ' ÷ ' + formatarQtd(comprimentoRoloDe(p), 'm') + ').\nO estoque ainda está em rolos: digite ROLO para vender o rolo inteiro, ou cancele e confira o estoque em metros em Editar para vender cortado.', 'ROLO');
    if (escolha === null) return;
    if (!/rolo/i.test(escolha)) return alert('Para vender cortado, confira o estoque em metros em Editar (o preço por metro já é ' + BRL(precoMetroDe(p)) + '/m).');
    tipo = 'unidade'; qtd = 1;
  } else if (ehProdutoMedida(p) && medidaPrecoDe(p) !== 'un') {
    const simb = simboloMedida(medidaPrecoDe(p));
    const escolha = prompt('Vender "' + p.nome + '":\n• digite a quantidade em ' + simb + ' (ex.: 0,5 ou 1,25) a ' + BRLMedida(precoMedidaDe(p)) + '/' + simb + '\n• ou digite EMBALAGEM para a embalagem inteira de ' + formatarQtd(quantidadeEmbalagemDe(p), simb) + ' por ' + BRL(p.preco) + '\nEstoque: ' + estoqueTextoProduto(p), '1');
    if (escolha === null) return;
    if (/embalagem|inteir/i.test(escolha)) tipo = 'embalagem';
    else { tipo = 'medida'; qtd = numeroFlexivel(escolha); if (!(qtd > 0)) return alert('Informe a quantidade em ' + simb + ', ex.: 0,5 — ou digite EMBALAGEM.'); }
  } else if ((p.unidadesPacote || 1) > 1 && p.precoPacote > 0) {
    const escolha = prompt('Adicionar ao carrinho: 1 UNIDADE (' + BRL(ehProdutoMedida(p) && medidaPrecoDe(p) === 'un' ? precoMedidaDe(p) : p.preco) + ') ou 1 PACOTE c/' + p.unidadesPacote + ' (' + BRL(p.precoPacote || p.preco) + ')?\nDigite: unidade ou pacote', 'unidade');
    if (escolha === null) return;
    if (/pacote|caixa/i.test(escolha)) tipo = 'pacote';
  }
  const erro = adicionarAoCarrinho(id, tipo, qtd);
  if (erro) return alert(erro);
  renderizarCatalogo();
  const avisoNeg = !bloquearVendaSemEstoque(u) && itensEstoqueInsuficiente(u, carrinhoDe(u)).some(x => x.p.id === p.id)
    ? '\n⚠ Estoque insuficiente — venda permitida, estoque ficará negativo.' : '';
  if (confirm('Adicionado ao carrinho: ' + p.nome + ' (' + rotuloTipoItem(p, { tipo, qtd }) + ')' + avisoNeg + '\nCarrinho: ' + BRL(totalCarrinho(u)) + '\n\nOK = ir para a aba Vendas finalizar · Cancelar = continuar adicionando no catálogo'))
    mostrarAba('vendas');
}
/* Botões rápidos de quantidade fracionada (0,25/0,5/1/embalagem).
   "1 embalagem" troca o tipo para embalagem/rolo/pacote quando existe;
   os outros só preenchem a quantidade (aceita vírgula e ponto). */
function aplicarQtdRapida(prefixo, valor) {
  const qtdEl = $(prefixo + 'Qtd'), tipoEl = $(prefixo + 'Tipo');
  if (!qtdEl) return null;
  if (valor === 'embalagem') {
    if (tipoEl) {
      const opcoes = ['embalagem', 'rolo', 'pacote'];
      const alvo = opcoes.find(v => { const o = tipoEl.querySelector ? tipoEl.querySelector('option[value="' + v + '"]') : null; return o && !o.disabled; });
      if (alvo) { tipoEl.value = alvo; tipoEl.dispatchEvent(new Event('change')); }
    }
    qtdEl.value = '1';
  } else qtdEl.value = String(valor).replace('.', ',');
  qtdEl.focus && qtdEl.focus();
  return qtdEl.value;
}
function ligarBotoesQtdRapida() {
  if (typeof document === 'undefined' || !document.querySelectorAll) return;
  document.querySelectorAll('[data-qtd-rapida]').forEach(b => {
    if (b.dataset.ligadoQtd) return; b.dataset.ligadoQtd = '1';
    b.onclick = () => aplicarQtdRapida(b.dataset.qtdRapida, b.dataset.valorQtd);
  });
}
function alterarQtdCarrinho(indice, delta) {
  const u = usuarioAtual(); if (!u) return;
  const item = carrinhoDe(u)[indice]; if (!item) return;
  const nova = arredondarQtd(item.qtd + delta);
  if (nova <= 0) { u.carrinho.splice(indice, 1); }
  else {
    const p = u.produtos.find(x => x.id === item.produtoId);
    if (p && delta > 0) {
      const outras = u.carrinho.filter((i, ix) => ix !== indice && i.produtoId === item.produtoId)
        .reduce((s, i) => s + unidadesDoItem(p, i), 0);
      if (bloquearVendaSemEstoque(u) && arredondarQtd(outras + unidadesDoItem(p, { tipo: item.tipo, qtd: nova })) > arredondarQtd(p.estoque))
        return mostrarMsg($('msgCarrinho'), 'Estoque insuficiente de "' + p.nome + '" (' + estoqueTextoProduto(p) + ').', 'erro');
    }
    item.qtd = nova;
  }
  salvarDB(); renderizarVendas();
}

/* Seletor de produto da aba Vendas: sempre com opção inicial
   "Selecione um produto…" (nunca vazio nem pré-selecionado sem o
   usuário escolher), lista todos os produtos (sem estoque fica
   desabilitado, não some) e preserva a escolha ao re-renderizar. */
function atualizarSeletorCarrinho(u) {
  u = u || usuarioAtual(); if (!u) return;
  const sel = $('carrinhoProduto'); if (!sel) return;
  const anterior = sel.value;
  const ordenados = u.produtos.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  sel.innerHTML = '<option value="">Selecione um produto…</option>' + ordenados
    .map(p => `<option value="${esc(p.id)}"${bloquearVendaSemEstoque(u) && !(p.estoque > 0) ? ' disabled' : ''}>${esc(p.nome)} — ${ehMedidaExibicao(p) ? precoPrincipalTexto(p) + ' · ' + nomeEmbalagemDe(p) + ' ' + BRL(p.preco) : BRL(p.preco)}${(p.unidadesPacote||1)>1 && p.precoPacote && !(ehProdutoMedida(p) && medidaPrecoDe(p) === 'un') ? ' · pacote c/' + p.unidadesPacote + ' ' + BRL(p.precoPacote) : ''} (${p.estoque > 0 ? 'estoque ' + estoqueTextoProduto(p) : numeroFlexivel(p.estoque) < 0 ? 'estoque ' + estoqueTextoProduto(p) + ' 🔴 negativo' : bloquearVendaSemEstoque(u) ? 'sem estoque' : 'sem estoque — venda permitida'})</option>`).join('')
    + (ordenados.length ? '' : '<option value="" disabled>Nenhum produto cadastrado — cadastre no catálogo</option>');
  const aindaValido = ordenados.some(p => p.id === anterior && (!bloquearVendaSemEstoque(u) || p.estoque > 0));
  sel.value = aindaValido ? anterior : '';
  atualizarTipoCarrinho(u);
}
function atualizarTipoCarrinho(u) {
  u = u || usuarioAtual(); if (!u) return;
  const sel = $('carrinhoProduto'), tipo = $('carrinhoTipo'); if (!sel || !tipo) return;
  const p = u.produtos.find(x => x.id === sel.value);
  const temPacote = !!(p && (p.unidadesPacote || 1) > 1 && p.precoPacote > 0 && !(ehProdutoMedida(p) && medidaPrecoDe(p) === 'un')); /* v46: embalagem inteira já é o pacote */
  const temMetro = ehProdutoMetro(p);
  const temMedida = ehProdutoMedida(p);
  const op = v => tipo.querySelector ? tipo.querySelector('option[value="' + v + '"]') : null;
  const opPacote = op('pacote'), opMetro = op('metro'), opRolo = op('rolo'), opUnidade = op('unidade'), opMedida = op('medida'), opEmb = op('embalagem');
  if (opPacote) { opPacote.disabled = !temPacote; opPacote.textContent = temPacote ? 'Pacote/caixa c/' + p.unidadesPacote : 'Pacote/caixa'; }
  if (opMetro) { opMetro.disabled = !temMetro; opMetro.textContent = temMetro ? 'Metro (' + BRL(precoMedidaDe(p)) + '/m)' : 'Metro (rolo)'; }
  if (opRolo) { opRolo.disabled = !temMetro; opRolo.textContent = temMetro ? 'Rolo inteiro ' + formatarQtd(comprimentoRoloDe(p), 'm') : 'Rolo inteiro'; }
  if (opMedida) { opMedida.disabled = !temMedida || temMetro; opMedida.textContent = temMedida && !temMetro ? 'Por ' + nomeMedida(medidaPrecoDe(p)) + ' (' + BRLMedida(precoMedidaDe(p)) + '/' + simboloMedida(medidaPrecoDe(p)) + ')' : 'Por medida'; }
  if (opEmb) { opEmb.disabled = !temMedida || temMetro; opEmb.textContent = temMedida && !temMetro ? 'Embalagem inteira ' + formatarQtd(quantidadeEmbalagemDe(p), simboloMedida(medidaPrecoDe(p))) + ' — ' + BRL(p.preco) + ' exato' : 'Embalagem inteira'; }
  if (opUnidade) opUnidade.disabled = temMedida && medidaPrecoDe(p) !== 'un';
  if (temMetro && !['metro', 'rolo'].includes(tipo.value)) tipo.value = 'metro';
  if (temMedida && !temMetro && !['medida', 'embalagem', 'pacote'].includes(tipo.value)) tipo.value = 'medida';
  if (!temMedida && ['metro', 'rolo', 'medida', 'embalagem'].includes(tipo.value)) tipo.value = 'unidade';
  if (!temPacote && tipo.value === 'pacote') tipo.value = temMetro ? 'metro' : temMedida ? 'medida' : 'unidade';
  const qtdEl = $('carrinhoQtd');
  const frac = tipo.value === 'metro' || (tipo.value === 'medida' && p && medidaFracionada(medidaPrecoDe(p)));
  if (qtdEl) { qtdEl.step = frac ? '0.1' : '1'; qtdEl.min = frac ? '0.1' : '1'; }
}
function renderizarVendas() {
  const u = usuarioAtual(); if (!u) return;
  ligarBotoesQtdRapida();
  atualizarBadgeCarrinho();
  atualizarSeletorCarrinho(u);
  const canais = $('listaCanais'); if (canais) canais.innerHTML = u.ajustes.canais.map(c => `<option value="${esc(c)}">`).join('');
  const lc = $('listaClientes'); if (lc) lc.innerHTML = [...new Set(u.vendas.map(v => v.cliente && v.cliente.nome).filter(Boolean))].map(n => `<option value="${esc(n)}">`).join('');
  if ($('carrinhoData') && !$('carrinhoData').value) $('carrinhoData').value = hojeISO();
  if ($('carrinhoFiadoVencimento') && !$('carrinhoFiadoVencimento').value) $('carrinhoFiadoVencimento').value = somarDiasISO($('carrinhoData') ? $('carrinhoData').value : hojeISO(), 30);
  if ($('carrinhoCanal') && !$('carrinhoCanal').value) $('carrinhoCanal').value = u.ajustes.canais[0] || 'Feira da Lua';
  const carrinho = carrinhoDe(u);
  const el = $('listaCarrinho'); if (!el) return;
  if (!carrinho.length) {
    el.innerHTML = '<p class="sub">Carrinho vazio. Adicione produtos aqui em cima ou toque em 🛒 Vender no catálogo.</p>';
  } else {
    el.innerHTML = carrinho.map((item, i) => {
      const p = u.produtos.find(x => x.id === item.produtoId);
      if (!p) return `<div class="produto"><div class="info"><strong>Produto removido do catálogo</strong></div><button class="btn sec peq" data-carrinho-remover="${i}">Remover</button></div>`;
      const preco = precoDoItem(p, item);
      return `<div class="produto">
        ${imgAmpliavel(p)}
        <div class="info"><strong>${esc(p.nome)}</strong> <span class="meta">(${esc(rotuloTipoItem(p, item))})</span>
          <div class="meta">${BRLMedida(preco)} ${item.tipo === 'pacote' ? '/ pacote' : (item.tipo === 'metro' || item.tipo === 'medida') ? '/ ' + simboloMedida(item.medida || medidaPrecoDe(p)) : item.tipo === 'rolo' ? '/ rolo' : item.tipo === 'embalagem' ? '/ embalagem' : '/ unidade'} · estoque ${estoqueTextoProduto(p)}</div>
          <div class="linha" style="gap:6px;align-items:center;margin-top:4px">
            <button class="btn sec peq" data-carrinho-menos="${i}">−</button>
            <strong>${formatarQtd(item.qtd, (item.tipo === 'metro' || item.tipo === 'medida') ? simboloMedida(item.medida || medidaPrecoDe(p)) : '')}</strong>
            <button class="btn sec peq" data-carrinho-mais="${i}">+</button>
            <button class="btn sec peq" data-carrinho-remover="${i}">Remover</button>${botaoAjuda('carrinho')}
          </div>
        </div>
        <div class="preco">${BRL(preco * item.qtd)}</div>
      </div>`;
    }).join('');
    el.querySelectorAll('[data-carrinho-mais]').forEach(b => b.onclick = () => { const it = carrinhoDe(u)[+b.dataset.carrinhoMais]; alterarQtdCarrinho(+b.dataset.carrinhoMais, it && itemFracionario(u.produtos.find(x => x.id === it.produtoId) || {}, it) ? 0.5 : 1); });
    el.querySelectorAll('[data-carrinho-menos]').forEach(b => b.onclick = () => { const it = carrinhoDe(u)[+b.dataset.carrinhoMenos]; alterarQtdCarrinho(+b.dataset.carrinhoMenos, it && itemFracionario(u.produtos.find(x => x.id === it.produtoId) || {}, it) ? -0.5 : -1); });
    el.querySelectorAll('[data-carrinho-remover]').forEach(b => b.onclick = () => { carrinhoDe(u).splice(+b.dataset.carrinhoRemover, 1); salvarDB(); renderizarVendas(); });
  }
  const subtotal = totalCarrinho(u);
  const desconto = Math.min(subtotal, Math.max(0, parseFloat(String(($('carrinhoDesconto') || {}).value || '').replace(',', '.')) || 0));
  const qtdItens = carrinho.reduce((s, i) => s + (itemFracionario(u.produtos.find(x => x.id === i.produtoId) || {}, i) ? 1 : i.qtd), 0);
  const resumo = $('resumoCarrinho');
  const recebido = parseFloat(String(($('carrinhoRecebido') || {}).value || '').replace(',', '.')) || 0;
  const totalVenda = subtotal - desconto;
  if (resumo) resumo.innerHTML = carrinho.length
    ? avisoEstoqueInsuficienteHTML(u, carrinho) + avisoAbaixoDoCustoHTML(u, carrinho, desconto) + `<p>Subtotal (${qtdItens} item(ns)): <strong>${BRL(subtotal)}</strong>${desconto ? ' · Desconto: <strong>− ' + BRL(desconto) + '</strong>' : ''}</p><p style="font-size:20px">Total da venda: <strong>${BRL(totalVenda)}</strong></p>${recebido ? (recebido >= totalVenda ? `<p>Troco: <strong>${BRL(recebido - totalVenda)}</strong></p>` : `<p class="estoque-baixo">Falta: <strong>${BRL(totalVenda - recebido)}</strong></p>`) : ''}`
    : '';
}
function cpfValido(cpf) {
  const d = String(cpf || '').replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const pos of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < pos; i++) soma += +d[i] * (pos + 1 - i);
    if (((soma * 10) % 11) % 10 !== +d[pos]) return false;
  }
  return true;
}
function mascararCpf(cpf) {
  const d = String(cpf || '').replace(/\D/g, '');
  return d.length === 11 ? '***.' + d.slice(3, 6) + '.' + d.slice(6, 9) + '-**' : '';
}
function formatarTelefone(tel) {
  const d = String(tel || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (d.length === 11) return '(' + d.slice(0,2) + ') ' + d.slice(2,7) + '-' + d.slice(7);
  if (d.length === 10) return '(' + d.slice(0,2) + ') ' + d.slice(2,6) + '-' + d.slice(6);
  return d;
}
function lerClienteVenda() {
  const nome = (($('clienteNome') || {}).value || '').trim().slice(0, 120);
  const cpf = (($('clienteCpf') || {}).value || '').replace(/\D/g, '');
  const telDigitos = (($('clienteTelefone') || {}).value || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (cpf && !cpfValido(cpf)) return { erro: 'CPF inválido: confira os 11 números ou deixe o campo em branco.' };
  if (telDigitos && ![10, 11].includes(telDigitos.length)) return { erro: 'Telefone inválido: use DDD + número (10 ou 11 dígitos) ou deixe em branco.' };
  if (!nome && !cpf && !telDigitos) return { cliente: null };
  return { cliente: { nome, cpf, telefone: formatarTelefone(telDigitos) } };
}
function finalizarVendaCarrinho() {
  const u = usuarioAtual(); if (!u) return;
  const carrinho = carrinhoDe(u);
  if (!carrinho.length) return mostrarMsg($('msgFinalizarVenda'), 'Carrinho vazio: adicione produtos antes de finalizar.', 'erro');
  const data = ($('carrinhoData') && $('carrinhoData').value) || hojeISO();
  const { cliente, erro: erroCliente } = lerClienteVenda();
  if (erroCliente) return mostrarMsg($('msgFinalizarVenda'), erroCliente, 'erro');
  // valida estoque agregado por produto (unidade + pacote do mesmo produto)
  const porProduto = {};
  for (const item of carrinho) {
    const p = u.produtos.find(x => x.id === item.produtoId);
    if (!p) return mostrarMsg($('msgFinalizarVenda'), 'Um produto do carrinho foi removido do catálogo. Remova-o do carrinho e tente de novo.', 'erro');
    porProduto[p.id] = arredondarQtd((porProduto[p.id] || 0) + unidadesDoItem(p, item));
    if (bloquearVendaSemEstoque(u) && porProduto[p.id] > arredondarQtd(p.estoque))
      return mostrarMsg($('msgFinalizarVenda'), 'Estoque insuficiente de "' + p.nome + '": carrinho pede ' + formatarQtd(porProduto[p.id], simboloEstoque(p)) + ', estoque tem ' + estoqueTextoProduto(p) + '.', 'erro');
  }
  const subtotal = totalCarrinho(u);
  const desconto = Math.min(subtotal, Math.max(0, parseFloat(String(($('carrinhoDesconto') || {}).value || '').replace(',', '.')) || 0));
  const total = Math.round((subtotal - desconto) * 100) / 100;
  const canal = (($('carrinhoCanal') || {}).value || '').trim() || 'Feira da Lua';
  const pagamento = (($('carrinhoPagamento') || {}).value || 'Pix').trim() || 'Pix';
  const itens = carrinho.map(item => {
    const p = u.produtos.find(x => x.id === item.produtoId);
    const preco = precoDoItem(p, item);
    return { produtoId: p.id, nome: p.nome + (item.tipo === 'unidade' ? '' : ' (' + rotuloTipoItem(p, item) + ')'),
      tipo: item.tipo, qtdItens: item.qtd, quantidade: unidadesDoItem(p, item),
      precoUnit: preco, custoUnit: (item.tipo === 'metro' || item.tipo === 'medida') ? custoMedidaDe(p) : (item.tipo === 'rolo' || item.tipo === 'embalagem') ? (p.custo || 0) : custoUnitarioEstoque(p), medida: item.medida || ((item.tipo === 'metro' || item.tipo === 'medida') ? medidaPrecoDe(p) : undefined), total: Math.round(preco * item.qtd * 100) / 100 };
  });
  const vendaId = uid();
  const origemVenda = origemProximaVenda || 'venda';
  const orcamentoVendaId = orcamentoProximaVendaId || null;
  origemProximaVenda = null; orcamentoProximaVendaId = null;
  Object.entries(porProduto).forEach(([produtoId, qtd]) => {
    const p = u.produtos.find(x => x.id === produtoId);
    alterarEstoque(u, p, -qtd, 'saida', origemVenda === 'orçamento convertido' ? 'Venda de orçamento convertido' : 'Venda finalizada', origemVenda, vendaId);
  });
  const qtdItens = itens.reduce((s, i) => s + (itemFracionario(u.produtos.find(x => x.id === i.produtoId) || {}, i) ? 1 : i.qtdItens), 0);
  const fiadoVencimento = pagamento === 'Fiado'
    ? ((($('carrinhoFiadoVencimento') || {}).value || '').match(/^\d{4}-\d{2}-\d{2}$/) ? $('carrinhoFiadoVencimento').value : somarDiasISO(data, 30))
    : null;
  u.vendas.push({ id: vendaId, nome: 'Carrinho · ' + qtdItens + ' item(ns)', quantidade: itens.reduce((s, i) => s + i.quantidade, 0),
    precoUnit: qtdItens ? total / qtdItens : total, subtotal, desconto, total, canal, data, itens, cliente, pagamento, recebido: pagamento !== 'Fiado',
    fiadoVencimento, pagamentosFiado: [], origem: origemVenda, orcamentoId: orcamentoVendaId, ...carimboOperador(u) });
  u.carrinho = [];
  if ($('carrinhoDesconto')) $('carrinhoDesconto').value = '';
  if ($('carrinhoRecebido')) $('carrinhoRecebido').value = '';
  ['clienteNome','clienteCpf','clienteTelefone'].forEach(id => { if ($(id)) $(id).value = ''; });
  if ($('carrinhoFiadoVencimento')) $('carrinhoFiadoVencimento').value = somarDiasISO(hojeISO(), 30);
  salvarDB(); renderizarVendas(); renderizarCatalogo();
  mostrarMsg($('msgFinalizarVenda'), '✅ Venda finalizada: ' + qtdItens + ' item(ns) — ' + BRL(total) + ' (' + canal + ')' + (cliente && cliente.nome ? ' para ' + cliente.nome : '') + ' · ' + pagamento + (pagamento === 'Fiado' ? ' (em aberto no relatório)' : '') + '. Estoque baixado e venda no relatório.', 'ok');
}
/* Sincroniza preço x % sobre o custo no formulário, sem loop:
   - digitou a % (ou o custo, com % já definida): recalcula o preço;
   - digitou o preço: recalcula a %;
   - abrir o formulário: só mostra a % do preço atual, não mexe no preço;
   - custo zero/vazio: não quebra nem inventa preço.
   No metro: digitou a % do metro recalcula o preço/metro; preço/metro,
   custo ou comprimento mudando só recalculam a % do metro exibida. */
let precoMetroManualForm=false;
function medidaForm() { return medidaValida(($('pMedidaPreco') || {}).value) || 'un'; }
function recalcularPrecoMetroForm(){precoMetroManualForm=false;sincronizarPercentualMetroForm('recalcular');atualizarCamposMetroForm();}
function sincronizarPercentualMetroForm(origem) {
  const medida = medidaForm(), simb = simboloMedida(medida);
  const comp = numeroFlexivel(($('pComprimentoRolo') || {}).value);
  const custoEmb = numeroFlexivel(($('pCusto') || {}).value);
  const custoMedida = comp > 0 ? custoEmb / comp : 0;
  const precoEl = $('pPrecoMetro'), pctEl = $('pPercentualMetro');
  if (origem === 'medida') precoMetroManualForm = false;
  if (origem === 'precoMetro' || origem === 'precoMedida') precoMetroManualForm = numeroFlexivel(precoEl && precoEl.value) > 0;
  if (!['precoMetro', 'precoMedida', 'percentualMetro', 'percentualMedida'].includes(origem) && !precoMetroManualForm && precoEl) {
    const precoEmb = numeroFlexivel(($('pPreco') || {}).value);
    precoEl.value = comp > 0 && precoEmb > 0 ? arredondarPrecoMedida(precoEmb / comp, medida) : '';
  }
  if (origem === 'percentualMetro' || origem === 'percentualMedida') {
    const txt = pctEl ? String(pctEl.value).trim() : '';
    if (custoMedida > 0 && percentualDigitadoValido(txt) && numeroFlexivel(txt) >= -100 && precoEl) {
      precoEl.value = arredondarPrecoMedida(precoPorPercentualCusto(custoMedida, numeroFlexivel(txt)), medida); precoMetroManualForm = true;
    }
  } else if (pctEl) {
    const pct = percentualSobreCusto(numeroFlexivel(precoEl && precoEl.value), custoMedida);
    pctEl.value = pct == null ? '' : formatarPercentualNumero(pct);
  }
  const precoMedida = numeroFlexivel(precoEl && precoEl.value);
  const el = $('pMargemMetroTexto');
  if (el) el.textContent = custoMedida > 0 && precoMedida > 0
    ? 'Margem sobre o preço/' + simb + ': ' + formatarPercentual(margemSobrePreco(precoMedida, custoMedida))
    : 'Margem sobre o preço/' + simb + ': — (informe quantidade na embalagem, custo e preço por ' + nomeMedida(medida) + ')';
}
function sincronizarPercentualForm(origem) {
  if (['precoMetro', 'precoMedida', 'percentualMetro', 'percentualMedida', 'comprimento', 'medida'].includes(origem)) {
    sincronizarPercentualMetroForm(origem);
    return;
  }
  const precoEl = $('pPreco'), pctEl = $('pPercentualCusto');
  const custo = numeroFlexivel(($('pCusto') || {}).value);
  if (origem === 'percentual' || origem === 'custo') {
    const txt = pctEl ? String(pctEl.value).trim() : '';
    if (custo > 0 && percentualDigitadoValido(txt) && numeroFlexivel(txt) >= -100 && precoEl) {
      precoEl.value = precoPorPercentualCusto(custo, numeroFlexivel(txt)).toFixed(2);
    } else if (origem === 'custo' && pctEl && !percentualDigitadoValido(txt)) {
      /* sem % definida ainda: mostra a % do preço atual, sem inventar preço */
      const pct = percentualSobreCusto(numeroFlexivel(precoEl && precoEl.value), custo);
      pctEl.value = pct == null ? '' : formatarPercentualNumero(pct);
    }
  } else if (pctEl) {
    const pct = percentualSobreCusto(numeroFlexivel(precoEl && precoEl.value), custo);
    pctEl.value = pct == null ? '' : formatarPercentualNumero(pct);
  }
  const preco = numeroFlexivel(precoEl && precoEl.value);
  const el = $('pMargemTexto');
  if (el) el.textContent = custo > 0 && preco > 0
    ? 'Conta: custo ' + BRL(custo) + ' + ' + formatarPercentual(percentualSobreCusto(preco, custo)) + ' = ' + BRL(preco) + ' · margem sobre o preço de venda: ' + formatarPercentual(margemSobrePreco(preco, custo)) + ' (de cada R$ 100 vendidos, sobram ' + BRL(margemSobrePreco(preco, custo)) + ' antes das despesas)'
    : 'Margem sobre o preço de venda: — (informe custo e preço)';
  atualizarInfoCustoNotaForm();
  sincronizarPercentualMetroForm(origem);
}
/* Custo da nota travado para conferência: custoNota é o valor da NF-e mais
   nova (somente leitura, 🔒). O custo USADO (pCusto) só edita depois de
   destravar; custo manual fica registrado (custoManual/custoOrigem) e a
   diferença para a nota aparece na tela. Sem custo de nota, custo livre. */
let custoNotaForm = 0, custoDestravadoForm = true;
function atualizarInfoCustoNotaForm() {
  const info = $('pCustoNotaInfo'), campoNota = $('pCustoNota'), custoEl = $('pCusto');
  const btnDes = $('btnDestravarCusto'), btnVol = $('btnVoltarCustoNota');
  if (campoNota) campoNota.value = custoNotaForm > 0 ? custoNotaForm.toFixed(2) : '';
  if (custoEl) custoEl.disabled = custoNotaForm > 0 && !custoDestravadoForm;
  if (btnDes) btnDes.style.display = custoNotaForm > 0 && !custoDestravadoForm ? '' : 'none';
  if (btnVol) btnVol.style.display = custoNotaForm > 0 && custoDestravadoForm ? '' : 'none';
  if (!info) return;
  if (!(custoNotaForm > 0)) { info.textContent = 'Sem custo de nota registrado: custo livre para editar.'; return; }
  const p = produtoEditandoId && usuarioAtual() ? usuarioAtual().produtos.find(x => x.id === produtoEditandoId) : null;
  const partes = [];
  if (p && p.custoNotaFornecedor) partes.push(p.custoNotaFornecedor);
  if (p && p.custoNotaData) partes.push(String(p.custoNotaData).slice(0, 10).split('-').reverse().join('/'));
  if (p && p.custoNotaNF) partes.push('NF-e ' + p.custoNotaNF);
  const custoUsado = numeroFlexivel(custoEl && custoEl.value);
  const dif = custoUsado - custoNotaForm;
  info.textContent = '🔒 Custo da nota: ' + BRL(custoNotaForm) + (partes.length ? ' (' + partes.join(' · ') + ')' : '') +
    (Math.abs(dif) > 0.004
      ? ' · ⚠ custo usado MANUAL ' + BRL(custoUsado) + ' difere da nota em ' + (dif > 0 ? '+' : '−') + BRL(Math.abs(dif))
      : custoDestravadoForm ? ' · destravado: editando o custo manualmente' : ' · travado para conferência');
}
function destravarCustoForm() {
  custoDestravadoForm = true;
  atualizarInfoCustoNotaForm();
  const el = $('pCusto'); if (el && el.focus) el.focus();
}
function voltarCustoNotaForm() {
  if (!(custoNotaForm > 0)) return;
  const el = $('pCusto'); if (el) el.value = custoNotaForm.toFixed(2);
  custoDestravadoForm = false;
  sincronizarPercentualForm('preco'); /* preço fica; % exibida recalcula do custo da nota */
  atualizarCamposMetroForm();
  atualizarInfoCustoNotaForm();
}
function atualizarCamposMetroForm() {
  const medida = medidaForm(), simb = simboloMedida(medida);
  const ativa = !(medida === 'un' && numeroFlexivel(($('pComprimentoRolo') || {}).value) <= 1);
  const comp = numeroFlexivel(($('pComprimentoRolo') || {}).value);
  const custo = numeroFlexivel(($('pCusto') || {}).value);
  const precoMedida = numeroFlexivel(($('pPrecoMetro') || {}).value);
  const emb = medida === 'm' ? 'rolo' : 'embalagem';
  const chk = $('pVendePorMetro'); if (chk) chk.checked = medida === 'm';
  const labQtd = $('labelPComprimentoRolo');
  if (labQtd) labQtd.textContent = medida === 'm' ? 'Comprimento do rolo (metros)' : 'Quantidade na embalagem (' + simb + ')';
  const labPm = $('labelPPrecoMetro');
  if (labPm) labPm.textContent = 'Preço de venda por ' + nomeMedida(medida) + ' (R$/' + simb + ')';
  const labPct = $('labelPPercentualMetro');
  if (labPct) labPct.textContent = '% sobre o custo/' + simb;
  const el = $('pCustoMetroTexto');
  if (el) el.textContent = comp > 0
    ? 'Custo por ' + nomeMedida(medida) + ': ' + BRLMedida(custo / comp) + '/' + simb + ' (custo da ' + emb + ' ' + BRL(custo) + ' ÷ ' + formatarQtd(comp, simb) + ')' +
      (precoMedida > 0 ? ' · margem de ' + BRLMedida(precoMedida - custo / comp) + '/' + simb : ' · defina o preço por ' + nomeMedida(medida) + ' acima')
    : 'Custo por ' + nomeMedida(medida) + ': — (informe a quantidade na embalagem; vem do custo da ' + emb + ' ÷ quantidade)';
  const aviso = $('pMetroAviso');
  if (aviso) aviso.textContent = !ativa
    ? 'Produto normal, por unidade. Para mostrar/vender por outra medida (metro, kg, g, litro, ml, cm, pacote ou caixa com várias unidades), escolha a medida e informe quanto vem na embalagem: o preço por medida aparece grande no catálogo.'
    : 'Mostrando/vendendo por ' + nomeMedida(medida) + ': o preço principal no catálogo é ' + BRLMedida(precoMedida) + '/' + simb + ' e o estoque abaixo é em ' + simb + ' (1 ' + emb + ' de ' + formatarQtd(comp || 0, simb) + ' = ' + formatarQtd(comp || 0) + '). O preço de venda acima é o da ' + emb + ' inteira.' + (medidaFracionada(medida) ? ' Dá para vender fração, ex.: 0,5 ' + simb + '.' : ' Vende em quantidades inteiras de ' + simb + '.');
  const infoPm = $('pPrecoMetroInfo'), btnRec = $('btnRecalcularPrecoMetro');
  const precoEmb = numeroFlexivel(($('pPreco') || {}).value), autoPm = comp > 0 && precoEmb > 0 ? arredondarPrecoMedida(precoEmb / comp, medida) : 0;
  const conv = CONVERSAO_MEDIDA[medida];
  const convTxt = conv && precoMedida > 0 ? ' (= ' + BRLMedida(arredondarPrecoMedida(precoMedida * conv[1], conv[0])) + '/' + simboloMedida(conv[0]) + ')' : '';
  if (infoPm) infoPm.textContent = autoPm > 0
    ? ('Conta: ' + emb + ' ' + BRL(precoEmb) + ' ÷ ' + formatarQtd(comp, simb) + ' = ' + BRLMedida(autoPm) + '/' + simb + convTxt + (precoMetroManualForm ? ' · preço/' + simb + ' MANUAL ' + BRLMedida(precoMedida) + ' (não muda ao trocar a ' + emb + ')' : ' · automático'))
    : 'Preço por ' + nomeMedida(medida) + ' automático: informe preço da ' + emb + ' e quantidade na embalagem.';
  if (btnRec) { btnRec.style.display = precoMetroManualForm ? '' : 'none'; btnRec.textContent = '↩ Recalcular da ' + emb; }
  const labEstoque = $('labelPEstoque');
  if (labEstoque) labEstoque.textContent = ativa ? 'Estoque (' + simb + ')' : 'Estoque (unidades)';
  const labPreco = $('labelPPreco'); if (labPreco) labPreco.textContent = ativa ? 'Preço da ' + emb + ' inteira (R$)' : 'Preço de venda (R$)';
  const labCusto = $('labelPCusto'); if (labCusto) labCusto.textContent = ativa ? 'Custo da ' + emb + ' (R$)' : 'Custo (R$)';
}
function abrirFormProduto(id) {
  const u = usuarioAtual();
  produtoEditandoId = id || null;
  const p = id ? u.produtos.find(x => x.id === id) : null;
  if (p) { corrigirMedidaPacoteErrada(p); aplicarSugestaoMetro(p); }
  $('tituloProduto').textContent = p ? 'Editar produto' : 'Novo produto';
  $('pNome').value = p ? p.nome : '';
  $('pTipo').value = p ? p.tipo : '3d'; $('campos3d').style.display = $('pTipo').value === '3d' ? '' : 'none';
  $('pFilamento').value = p ? p.filamento : 'PLA';
  $('pPeso').value = p ? p.peso : '';
  $('pTempo').value = p ? p.tempo : '';
  $('pCodigo').value = p ? p.codigo : '';
  if ($('pCodigoAlternativo')) $('pCodigoAlternativo').value = p ? (p.codigoAlternativo || '') : '';
  $('pCategoria').value = p ? p.categoria : '';
  if (p) normalizarProdutoMetro(p);
  /* Pacote legado (preço/custo por unidade, pacote ao lado): o formulário
     de medida trabalha com a EMBALAGEM inteira. Abrir já convertido
     (medida un, quantidade = unidades do pacote, preço/custo do pacote)
     para não dividir o preço da unidade de novo. O preço por unidade
     atual vira manual preservado se diferir do pacote ÷ unidades. */
  const pacoteLegado = !!(p && !medidaPrecoDe(p) && (p.unidadesPacote || 1) > 1 && numeroFlexivel(p.precoPacote) > 0);
  $('pPreco').value = p ? (pacoteLegado ? numeroFlexivel(p.precoPacote) : p.preco) : '';
  if ($('pCusto')) $('pCusto').value = p ? ((pacoteLegado && numeroFlexivel(p.custoPacote) > 0 ? numeroFlexivel(p.custoPacote) : p.custo) || '') : '';
  if ($('pMedidaPreco')) $('pMedidaPreco').value = p && medidaPrecoDe(p) ? medidaPrecoDe(p) : 'un';
  if ($('pVendePorMetro')) $('pVendePorMetro').checked = !!(p && (p.vendePorMetro || p.sugestaoMetro));
  if ($('pComprimentoRolo')) $('pComprimentoRolo').value = pacoteLegado ? p.unidadesPacote : (p && quantidadeEmbalagemDe(p) ? quantidadeEmbalagemDe(p) : (p ? 1 : 1));
  precoMetroManualForm = !!(p && (p.precoMedidaManual || p.precoMetroManual));
  if ($('pPrecoMetro')) $('pPrecoMetro').value = p && precoMedidaDe(p) ? precoMedidaDe(p) : '';
  if (pacoteLegado) {
    const autoUn = arredondarPrecoMedida(numeroFlexivel(p.precoPacote) / p.unidadesPacote, 'un');
    if (numeroFlexivel(p.preco) > 0 && Math.abs(numeroFlexivel(p.preco) - autoUn) > 0.004) {
      if ($('pPrecoMetro')) $('pPrecoMetro').value = numeroFlexivel(p.preco);
      precoMetroManualForm = true;
    } else if ($('pPrecoMetro')) $('pPrecoMetro').value = autoUn;
  }
  /* já importado antes desta versão: custo atual vira custo da nota travado p/ conferência */
  if (p && pacoteLegado && numeroFlexivel(p.custoNota) > 0 && numeroFlexivel(p.custoPacote) > 0 && Math.abs(numeroFlexivel(p.custoNota) - numeroFlexivel(p.custoPacote) / p.unidadesPacote) < 0.011) p.custoNota = numeroFlexivel(p.custoPacote);
  if (p && !(numeroFlexivel(p.custoNota) > 0) && numeroFlexivel(p.custo) > 0 && (/^Importado NF-e/.test(p.descricao || '') || p.codigoFornecedor)) {
    p.custoNota = pacoteLegado && numeroFlexivel(p.custoPacote) > 0 ? numeroFlexivel(p.custoPacote) : numeroFlexivel(p.custo);
    if (!p.custoNotaFornecedor) p.custoNotaFornecedor = p.fornecedor || '';
    if (!p.custoManual) p.custoOrigem = 'nota';
  }
  custoNotaForm = p ? Math.max(0, numeroFlexivel(p.custoNota)) : 0;
  custoDestravadoForm = !(custoNotaForm > 0) || !!(p && p.custoManual);
  atualizarCamposMetroForm();
  if (p && p.avisoCorrecaoMedida && $('pMetroAviso')) $('pMetroAviso').textContent = '⚠ ' + p.avisoCorrecaoMedida;
  if (p && alertaErroEscalaPrecoMedida(p) && $('pMetroAviso')) $('pMetroAviso').textContent += ($('pMetroAviso').textContent ? ' ' : '') + '🔴 ' + alertaErroEscalaPrecoMedida(p);
  sincronizarPercentualForm('abrir'); /* só mostra a % do preço atual; não altera preço */
  atualizarInfoCustoNotaForm();
  $('pEstoque').value = p ? p.estoque : '';
  if ($('pEstoqueMinimo')) $('pEstoqueMinimo').value = p ? estoqueMinimoDe(p) : 0;
  if ($('pEstoqueIdeal')) $('pEstoqueIdeal').value = p ? estoqueIdealDe(p) : 0;
  if ($('pUnidadesPacote')) $('pUnidadesPacote').value = p ? (p.unidadesPacote || 1) : 1;
  if ($('pPrecoPacote')) $('pPrecoPacote').value = p ? (p.precoPacote || '') : '';
  $('pFornecedor').value = p ? p.fornecedor : '';
  if ($('pMarca')) $('pMarca').value = p ? (p.marca || '') : '';
  if ($('pNcm')) $('pNcm').value = p ? (p.ncm || '') : '';
  if ($('pUnidadeNota')) $('pUnidadeNota').value = p ? (p.unidadeNota || '') : '';
  if ($('pCodigoFornecedor')) $('pCodigoFornecedor').value = p ? (p.codigoFornecedor || '') : '';
  $('pDescricao').value = p ? p.descricao : '';
  fotosTemporarias = p ? [...p.fotos] : [];
  $('limiteFotosTexto').textContent = '(sem limite de fotos)';
  renderizarGaleriaForm();
  mostrarAba('produto');
}
function renderizarGaleriaForm() {
  const g = $('galeriaProduto');
  g.innerHTML = fotosTemporarias.map((f, i) => `
    <div class="foto ${i === 0 ? 'principal' : ''}">
      <img loading="lazy" decoding="async" ${atributosImgFoto(f)} alt="Foto ${i + 1}" class="img-ampliavel" data-ampliar="Foto ${i + 1}" title="Toque para ver maior">
      <button class="x" data-remover-foto="${i}" title="Remover">×</button>
      <button class="estrela" data-principal-foto="${i}" title="Tornar principal">${i === 0 ? '★' : '☆'}</button>
    </div>`).join('');
  g.querySelectorAll('[data-remover-foto]').forEach(b => b.onclick = () => { fotosTemporarias.splice(+b.dataset.removerFoto, 1); renderizarGaleriaForm(); });
  g.querySelectorAll('[data-principal-foto]').forEach(b => b.onclick = () => { const f = fotosTemporarias.splice(+b.dataset.principalFoto, 1)[0]; fotosTemporarias.unshift(f); renderizarGaleriaForm(); });
  hidratarFotosNoDom(g);
}
function erroSalvarProduto(campo, idCampo, motivo) {
  const el = idCampo && $(idCampo);
  if (el && el.focus) el.focus();
  alert('Não salvou — campo "' + campo + '": ' + motivo);
}
function salvarProduto() {
  try { salvarProdutoInterno(); }
  catch (e) { alert('Não salvou — erro inesperado ao salvar o produto: ' + (e && e.message ? e.message : e) + '. Nada foi alterado; tente de novo ou avise o suporte com esta mensagem.'); }
}
function salvarProdutoInterno() {
  const u = usuarioAtual();
  const nome = $('pNome').value.trim();
  if (!nome) return erroSalvarProduto('Nome do produto', 'pNome', 'está vazio. Informe o nome e toque em Salvar de novo.');
  const medidaPreco = medidaForm();
  const quantidadeEmbalagem = numeroFlexivel(($('pComprimentoRolo') || {}).value) || (medidaPreco === 'un' ? 1 : 0);
  if (!(quantidadeEmbalagem > 0)) return erroSalvarProduto(medidaPreco === 'm' ? 'Comprimento do rolo (metros)' : 'Quantidade na embalagem (' + simboloMedida(medidaPreco) + ')', 'pComprimentoRolo', medidaPreco === 'm' ? 'informe o comprimento do rolo em metros (ex.: 10 ou 25).' : 'informe quanto vem na embalagem em ' + simboloMedida(medidaPreco) + ' (ex.: pacote 500 g = 500; garrafa 1 L = 1; caixa c/50 unidades = 50, medida Unidade).');
  let preco = numeroFlexivel(($('pPreco') || {}).value);
  const precoMedidaDigitado = numeroFlexivel(($('pPrecoMetro') || {}).value);
  /* preço da embalagem vazio mas preço por medida informado: deriva,
     em vez de bloquear o salvar */
  if (!(preco > 0) && precoMedidaDigitado > 0) preco = Math.round(precoMedidaDigitado * quantidadeEmbalagem * 100) / 100;
  if (!(preco > 0)) return erroSalvarProduto('Preço da embalagem inteira (R$)', 'pPreco', 'informe o preço da embalagem inteira (ex.: caixa c/50 = 8,90) ou o preço por ' + nomeMedida(medidaPreco) + ' ao lado. Aceita vírgula: 8,90.');
  const vendePorMetro = medidaPreco === 'm';
  const comprimentoRoloMetros = vendePorMetro ? quantidadeEmbalagem : 0;
  const precoMedida = precoMedidaDigitado > 0 ? precoMedidaDigitado : arredondarPrecoMedida(preco / quantidadeEmbalagem, medidaPreco);
  if (!(precoMedida > 0)) return erroSalvarProduto('Preço de venda por ' + nomeMedida(medidaPreco), 'pPrecoMetro', 'ficou zero na conta ' + BRL(preco) + ' ÷ ' + quantidadeEmbalagem + '. Confira o preço da embalagem e a quantidade na embalagem.');
  const precoMetro = vendePorMetro ? precoMedida : 0;
  const precoMedidaManual = precoMetroManualForm || Math.abs(precoMedida - arredondarPrecoMedida(preco / quantidadeEmbalagem, medidaPreco)) > 0.00004;
  const custoForm = numeroFlexivel(($('pCusto') || {}).value);
  const existente = produtoEditandoId ? u.produtos.find(x => x.id === produtoEditandoId) : null;
  const dados = {
    nome, tipo: $('pTipo').value, filamento: $('pFilamento').value,
    peso: parseFloat($('pPeso').value) || 0, tempo: parseFloat($('pTempo').value) || 0,
    codigo: $('pCodigo').value.trim(), codigoAlternativo: (($('pCodigoAlternativo') || {}).value || '').trim(), categoria: $('pCategoria').value.trim() || detectarCategoria(nome),
    preco, custo: custoForm,
    margemPct: percentualSobreCusto(preco, custoForm) == null ? null : Math.round(percentualSobreCusto(preco, custoForm) * 10) / 10,
    margemMetroPct: vendePorMetro && quantidadeEmbalagem > 0 && percentualSobreCusto(precoMedida, custoForm / quantidadeEmbalagem) != null ? Math.round(percentualSobreCusto(precoMedida, custoForm / quantidadeEmbalagem) * 10) / 10 : null,
    medidaPreco, quantidadeEmbalagem, precoMedida, precoMedidaManual, custoMedida: quantidadeEmbalagem > 0 ? custoForm / quantidadeEmbalagem : 0, margemMedidaPct: quantidadeEmbalagem > 0 && percentualSobreCusto(precoMedida, custoForm / quantidadeEmbalagem) != null ? Math.round(percentualSobreCusto(precoMedida, custoForm / quantidadeEmbalagem) * 10) / 10 : null,
    custoNota: existente ? Math.max(0, numeroFlexivel(existente.custoNota)) : 0,
    custoNotaFornecedor: existente ? (existente.custoNotaFornecedor || '') : '',
    custoNotaData: existente ? (existente.custoNotaData || '') : '',
    custoNotaNF: existente ? (existente.custoNotaNF || '') : '',
    custoManual: !!(existente && numeroFlexivel(existente.custoNota) > 0 && Math.abs(custoForm - numeroFlexivel(existente.custoNota)) > 0.004),
    custoOrigem: existente && numeroFlexivel(existente.custoNota) > 0 && Math.abs(custoForm - numeroFlexivel(existente.custoNota)) <= 0.004 ? 'nota' : 'manual',
    vendePorMetro, sugestaoMetro: false, comprimentoRoloMetros, precoMetro, precoMetroManual: vendePorMetro && precoMedidaManual, custoMetro: vendePorMetro && quantidadeEmbalagem > 0 ? custoForm / quantidadeEmbalagem : 0, estoque: medidaFracionada(medidaPreco) ? numeroFlexivel($('pEstoque').value) : parseInt($('pEstoque').value) || 0, estoqueMinimo: Math.max(0, numeroFlexivel(($('pEstoqueMinimo')||{}).value)), estoqueIdeal: Math.max(0, numeroFlexivel(($('pEstoqueIdeal')||{}).value)), unidadesPacote: medidaPreco === 'un' && quantidadeEmbalagem > 1 ? Math.round(quantidadeEmbalagem) : Math.max(1, parseInt(($('pUnidadesPacote')||{}).value) || 1), precoPacote: medidaPreco === 'un' && quantidadeEmbalagem > 1 ? preco : (parseFloat(($('pPrecoPacote')||{}).value) || 0), custoPacote: medidaPreco === 'un' && quantidadeEmbalagem > 1 ? custoForm : (existente ? (existente.custoPacote || 0) : 0), avisoCorrecaoMedida: '', sugestaoPacote: false, fornecedor: $('pFornecedor').value.trim(),
    marca: (($('pMarca') || {}).value || '').trim(), ncm: (($('pNcm') || {}).value || '').trim(),
    unidadeNota: (($('pUnidadeNota') || {}).value || '').trim(),
    codigoFornecedor: (($('pCodigoFornecedor') || {}).value || '').trim() || (existente ? (existente.codigoFornecedor || '') : ''),
    cest: existente ? (existente.cest || '') : '', cfop: existente ? (existente.cfop || '') : '',
    observacaoNota: existente ? (existente.observacaoNota || '') : '',
    descricao: $('pDescricao').value.trim(), fotos: [...fotosTemporarias], pacoteManual: true, pacoteConvertido: true
  };
  if (produtoEditandoId) {
    const p = existente;
    const estoqueAntes = p.estoque || 0;
    Object.assign(p, dados); normalizarProdutoMetro(p);
    registrarMovimentacaoEstoque(u, p, (p.estoque || 0) - estoqueAntes, 'ajuste', 'Edição manual no cadastro do produto', 'cadastro/edição', null, estoqueAntes, p.estoque || 0);
  } else {
    const novo = novoProduto(dados);
    u.produtos.push(novo);
    registrarMovimentacaoEstoque(u, novo, novo.estoque || 0, 'entrada', 'Estoque inicial no cadastro do produto', 'cadastro/edição', null, 0, novo.estoque || 0);
  }
  salvarDB(); mostrarAba('catalogo'); renderizarCatalogo();
}
async function adicionarFotos(arquivos) {
  const u = usuarioAtual();
  for (const arq of [...arquivos]) {
    const dataUrl = await reduzirImagem(arq, 800);
    if (dataUrl) fotosTemporarias.push(dataUrl);
  }
  renderizarGaleriaForm();
}
function reduzirImagem(arquivo, maxLado) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, maxLado / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * escala); canvas.height = Math.round(img.height * escala);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      res(canvas.toDataURL('image/jpeg', 0.78));
    };
    img.onerror = () => res(null);
    const urlTmp=URL.createObjectURL(arquivo); img.onloadend=()=>{try{URL.revokeObjectURL(urlTmp);}catch(e){}}; img.src=urlTmp;
  });
}

/* ---------- busca por foto (comparação de cores) ---------- */
function histograma(img) {
  const canvas = document.createElement('canvas');
  canvas.width = 32; canvas.height = 32;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, 32, 32);
  const d = ctx.getImageData(0, 0, 32, 32).data;
  const h = new Array(64).fill(0);
  for (let i = 0; i < d.length; i += 4) {
    const idx = ((d[i] >> 6) << 4) | ((d[i + 1] >> 6) << 2) | (d[i + 2] >> 6);
    h[idx]++;
  }
  const total = d.length / 4;
  return h.map(v => v / total);
}
function similaridade(h1, h2) {
  let soma = 0;
  for (let i = 0; i < h1.length; i++) soma += Math.min(h1[i], h2[i]);
  return Math.round(soma * 100);
}
async function carregarImagemDataUrl(dataUrl) {
  const resolvida = ehReferenciaFoto(dataUrl) ? await resolverFoto(dataUrl) : dataUrl;
  if (!resolvida) throw new Error('foto indisponível');
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => res(img); img.onerror = rej; img.src = resolvida; });
}
async function buscarPorFoto(arquivo) {
  const u = usuarioAtual();
  const comFoto = u.produtos.filter(p => p.fotos && p.fotos.length);
  const el = $('resultadoFoto');
  if (!comFoto.length) { el.innerHTML = '<div class="aviso">Nenhum produto com foto cadastrado para comparar.</div>'; return; }
  el.innerHTML = '<p class="sub">Comparando a foto com o catálogo...</p>';
  const dataUrl = await reduzirImagem(arquivo, 400);
  const imgBusca = await carregarImagemDataUrl(dataUrl);
  const hBusca = histograma(imgBusca);
  const resultados = [];
  for (const p of comFoto) {
    try {
      const imgP = await carregarImagemDataUrl(p.fotos[0]);
      resultados.push({ p, sim: similaridade(hBusca, histograma(imgP)) });
    } catch (e) { /* foto nvfoto: ainda não baixada: pula sem apagar referência */ }
  }
  resultados.sort((a, b) => b.sim - a.sim);
  el.innerHTML = '<h2>Resultados da busca por foto</h2>' + resultados.slice(0, 5).map(r => `
    <div class="produto">
      ${fotoPrincipal(r.p) ? `<img loading="lazy" decoding="async" ${atributosImgFoto(fotoPrincipal(r.p))} alt="">` : ''}
      <div class="info"><strong>${esc(r.p.nome)}</strong>
        <div class="preco">${BRL(r.p.preco)}</div>
        <div class="meta">Similaridade: ${r.sim}% · Estoque: ${r.p.estoque} · ${esc(r.p.categoria || '')}</div>
      </div>
      <button class="btn sec peq" data-ver="${r.p.id}">Ver produto</button>
    </div>`).join('');
  el.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => abrirFormProduto(b.dataset.ver));
  hidratarFotosNoDom(el);
}

/* ---------- identificação pela foto ---------- */
async function identificarPelaFoto(arquivo) {
  const u = usuarioAtual();
  const el = $('resultadoFoto');
  let codigo = '';
  if ('BarcodeDetector' in window) {
    try {
      const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'code_128'] });
      const codigos = await detector.detect(await createImageBitmap(arquivo));
      if (codigos.length) codigo = codigos[0].rawValue;
    } catch (e) { /* sem detecção: segue sem código */ }
  }
  const existente = codigo ? produtoPorCodigo(u, codigo) : null;
  if (existente) {
    el.innerHTML = `<div class="aviso">Código ${esc(codigo)} já está no catálogo: <strong>${esc(existente.nome)}</strong>.</div>`;
    abrirFormProduto(existente.id);
    return;
  }
  const nomeBase = (arquivo.name || '').replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
  const dataUrl = await reduzirImagem(arquivo, 800);
  abrirFormProduto(null);
  if (nomeBase) $('pNome').value = nomeBase;
  if (codigo) $('pCodigo').value = codigo;
  $('pTipo').value = 'outro';
  if (dataUrl) { fotosTemporarias = [dataUrl]; renderizarGaleriaForm(); }
  alert('Foto analisada. Confira os dados, complete o preço e o estoque e salve o produto.' + (codigo ? ' Código de barras lido: ' + codigo + '.' : ''));
}

/* ---------- código de barras ---------- */
let streamCamera = null, loopLeitura = null;
async function iniciarCamera() {
  try {
    streamCamera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    $('camera').srcObject = streamCamera;
    mostrarMsg($('msgCodigo'), 'Câmera ligada. Aponte para o código de barras.', 'ok');
    if ('BarcodeDetector' in window) {
      const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'code_128'] });
      loopLeitura = setInterval(async () => {
        try {
          const achados = await detector.detect($('camera'));
          if (achados.length) { pararCamera(); buscarCodigo(achados[0].rawValue); }
        } catch (e) {}
      }, 500);
    } else {
      mostrarMsg($('msgCodigo'), 'Este navegador não detecta código pela câmera. Digite o código manualmente abaixo.', 'aviso');
    }
  } catch (e) {
    mostrarMsg($('msgCodigo'), 'Não consegui abrir a câmera. Verifique a permissão ou digite o código manualmente.', 'erro');
  }
}
function pararCamera() {
  if (loopLeitura) clearInterval(loopLeitura);
  if (streamCamera) { streamCamera.getTracks().forEach(t => t.stop()); streamCamera = null; }
  $('camera').srcObject = null;
}
/* Código de barras: principal (cEAN) + alternativo/do pacote
   (cEANTrib). Busca e leitura encontram por qualquer um dos dois. */
/* GTIN-8/12/13/14 com dígito verificador (v56): código com dígito
   errado não é EAN — não casa imagem nem deduplica importação.
   Busca de venda por código digitado/lido não passa por aqui. */
function eanValido(s) {
  const c = String(s || '').trim();
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(c)) return false;
  let soma = 0;
  for (let i = c.length - 2, peso = 3; i >= 0; i--, peso = peso === 3 ? 1 : 3) soma += (+c[i]) * peso;
  return (10 - (soma % 10)) % 10 === +c[c.length - 1];
}
function nomeNormalizado(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}
function produtoPorCodigo(u, codigo) {
  const cod = String(codigo || '').trim();
  if (!cod || !u) return null;
  return u.produtos.find(p => p.codigo === cod || p.codigoAlternativo === cod) || null;
}
/* Deduplicação da importação: 1) código de barras cEAN (principal ou
   alternativo), 2) código do fornecedor cProd + fornecedor,
   3) nome normalizado. Mesmo produto em várias notas = um cadastro. */
function encontrarProdutoImportacao(u, it) {
  if (it.codigo) {
    const porEan = produtoPorCodigo(u, it.codigo);
    if (porEan) return porEan;
  }
  if (it.codigoAlternativo) {
    const porAlt = produtoPorCodigo(u, it.codigoAlternativo);
    if (porAlt) return porAlt;
  }
  if (it.codigoFornecedor) {
    const forn = nomeNormalizado(it.fornecedor);
    const porCprod = u.produtos.find(p =>
      ((p.codigoFornecedor && p.codigoFornecedor === it.codigoFornecedor) || p.codigo === it.codigoFornecedor) &&
      (!forn || !p.fornecedor || nomeNormalizado(p.fornecedor) === forn));
    if (porCprod) return porCprod;
  }
  const nome = nomeNormalizado(it.nome);
  if (nome) {
    const forn = nomeNormalizado(it.fornecedor);
    return u.produtos.find(p => nomeNormalizado(p.nome) === nome &&
      (!forn || !p.fornecedor || nomeNormalizado(p.fornecedor) === forn)) || null;
  }
  return null;
}
function buscarCodigo(codigo) {
  const u = usuarioAtual();
  codigo = (codigo || '').trim();
  const el = $('resultadoCodigo');
  if (!codigo) { el.innerHTML = '<div class="erro">Informe um código.</div>'; return; }
  const p = produtoPorCodigo(u, codigo);
  if (p) {
    el.innerHTML = `<div class="ok">Código ${esc(codigo)} encontrado no catálogo.</div>
      <div class="produto"><div class="info"><strong>${esc(p.nome)}</strong><div class="preco">${BRL(p.preco)}</div><div class="meta">Estoque: ${p.estoque}</div></div>
      <button class="btn sec peq" id="btnAbrirProdutoCodigo">Abrir produto</button></div>`;
    $('btnAbrirProdutoCodigo').onclick = () => abrirFormProduto(p.id);
  } else {
    el.innerHTML = `<div class="aviso">Código ${esc(codigo)} não está no catálogo.</div>
      <button class="btn" id="btnCadastrarCodigo">Cadastrar produto com este código</button>`;
    $('btnCadastrarCodigo').onclick = () => { abrirFormProduto(null); $('pCodigo').value = codigo; };
  }
}

/* Marca no nome da nota: sufixo após o último " - " (padrão Reval).
   Sem inventar: sem sufixo claro, fica vazio. */
function extrairMarca(nome) {
  const partes = String(nome || '').split(' - ');
  if (partes.length < 2) return '';
  const marca = partes[partes.length - 1].trim();
  if (marca.length < 2 || marca.length > 40 || /^\d+$/.test(marca)) return '';
  return marca;
}
/* ---------- importar NF-e (XML) ---------- */
/* v53 (Análise 3 Antigravity): finalidade/status da NF-e.
   finNFe: 1 normal, 2 complementar, 3 ajuste, 4 devolução/retorno.
   tpNF: 0 entrada, 1 saída. cStat do protocolo (infProt): 100 autorizada,
   101 cancelamento homologado, 155 cancelamento fora de prazo homologado,
   110/205/301/302 uso denegado. 135 é genérico ("evento registrado e
   vinculado") — só é cancelamento junto do tpEvento 110111, por isso o
   parse só marca canceladaEvento nesse par. Devolução/cancelada/denegada
   = BLOQUEADA na prévia: não soma estoque nem cria duplicata sem
   confirmação explícita separada. Complementar/bonificação só avisa. */
const CSTAT_NFE_BLOQUEANTES = ['101', '110', '155', '205', '301', '302'];
function classificarFinalidadeNfe(n) {
  n = n || {};
  const fin = String(n.finNFe || '').trim(), cStat = String(n.cStat || '').trim();
  const natOp = String(n.natOp || '').toUpperCase();
  if (n.canceladaEvento || CSTAT_NFE_BLOQUEANTES.includes(cStat))
    return { bloqueada: true, tipo: 'cancelada', aviso: '', motivo: 'nota CANCELADA/denegada na SEFAZ (cStat ' + (cStat || 'evento 110111') + ') — importar somaria estoque e criaria duplicata de uma nota que não vale' };
  if (fin === '4')
    return { bloqueada: true, tipo: 'devolucao', aviso: '', motivo: 'nota de DEVOLUÇÃO/retorno (finNFe 4) — importar como compra somaria o estoque de volta e criaria duplicata indevida' };
  if (fin === '2' || /BONIFICA/.test(natOp))
    return { bloqueada: false, tipo: 'bonificacao', motivo: '', aviso: 'nota complementar/bonificação (finNFe ' + (fin || '?') + (natOp ? ' · ' + natOp : '') + ') — confira se entra estoque sem custo/duplicata antes de importar' };
  if (fin === '3')
    return { bloqueada: false, tipo: 'ajuste', motivo: '', aviso: 'nota de AJUSTE (finNFe 3) — confira itens/valores antes de importar' };
  return { bloqueada: false, tipo: 'normal', motivo: '', aviso: '' };
}
function parseNfe(texto) {
  const xml = new DOMParser().parseFromString(texto, 'text/xml');
  if (xml.getElementsByTagName('parsererror').length) throw new Error('XML inválido');
  const tag = (el,t) => el.getElementsByTagName(t)[0]?.textContent?.trim() || '';
  const fornecedor = tag(xml.getElementsByTagName('emit')[0] || xml, 'xNome');
  const itens = [...xml.getElementsByTagName('det')].map(det => {
    const prod = det.getElementsByTagName('prod')[0]; const txt=t=>tag(prod,t);
    const ean = txt('cEAN').trim(), eanTrib = txt('cEANTrib').trim();
    const codigo = eanValido(ean) ? ean : '';
    const codigoAlternativo = eanValido(eanTrib) && eanTrib !== codigo ? eanTrib : '';
    const nome = txt('xProd');
    return { nome, marca: extrairMarca(nome), codigo, codigoAlternativo, semGtin: !codigo,
      codigoFornecedor: txt('cProd'), ncm: txt('NCM'), cest: txt('CEST'), cfop: txt('CFOP'),
      unidadeNota: txt('uCom'), unidadeTrib: txt('uTrib'),
      qtdTrib: parseFloat(txt('qTrib')) || 0, custoTrib: parseFloat(txt('vUnTrib')) || 0,
      observacaoNota: tag(det, 'infAdProd'),
      qtd: parseFloat(txt('qCom'))||0, custo: parseFloat(txt('vUnCom'))||0, total: parseFloat(txt('vProd'))||0, fornecedor };
  }).filter(i=>i.nome);
  const inf = xml.getElementsByTagName('infNFe')[0];
  const idAttr = inf ? (inf.getAttribute('Id') || '') : '';
  const chave = (idAttr.replace(/^NFe/i,'').match(/\d{44}/) || [tag(xml,'chNFe').match(/\d{44}/)?.[0] || ''])[0];
  const cnpj = tag(xml.getElementsByTagName('emit')[0] || xml, 'CNPJ');
  /* Duplicatas da cobrança (cobr/dup): viram contas A CONFIRMAR na
     importação — nunca compromisso firme sem Marco/Flávia confirmarem.
     Nota à vista/sem duplicata: lista vazia, nenhuma conta é criada. */
  const cobr = xml.getElementsByTagName('cobr')[0];
  const duplicatas = [...(cobr ? cobr.getElementsByTagName('dup') : [])].map(d => ({
    numero: tag(d, 'nDup'), vencimento: tag(d, 'dVenc'),
    valor: Math.round((parseFloat(tag(d, 'vDup')) || 0) * 100) / 100
  })).filter(d => d.valor > 0 && /^\d{4}-\d{2}-\d{2}$/.test(d.vencimento));
  const formasPagamento = [...xml.getElementsByTagName('detPag')].map(p => tag(p, 'tPag')).filter(Boolean);
  /* v53: finalidade/status escopados (ide/infProt/evento), nunca tag solta */
  const ide = xml.getElementsByTagName('ide')[0] || xml;
  const infProt = xml.getElementsByTagName('infProt')[0];
  const finNFe = tag(ide, 'finNFe'), tpNF = tag(ide, 'tpNF'), natOp = tag(ide, 'natOp');
  const cStat = infProt ? tag(infProt, 'cStat') : '';
  let canceladaEvento = false;
  for (const ev of xml.getElementsByTagName('infEvento')) {
    if (tag(ev, 'tpEvento') === '110111' && ['101', '135', '155'].includes(tag(ev, 'cStat'))) canceladaEvento = true;
  }
  const statusNota = classificarFinalidadeNfe({ finNFe, tpNF, natOp, cStat, canceladaEvento });
  return { chave: chave || ('sem-chave:' + cnpj + ':' + tag(xml,'nNF') + ':' + tag(xml,'dhEmi')), numero: tag(xml,'nNF'), emissao: tag(xml,'dhEmi'), fornecedor, total: parseFloat(tag(xml,'vNF'))||itens.reduce((a,i)=>a+i.total,0), itens, duplicatas, formasPagamento, pedido: tag(xml, 'xPed'),
    finNFe, tpNF, natOp, cStat, canceladaEvento, bloqueada: statusNota.bloqueada, tipoNota: statusNota.tipo, motivoBloqueio: statusNota.motivo, avisoNota: statusNota.aviso };
}

/* ---------- importar NF-e em PDF (DANFE) ----------
   XML é o formato certo: traz EAN, custo, qtd, unidade e chave exatos.
   O PDF (DANFE) é só a representação impressa: normalmente NÃO traz o
   XML embutido nem o código de barras (cEAN) dos itens — só o código
   do fornecedor. Por isso PDF aqui é fallback best-effort:
   1) se o PDF tiver XML anexado, usa o XML (melhor caminho);
   2) senão extrai o texto (pdf.js) e lê as linhas de itens;
   3) cai na MESMA prévia editável do XML — nada grava sem conferir.
   Sem EAN, produto repetido é reconhecido por nome exato + fornecedor. */
function numeroBR(s) {
  if (s == null) return 0;
  s = String(s).trim().replace(/\s/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const v = parseFloat(s); return isFinite(v) ? v : 0;
}
function parseDanfeTexto(texto) {
  const bruto = String(texto || '');
  const soDigitos = bruto.replace(/\D/g, '');
  const chave = (bruto.match(/(?:\d[ .]?){44}/) || [''])[0].replace(/\D/g, '').slice(0, 44);
  const chaveOk = chave.length === 44 ? chave : (soDigitos.match(/\d{44}/) || [''])[0];
  const numero = (bruto.match(/N[º°o.]?\s*[:.]?\s*0*(\d{1,9})\b/i) || [])[1] || '';
  let fornecedor = '';
  const mForn = bruto.match(/(?:EMITENTE|Emitente)[\s\S]{0,200}?([A-ZÀ-Ú0-9][A-ZÀ-Ú0-9 .,&-]{4,60}(?:LTDA|EIRELI|ME|EPP|S\.?A\.?)?)\s*(?:CNPJ|CPF|IE\b)/);
  if (mForn) fornecedor = mForn[1].trim().replace(/\s+/g, ' ');
  const itens = [];
  // Linha típica DANFE: CODIGO DESCRICAO NCM(8) CST(3) CFOP(4) UN QTD V.UNIT V.TOTAL [BC ICMS...]
  const reItem = /^(\S{1,20})\s+(.+?)\s+(\d{8})\s+(\d{3})\s+(\d{4})\s+([A-Z]{1,4})\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)/;
  for (const linhaRaw of bruto.split(/\n/)) {
    const linha = linhaRaw.trim().replace(/\s+/g, ' ');
    const m = linha.match(reItem);
    if (!m) continue;
    const nome = m[2].trim();
    if (nome.length < 3 || /DESCRI/i.test(nome)) continue;
    const qtd = numeroBR(m[7]), custo = numeroBR(m[8]), total = numeroBR(m[9]);
    if (!(qtd > 0) || !(custo >= 0)) continue;
    itens.push({ nome, codigo: '', codigoAlternativo: '', semGtin: false, codigoFornecedor: m[1], unidade: m[6], qtd, custo, total: total || qtd * custo, fornecedor });
  }
  if (!itens.length) throw new Error('não consegui ler os itens deste PDF (DANFE fora do padrão ou PDF escaneado/imagem). Peça o XML da NF-e ao fornecedor — é o formato certo e importa exato.');
  return { chave: chaveOk || ('pdf-sem-chave:' + fornecedor + ':' + numero + ':' + itens.length + ':' + itens.reduce((a, i) => a + i.total, 0).toFixed(2)),
           numero, emissao: '', fornecedor, total: itens.reduce((a, i) => a + i.total, 0), itens, viaPdf: true, duplicatas: [] };
}
let pdfJsCarregando = null;
/* pdf.js 4.2.67 (corrige CVE-2024-4367 das versões < 4.2.67, em que PDF
   malicioso executava JavaScript na origem do app). A linha 4.x é módulo
   ESM: carrega com import() dinâmico, sem <script> clássico. */
function carregarPdfJs() {
  if (pdfJsCarregando) return pdfJsCarregando;
  pdfJsCarregando = import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.2.67/pdf.min.mjs')
    .then(pdfjsLib => {
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.2.67/pdf.worker.min.mjs';
      return pdfjsLib;
    })
    .catch(() => { pdfJsCarregando = null; throw new Error('sem internet para carregar o leitor de PDF — tente de novo online, ou importe o XML.'); });
  return pdfJsCarregando;
}
async function parseNfePdf(arquivo) {
  const pdfjs = await carregarPdfJs();
  const dados = new Uint8Array(await arquivo.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data: dados, isEvalSupported: false,
    standardFontDataUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.2.67/standard_fonts/',
    cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.2.67/cmaps/', cMapPacked: true }).promise;
  // 1) XML anexado ao PDF (raro, mas é o caminho exato)
  try {
    const anexos = await pdf.getAttachments();
    if (anexos) for (const nome of Object.keys(anexos)) {
      if (/\.xml$/i.test(nome)) {
        const txt = new TextDecoder().decode(anexos[nome].content);
        if (/<(nfeProc|NFe|infNFe)/.test(txt)) return parseNfe(txt);
      }
    }
  } catch (e) { /* sem anexo: segue p/ texto */ }
  // 2) texto do DANFE, página a página, linha a linha (y aproximado)
  let texto = '';
  for (let pg = 1; pg <= pdf.numPages; pg++) {
    const page = await pdf.getPage(pg);
    const conteudo = await page.getTextContent();
    const linhas = {};
    conteudo.items.forEach(it => {
      const y = Math.round(it.transform[5]);
      (linhas[y] = linhas[y] || []).push({ x: it.transform[4], s: it.str });
    });
    Object.keys(linhas).sort((a, b) => b - a).forEach(y => {
      texto += linhas[y].sort((a, b) => a.x - b.x).map(o => o.s).join(' ') + '\n';
    });
  }
  return parseDanfeTexto(texto);
}
/* Preço de venda sugerido na importação: custo + margem % configurável,
   arredondado p/ ,90. Manual sempre vence: % só preenche quem está sem preço
   ou quando o dono manda aplicar em massa. */
function margemRevenda(u) { const m = parseFloat(u.ajustes && u.ajustes.margemRevenda); return isFinite(m) && m >= 0 ? m : 100; }
function precoSugerido(custo, margemPct) {
  const v = (parseFloat(custo) || 0) * (1 + (parseFloat(margemPct) || 0) / 100);
  if (v <= 0) return 0;
  return Math.max(0.9, Math.ceil(v) - 0.1);
}
/* Unidades por pacote pelo nome da NF-e: CX.C/12, PCT.C/10, POTE-24,
   C/48UN, CT.C/210, CONJ/100. Só marcador explícito de pacote — medida
   (0.7MM, 25MM), folha (P/160FLS) e código não contam. Editável na prévia. */
function detectarUnidadesPacote(nome) {
  const n = ' ' + (nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase() + ' ';
  const padroes = [
    /* v50: DP/FD/BL na 1ª regex (DP.C/100 = display c/100 vence o C/7
       do envelope) e barra sem C após prefixo de embalagem (PCT./04). */
    /\b(?:CX|PCT|CT|DP|FD|BL|CONJ|CAIXA|PACOTE|CARTELA|BLISTER)\.?\s*C\s*\/\s*(\d{1,4})\b/,
    /\b(?:CX|PCT|CT|DP|FD|BL)\.?\s*\/\s*(\d{1,4})\b(?!\s*(?:MM|CM|ML|G|KG|FLS|PAG|PGS)\b)/,
    /\bCONJ\s*\/\s*(\d{1,4})\b/,
    /\bPOTE\s*[- ]\s*(\d{1,4})\b/,
    /\bC\s*\/\s*(\d{1,4})\s*(?:UN|UND|UNIDADES|ETIQ|ETIQUETAS)\b/,
    /\bC\s*\/\s*(\d{1,4})\b(?!\s*(?:MM|CM|ML|G|KG|FLS|PAG|PGS)\b)/,
  ];
  for (const re of padroes) { const m = n.match(re); if (m) { const v = parseInt(m[1]); if (v >= 2 && v <= 5000) return v; } }
  return 1;
}
function custoUnitario(custoPacote, unidades) { return (parseFloat(custoPacote) || 0) / Math.max(1, parseInt(unidades) || 1); }
/* v48: unidades do pacote pelo nome SÓ quando a unidade da nota é de
   embalagem (CX/PCT/PE/FD/CT/DP/CJ/BL/PT/ET/BO/PR/DZ...; PE é o pacote
   da Reval nos 320). Nota em UN com nome CX.C/12 e qtd 12 é unidade
   avulsa: entra 12 un. com custo cheio, não 144 com custo÷12.
   Exceção p/ não quebrar os 320: produto já em medida un c/N e custo
   da nota na escala da EMBALAGEM (reimportação da mesma nota, ex.:
   giz UN custo R$ 4,39 = caixa) continua pacote. Sem unidade na nota
   (PDF/manual) mantém a detecção pelo nome, editável na prévia. */
const UNIDADES_EMBALAGEM_NFE = ['CX', 'PCT', 'PE', 'FD', 'RL', 'PT', 'CT', 'BL', 'DP', 'CJ', 'BO', 'ET', 'PR', 'DZ'];
const UNIDADES_AVULSAS_NFE = ['UN', 'UNID', 'UNIDADE', 'PC'];
/* v53: fornecedor sem CX.C/N no nome, mas uCom=CX/PCT e uTrib=UN com
   qTrib/qCom inteiro (ex.: 1 CX, qTrib 24 UN) sugere 24 un./pacote na
   prévia, editável e com aviso p/ conferir. Só sugestão: nome explícito
   continua mandando e unidade avulsa nunca dispara. */
function sugestaoUnidadesTribNfe(item) {
  if (!item) return 0;
  const uCom = String(item.unidadeNota || item.unidade || '').trim().toUpperCase();
  const uTrib = String(item.unidadeTrib || '').trim().toUpperCase();
  if (!['CX', 'PCT'].includes(uCom) || !['UN', 'UNID', 'UNIDADE'].includes(uTrib)) return 0;
  const qCom = numeroFlexivel(item.qtd), qTrib = numeroFlexivel(item.qtdTrib);
  if (!(qCom > 0) || !(qTrib > 0)) return 0;
  const razao = qTrib / qCom, inteiro = Math.round(razao);
  return inteiro >= 2 && inteiro <= 1000 && Math.abs(razao - inteiro) < 0.001 ? inteiro : 0;
}
function detectarUnidadesPacoteNfe(item, existente) {
  const nome = item && item.nome, un = detectarUnidadesPacote(nome);
  if (un <= 1) return sugestaoUnidadesTribNfe(item) || 1;
  const unNota = String((item && (item.unidadeNota || item.unidade)) || '').trim().toUpperCase();
  if (!unNota || UNIDADES_EMBALAGEM_NFE.includes(unNota)) return un;
  /* v50: exceção exige custoPacote gravado e custo da nota na escala
     dele — nunca comparar com existente.custo, que pode estar na escala
     unitária (caneta custo R$ 3,00/un + nota UN avulsa R$ 3,00 disparava
     a exceção e entrava 144 un.). Giz custoPacote R$ 4,39 + nota
     R$ 4,39 continua pacote c/50. */
  if (UNIDADES_AVULSAS_NFE.includes(unNota) && existente && medidaPrecoDe(existente) === 'un' &&
      quantidadeEmbalagemDe(existente) === un && numeroFlexivel(item.custo) > 0 &&
      numeroFlexivel(existente.custoPacote) > 0 &&
      numeroFlexivel(item.custo) >= numeroFlexivel(existente.custoPacote) * 0.5) return un;
  return 1;
}
function aplicarMargemImportados(el) {
  const u = garantirNfe(usuarioAtual());
  const campo = $('margemNfeMassa') || $('margemNfe'); const pct = campo ? parseFloat(campo.value) : margemRevenda(u);
  if (!isFinite(pct) || pct < 0) { if (el) el.innerHTML = '<div class="erro">Informe uma porcentagem válida (ex.: 40).</div>' + botoesNfeHTML(u), ligarBotoesNfe(el); return; }
  u.ajustes.margemRevenda = pct;
  const importados = u.produtos.filter(x => (x.descricao || '').startsWith('Importado NF-e'));
  importados.forEach(x => { x.preco = precoSugerido(x.custo, pct); if ((x.unidadesPacote||1)>1) x.precoPacote = precoSugerido(x.custoPacote || (ehProdutoMedida(x) && medidaPrecoDe(x) === 'un' ? x.custo : x.custo*x.unidadesPacote), pct); if (ehProdutoMedida(x) && precoMedidaDe(x) > 0 && !x.precoMedidaManual) /* v48: manual preservado */ { x.precoMedida = arredondarPrecoMedida(precoSugerido(custoMedidaDe(x), pct), medidaPrecoDe(x)); } if (ehProdutoMedida(x)) normalizarProdutoMetro(x); });
  salvarDB(); renderizarCatalogo();
  if (el) { el.innerHTML = `<div class="ok">Preço de venda recalculado em ${importados.length} produto(s) importados: custo + ${pct}% (arredondado p/ ,90). Para um valor diferente num produto, ajuste manual na lista abaixo ou no cadastro dele.</div>` + botoesNfeHTML(u); ligarBotoesNfe(el); }
}
function aplicarPctProdutoNfe(id, pctValor, el) {
  const u = garantirNfe(usuarioAtual()); const prod = u.produtos.find(x => x.id === id); if (!prod) return;
  const pct = parseFloat(String(pctValor).replace(',', '.'));
  if (!isFinite(pct) || pct < 0) { alert('Informe uma porcentagem válida (ex.: 50 ou 30).'); return; }
  prod.preco = precoSugerido(prod.custo, pct); if ((prod.unidadesPacote||1)>1) prod.precoPacote = precoSugerido(prod.custoPacote || (ehProdutoMedida(prod) && medidaPrecoDe(prod) === 'un' ? prod.custo : prod.custo*prod.unidadesPacote), pct); if (ehProdutoMedida(prod) && precoMedidaDe(prod) > 0 && !prod.precoMedidaManual) /* v48: manual preservado */ { prod.precoMedida = arredondarPrecoMedida(precoSugerido(custoMedidaDe(prod), pct), medidaPrecoDe(prod)); } if (ehProdutoMedida(prod)) normalizarProdutoMetro(prod); prod.margemPct = pct;
  salvarDB(); renderizarCatalogo();
  if (el) { const medUn = ehProdutoMedida(prod) && medidaPrecoDe(prod) === 'un'; el.innerHTML = `<div class="ok">Preço de "${esc(prod.nome)}": custo ${medUn ? 'un. ' + BRLMedida(custoMedidaDe(prod)) : BRL(prod.custo)} + ${pct}% = ${medUn ? BRLMedida(precoMedidaDe(prod)) + '/unidade (embalagem c/' + prod.unidadesPacote + ' ' + BRL(prod.preco) + ')' : BRL(prod.preco)}. Só este produto mudou; o resto ficou como estava.</div>` + botoesNfeHTML(u); ligarBotoesNfe(el); }
}
function salvarPrecoManualNfe(id, valor, el) {
  const u = garantirNfe(usuarioAtual()); const prod = u.produtos.find(x => x.id === id); if (!prod) return;
  const v = parseFloat(String(valor).replace(',', '.'));
  if (!isFinite(v) || v < 0) { alert('Informe um preço válido.'); return; }
  const medUn = ehProdutoMedida(prod) && medidaPrecoDe(prod) === 'un';
  if (medUn) { prod.precoMedida = v; prod.precoMedidaManual = true; const pctUn = percentualSobreCusto(v, custoMedidaDe(prod)); prod.margemMedidaPct = pctUn == null ? null : Math.round(pctUn * 10) / 10; normalizarProdutoMetro(prod); }
  else { prod.preco = v; prod.margemPct = null; }
  salvarDB(); renderizarCatalogo();
  if (el) { el.innerHTML = `<div class="ok">Preço de "${esc(prod.nome)}" salvo manualmente: ${BRL(v)}${medUn ? '/unidade (embalagem continua ' + BRL(prod.preco) + ')' : ''}.</div>` + botoesNfeHTML(u); ligarBotoesNfe(el); }
}
/* Imagens de produto — FORMA CORRETA (correção 14/12/2026):
   A v21 buscava sozinha ao abrir/importar e aplicava a 1ª imagem do
   Wikimedia pelo NOME simplificado ("caneta esferografica cis") — isso
   é foto ilustrativa de qualquer caneta, não do produto: 50 erradas.
   Regras novas:
   1) NENHUMA busca automática. Só manual, pelo botão, com revisão.
   2) Código de barras (EAN exato) nas bases abertas Open Products/
      Food/Beauty Facts = candidata confiável, mas ainda mostrada na
      revisão antes de aplicar (pode aplicar todas as EAN de uma vez).
   3) Busca por nome = só candidata ilustrativa na revisão; NUNCA
      aplicada sozinha — só entra se a pessoa tocar "Usar esta".
   4) Foto manual (data:URL) nunca é trocada nem removida pela limpeza.
   Papelaria BR tem cobertura baixa nessas bases: sem EAN exato, o
   certo é fotografar o produto (Editar > foto). */
async function buscarJsonTimeout(url, ms) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms || 8000) : null;
  try { const r = await fetch(url, ctrl ? { signal: ctrl.signal } : {}); if (!r.ok) return null; return await r.json(); }
  catch (e) { return null; } finally { if (timer) clearTimeout(timer); }
}
function termoBuscaImagem(nome) {
  const parar = new Set(['DE','DA','DO','COM','SEM','PARA','POTE','CX','PCT','UN','UND','CORES','SORT','SORTIDAS']);
  return (nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Za-z]+/)
    .filter(w => w.length > 2 && !parar.has(w.toUpperCase())).slice(0, 3).join(' ').toLowerCase();
}
/* Só EAN exato. Retorna candidata ou null — NÃO aplica nada. */
async function buscarImagemPorEan(prod) {
  /* SOMENTE EAN exato: principal e, se não achar, o do pacote. */
  const codigos = [prod.codigo, prod.codigoAlternativo]
    .map(c => String(c || '').replace(/\D/g, ''))
    .filter((c, i, a) => eanValido(c) && a.indexOf(c) === i);
  for (const codigo of codigos) {
    for (const host of ['world.openproductsfacts.org', 'world.openfoodfacts.org', 'world.openbeautyfacts.org']) {
      const d = await buscarJsonTimeout(`https://${host}/api/v2/product/${codigo}.json?fields=product_name,image_front_url,image_url`);
      const img = d && d.product && (d.product.image_front_url || d.product.image_url);
      if (img) return { url: img, tipo: 'ean', fonte: host.replace('world.', '').replace('.org', '') + ' (código de barras ' + codigo + ')' };
    }
  }
  return null;
}
/* Compat: buscarImagemProduto agora é SÓ EAN exato (nome nunca sozinho). */
async function buscarImagemProduto(prod) { return buscarImagemPorEan(prod); }
/* Candidatas por nome (ilustrativas) — só para a tela de revisão. */
async function buscarCandidatasPorNome(prod) {
  const termo = termoBuscaImagem(prod.nome);
  if (!termo) return [];
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|mime&iiurlwidth=500&format=json&origin=*&gsrsearch=' + encodeURIComponent(termo + ' filetype:bitmap');
  const d = await buscarJsonTimeout(url);
  const paginas = d && d.query && d.query.pages ? Object.values(d.query.pages).sort((a, b) => (a.index || 0) - (b.index || 0)) : [];
  const out = [];
  for (const pg of paginas) {
    const info = pg.imageinfo && pg.imageinfo[0];
    if (info && /^image\/(jpeg|png|webp)/.test(info.mime || '') && (info.thumburl || info.url))
      out.push({ url: info.thumburl || info.url, tipo: 'nome', fonte: 'Wikimedia Commons (busca por "' + termo + '", ilustrativa — confira)' });
    if (out.length >= 3) break;
  }
  return out;
}
function aplicarImagemRevisada(prod, cand) {
  if (!prod || !cand || !cand.url) return false;
  if ((prod.fotos || []).some(f => !fotoEhAutomatica(f))) return false; // tem foto manual: não mexe
  prod.fotos = [cand.url];
  prod.fotoFonte = cand.fonte;
  prod.fotoBuscaTentadaEm = new Date().toISOString();
  return true;
}
let buscandoImagens = false;
let pararBuscaImagens = false;
/* Procurar fotos SOMENTE pelo código de barras (EAN exato principal e
   do pacote), produtos sem foto. Mostra prévia p/ revisão — nada é
   anexado sem confirmação; foto própria nunca é trocada. */
async function buscarFotosPorEan(el) {
  if (buscandoImagens) return;
  const u = garantirNfe(usuarioAtual()); if (!u) return;
  const alvos = u.produtos.filter(x => !(x.fotos && x.fotos.length) && (eanValido(x.codigo) || eanValido(x.codigoAlternativo)));
  const destino = el || $('progressoImagens');
  if (!alvos.length) { if (destino) { destino.innerHTML = '<div class="aviso">Nenhum produto sem foto com código de barras para procurar.</div>' + (el ? botoesNfeHTML(u) : ''); if (el) ligarBotoesNfe(el); } return; }
  buscandoImagens = true; pararBuscaImagens = false; propostasImagem = [];
  let comEan = 0; const semImagem = [];
  try {
    for (let i = 0; i < alvos.length; i++) {
      if (pararBuscaImagens) break;
      if (destino) {
        destino.innerHTML = `<div class="aviso">🖼 Procurando fotos pelo código de barras… ${i + 1}/${alvos.length} (encontradas: ${comEan}). Nada é anexado sem você conferir. <button class="btn sec peq" id="btnPararBuscaImagens">Parar</button></div>`;
        const bp = destino.querySelector ? destino.querySelector('#btnPararBuscaImagens') : null;
        if (bp) bp.onclick = () => { pararBuscaImagens = true; };
      }
      const cand = await buscarImagemPorEan(alvos[i]);
      alvos[i].fotoBuscaTentadaEm = new Date().toISOString();
      if (cand) { propostasImagem.push({ produtoId: alvos[i].id, nome: alvos[i].nome, candidatas: [cand] }); comEan++; }
      else semImagem.push(alvos[i].nome);
    }
  } finally { buscandoImagens = false; }
  salvarDB();
  if (destino) {
    destino.innerHTML = htmlRevisaoImagens(comEan, 0, semImagem.length, semImagem) + (el ? botoesNfeHTML(u) : '');
    ligarRevisaoImagens(destino); if (el) ligarBotoesNfe(el);
  }
}
let propostasImagem = []; // [{produtoId, nome, candidatas:[...]}] aguardando revisão
/* Busca MANUAL com revisão: coleta candidatas e MOSTRA; não aplica nada
   sozinha (nem EAN). Aplicar = botão na revisão. */
async function buscarImagensImportados(el) {
  if (buscandoImagens) return;
  const u = garantirNfe(usuarioAtual()); if (!u) return;
  const alvos = u.produtos.filter(x => !(x.fotos && x.fotos.length));
  const progresso = el || $('progressoImagens');
  if (!alvos.length) { if (el) { el.innerHTML = '<div class="aviso">Nenhum produto sem foto.</div>' + botoesNfeHTML(u); ligarBotoesNfe(el); } return; }
  buscandoImagens = true; propostasImagem = [];
  let comEan = 0, soNome = 0, semNada = 0;
  try {
    for (let i = 0; i < alvos.length; i++) {
      if (progresso) progresso.innerHTML = `<div class="aviso">🖼 Procurando candidatas… ${i + 1}/${alvos.length} (EAN exato: ${comEan} · só nome/ilustrativa: ${soNome}). Nada é aplicado sem você conferir.</div>`;
      const ean = await buscarImagemPorEan(alvos[i]);
      const candidatas = ean ? [ean] : await buscarCandidatasPorNome(alvos[i]);
      alvos[i].fotoBuscaTentadaEm = new Date().toISOString();
      if (candidatas.length) { propostasImagem.push({ produtoId: alvos[i].id, nome: alvos[i].nome, candidatas }); ean ? comEan++ : soNome++; }
      else semNada++;
    }
  } finally { buscandoImagens = false; }
  salvarDB();
  const destino = el || $('progressoImagens');
  if (destino) { destino.innerHTML = htmlRevisaoImagens(comEan, soNome, semNada) + (el ? botoesNfeHTML(u) : ''); ligarRevisaoImagens(destino); if (el) ligarBotoesNfe(el); }
}
function htmlRevisaoImagens(comEan, soNome, semNada, semImagemNomes) {
  const listaSem = (semImagemNomes && semImagemNomes.length)
    ? `<div class="card" style="margin:10px 0"><strong>Sem imagem encontrada (${semImagemNomes.length})</strong><p class="sub">Ficam sem foto por enquanto — fotografe o produto (Catálogo &gt; Editar &gt; foto) ou use a pasta de imagens do fornecedor:</p><ul class="lista-simples">${semImagemNomes.slice(0, 50).map(n => '<li>' + esc(n) + '</li>').join('')}${semImagemNomes.length > 50 ? '<li>… e mais ' + (semImagemNomes.length - 50) + '</li>' : ''}</ul></div>` : '';
  if (!propostasImagem.length)
    return `<div class="aviso">🖼 Nenhuma candidata encontrada nas fontes livres (${semNada} produto(s) sem foto). Papelaria brasileira quase não está nessas bases — o certo é fotografar: Catálogo &gt; Editar &gt; foto.</div>` + listaSem;
  const linha = pr => `<div class="produto"><div class="info"><strong>${esc(pr.nome)}</strong>
      <div class="meta">${pr.candidatas[0].tipo === 'ean' ? '✅ Código de barras exato — confira e aplique' : '⚠ Só busca por nome (ilustrativa) — só use se for MESMO este produto'}</div>
      <div class="linha" style="flex-wrap:wrap;gap:8px;margin-top:6px">${pr.candidatas.map((c, ci) => `
        <span style="text-align:center"><img loading="lazy" decoding="async" src="${urlFotoSegura(c.url)}" alt="" class="img-ampliavel" data-ampliar="${esc(pr.nome)}" style="width:76px;height:76px;object-fit:cover;border-radius:8px" title="Toque para ver maior"><br>
        <button class="btn sec peq" data-usar-imagem="${pr.produtoId}:${ci}">Usar esta</button></span>`).join('')}
      </div></div></div>`;
  return `<div class="card" style="margin:10px 0"><strong>🖼 Revisar imagens antes de aplicar</strong>
    <p class="sub">${comEan} por código de barras exato · ${soNome} só por nome (ilustrativa, confira uma a uma) · ${semNada} sem candidata. Toque na foto para ver maior. Nada entra sem você tocar em "Usar esta".</p>
    ${comEan ? `<p><button class="btn" id="btnAplicarEanImagens">Aplicar as ${comEan} de código de barras exato</button></p>` : ''}
    <div id="listaRevisaoImagens">${propostasImagem.map(linha).join('')}</div></div>` + listaSem;
}
function ligarRevisaoImagens(el) {
  const u = usuarioAtual(); if (!u || !el) return;
  el.querySelectorAll('[data-usar-imagem]').forEach(b => b.onclick = () => {
    const [id, ci] = b.dataset.usarImagem.split(':');
    const pr = propostasImagem.find(x => x.produtoId === id);
    const prod = u.produtos.find(x => x.id === id);
    if (pr && prod && aplicarImagemRevisada(prod, pr.candidatas[+ci])) {
      propostasImagem = propostasImagem.filter(x => x.produtoId !== id);
      salvarDB(); renderizarCatalogo();
      b.closest('.produto').innerHTML = '<div class="info">✅ Foto aplicada em <strong>' + esc(prod.nome) + '</strong>. Errada? Catálogo &gt; "Remover foto da internet".</div>';
    }
  });
  const btnEan = el.querySelector('#btnAplicarEanImagens');
  if (btnEan) btnEan.onclick = () => {
    let n = 0;
    propostasImagem.filter(pr => pr.candidatas[0].tipo === 'ean').forEach(pr => {
      const prod = u.produtos.find(x => x.id === pr.produtoId);
      if (prod && aplicarImagemRevisada(prod, pr.candidatas[0])) n++;
    });
    propostasImagem = propostasImagem.filter(pr => pr.candidatas[0].tipo !== 'ean');
    salvarDB(); renderizarCatalogo();
    btnEan.textContent = '✅ ' + n + ' foto(s) de EAN aplicadas'; btnEan.disabled = true;
  };
}
/* Remoção em massa das fotos erradas (Ajustes) — só automáticas. */
function acaoRemoverImagensAutomaticas() {
  const u = usuarioAtual(); if (!u) return;
  const n = contarFotosAutomaticas(u);
  const el = $('msgImagensAjustes');
  if (!n) { if (el) el.innerHTML = '<div class="aviso">Nenhuma imagem automática/da internet para remover. Fotos tiradas por você ficam.</div>'; return; }
  if (!confirm('Remover as imagens automáticas (da internet) de ' + n + ' produto(s)?\n\nFoto tirada por você (câmera/galeria) NÃO é apagada. Os produtos ficam sem foto, prontos para fotografar ou revisar candidatas.')) return;
  const r = removerImagensAutomaticas(u);
  salvarDB(); renderizarCatalogo(); atualizarCardImagensAjustes();
  if (el) el.innerHTML = '<div class="ok">🧹 Removidas imagens automáticas de ' + r.produtos + ' produto(s) (' + r.fotos + ' foto(s)). Fotos manuais preservadas.</div>';
}
function atualizarCardImagensAjustes() {
  const u = usuarioAtual(); const el = $('qtdImagensAutomaticas'); if (!u || !el) return;
  const n = contarFotosAutomaticas(u);
  const semFoto = u.produtos.filter(p => !(p.fotos && p.fotos.length)).length;
  el.textContent = n + ' produto(s) com imagem automática/da internet · ' + semFoto + ' sem foto.';
}
/* ---------- pasta de imagens (ideia do Marco) ----------
   Arquivo nomeado pelo código de barras (789....jpg) ou pelo nome do
   produto (caneta cis azul.jpg). Casa, mostra PRÉVIA e só aplica após
   confirmação. Só produto sem foto ou só com foto da internet recebe;
   foto manual (data:) nunca é trocada. Redimensiona p/ 800px (reduzirImagem). */
function normalizarNomeImagem(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}
function tokensNomeImagem(s) {
  const parar = new Set(['de','da','do','com','sem','para','cx','pct','un','und','c','pote','conj','ct','sort','sortidas','cores']);
  return normalizarNomeImagem(s).split(' ').filter(w => w && !parar.has(w) && !/^\d+$/.test(w));
}
function codigoArquivoImagem(nomeArquivo) {
  const base = String(nomeArquivo || '').split(/[\\/]/).pop();
  const runs = base.match(/\d{8,14}/g) || [];
  return runs.length ? runs.sort((a, b) => b.length - a.length)[0] : '';
}
function produtoAceitaFotoPasta(p) {
  return !(p.fotos || []).some(f => !fotoEhAutomatica(f)); // sem foto ou só automática
}
/* arquivos: [{name}] (File ou objeto de teste). Retorna grupos por produto. */
function casarImagensPasta(arquivos, produtos) {
  const grupos = new Map(), semCasamento = [], ignorados = [];
  const porCodigo = new Map();
  (produtos || []).forEach(p => {
    const cod = String(p.codigo || '').replace(/\D/g, '');
    if (/^\d{8,14}$/.test(cod)) { if (!porCodigo.has(cod)) porCodigo.set(cod, []); porCodigo.get(cod).push(p); }
  });
  for (const arq of arquivos || []) {
    const nomeArq = String((arq && (arq.webkitRelativePath || arq.name)) || '');
    const base = nomeArq.split(/[\\/]/).pop();
    if (!/\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(base) && !/^image\//.test((arq && arq.type) || '')) {
      ignorados.push({ arquivo: base, motivo: 'não é imagem' }); continue;
    }
    let prod = null, tipo = '';
    const cod = codigoArquivoImagem(base);
    const codFornArq = (base.match(/\d{3,7}/g) || []).sort((a,b)=>b.length-a.length)[0] || '';
    if (!cod && codFornArq) {
      const candsF = (produtos || []).filter(p => {
        const cf = String(p.codigoFornecedor || ((p.descricao || '').match(/cód\. fornecedor\s*(\S+)/) || [])[1] || '').replace(/\D/g,'');
        return cf && cf.replace(/^0+/,'') === codFornArq.replace(/^0+/,'');
      });
      if (candsF.length === 1) { prod = candsF[0]; tipo = 'fornecedor'; }
      else if (candsF.length > 1) { ignorados.push({ arquivo: base, motivo: 'código do fornecedor repetido em ' + candsF.length + ' produtos' }); continue; }
    }
    if (!prod && cod && porCodigo.has(cod)) {
      const cands = porCodigo.get(cod);
      if (cands.length > 1) { ignorados.push({ arquivo: base, motivo: 'código de barras repetido em ' + cands.length + ' produtos — confira o cadastro' }); continue; }
      prod = cands[0]; tipo = 'codigo';
    } else if (!prod) {
      const nomeNorm = normalizarNomeImagem(base);
      const exatos = (produtos || []).filter(p => normalizarNomeImagem(p.nome) === nomeNorm);
      if (exatos.length === 1) { prod = exatos[0]; tipo = 'nome'; }
      else if (exatos.length > 1) { ignorados.push({ arquivo: base, motivo: 'nome igual em ' + exatos.length + ' produtos' }); continue; }
      else {
        const toks = tokensNomeImagem(base);
        if (toks.length >= 2) {
          let melhor = null, melhorScore = 0, segundo = 0;
          (produtos || []).forEach(p => {
            const pt = new Set(tokensNomeImagem(p.nome));
            const comuns = toks.filter(t => pt.has(t)).length;
            const score = comuns >= 2 ? comuns / Math.min(toks.length, pt.size) : 0;
            if (score > melhorScore) { segundo = melhorScore; melhorScore = score; melhor = p; }
            else if (score > segundo) segundo = score;
          });
          if (melhor && melhorScore >= 1 && melhorScore > segundo) { prod = melhor; tipo = 'nome-aproximado'; }
        }
      }
    }
    if (!prod) { semCasamento.push(base); continue; }
    if (!produtoAceitaFotoPasta(prod)) { ignorados.push({ arquivo: base, motivo: '"' + prod.nome + '" já tem foto sua — não troco' }); continue; }
    if (!grupos.has(prod.id)) grupos.set(prod.id, { produtoId: prod.id, nome: prod.nome, tipo, substituiAutomatica: (prod.fotos || []).length > 0, arquivos: [] });
    const g = grupos.get(prod.id);
    if (tipo === 'codigo') g.tipo = 'codigo';
    g.arquivos.push(arq);
  }
  return { grupos: [...grupos.values()], semCasamento, ignorados };
}
/* Aplica dataURLs já redimensionadas. Nunca toca foto manual. */
function aplicarImagensPasta(u, itens) { // itens: [{produtoId, dataUrls:[...]}]
  let aplicados = 0, fotos = 0;
  for (const it of itens || []) {
    const p = (u.produtos || []).find(x => x.id === it.produtoId);
    if (!p || !produtoAceitaFotoPasta(p)) continue;
    const urls = (it.dataUrls || []).filter(x => /^data:image\//.test(x || ''));
    if (!urls.length) continue;
    p.fotos = urls; // sem limite de fotos
    delete p.fotoFonte; delete p.fotoBuscaTentadaEm;
    p.fotoPastaEm = new Date().toISOString();
    aplicados++; fotos += p.fotos.length;
  }
  return { aplicados, fotos };
}
let previaPastaImagens = null;
async function selecionarImagensPasta(fileList) {
  const u = usuarioAtual(); const el = $('msgImagensAjustes'); if (!u || !el) return;
  const arquivos = [...(fileList || [])];
  if (!arquivos.length) return;
  const r = casarImagensPasta(arquivos, u.produtos);
  previaPastaImagens = r;
  const rotulo = { 'codigo': '✅ código de barras exato', 'nome': '✅ nome igual ao produto', 'nome-aproximado': '⚠ nome parecido — confira a foto', 'fornecedor': '✅ código do fornecedor (ex.: Reval)' };
  const linha = (g, i) => `<div class="produto"><div class="info">
      <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" data-pasta-grupo="${i}" ${g.tipo === 'nome-aproximado' ? '' : 'checked'} style="margin-top:4px">
      <span><strong>${esc(g.nome)}</strong><div class="meta">${rotulo[g.tipo]}${g.substituiAutomatica ? ' · substitui a foto da internet' : ''} · ${g.arquivos.length} arquivo(s)</div></span></label>
      <div class="linha" style="flex-wrap:wrap;gap:8px;margin-top:6px">${g.arquivos.map(a => `<span style="text-align:center"><img loading="lazy" decoding="async" src="${urlFotoSegura(URL.createObjectURL(a))}" alt="" class="img-ampliavel" data-ampliar="${esc(g.nome)}" style="width:76px;height:76px;object-fit:cover;border-radius:8px" title="Toque para ver maior"><br><span class="meta">${esc(String(a.name || '').split(/[\\/]/).pop())}</span></span>`).join('')}</div>
    </div></div>`;
  el.innerHTML = `<div class="card" style="margin:10px 0"><strong>📁 Prévia da pasta de imagens — confira antes de aplicar</strong>
    <p class="sub">${arquivos.length} arquivo(s) · ${r.grupos.length} produto(s) casado(s) · ${r.semCasamento.length} sem casamento · ${r.ignorados.length} ignorado(s). Toque na foto para ver maior. Desmarque o que estiver errado; nome parecido já vem desmarcado.</p>
    ${r.grupos.length ? `<p style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="btnAplicarPastaImagens">✅ Aplicar imagens marcadas</button><button class="btn sec" id="btnCancelarPastaImagens">Cancelar</button></p><div>${r.grupos.map(linha).join('')}</div>` : '<p class="sub">Nenhum arquivo casou. Nomeie pelo código de barras (ex.: 7891234567890.jpg) ou pelo nome exato do produto e tente de novo.</p>'}
    ${r.semCasamento.length ? `<p class="sub"><strong>Sem casamento</strong> (renomeie pelo código de barras ou nome do produto): ${r.semCasamento.slice(0, 20).map(esc).join(' · ')}${r.semCasamento.length > 20 ? ' · …e mais ' + (r.semCasamento.length - 20) : ''}</p>` : ''}
    ${r.ignorados.length ? `<p class="sub"><strong>Ignorados:</strong> ${r.ignorados.slice(0, 20).map(x => esc(x.arquivo) + ' (' + esc(x.motivo) + ')').join(' · ')}</p>` : ''}
    </div>`;
  const bc = $('btnCancelarPastaImagens'); if (bc) bc.onclick = () => { previaPastaImagens = null; el.innerHTML = ''; };
  const ba = $('btnAplicarPastaImagens'); if (ba) ba.onclick = aplicarPreviaPastaImagens;
}
async function aplicarPreviaPastaImagens() {
  const u = usuarioAtual(); const el = $('msgImagensAjustes');
  if (!u || !el || !previaPastaImagens) return;
  const marcados = [...el.querySelectorAll('[data-pasta-grupo]:checked')].map(c => previaPastaImagens.grupos[+c.dataset.pastaGrupo]).filter(Boolean);
  if (!marcados.length) return alert('Nenhum produto marcado. Marque os que estão certos ou toque em Cancelar.');
  const totalArq = marcados.reduce((s, g) => s + g.arquivos.length, 0);
  const itens = []; let feitos = 0, falhas = 0;
  for (const g of marcados) {
    const dataUrls = [];
    for (const arq of g.arquivos) {
      el.querySelector('#btnAplicarPastaImagens').textContent = 'Redimensionando… ' + (++feitos) + '/' + totalArq;
      const d = await reduzirImagem(arq, 800);
      if (d) dataUrls.push(d); else falhas++;
    }
    if (dataUrls.length) itens.push({ produtoId: g.produtoId, dataUrls });
  }
  const r = aplicarImagensPasta(u, itens);
  previaPastaImagens = null;
  salvarDB(); renderizarCatalogo(); atualizarCardImagensAjustes();
  el.innerHTML = '<div class="ok">📁 Pronto: ' + r.fotos + ' imagem(ns) aplicada(s) em ' + r.aplicados + ' produto(s), redimensionadas no aparelho.' + (falhas ? ' ' + falhas + ' arquivo(s) não abriram (formato não suportado, ex.: HEIC — converta para JPG).' : '') + ' Foto sua nunca é trocada por esta função.</div>';
}
function garantirNfe(u) { if (!Array.isArray(u.nfeImportadas)) u.nfeImportadas = []; if (!('ultimaImportacaoNfe' in u)) u.ultimaImportacaoNfe = null; return u; }
function botoesNfeHTML(u) {
  garantirNfe(u);
  const ult = u.ultimaImportacaoNfe;
  const importados = u.produtos.filter(x => (x.descricao || '').startsWith('Importado NF-e'));
  const semFoto = importados.filter(x => !(x.fotos && x.fotos.length)).length;
  return `${importados.length ? `<div class="card" style="margin:10px 0">
      <strong>Preço de venda dos importados</strong>
      <p class="sub">Porcentagem sobre o custo (ex.: 40 = custo + 40%), arredondado p/ ,90. Aplica em todos de uma vez; valor manual por produto na lista abaixo vence.</p>
      <p style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <input id="margemNfeMassa" type="number" min="0" step="1" value="${margemRevenda(u)}" style="width:90px"> <span>%</span>
        <button class="btn" id="btnAplicarMargemNfe">Aplicar % em todos (${importados.length})</button>
        ${semFoto ? `<button class="btn sec" id="btnImagensNfe">🖼 Procurar fotos pelo código de barras (${semFoto} sem foto)</button>` : ''}
        ${contarFotosAutomaticas(u) ? `<button class="btn sec" id="btnRemoverImagensAuto">🧹 Remover imagens automáticas (${contarFotosAutomaticas(u)})</button>` : ''}
      </p>
      <details><summary>Ajustar preço manual por produto</summary>
      <table><tr><th>Produto</th><th>Custo un. (pacote)</th><th>% só neste</th><th></th><th>Preço venda manual (R$/un. no pacote)</th><th></th></tr>
      ${importados.map(x=>`<tr><td>${esc(x.nome)}${x.fotoFonte?`<div class="meta">Foto: ${esc(x.fotoFonte)}</div>`:''}</td><td>${ehProdutoMedida(x) && medidaPrecoDe(x) === 'un' ? BRLMedida(custoMedidaDe(x)) + '/un' : BRL(x.custo)}${ehProdutoMetro(x) || x.sugestaoMetro ? `<div class="meta">rolo ${formatarQtd(comprimentoRoloDe(x), 'm')} · custo ${BRL(custoMetroDe(x))}/m${precoMetroDe(x) > 0 ? ' · venda ' + BRL(precoMetroDe(x)) + '/m' : ' · falta preço/metro'}</div>` : ''}${(x.unidadesPacote||1)>1?`<div class="meta">pacote c/${x.unidadesPacote}: ${BRL(x.custoPacote||(ehProdutoMedida(x)&&medidaPrecoDe(x)==='un'?x.custo:x.custo*x.unidadesPacote))} · venda pacote ${BRL(x.precoPacote||(ehProdutoMedida(x)&&medidaPrecoDe(x)==='un'?x.preco:0))}</div>`:''}</td><td><input type="number" min="0" step="1" value="${x.margemPct != null ? x.margemPct : margemRevenda(u)}" id="pctProduto-${x.id}" style="width:70px"> %</td><td><button class="btn sec peq" data-pct-produto="${x.id}">Aplicar %</button></td><td><input type="number" min="0" step="0.01" value="${(ehProdutoMedida(x) && medidaPrecoDe(x) === 'un' ? precoMedidaDe(x) : (+x.preco||0)).toFixed(2)}" id="precoManual-${x.id}" style="width:110px"></td><td><button class="btn sec peq" data-preco-manual="${x.id}">Salvar</button></td></tr>`).join('')}
      </table></details>
    </div>` : ''}
  <p style="display:flex;gap:8px;flex-wrap:wrap">
    ${ult ? `<button class="btn sec" id="btnDesfazerNfe">Desfazer última importação (NF-e ${esc(ult.notas.map(n=>n.numero).join(', '))})</button>` : ''}
    ${importados.some(x=>detectarUnidadesPacote(x.nome)>1 && (x.unidadesPacote||1)===1) ? `<button class="btn sec" id="btnConverterPacotesNfe">Converter pacotes já importados p/ unidade (CX/12, POTE-24…)</button>` : ''}
    ${importados.length ? `<button class="btn sec" id="btnZerarEstoqueNfe">Zerar estoque dos ${importados.length} produtos importados de NF-e (teste)</button>` : ''}
  </p>`;
}
function ligarBotoesNfe(el) {
  const bd = $('btnDesfazerNfe'); if (bd) bd.onclick = () => desfazerUltimaImportacaoNfe(el);
  const bz = $('btnZerarEstoqueNfe'); if (bz) bz.onclick = () => zerarEstoqueImportadoNfe(el);
  const bp = $('btnConverterPacotesNfe'); if (bp) bp.onclick = () => converterPacotesImportados(el);
  const bm = $('btnAplicarMargemNfe'); if (bm) bm.onclick = () => aplicarMargemImportados(el);
  const bi = $('btnImagensNfe'); if (bi) bi.onclick = () => buscarFotosPorEan(el);
  const brm = $('btnRemoverImagensAuto'); if (brm) brm.onclick = acaoRemoverImagensAutomaticas;
  el.querySelectorAll('[data-preco-manual]').forEach(b => b.onclick = () => salvarPrecoManualNfe(b.dataset.precoManual, ($('precoManual-' + b.dataset.precoManual) || {}).value, el));
  el.querySelectorAll('[data-pct-produto]').forEach(b => b.onclick = () => aplicarPctProdutoNfe(b.dataset.pctProduto, ($('pctProduto-' + b.dataset.pctProduto) || {}).value, el));
}
function desfazerUltimaImportacaoNfe(el) {
  const u = garantirNfe(usuarioAtual()); const ult = u.ultimaImportacaoNfe;
  if (!ult) return;
  if (!confirm('Desfazer a última importação (NF-e ' + ult.notas.map(n=>n.numero).join(', ') + ')? O estoque somado será retirado e os produtos criados por ela, removidos.')) return;
  let removidos = 0, ajustados = 0;
  for (const m of [...ult.movimentos].reverse()) {
    const prod = u.produtos.find(x => x.id === m.produtoId);
    if (!prod) continue;
    if (m.criado && !u.vendas.some(v => v.produtoId === prod.id || (Array.isArray(v.itens) && v.itens.some(it => it.produtoId === prod.id)))) {
      registrarMovimentacaoEstoque(u, prod, -(prod.estoque || 0), 'ajuste', 'Desfazer importação de NF-e (produto removido)', 'desfazer NF-e', null, prod.estoque || 0, 0);
      u.produtos = u.produtos.filter(x => x.id !== prod.id); removidos++;
    } else if (m.soCadastro) {
      if (m.custoAnterior != null) prod.custo = m.custoAnterior; ajustados++;
    } else {
      alterarEstoque(u, prod, -Math.min(m.qtd, prod.estoque || 0), 'ajuste', 'Desfazer importação de NF-e', 'desfazer NF-e');
      if (m.custoAnterior != null) prod.custo = m.custoAnterior; ajustados++;
    }
  }
  const chaves = new Set(ult.notas.map(n => n.chave));
  /* Duplicatas da nota ainda a confirmar saem junto; confirmada/paga
     não são apagadas sem aviso e ignorada fica (valor desconsiderado,
     não volta nem reimportando). */
  const contasAntes = contasPagarDe(u).length;
  u.contasPagar = contasPagarDe(u).filter(c => !(c.origem === 'nfe' && chaves.has(c.origemChaveNfe) && situacaoConta(c) === 'a-confirmar'));
  const contasRemovidas = contasAntes - u.contasPagar.length;
  const contasMantidas = u.contasPagar.filter(c => c.origem === 'nfe' && chaves.has(c.origemChaveNfe)).length;
  u.nfeImportadas = u.nfeImportadas.filter(n => !chaves.has(n.chave));
  u.ultimaImportacaoNfe = null;
  salvarDB(); renderizarCatalogo();
  el.innerHTML = `<div class="ok">Importação desfeita: ${removidos} produto(s) removido(s), ${ajustados} estoque(s) ajustado(s)${contasRemovidas ? ', ' + contasRemovidas + ' conta(s) a confirmar da nota removida(s)' : ''}${contasMantidas ? '. ' + contasMantidas + ' conta(s) da nota já confirmada(s)/paga(s)/ignorada(s) foram mantidas' : ''}. A nota pode ser importada de novo, uma vez.</div>` + botoesNfeHTML(u);
  ligarBotoesNfe(el);
}
function zerarEstoqueImportadoNfe(el) {
  const u = garantirNfe(usuarioAtual());
  const importados = u.produtos.filter(x => (x.descricao || '').startsWith('Importado NF-e'));
  if (!importados.length) return;
  if (!confirm('Zerar o estoque de ' + importados.length + ' produto(s) importados de NF-e? Use só para limpar teste duplicado. Depois importe a nota uma única vez para somar o estoque certo.')) return;
  importados.forEach(x => alterarEstoque(u, x, -(x.estoque || 0), 'ajuste', 'Zerar estoque dos importados de NF-e (limpeza de teste)', 'zerar NF-e'));
  salvarDB(); renderizarCatalogo();
  el.innerHTML = `<div class="ok">Estoque zerado em ${importados.length} produto(s) importados. Agora selecione o XML da nota e importe uma única vez.</div>` + botoesNfeHTML(u);
  ligarBotoesNfe(el);
}
function converterPacotesImportados(el) {
  const u = garantirNfe(usuarioAtual());
  const alvos = u.produtos.filter(x => (x.descricao || '').startsWith('Importado NF-e') && !detectarRoloMetro(x.nome, x.unidadeNota) && detectarUnidadesPacote(x.nome) > 1 && (x.unidadesPacote || 1) === 1);
  if (!alvos.length) return;
  if (!confirm('Converter ' + alvos.length + ' produto(s) de pacote para unidade?\nEx.: caixa c/12 a R$ 39,90 vira custo R$ 3,33/un., estoque ×12 e preço por unidade.\nO estoque atual será tratado como nº de pacotes.')) return;
  alvos.forEach(x => {
    const un = detectarUnidadesPacote(x.nome);
    x.unidadesPacote = un; x.custoPacote = x.custo; x.custo = custoUnitario(x.custoPacote, un);
    const antesConv = x.estoque || 0;
    x.estoque = antesConv * un;
    registrarMovimentacaoEstoque(u, x, x.estoque - antesConv, 'ajuste', 'Conversão de pacote para unidade (c/' + un + ')', 'conversão NF-e', null, antesConv, x.estoque);
    const pct = x.margemPct != null ? x.margemPct : margemRevenda(u);
    x.preco = precoSugerido(x.custo, pct); x.precoPacote = precoSugerido(x.custoPacote, pct);
    x.categoria = detectarCategoria(x.nome); x.pacoteConvertido = true; x.sugestaoPacote = false; x.avisoCorrecaoMedida = ''; normalizarProdutoMetro(x); /* v46: já vira medida un c/N */
  });
  salvarDB(); renderizarCatalogo();
  el.innerHTML = `<div class="ok">${alvos.length} produto(s) convertidos: preço principal por unidade, embalagem/caixa c/N ao lado no catálogo e estoque em unidades.</div>` + botoesNfeHTML(u);
  ligarBotoesNfe(el);
}
/* Leitor de .zip mínimo (sem biblioteca): lê o diretório central,
   aceita entradas stored (0) e deflate (8, via DecompressionStream).
   Usado para importar várias notas (.xml) e o ZIP oficial de imagens
   da Reval (arquivos nomeados pelo código Reval do produto). */
async function lerEntradasDoZip(buffer, aceitaNome, limiteBytes, rotuloLimite) {
  const bytes = new Uint8Array(buffer);
  const dv = new DataView(buffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0 && i >= bytes.length - 22 - 65536; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('arquivo .zip inválido ou corrompido');
  const totalEntradas = dv.getUint16(eocd + 10, true);
  let pos = dv.getUint32(eocd + 16, true);
  if (totalEntradas > 500) throw new Error('zip com arquivos demais (máx. 500)');
  const dec = new TextDecoder('utf-8');
  const entradas = [];
  let tamanhoTotal = 0;
  for (let k = 0; k < totalEntradas; k++) {
    if (dv.getUint32(pos, true) !== 0x02014b50) throw new Error('zip corrompido (diretório central)');
    const metodo = dv.getUint16(pos + 10, true);
    const tamComp = dv.getUint32(pos + 20, true);
    const tamOrig = dv.getUint32(pos + 24, true);
    const tamNome = dv.getUint16(pos + 28, true);
    const tamExtra = dv.getUint16(pos + 30, true);
    const tamComent = dv.getUint16(pos + 32, true);
    const offsetLocal = dv.getUint32(pos + 42, true);
    const nome = dec.decode(bytes.slice(pos + 46, pos + 46 + tamNome));
    pos += 46 + tamNome + tamExtra + tamComent;
    if (nome.startsWith('__MACOSX/') || nome.endsWith('/') || !aceitaNome(nome)) continue;
    tamanhoTotal += tamOrig;
    if (tamanhoTotal > limiteBytes) throw new Error('zip grande demais (máx. ' + rotuloLimite + ')');
    if (dv.getUint32(offsetLocal, true) !== 0x04034b50) throw new Error('zip corrompido (arquivo ' + nome + ')');
    const inicioDados = offsetLocal + 30 + dv.getUint16(offsetLocal + 26, true) + dv.getUint16(offsetLocal + 28, true);
    const dadosComp = bytes.slice(inicioDados, inicioDados + tamComp);
    let dados;
    if (metodo === 0) dados = dadosComp;
    else if (metodo === 8) {
      if (typeof DecompressionStream === 'undefined') throw new Error('este navegador não consegue abrir .zip — descompacte o zip e selecione os arquivos da pasta');
      const fluxo = new Blob([dadosComp]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      dados = new Uint8Array(await new Response(fluxo).arrayBuffer());
    } else throw new Error('zip com compressão não suportada (método ' + metodo + ') — descompacte e selecione os arquivos');
    entradas.push({ nome: nome.split('/').pop(), caminho: nome, dados });
  }
  return entradas;
}
async function lerXmlsDoZip(buffer) {
  const dec = new TextDecoder('utf-8');
  const entradas = await lerEntradasDoZip(buffer, nome => /\.xml$/i.test(nome), 50 * 1024 * 1024, '50 MB de XML');
  if (!entradas.length) throw new Error('nenhum XML de nota dentro do zip');
  return entradas.map(e => ({ nome: e.nome, texto: dec.decode(e.dados) }));
}
const TIPOS_IMAGEM_ZIP = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif' };
/* ZIP de imagens do fornecedor (ex.: download oficial da Reval, arquivos
   nomeados pelo código Reval). Devolve File[] para a MESMA prévia da
   pasta de imagens: casa por código do fornecedor/EAN/nome, mostra a
   prévia e só aplica com confirmação; foto própria nunca é trocada. */
async function lerImagensDoZip(buffer) {
  const entradas = await lerEntradasDoZip(buffer,
    nome => /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(nome),
    100 * 1024 * 1024, '100 MB de imagens');
  if (!entradas.length) throw new Error('nenhuma imagem (JPG/PNG/WEBP) dentro do zip');
  return entradas.map(e => {
    const ext = (e.nome.split('.').pop() || '').toLowerCase();
    const tipo = TIPOS_IMAGEM_ZIP[ext] || 'image/jpeg';
    if (typeof File !== 'undefined') return new File([e.dados], e.nome, { type: tipo });
    const blob = new Blob([e.dados], { type: tipo });
    try { blob.name = e.nome; } catch (err) {}
    return blob;
  });
}
async function selecionarZipImagens(arquivo) {
  const el = $('msgImagensAjustes'); if (!arquivo || !el) return;
  el.innerHTML = '<div class="aviso">📦 Abrindo o ZIP de imagens…</div>';
  try {
    const imagens = await lerImagensDoZip(await arquivo.arrayBuffer());
    await selecionarImagensPasta(imagens);
  } catch (e) {
    el.innerHTML = '<div class="erro">Não consegui abrir esse ZIP: ' + esc(e.message) + '. Confira se é o ZIP de imagens do fornecedor (ex.: download oficial da Reval) ou descompacte e use “Escolher pasta de imagens”.</div>';
  }
}
async function importarNfe(arquivos, opcoes) {
  const incluirBloqueadas = !!(opcoes && opcoes.incluirBloqueadas); /* v53: só com confirmação explícita separada */
  const el = $('resultadoNfe'); const u = garantirNfe(usuarioAtual());
  el.innerHTML = '<div class="aviso">Lendo nota(s)…</div>'; // limpa mensagens antigas
  const lidas = [], erros = [];
  for (const arq of [...arquivos]) {
    try {
      if (/\.zip$/i.test(arq.name) || arq.type === 'application/zip') {
        for (const xml of await lerXmlsDoZip(await arq.arrayBuffer())) {
          try { lidas.push({ arquivo: arq.name + '/' + xml.nome, ...parseNfe(xml.texto) }); }
          catch (e) { erros.push(xml.nome + ': ' + e.message); }
        }
      } else {
        const nota = /\.pdf$/i.test(arq.name) || arq.type === 'application/pdf' ? await parseNfePdf(arq) : parseNfe(await arq.text());
        lidas.push({ arquivo: arq.name, ...nota });
      }
    } catch (e) { erros.push(arq.name + ': ' + e.message); }
  }
  /* Lote: sempre da nota mais antiga para a mais nova, para o custo
     final de cada produto ser o da nota MAIS NOVA. */
  lidas.sort((a, b) => String(a.emissao || '').localeCompare(String(b.emissao || '')));
  const registroPorChave = new Map(u.nfeImportadas.map(n => [n.chave, n]));
  const vistas = new Set(), notas = [], duplicadas = [];
  for (const n of lidas) {
    const reg = registroPorChave.get(n.chave);
    if (vistas.has(n.chave) || (reg && reg.modo !== 'cadastro')) duplicadas.push(n);
    else { vistas.add(n.chave); n.jaCadastradaSemEstoque = !!(reg && reg.modo === 'cadastro'); notas.push(n); }
  }
  /* v53: devolução/cancelada/denegada ficam FORA da prévia e da
     importação por padrão; no lote as demais importam normalmente. */
  const bloqueadas = notas.filter(n => n.bloqueada);
  const notasImportaveis = incluirBloqueadas ? notas : notas.filter(n => !n.bloqueada);
  const avisoBloqueadas = bloqueadas.length
    ? bloqueadas.map(n => `<div class="erro">⛔ NF-e ${esc(n.numero)} (${esc(n.fornecedor)}): ${esc(n.motivoBloqueio || 'nota bloqueada')}. ${incluirBloqueadas ? '<strong>Incluída porque você confirmou explicitamente abaixo — confira estoque e duplicatas antes de importar.</strong>' : 'Ela <strong>não</strong> entra nesta importação (sem somar estoque, sem duplicata).'}</div>`).join('') +
      (incluirBloqueadas ? '' : `<p><label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="nfeConfirmarBloqueadas" style="width:auto;margin-top:3px"> <span><strong>Importar mesmo assim</strong> a(s) nota(s) bloqueada(s) acima — sei que é devolução/cancelada e quero somar estoque/criar duplicata dela(s).</span></label></p>`)
    : '';
  const avisoFinalidade = notasImportaveis.filter(n => n.avisoNota)
    .map(n => `<div class="aviso">⚠️ NF-e ${esc(n.numero)}: ${esc(n.avisoNota)}.</div>`).join('');
  const ligarConfirmacaoBloqueadas = () => {
    const cx = $('nfeConfirmarBloqueadas');
    if (cx) cx.onchange = () => { if (cx.checked) importarNfe(arquivos, { incluirBloqueadas: true }); };
  };
  const itens = notasImportaveis.flatMap(n => n.itens.map(it => ({ ...it, chaveNota: n.chave, numeroNota: n.numero, emissaoNota: n.emissao })));
  const avisoDup = duplicadas.length
    ? `<div class="aviso">⚠️ ${duplicadas.length === 1 ? 'Esta nota já foi importada' : duplicadas.length + ' notas já importadas'} (NF-e ${esc([...new Set(duplicadas.map(n=>n.numero))].join(', '))}) — bloqueado para não somar o estoque de novo. Se o estoque ficou multiplicado em teste, use "Zerar estoque" abaixo e importe uma única vez.</div>` : '';
  if (!itens.length) {
    el.innerHTML = avisoDup + avisoBloqueadas + (erros.length ? `<div class="erro">${esc(erros.join(' '))}</div>` : '') + botoesNfeHTML(u);
    ligarBotoesNfe(el); ligarConfirmacaoBloqueadas(); return;
  }
  el.innerHTML = avisoDup + avisoBloqueadas + avisoFinalidade +
    notasImportaveis.map(n => `<div class="ok">NF-e ${esc(n.numero)} · ${esc(n.fornecedor)} · ${n.itens.length} itens · total ${BRL(n.total)}${n.viaPdf ? ' · <strong>lida do PDF (DANFE): confira item a item — PDF não traz código de barras; o XML importa exato</strong>' : ''}</div>`).join('') +
    (() => {
      const hojeRef = hojeISO();
      const classesDup = notasImportaveis.map(n => classificarDuplicatasNfe(u, n, hojeRef));
      const futuras = classesDup.flatMap(c => c.novas);
      const jaExistentes = classesDup.flatMap(c => c.jaExistentes);
      const vencidas = classesDup.flatMap(c => c.vencidas);
      const chavesDe = (codigo, alt, cprod, forn, nome) => [
        codigo ? 'ean:' + codigo : '', alt ? 'ean:' + alt : '',
        cprod ? 'cprod:' + nomeNormalizado(forn) + '|' + cprod : '',
        nome ? 'nome:' + nomeNormalizado(nome) : ''].filter(Boolean);
      const chavesVistas = new Set(u.produtos.flatMap(p =>
        chavesDe(p.codigo, p.codigoAlternativo, p.codigoFornecedor, p.fornecedor, p.nome)));
      let novosPrev = 0, atualizadosPrev = 0;
      for (const it of itens) {
        const chaves = chavesDe(it.codigo, it.codigoAlternativo, it.codigoFornecedor, it.fornecedor, it.nome);
        if (chaves.some(ch => chavesVistas.has(ch))) atualizadosPrev++; else novosPrev++;
        chaves.forEach(ch => chavesVistas.add(ch));
      }
      const semGtin = itens.filter(it => it.semGtin);
      const nomesPorEan = new Map();
      for (const it of itens) {
        if (!it.codigo) continue;
        if (!nomesPorEan.has(it.codigo)) nomesPorEan.set(it.codigo, new Map());
        nomesPorEan.get(it.codigo).set(nomeNormalizado(it.nome), it.nome);
      }
      const conflitos = [...nomesPorEan.entries()].filter(([, nomes]) => nomes.size > 1);
      return (semGtin.length ? `<div class="aviso">⚠️ ${semGtin.length} produto(s) sem código de barras na nota (SEM GTIN): ${semGtin.map(it => esc(it.nome)).join(' · ')} — cadastrado(s) sem código de barras, sem duplicar (reconhecido pelo código do fornecedor/nome).</div>` : '') +
      (conflitos.length ? `<div class="aviso">⚠️ Mesmo código de barras com nomes diferentes (vira um produto só, com o nome da nota mais nova — confira): ${conflitos.map(([ean, nomes]) => ean + ': ' + [...nomes.values()].map(esc).join(' / ')).join(' · ')}</div>` : '') +
      `<div class="ok">📦 Lote: ${notasImportaveis.length} nota(s) em ordem da mais antiga para a mais nova (o custo final é o da nota mais nova) · ${novosPrev} produto(s) novo(s) · ${atualizadosPrev} produto(s) atualizado(s) · ${futuras.length} duplicata(s) futura(s) nova(s) entrarão como contas a confirmar · ${jaExistentes.length} duplicata(s) já existente(s), não serão duplicadas · ${vencidas.length} duplicata(s) já vencida(s) desconsiderada(s) (consideradas já pagas, não criam conta).</div>` +
      notasImportaveis.filter(n => n.jaCadastradaSemEstoque).map(n => `<div class="aviso">ℹ️ NF-e ${esc(n.numero)} já foi importada antes <strong>só para cadastrar produtos (sem somar estoque)</strong>. Importar agora sem marcar &quot;só cadastrar&quot; soma o estoque dela uma vez; marcando, só atualiza o custo de novo.</div>`).join('') +
      notasImportaveis.map(n => {
        const classe = classificarDuplicatasNfe(u, n, hojeRef);
        const fut = classe.novas, ja = classe.jaExistentes, venc = classe.vencidas;
        if (!fut.length && !ja.length && !venc.length) return `<div class="ok">NF-e ${esc(n.numero)} sem duplicata${n.viaPdf ? ' lida do PDF (duplicata só é lida do XML)' : ' (à vista)'} — nenhuma conta a pagar será criada.</div>`;
        return `<div class="aviso">💳 NF-e ${esc(n.numero)}: ${fut.length ? fut.length + ' duplicata(s) nova(s) a vencer (' + fut.map(d => 'duplicata ' + esc(d.numero || '') + ' · ' + BRL(d.valor) + ' · vencimento ' + formatarDataBR(d.vencimento)).join(' · ') + ') entrarão na aba Contas como <strong>contas a confirmar</strong> — só <strong>Confirmar</strong> (é nossa) ou <strong>Ignorar</strong> (não é nossa, o valor é desconsiderado e não volta). Não entram nos totais nem no fluxo até confirmar.' : 'nenhuma duplicata nova a vencer.'}${ja.length ? ' ' + ja.length + ' duplicata(s) já existente(s) (' + ja.map(d => 'duplicata ' + esc(d.numero || '') + ' · ' + BRL(d.valor) + ' · vencimento ' + formatarDataBR(d.vencimento)).join(' · ') + '), não serão duplicadas — as contas já estão na aba Contas na situação atual.' : ''}${venc.length ? ' ' + venc.length + ' duplicata(s) já vencida(s) desconsiderada(s) — consideradas já pagas, não criam conta.' : ''}</div>`;
      }).join('');
    })() +
    (erros.length ? `<div class="erro">${esc(erros.join(' '))}</div>` : '') +
    `<div id="msgImportacaoNfe"></div>
     <p style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><label>Margem sobre o custo:</label>
       <input id="margemNfe" type="number" min="0" step="1" value="${margemRevenda(u)}" style="width:90px"> <span>% (ex.: 40)</span>
       <button class="btn sec" id="btnRecalcularPrecosNfe">Recalcular preços sugeridos</button></p>
     <p><label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="nfeSoCadastro" style="width:auto;margin-top:3px"> <span><strong>Só cadastrar produtos (sem somar estoque)</strong> — produto novo entra com estoque 0; produto que já existe mantém estoque, preço de venda e foto, e só atualiza o custo (e fornecedor) pelo valor da nota. Use para importar notas antigas só para montar o catálogo.</span></label></p>
     <p><button class="btn" id="btnImportarTodosNfe">Importar todos (${itens.length})</button></p>
     <p class="sub">Pacote detectado pelo nome (CX.C/12, POTE-24, C/48UN…): estoque entra em <strong>unidades</strong>, custo e preço por unidade, com preço do pacote ao lado. Se a detecção errar, corrija <strong>Un./pacote</strong> (1 = vende o pacote inteiro).</p>
     ${itens.some(it => detectarRoloMetro(it.nome, it.unidadeNota)) ? '<div class="aviso">🧻 Rolo por metro detectado (dimensão no nome + unidade RL/ROLO): o app guarda comprimento e custo por metro, mas <strong>não inventa preço por metro</strong> — defina em Catálogo &gt; Editar. Importando com estoque, entra em metros; só cadastro entra com estoque 0.</div>' : ''}
     <table><tr><th>Produto</th><th>Categoria</th><th>Código</th><th>Qtd pacotes</th><th>Un./pacote</th><th>Custo pacote</th><th>Custo un.</th><th>Preço venda un. (editável)</th><th>Preço pacote</th><th></th></tr>
     ${itens.map((it,i)=>{const rolo=detectarRoloMetro(it.nome,it.unidadeNota);const exPrev=encontrarProdutoImportacao(u,it);const un=rolo?1:detectarUnidadesPacoteNfe(it,exPrev);const convPrev=(!rolo&&exPrev)?conversaoMedidaNfe(exPrev,it):null;return `<tr><td>${esc(it.nome)}${rolo?`<div class="meta">🧻 rolo ${formatarQtd(rolo.comprimentoMetros,'m')} · custo ${BRL(it.custo/rolo.comprimentoMetros)}/m · preço/metro a definir</div>`:''}${!rolo&&un>1?`<div class="meta">📦 embalagem/caixa c/${un}: preço principal por unidade, embalagem ao lado</div>`:''}${!rolo&&sugestaoUnidadesTribNfe(it)===un&&un>1?`<div class="meta">⚠️ unidades sugeridas pela nota (qTrib ${formatarQtd(it.qtdTrib)} ${esc(it.unidadeTrib||'UN')} ÷ qCom ${formatarQtd(it.qtd)} ${esc(it.unidadeNota||'')}) — confira e corrija Un./pacote se estiver errado</div>`:''}${convPrev?`<div class="meta">⚖️ conversão: ${formatarQtd(it.qtd)} embalagem(ns) × ${formatarQtd(convPrev.fator, simboloMedida(convPrev.medida))} = entra ${formatarQtd(convPrev.qtdEntrada, simboloMedida(convPrev.medida))} no estoque · custo ${BRLMedida(convPrev.custoMedida)}/${simboloMedida(convPrev.medida)}</div>`:''}</td><td>${esc(detectarCategoria(it.nome))}</td><td>${esc(it.codigo || 'SEM GTIN')}${it.codigoAlternativo ? '<div class="meta">pacote: ' + esc(it.codigoAlternativo) + '</div>' : ''}</td><td>${it.qtd}${rolo?' rolo(s)':''}</td><td>${rolo?formatarQtd(rolo.comprimentoMetros,'m'):`<input type="number" min="1" step="1" id="unidadesNfe-${i}" value="${un}" style="width:70px">`}</td><td>${BRL(it.custo)}${rolo?' / rolo':''}</td><td id="custoUnNfe-${i}">${rolo?BRL(it.custo/rolo.comprimentoMetros)+'/m':BRL(custoUnitario(it.custo,un))}</td><td><input type="number" min="0" step="0.01" id="precoNfe-${i}" value="${precoSugerido(rolo?it.custo:custoUnitario(it.custo,un), margemRevenda(u)).toFixed(2)}" style="width:110px">${rolo?'<div class="meta">preço do rolo</div>':''}</td><td id="precoPacoteNfe-${i}">${un>1?BRL(precoSugerido(it.custo, margemRevenda(u))):'—'}</td><td><button class="btn sec peq" data-nfe="${i}">Cadastrar</button></td></tr>`}).join('')}</table>` +
    botoesNfeHTML(u);
  ligarBotoesNfe(el); ligarConfirmacaoBloqueadas();
  const br = $('btnRecalcularPrecosNfe');
  const unidadesItem = i => Math.max(1, parseInt(($('unidadesNfe-' + i) || {}).value) || detectarUnidadesPacoteNfe(itens[i], encontrarProdutoImportacao(u, itens[i])));
  const recalcularItem = (it, i, pct) => { const rolo = detectarRoloMetro(it.nome, it.unidadeNota); const un = rolo ? 1 : unidadesItem(i); const c = $('precoNfe-' + i); if (c) c.value = precoSugerido(rolo ? it.custo : custoUnitario(it.custo, un), pct).toFixed(2);
    const cu = $('custoUnNfe-' + i); if (cu) cu.textContent = rolo ? BRL(it.custo / rolo.comprimentoMetros) + '/m' : BRL(custoUnitario(it.custo, un));
    const pp = $('precoPacoteNfe-' + i); if (pp) pp.textContent = un > 1 ? BRL(precoSugerido(it.custo, pct)) : '—'; };
  itens.forEach((it, i) => { const campo = $('unidadesNfe-' + i); if (campo) campo.onchange = () => recalcularItem(it, i, margemRevenda(u)); });
  if (br) br.onclick = () => { const pct = parseFloat($('margemNfe').value); if (!isFinite(pct) || pct < 0) return alert('Informe uma porcentagem válida (ex.: 40).'); u.ajustes.margemRevenda = pct; salvarDB(); itens.forEach((it, i) => recalcularItem(it, i, pct)); };
  $('btnImportarTodosNfe').onclick = (ev) => {
    ev.target.disabled = true; ev.target.textContent = 'Importando…';
    const soCadastro = !!($('nfeSoCadastro') && $('nfeSoCadastro').checked);
    // Reconfere a trava no clique (outra aba/aparelho pode ter importado).
    // Nota importada só p/ cadastro pode entrar de novo p/ somar estoque.
    const regAgora = new Map(u.nfeImportadas.map(n => [n.chave, n]));
    const notasValidas = notasImportaveis.filter(n => { const reg = regAgora.get(n.chave); return !reg || reg.modo === 'cadastro'; });
    if (!notasValidas.length) {
      $('msgImportacaoNfe').innerHTML = '<div class="aviso">⚠️ Esta nota já foi importada — nada foi somado de novo.</div>';
      ev.target.textContent = 'Já importada'; return;
    }
    const chavesValidas = new Set(notasValidas.map(n => n.chave));
    let novos = 0, somados = 0; const movimentos = [];
    const pctMargem = parseFloat(($('margemNfe') || {}).value);
    if (isFinite(pctMargem) && pctMargem >= 0) u.ajustes.margemRevenda = pctMargem;
    for (const it of itens.filter(i => chavesValidas.has(i.chaveNota))) {
      const idx = itens.indexOf(it);
      const rolo = detectarRoloMetro(it.nome, it.unidadeNota);
      const exImport = encontrarProdutoImportacao(u, it);
      const un = rolo ? 1 : Math.max(1, parseInt(($('unidadesNfe-' + idx) || {}).value) || detectarUnidadesPacoteNfe(it, exImport));
      let qtd = rolo ? arredondarQtd(it.qtd * rolo.comprimentoMetros) : Math.round(it.qtd) * un; // rolo: estoque em metros
      let custoUn = rolo ? it.custo : custoUnitario(it.custo, un);
      const campoPreco = $('precoNfe-' + idx);
      const precoManual = campoPreco ? parseFloat(campoPreco.value) : NaN;
      let precoVenda = isFinite(precoManual) && precoManual >= 0 ? precoManual : precoSugerido(custoUn, margemRevenda(u));
      const precoPacote = un > 1 ? precoSugerido(it.custo, margemRevenda(u)) : 0;
      const ex = exImport;
      /* Produto já configurado por medida (kg/g/L/ml/cm) e nota em embalagem:
         entrada = embalagens × quantidade na embalagem; custo = embalagem. */
      const convMedida = (!rolo && ex) ? conversaoMedidaNfe(ex, it) : null;
      if (convMedida) { qtd = convMedida.qtdEntrada; custoUn = convMedida.custoEmbalagem; }
      /* v46: existente já em medida un c/N — custo/preço da nota são da
         EMBALAGEM (não volta p/ escala unitária nem divide de novo).
         Preço da prévia editado à mão vira preço/un manual preservado. */
      const exMedidaUn = !rolo && !convMedida && ex && medidaPrecoDe(ex) === 'un' && quantidadeEmbalagemDe(ex) > 1 && un > 1;
      let precoUnManualImport = 0;
      if (exMedidaUn) {
        const sugeridoUn = precoSugerido(custoUnitario(it.custo, un), margemRevenda(u));
        if (isFinite(precoManual) && precoManual > 0 && Math.abs(precoManual - sugeridoUn) > 0.005) precoUnManualImport = precoManual;
        custoUn = it.custo;
        precoVenda = precoPacote;
      }
      if (ex) {
        if (!ex.codigo && it.codigo) ex.codigo = it.codigo;
        if (it.codigoAlternativo && it.codigoAlternativo !== ex.codigo) ex.codigoAlternativo = it.codigoAlternativo;
        if (it.nome) ex.nome = it.nome; /* nome da nota mais nova */
        if (it.marca) ex.marca = it.marca;
        if (it.ncm) ex.ncm = it.ncm;
        if (it.cest) ex.cest = it.cest;
        if (it.cfop) ex.cfop = it.cfop;
        if (it.unidadeNota) ex.unidadeNota = it.unidadeNota;
        if (it.observacaoNota) ex.observacaoNota = it.observacaoNota;
        if (it.codigoFornecedor) ex.codigoFornecedor = it.codigoFornecedor;
      }
      if (ex) {
        /* custo da nota (travado p/ conferência) sempre atualiza com a nota mais nova;
           custo usado manual NÃO é sobrescrito — a divergência aparece no Editar */
        const aplicarCustoNota = () => {
          ex.custoNota = custoUn;
          ex.custoNotaFornecedor = it.fornecedor || ex.custoNotaFornecedor || '';
          ex.custoNotaData = it.emissaoNota || ex.custoNotaData || '';
          ex.custoNotaNF = it.numeroNota || ex.custoNotaNF || '';
          if (!ex.custoManual) { ex.custo = custoUn; ex.custoOrigem = 'nota'; }
        };
        if (soCadastro) {
          /* Só cadastro: mantém estoque/preço/foto, atualiza custo/fornecedor. Sem movimentação de estoque. */
          movimentos.push({ produtoId: ex.id, qtd: 0, criado: false, custoAnterior: ex.custo, soCadastro: true });
          aplicarCustoNota(); if (!convMedida) { ex.unidadesPacote = un; ex.custoPacote = it.custo; } else { ex.custoMedida = convMedida.custoMedida; } ex.fornecedor = it.fornecedor || ex.fornecedor;
          /* preço de venda não muda sozinho na importação: a % individual é recalculada do preço atual */
          ex.margemPct = percentualSobreCusto(ex.preco, ex.custo) == null ? null : Math.round(percentualSobreCusto(ex.preco, ex.custo) * 10) / 10;
          if (rolo) {
            ex.comprimentoRoloMetros = rolo.comprimentoMetros;
            ex.custoMetro = it.custo / rolo.comprimentoMetros;
            ex.margemMetroPct = percentualSobreCusto(precoMetroDe(ex), ex.custoMetro) == null ? null : Math.round(percentualSobreCusto(precoMetroDe(ex), ex.custoMetro) * 10) / 10;
            if (ehProdutoMetro(ex) || !(ex.estoque > 0)) { ex.vendePorMetro = true; ex.sugestaoMetro = false; }
            else ex.sugestaoMetro = true; /* estoque em rolos: nao muda semantica sem conferir */
            normalizarProdutoMetro(ex);
          }
          if (it.codigoFornecedor) ex.codigoFornecedor = it.codigoFornecedor;
          normalizarProdutoMetro(ex, { quantidadePacoteForcada: rolo ? 0 : un }); somados++; continue;
        }
        if (rolo) {
          ex.comprimentoRoloMetros = rolo.comprimentoMetros;
          ex.custoMetro = it.custo / rolo.comprimentoMetros;
          if (ehProdutoMetro(ex) || !(ex.estoque > 0)) { ex.vendePorMetro = true; ex.sugestaoMetro = false; }
          else ex.sugestaoMetro = true;
          normalizarProdutoMetro(ex);
        }
        const qtdEntrada = rolo && !ehProdutoMetro(ex) ? Math.round(it.qtd) : qtd;
        /* preço atual do produto existente não muda sozinho: só muda se o preço da prévia foi editado à mão (diferente do sugerido) */
        const precoSugeridoPrevia = precoSugerido(custoUn, margemRevenda(u));
        const precoFinal = ex.preco > 0 && Math.abs(precoVenda - precoSugeridoPrevia) < 0.005 ? ex.preco : precoVenda;
        movimentos.push({ produtoId: ex.id, qtd: qtdEntrada, criado: false, custoAnterior: ex.custo }); alterarEstoque(u, ex, qtdEntrada, 'entrada', 'Importação de NF-e' + ((notasValidas.find(n => n.chave === it.chaveNota) || {}).numero ? ' ' + (notasValidas.find(n => n.chave === it.chaveNota) || {}).numero : ''), 'importação NF-e'); aplicarCustoNota(); if (!convMedida) { ex.unidadesPacote = un; ex.custoPacote = it.custo; } else { ex.custoMedida = convMedida.custoMedida; } if (precoPacote && !(ex.precoPacote > 0)) ex.precoPacote = precoPacote; ex.preco = precoFinal; if (precoUnManualImport > 0) { ex.precoMedida = precoUnManualImport; ex.precoMedidaManual = true; } ex.margemPct = percentualSobreCusto(ex.preco, ex.custo) == null ? null : Math.round(percentualSobreCusto(ex.preco, ex.custo) * 10) / 10; if (rolo) ex.margemMetroPct = percentualSobreCusto(precoMetroDe(ex), ex.custoMetro) == null ? null : Math.round(percentualSobreCusto(precoMetroDe(ex), ex.custoMetro) * 10) / 10; ex.categoria = detectarCategoria(it.nome); normalizarProdutoMetro(ex, { quantidadePacoteForcada: rolo ? 0 : un }); somados++; continue;
      }
      const precoMedidaNovo = rolo ? Math.round(precoVenda / rolo.comprimentoMetros * 100) / 100 : un > 1 ? precoVenda : 0;
      const custoMedidaNovo = rolo ? it.custo / rolo.comprimentoMetros : un > 1 ? custoUn : 0;
      const novo = novoProduto({ custoNota: un > 1 ? it.custo : custoUn, custoNotaFornecedor: it.fornecedor || '', custoNotaData: it.emissaoNota || '', custoNotaNF: it.numeroNota || '', custoManual: false, custoOrigem: 'nota', margemPct: percentualSobreCusto(un > 1 ? precoPacote : precoVenda, un > 1 ? it.custo : custoUn) == null ? null : Math.round(percentualSobreCusto(un > 1 ? precoPacote : precoVenda, un > 1 ? it.custo : custoUn) * 10) / 10, margemMedidaPct: percentualSobreCusto(precoMedidaNovo, custoMedidaNovo) == null ? null : Math.round(percentualSobreCusto(precoMedidaNovo, custoMedidaNovo) * 10) / 10, nome: it.nome, codigo: it.codigo, tipo: 'outro', categoria: detectarCategoria(it.nome), estoque: soCadastro ? 0 : qtd, custo: un > 1 ? it.custo : custoUn, custoPacote: it.custo, unidadesPacote: un, preco: un > 1 ? precoPacote : precoVenda, precoPacote, pacoteConvertido: un > 1, medidaPreco: rolo ? 'm' : un > 1 ? 'un' : '', quantidadeEmbalagem: rolo ? rolo.comprimentoMetros : un > 1 ? un : 0, precoMedida: precoMedidaNovo, precoMedidaManual: un > 1, custoMedida: custoMedidaNovo, vendePorMetro: !!rolo, sugestaoMetro: false, comprimentoRoloMetros: rolo ? rolo.comprimentoMetros : 0, precoMetro: rolo&&precoVenda>0?Math.round(precoVenda/rolo.comprimentoMetros*100)/100:0, precoMetroManual: false, custoMetro: rolo ? it.custo / rolo.comprimentoMetros : 0, codigoAlternativo: it.codigoAlternativo || '', marca: it.marca || '', ncm: it.ncm || '', cest: it.cest || '', cfop: it.cfop || '', unidadeNota: it.unidadeNota || '', observacaoNota: it.observacaoNota || '', fornecedor: it.fornecedor, codigoFornecedor: it.codigoFornecedor, descricao: 'Importado NF-e · cód. fornecedor ' + it.codigoFornecedor + ' · custo ' + (rolo ? BRL(it.custo) + '/rolo de ' + formatarQtd(rolo.comprimentoMetros, 'm') + ' = ' + BRL(it.custo / rolo.comprimentoMetros) + '/m' : un > 1 ? BRL(it.custo) + '/pacote c/' + un + ' = ' + BRL(custoUn) + '/un.' : BRL(it.custo)) + ' · preço sugerido custo+' + margemRevenda(u) + '%' }, { quantidadePacoteForcada: rolo ? 0 : un });
      u.produtos.push(novo);
      if (!soCadastro) registrarMovimentacaoEstoque(u, novo, qtd, 'entrada', 'Importação de NF-e' + ((notasValidas.find(n => n.chave === it.chaveNota) || {}).numero ? ' ' + (notasValidas.find(n => n.chave === it.chaveNota) || {}).numero : ''), 'importação NF-e', null, 0, qtd);
      movimentos.push({ produtoId: novo.id, qtd: soCadastro ? 0 : qtd, criado: true, soCadastro }); novos++;
    }
    const registro = notasValidas.map(n => ({ chave: n.chave, numero: n.numero, fornecedor: n.fornecedor, total: n.total, em: new Date().toISOString(), modo: soCadastro ? 'cadastro' : 'estoque' }));
    for (const reg of registro) {
      const existente = u.nfeImportadas.find(n => n.chave === reg.chave);
      if (existente) Object.assign(existente, reg); else u.nfeImportadas.push(reg);
    }
    let contasCriadas = 0, dupVencidas = 0, dupJaExistentes = 0; const idsContasDuplicatas = [];
    for (const nota of notasValidas) {
      const rDup = registrarDuplicatasNfe(u, nota);
      contasCriadas += rDup.criadas.length;
      dupVencidas += rDup.desconsideradasVencidas || 0;
      dupJaExistentes += (rDup.jaExistiam || []).length;
      idsContasDuplicatas.push(...rDup.criadas.map(c => c.id));
    }
    u.ultimaImportacaoNfe = { em: new Date().toISOString(), notas: registro, movimentos, contasDuplicatas: idsContasDuplicatas };
    salvarDB(); renderizarCatalogo();
    ev.target.textContent = 'Importado ✓';
    const itensValidos = itens.filter(i => chavesValidas.has(i.chaveNota));
    const semBarraQtd = new Set(itensValidos.filter(i => i.semGtin).map(i => i.codigoFornecedor || nomeNormalizado(i.nome))).size;
    const nomesEanRel = new Map();
    itensValidos.forEach(i => { if (i.codigo) { if (!nomesEanRel.has(i.codigo)) nomesEanRel.set(i.codigo, new Set()); nomesEanRel.get(i.codigo).add(nomeNormalizado(i.nome)); } });
    const conflitosQtd = [...nomesEanRel.values()].filter(s => s.size > 1).length;
    const idsAfetados = [...new Set(movimentos.map(m => m.produtoId))];
    const semFotoQtd = idsAfetados.filter(id => { const p = u.produtos.find(x => x.id === id); return p && !(p.fotos && p.fotos.length); }).length;
    const rolosQtd = new Set(itensValidos.filter(i => detectarRoloMetro(i.nome, i.unidadeNota)).map(i => i.codigo || nomeNormalizado(i.nome))).size;
    $('msgImportacaoNfe').innerHTML = `<div class="ok"><strong>Relatório da importação:</strong> ${novos} produto(s) novo(s) · ${somados} atualizado(s)${soCadastro ? ' (só cadastro, sem somar estoque; custo da nota, estoque/preço mantidos)' : ' (estoque somado)'} · ${semBarraQtd} sem código de barras · ${conflitosQtd} conflito(s) de EAN (mesmo código, nomes diferentes) · ${semFotoQtd} sem foto${semFotoQtd ? ' — use o botão &quot;Procurar fotos pelo código de barras&quot; abaixo' : ''}${rolosQtd ? ' · 🧻 ' + rolosQtd + ' rolo(s) por metro detectado(s): preço/metro calculado do rolo ÷ comprimento; confira em Catálogo &gt; Editar' : ''}. Estoque em unidades e preço principal por unidade/metro (custo + ${margemRevenda(u)}%, embalagem/caixa ao lado) já preenchidos — ajuste % em massa ou valor manual abaixo.${contasCriadas ? ' ' + contasCriadas + ' duplicata(s) a vencer entraram como <strong>contas a confirmar</strong> na aba Contas: confirme se são de vocês ou ignore para desconsiderar o valor.' : ''}${dupJaExistentes ? ' ' + dupJaExistentes + ' duplicata(s) já existente(s) não foram duplicadas.' : ''}${dupVencidas ? ' ' + dupVencidas + ' duplicata(s) já vencida(s) foram desconsideradas (consideradas já pagas).' : ''} Errou? Use "Desfazer última importação" abaixo.</div>`;
    const area = document.createElement('div'); area.innerHTML = botoesNfeHTML(u); el.appendChild(area); ligarBotoesNfe(el);
  };
  el.querySelectorAll('[data-nfe]').forEach(b => b.onclick = () => {
    const it = itens[+b.dataset.nfe]; abrirFormProduto(null);
    $('pNome').value = it.nome; $('pCategoria').value = detectarCategoria(it.nome); $('pCodigo').value = it.codigo; if ($('pCodigoAlternativo')) $('pCodigoAlternativo').value = it.codigoAlternativo || ''; $('pFornecedor').value = it.fornecedor;
    const roloCad = detectarRoloMetro(it.nome, it.unidadeNota);
    const unCad = roloCad ? 1 : Math.max(1, parseInt(($('unidadesNfe-' + b.dataset.nfe) || {}).value) || detectarUnidadesPacoteNfe(it, encontrarProdutoImportacao(u, it)));
    $('pTipo').value = 'outro'; $('pEstoque').value = roloCad ? arredondarQtd(it.qtd * roloCad.comprimentoMetros) : Math.round(it.qtd) * unCad; const cp = $('precoNfe-' + b.dataset.nfe); $('pPreco').value = unCad > 1 ? precoSugerido(it.custo, margemRevenda(u)) : cp ? cp.value : precoSugerido(roloCad ? it.custo : custoUnitario(it.custo, unCad), margemRevenda(u));
    if ($('pCusto')) $('pCusto').value = it.custo;
    if ($('pMedidaPreco')) $('pMedidaPreco').value = roloCad ? 'm' : 'un';
    if ($('pVendePorMetro')) $('pVendePorMetro').checked = !!roloCad;
    if ($('pComprimentoRolo')) $('pComprimentoRolo').value = roloCad ? roloCad.comprimentoMetros : unCad;
    if ($('pPrecoMetro')) $('pPrecoMetro').value = unCad > 1 && cp ? cp.value : '';
    if (unCad > 1) precoMetroManualForm = true; /* preço/un da prévia é manual */
    atualizarCamposMetroForm();
    sincronizarPercentualForm('abrir');
    if ($('pUnidadesPacote')) $('pUnidadesPacote').value = unCad;
    if ($('pPrecoPacote')) $('pPrecoPacote').value = unCad > 1 ? precoSugerido(it.custo, margemRevenda(u)).toFixed(2) : '';
    $('pDescricao').value = 'Custo NF-e ' + BRL(it.custo) + (roloCad ? '/rolo de ' + formatarQtd(roloCad.comprimentoMetros, 'm') + ' = ' + BRL(it.custo / roloCad.comprimentoMetros) + '/m' : unCad > 1 ? '/pacote c/' + unCad + ' = ' + BRL(custoUnitario(it.custo, unCad)) + '/un.' : '') + ' · cód. fornecedor ' + it.codigoFornecedor;
    alert('Item pré-preenchido com preço sugerido. Confira e salve.');
  });
}

/* ---------- precificação ---------- */
function calcularPreco() {
  const u = usuarioAtual();
  const a = u.ajustes;
  const filamento = $('calcFilamento').value;
  const precoKg = filamento === 'PETG' ? a.petg : a.pla;
  const peso = parseFloat($('calcPeso').value) || 0;
  const tempo = parseFloat($('calcTempo').value) || 0;
  const comMontagem = $('calcMontagem').value === 'sim';
  const material = (peso / 1000) * precoKg * (1 + a.perda / 100);
  const maquina = tempo * a.maquina;
  const montagem = comMontagem ? a.montagem : 0;
  const custo = material + maquina + montagem + a.embalagem;
  const preco = Math.ceil((custo * a.margem) / 5) * 5;
  return { material, maquina, montagem, custo, preco, lucro: preco - custo };
}
function mostrarCalculo() {
  const r = calcularPreco();
  $('resultadoCalc').innerHTML = `
    <table>
      <tr><td>Material</td><td>${BRL(r.material)}</td></tr>
      <tr><td>Máquina / energia</td><td>${BRL(r.maquina)}</td></tr>
      <tr><td>Montagem</td><td>${BRL(r.montagem)}</td></tr>
      <tr><td>Custo total</td><td>${BRL(r.custo)}</td></tr>
      <tr><td><strong>Preço de venda sugerido</strong></td><td><strong>${BRL(r.preco)}</strong></td></tr>
      <tr><td>Lucro estimado</td><td>${BRL(r.lucro)}</td></tr>
    </table>`;
  $('btnSalvarCalc').classList.remove('escondido');
  window._ultimoCalc = r;
}
function salvarCalculoComoProduto() {
  const r = window._ultimoCalc; if (!r) return;
  abrirFormProduto(null);
  $('pPreco').value = r.preco;
  sincronizarPercentualForm('abrir');
  $('pFilamento').value = $('calcFilamento').value;
  $('pPeso').value = $('calcPeso').value;
  $('pTempo').value = $('calcTempo').value;
  alert('Preço calculado aplicado. Complete o nome e salve o produto.');
}

/* ---------- relatórios e vendas ---------- */
function renderizarRelatorio() {
  const u = usuarioAtual(); if (!u) return;
  const sel = $('vendaProduto');
  sel.innerHTML = u.produtos.map(p => `<option value="${p.id}">${esc(p.nome)} — ${ehMedidaExibicao(p) ? precoPrincipalTexto(p) : BRL(p.preco)} (estoque ${estoqueTextoProduto(p)})</option>`).join('');
  $('listaCanais').innerHTML = u.ajustes.canais.map(c => `<option value="${esc(c)}">`).join('');
  if (!$('relInicio').value) { const d = new Date(); $('relInicio').value = new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10); $('relFim').value = hojeISO(); }
  if (!$('vendaData').value) $('vendaData').value = hojeISO();
  if ($('vendaFiadoVencimento') && !$('vendaFiadoVencimento').value) $('vendaFiadoVencimento').value = somarDiasISO(hojeISO(), 30);
  gerarRelatorio();
  renderizarPainel(u);
  $('listaVendas').innerHTML = u.vendas.length ? u.vendas.slice().reverse().map(v => `
    <div class="produto"><div class="info"><strong>${esc(v.nome)}</strong> × ${v.quantidade}
      ${Array.isArray(v.itens) ? v.itens.map(it => `<div class="meta">• ${esc(it.nome)} × ${it.qtdItens} — ${BRL(it.total)}</div>`).join('') : ''}
      ${v.desconto ? `<div class="meta">Desconto: − ${BRL(v.desconto)}</div>` : ''}
      ${v.cliente && (v.cliente.nome || v.cliente.cpf || v.cliente.telefone) ? `<div class="meta">Cliente: ${esc(v.cliente.nome || '—')}${v.cliente.cpf ? ' · CPF ' + mascararCpf(v.cliente.cpf) : ''}${v.cliente.telefone ? ' · ' + esc(v.cliente.telefone) : ''}</div>` : ''}
      <div class="meta">${esc(v.canal)} · ${v.data}${v.pagamento ? ' · ' + esc(v.pagamento) : ''} · vendeu: ${esc(nomeOperadorRegistro(v))}${v.pagamento === 'Fiado' ? (saldoFiado(v) > 0 ? ' · <strong class="estoque-baixo">fiado em aberto ' + BRL(saldoFiado(v)) + ' · vence ' + formatarDataBR(vencimentoFiado(v)) + (fiadoVencido(v) ? ' ⚠ vencido' : '') + '</strong>' : ' · fiado recebido') : ''}${Array.isArray(v.pagamentosFiado) && v.pagamentosFiado.length ? v.pagamentosFiado.map(pg => '<div class="meta">Pagamento fiado: ' + BRL(pg.valor) + ' em ' + formatarDataBR(pg.data) + ' (' + esc(pg.formaPagamento || 'Pix') + ')</div>').join('') : ''}</div></div>
      <div class="preco">${BRL(v.total)}</div>
      <div class="linha" style="flex-wrap:wrap;gap:4px">
        ${v.pagamento === 'Fiado' && saldoFiado(v) > 0 ? `<button class="btn peq" data-receber-venda="${v.id}">Marcar recebido</button><button class="btn sec peq" data-receber-parcial="${v.id}">Receber parcial</button>${v.cliente && v.cliente.telefone ? `<button class="btn sec peq" data-lembrete-fiado="${v.id}">Lembrete WhatsApp</button>` : ''}` : ''}
        ${v.cliente && v.cliente.telefone ? `<button class="btn sec peq" data-comprovante="${v.id}">Comprovante WhatsApp</button>` : ''}
        <button class="btn sec peq" data-dados-nota="${v.id}">Dados p/ nota</button>
        <button class="btn sec peq" data-excluir-venda="${v.id}">Excluir</button>
      </div></div>`).join('')
    : '<p class="sub">Nenhuma venda registrada.</p>';
  document.querySelectorAll('[data-receber-venda]').forEach(b => b.onclick = () => {
    const v = u.vendas.find(x => x.id === b.dataset.receberVenda);
    if (v && confirm('Marcar o saldo do fiado de ' + BRL(saldoFiado(v)) + (v.cliente && v.cliente.nome ? ' de ' + v.cliente.nome : '') + ' como recebido?')) {
      const r = registrarPagamentoFiado(v.id, { valor: saldoFiado(v), data: hojeISO(), formaPagamento: 'Pix' });
      if (r.erro) alert(r.erro); else renderizarRelatorio();
    }
  });
  document.querySelectorAll('[data-receber-parcial]').forEach(b => b.onclick = () => { mostrarAba('contas'); });
  document.querySelectorAll('[data-lembrete-fiado]').forEach(b => b.onclick = () => {
    const v = u.vendas.find(x => x.id === b.dataset.lembreteFiado);
    if (v) window.open(linkLembreteFiado(v), '_blank');
  });
  document.querySelectorAll('[data-comprovante]').forEach(b => b.onclick = () => {
    const v = u.vendas.find(x => x.id === b.dataset.comprovante);
    if (v) window.open(linkComprovanteWhatsApp(v), '_blank');
  });
  document.querySelectorAll('[data-dados-nota]').forEach(b => b.onclick = async () => {
    const v = u.vendas.find(x => x.id === b.dataset.dadosNota);
    if (!v) return;
    const texto = textoDadosNota(v);
    try { await navigator.clipboard.writeText(texto); alert('Dados da venda copiados. Cole no emissor oficial da nota e confira campo a campo antes de emitir.\n\n' + texto); }
    catch (e) { prompt('Copie os dados da venda para o emissor oficial da nota:', texto); }
  });
  document.querySelectorAll('[data-excluir-venda]').forEach(b => b.onclick = () => {
    if (excluirVenda(b.dataset.excluirVenda)) renderizarRelatorio();
  });
}
function excluirVenda(id) {
  const u = usuarioAtual(); if (!u) return false;
  const v = u.vendas.find(x => x.id === id);
  if (!v) return false;
  if (!confirm('Excluir esta venda de ' + BRL(v.total) + '? O estoque dos itens volta e a devolução fica registrada no histórico.')) return false;
  const devolver = {};
  if (Array.isArray(v.itens)) v.itens.forEach(it => { if (it.produtoId) devolver[it.produtoId] = (devolver[it.produtoId] || 0) + (it.quantidade || 0); });
  else if (v.produtoId) devolver[v.produtoId] = v.quantidade || 0;
  Object.entries(devolver).forEach(([produtoId, qtd]) => {
    const p = u.produtos.find(x => x.id === produtoId);
    if (p && qtd) alterarEstoque(u, p, qtd, 'devolucao', 'Exclusão de venda (estoque devolvido)', 'exclusão de venda', v.id);
  });
  u.vendas = u.vendas.filter(x => x.id !== v.id);
  registrarVendaExcluida(u, v.id); /* v52: tombstone p/ merge não ressuscitar */
  salvarDB();
  return true;
}
function gerarRelatorio() {
  const u = usuarioAtual();
  const ini = $('relInicio').value, fim = $('relFim').value;
  const selOp = $('relOperador');
  if (selOp) {
    const anterior = selOp.value;
    selOp.innerHTML = '<option value="">Todos os operadores</option>' +
      garantirOperadores(u).map(o => '<option value="' + esc(o.id) + '">' + esc(o.nome) + (o.ativo === false ? ' (desativado)' : '') + '</option>').join('') +
      '<option value="nao-identificado">Não identificado (registros antigos)</option>';
    selOp.value = [...(selOp.options || [])].some(o => o.value === anterior) ? anterior : (anterior || '');
  }
  const filtroOperador = selOp ? selOp.value : '';
  const vendasPeriodo = u.vendas.filter(v => v.data >= ini && v.data <= fim);
  const vendas = filtroOperador
    ? vendasPeriodo.filter(v => filtroOperador === 'nao-identificado' ? !v.operadorId : v.operadorId === filtroOperador)
    : vendasPeriodo;
  const total = vendas.reduce((s, v) => s + v.total, 0);
  const porCanal = {};
  vendas.forEach(v => { porCanal[v.canal] = (porCanal[v.canal] || 0) + v.total; });
  const max = Math.max(1, ...Object.values(porCanal));
  const porPagamento = {};
  vendas.forEach(v => { const k = v.pagamento || 'Sem registro'; porPagamento[k] = (porPagamento[k] || 0) + v.total; });
  const top = topProdutos(u, vendas, 5);
  const lucro = lucroPeriodo(u, vendas);
  $('resultadoRelatorio').innerHTML = `
    <p><strong>Total no período: ${BRL(total)}</strong> · ${vendas.length} venda(s) · Ticket médio: ${BRL(vendas.length ? total / vendas.length : 0)}</p>
    <p><strong>Lucro estimado no período: ${BRL(lucro.lucro)}</strong> (receita ${BRL(lucro.receita)} − custo ${BRL(lucro.custo)}${lucro.receita ? ' · margem ' + String(lucro.margemPct).replace('.', ',') + '%' : ''})${lucro.itensSemCusto ? '<br><span class="estoque-baixo">⚠ ' + lucro.itensSemCusto + ' item(ns) sem custo cadastrado entraram com custo R$ 0 — o lucro real pode ser menor. Cadastre o custo no produto para o cálculo ficar certo.</span>' : ''}</p>
    ${Object.entries(porCanal).map(([c, v]) => `<div>${esc(c)} — ${BRL(v)}</div><div class="barra"><div style="width:${Math.round(v / max * 100)}%"></div></div>`).join('') || '<p class="sub">Sem vendas no período.</p>'}
    ${Object.keys(porPagamento).length ? '<h3>Por forma de pagamento</h3>' + Object.entries(porPagamento).sort((a,b)=>b[1]-a[1]).map(([k, v]) => `<div>${esc(k)} — ${BRL(v)}</div>`).join('') : ''}
    ${top.length ? '<h3>Produtos que mais venderam no período</h3>' + top.map((t, i) => `<div>${i + 1}. ${esc(t.nome)} — ${t.quantidade} un. · ${BRL(t.total)}</div>`).join('') : ''}
    ${(() => { const porOp = vendasPorOperador(u, vendasPeriodo); return porOp.length ? '<h3>Vendas por operador (período, sem filtro)</h3><div class="tabela-rolavel"><table><tr><th>Operador</th><th>Nº de vendas</th><th>Total</th></tr>' + porOp.map(o => '<tr><td>' + esc(o.nome) + '</td><td>' + o.vendas + '</td><td>' + BRL(o.total) + '</td></tr>').join('') + '</table></div>' : ''; })()}
    ${relatorioDecisaoHTML(u, ini, fim, vendas)}`;
}
function registrarVenda() {
  const u = usuarioAtual();
  const p = u.produtos.find(x => x.id === $('vendaProduto').value);
  if (!p) return mostrarMsg($('msgVenda'), 'Cadastre um produto primeiro.', 'erro');
  const qtd = ehMedidaFracionada(p) ? arredondarQtd(numeroFlexivel($('vendaQtd').value)) : parseInt($('vendaQtd').value) || 0;
  if (!(qtd > 0)) return mostrarMsg($('msgVenda'), 'Informe uma quantidade maior que zero.', 'erro');
  if (ehProdutoMedida(p) && !(precoMedidaDe(p) > 0)) return mostrarMsg($('msgVenda'), 'Falta definir o preço por ' + nomeMedida(medidaPrecoDe(p)) + ' em Editar.', 'erro');
  if (qtd > arredondarQtd(p.estoque)) return mostrarMsg($('msgVenda'), 'Quantidade maior que o estoque (' + estoqueTextoProduto(p) + ').', 'erro');
  const canal = $('vendaCanal').value.trim() || 'Feira da Lua';
  const pagamento = (($('vendaPagamento') || {}).value || 'Pix').trim() || 'Pix';
  const dataVenda = $('vendaData').value || hojeISO();
  const vendaId = uid();
  alterarEstoque(u, p, -qtd, 'saida', 'Venda registrada', 'venda', vendaId);
  const precoVendaRapida = ehProdutoMedida(p) ? precoMedidaDe(p) : p.preco;
  u.vendas.push({ id: vendaId, produtoId: p.id, nome: p.nome + (ehProdutoMedida(p) ? ' (' + formatarQtd(qtd, simboloMedida(medidaPrecoDe(p))) + ')' : ''), quantidade: qtd, precoUnit: precoVendaRapida, custoUnit: ehProdutoMedida(p) ? custoMedidaDe(p) : custoUnitarioEstoque(p), medida: ehProdutoMedida(p) ? medidaPrecoDe(p) : undefined, total: Math.round(precoVendaRapida * qtd * 100) / 100, canal, data: dataVenda, pagamento, recebido: pagamento !== 'Fiado',
    fiadoVencimento: pagamento === 'Fiado' ? ((($('vendaFiadoVencimento') || {}).value || '').match(/^\d{4}-\d{2}-\d{2}$/) ? $('vendaFiadoVencimento').value : somarDiasISO(dataVenda, 30)) : null,
    pagamentosFiado: [], ...carimboOperador(u) });
  salvarDB(); renderizarRelatorio();
  mostrarMsg($('msgVenda'), 'Venda registrada: ' + p.nome + ' × ' + formatarQtd(qtd, ehProdutoMedida(p) ? simboloMedida(medidaPrecoDe(p)) : '') + ' — ' + BRL(precoVendaRapida * qtd) + '.', 'ok');
}

/* ---------- painel, clientes compradores, CSV, comprovante ----------
   Painel
   do dia, fiado em aberto, valor do estoque, clientes com histórico e
   exportação para planilha — sem mensalidade e sem servidor. */
function resumoPainel(u) {
  const hoje = hojeISO(), mes = hoje.slice(0, 7);
  const soma = lista => lista.reduce((s, v) => s + (v.total || 0), 0);
  const vendasHoje = u.vendas.filter(v => v.data === hoje);
  const vendasMes = u.vendas.filter(v => (v.data || '').slice(0, 7) === mes);
  const fiadoAberto = u.vendas.filter(v => v.pagamento === 'Fiado' && saldoFiado(v) > 0);
  return {
    hoje: soma(vendasHoje), qtdHoje: vendasHoje.length,
    mes: soma(vendasMes), qtdMes: vendasMes.length,
    fiado: Math.round(fiadoAberto.reduce((s, v) => s + saldoFiado(v), 0) * 100) / 100, qtdFiado: fiadoAberto.length,
    estoqueCusto: u.produtos.reduce((s, p) => s + custoUnitarioEstoque(p) * (p.estoque || 0), 0),
    estoqueVenda: u.produtos.reduce((s, p) => s + precoUnitarioEstoque(p) * (p.estoque || 0), 0),
    repor: u.produtos.filter(precisaRepor).length,
    semEstoque: u.produtos.filter(p => (p.estoque || 0) <= 0).length
  };
}
function topProdutos(u, vendas, limite) {
  const mapa = {};
  (vendas || u.vendas).forEach(v => {
    const itens = Array.isArray(v.itens) ? v.itens : [{ nome: v.nome, quantidade: v.quantidade || 0, total: v.total || 0 }];
    itens.forEach(it => {
      const k = it.nome || 'Produto';
      if (!mapa[k]) mapa[k] = { nome: k, quantidade: 0, total: 0 };
      mapa[k].quantidade += it.quantidade || 0; mapa[k].total += it.total || 0;
    });
  });
  return Object.values(mapa).sort((a, b) => b.total - a.total).slice(0, limite || 5);
}
function clientesCompradores(u) {
  const mapa = {};
  u.vendas.forEach(v => {
    const c = v.cliente; if (!c || (!c.nome && !c.telefone)) return;
    const k = (c.telefone || c.nome || '').toLowerCase();
    if (!mapa[k]) mapa[k] = { nome: c.nome || '—', telefone: c.telefone || '', compras: 0, total: 0, fiado: 0, ultima: '' };
    const m = mapa[k];
    m.compras++; m.total += v.total || 0;
    if (v.pagamento === 'Fiado') m.fiado += saldoFiado(v);
    if ((v.data || '') > m.ultima) m.ultima = v.data;
    if (!m.nome || m.nome === '—') m.nome = c.nome || m.nome;
    if (!m.telefone) m.telefone = c.telefone || '';
  });
  return Object.values(mapa).sort((a, b) => b.total - a.total);
}
function renderizarPainel(u) {
  const el = $('painelResumo'); if (!el) return;
  const r = resumoPainel(u);
  const clientes = clientesCompradores(u);
  el.innerHTML = `
    <div class="grid2">
      <div class="card"><strong>Hoje</strong><div class="preco">${BRL(r.hoje)}</div><div class="meta">${r.qtdHoje} venda(s)</div></div>
      <div class="card"><strong>Este mês</strong><div class="preco">${BRL(r.mes)}</div><div class="meta">${r.qtdMes} venda(s)</div></div>
      <div class="card"><strong>Fiado em aberto</strong><div class="preco">${BRL(r.fiado)}</div><div class="meta">${r.qtdFiado} venda(s) — marque recebido na lista abaixo</div></div>
      <div class="card"><strong>Valor do estoque</strong><div class="preco">${BRL(r.estoqueVenda)}</div><div class="meta">a preço de venda · ${BRL(r.estoqueCusto)} a custo</div></div>
    </div>
    <p class="${r.repor ? 'estoque-baixo' : 'sub'}">${r.repor ? '⚠ ' + r.repor + ' produto(s) para repor (' + r.semEstoque + ' sem estoque) — veja o botão ⚠ Repor no catálogo.' : 'Estoque ok: nenhum produto com mínimo definido para repor.'}</p>
    ${clientes.length ? '<h3>Clientes que compraram</h3>' + clientes.slice(0, 10).map(c => `<div class="produto"><div class="info"><strong>${esc(c.nome)}</strong><div class="meta">${c.telefone ? esc(c.telefone) + ' · ' : ''}${c.compras} compra(s) · total ${BRL(c.total)} · última em ${esc(c.ultima)}${c.fiado ? ' · <strong class="estoque-baixo">fiado ' + BRL(c.fiado) + '</strong>' : ''}</div></div>${c.telefone ? `<button class="btn sec peq" data-whats-cliente="${esc(c.telefone.replace(/\D/g, ''))}">WhatsApp</button>` : ''}</div>`).join('') : ''}`;
  el.querySelectorAll('[data-whats-cliente]').forEach(b => b.onclick = () => window.open('https://wa.me/55' + b.dataset.whatsCliente, '_blank'));
}
function textoComprovante(v) {
  const linhas = ['Comprovante de venda — ' + (v.data || ''), ''];
  if (Array.isArray(v.itens)) v.itens.forEach(it => linhas.push('• ' + it.nome + ' × ' + it.qtdItens + ' — ' + BRL(it.total)));
  else linhas.push('• ' + v.nome + ' × ' + v.quantidade + ' — ' + BRL(v.total));
  if (v.desconto) linhas.push('Desconto: − ' + BRL(v.desconto));
  linhas.push('Total: ' + BRL(v.total) + (v.pagamento ? ' (' + v.pagamento + ')' : ''));
  linhas.push('', 'Obrigado pela compra!');
  return linhas.join('\n');
}
/* Preparo de emissão de nota (v56): o app NÃO emite nota — monta os
   dados da venda p/ colar no emissor oficial (MEI: NFS-e no portal
   nacional p/ serviço; NF-e/NFC-e p/ mercadoria conforme o caso —
   conferir qual se aplica). Nota real só com venda e dado reais. */
function textoDadosNota(v) {
  const linhas = ['DADOS PARA EMISSÃO DE NOTA — conferir antes de emitir', 'Data da venda: ' + (v.data || '')];
  const cli = v.cliente || {};
  linhas.push('Cliente: ' + (cli.nome || '(sem nome — preencher no emissor se exigido)'));
  linhas.push('CPF/CNPJ do cliente: ' + (cli.cpf || '(não informado na venda)'));
  if (cli.telefone) linhas.push('Telefone: ' + cli.telefone);
  linhas.push('', 'Itens:');
  if (Array.isArray(v.itens) && v.itens.length) v.itens.forEach(it => linhas.push('- ' + it.nome + ' | qtd ' + it.qtdItens + ' | total ' + BRL(it.total)));
  else linhas.push('- ' + v.nome + ' | qtd ' + v.quantidade + ' | total ' + BRL(v.total));
  if (v.desconto) linhas.push('Desconto: ' + BRL(v.desconto));
  linhas.push('Valor total: ' + BRL(v.total));
  if (v.pagamento) linhas.push('Forma de pagamento: ' + v.pagamento);
  linhas.push('', 'Falta conferir no emissor: tipo de nota (serviço x mercadoria), NCM/CFOP dos itens, dados do emitente (MEI) e do cliente.');
  return linhas.join('\n');
}
function linkComprovanteWhatsApp(v) {
  const tel = String((v.cliente && v.cliente.telefone) || '').replace(/\D/g, '');
  return 'https://wa.me/' + (tel ? '55' + tel : '') + '?text=' + encodeURIComponent(textoComprovante(v));
}
function csvCelula(v) { return '"' + String(v ?? '').replace(/"/g, '""') + '"'; }
function gerarCsvProdutos(u) {
  const linhas = [['nome','categoria','codigo_barras','codigo_barras_pacote','marca','ncm','unidade_nota','estoque','estoque_minimo','estoque_ideal','custo_un','preco_un','unidades_pacote','preco_pacote','vende_por_metro','comprimento_rolo_m','preco_metro','custo_metro','medida_preco','quantidade_embalagem','preco_medida','custo_medida','fornecedor'].join(';')];
  u.produtos.forEach(p => linhas.push([p.nome, p.categoria || '', p.codigo || '', p.codigoAlternativo || '', p.marca || '', p.ncm || '', p.unidadeNota || '', p.estoque || 0, estoqueMinimoDe(p), estoqueIdealDe(p), (p.custo || 0).toFixed(2).replace('.', ','), (p.preco || 0).toFixed(2).replace('.', ','), p.unidadesPacote || 1, (p.precoPacote || 0).toFixed(2).replace('.', ','), ehProdutoMetro(p) ? 'sim' : 'nao', comprimentoRoloDe(p) || '', precoMetroDe(p).toFixed(2).replace('.', ','), custoMetroDe(p).toFixed(4).replace('.', ','), medidaPrecoDe(p), quantidadeEmbalagemDe(p) || '', precoMedidaDe(p).toFixed(4).replace('.', ','), custoMedidaDe(p).toFixed(4).replace('.', ','), p.fornecedor || ''].map(csvCelula).join(';')));
  return '\uFEFF' + linhas.join('\r\n');
}
function gerarCsvVendas(u) {
  const linhas = [['data','produto','quantidade','total','canal','pagamento','recebido','fiado_vencimento','fiado_saldo','cliente','telefone'].join(';')];
  u.vendas.forEach(v => linhas.push([v.data || '', v.nome || '', v.quantidade || 0, (v.total || 0).toFixed(2).replace('.', ','), v.canal || '', v.pagamento || '', v.pagamento === 'Fiado' ? (saldoFiado(v) > 0 ? 'não' : 'sim') : 'sim', v.pagamento === 'Fiado' ? vencimentoFiado(v) : '', v.pagamento === 'Fiado' ? saldoFiado(v).toFixed(2).replace('.', ',') : '', (v.cliente && v.cliente.nome) || '', (v.cliente && v.cliente.telefone) || ''].map(csvCelula).join(';')));
  return '\uFEFF' + linhas.join('\r\n');
}
function baixarTexto(nome, texto, tipo) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([texto], { type: tipo || 'text/csv;charset=utf-8' }));
  a.download = nome; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- orçamentos, etiquetas, contas a pagar, lucro ----------
   Uso particular (Marco e Flávia): orçamento vira venda pelo mesmo
   carrinho da aba Vendas (baixa de estoque numa lógica só). Dados em
   u.orcamentos e u.contasPagar, dentro do backup e do Drive. */
function orcamentosDe(u) { if (!Array.isArray(u.orcamentos)) u.orcamentos = []; return u.orcamentos; }
function contasPagarDe(u) { if (!Array.isArray(u.contasPagar)) u.contasPagar = []; return u.contasPagar; }
function somarDiasISO(dataISO, dias) {
  const d = new Date((dataISO || hojeISO()) + 'T12:00:00');
  d.setDate(d.getDate() + (parseInt(dias) || 0));
  return d.toISOString().slice(0, 10);
}
function formatarDataBR(dataISO) {
  const p = String(dataISO || '').split('-');
  return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : (dataISO || '');
}
function subtotalOrcamento(o) { return (o.itens || []).reduce((s, it) => s + (it.total != null ? it.total : (it.precoUnit || 0) * (it.qtd || 0)), 0); }
function totalOrcamento(o) {
  const sub = subtotalOrcamento(o);
  const desconto = Math.min(sub, Math.max(0, +o.desconto || 0));
  return Math.round((sub - desconto) * 100) / 100;
}
function statusOrcamento(o, hoje) {
  if (o.status === 'aberto' && o.validoAte && o.validoAte < (hoje || hojeISO())) return 'expirado';
  return o.status || 'aberto';
}
function criarOrcamento(dados) {
  const u = usuarioAtual(); if (!u) return { erro: 'Entre na conta primeiro.' };
  dados = dados || {};
  const itensBrutos = Array.isArray(dados.itens) ? dados.itens : [];
  if (!itensBrutos.length) return { erro: 'Adicione pelo menos um item ao orçamento.' };
  const itens = [];
  for (const it of itensBrutos) {
    const p = u.produtos.find(x => x.id === it.produtoId);
    if (!p) return { erro: 'Um item do orçamento não está mais no catálogo.' };
    let tipo = it.tipo || (ehProdutoMedida(p) ? (medidaPrecoDe(p) === 'm' ? 'metro' : 'medida') : 'unidade');
    if (ehProdutoMedida(p) && medidaPrecoDe(p) === 'un') { if (tipo === 'unidade') tipo = 'medida'; else if (tipo === 'pacote') tipo = 'embalagem'; } /* v46 */
    if ((tipo === 'metro' || tipo === 'rolo') && !ehProdutoMetro(p)) return { erro: '"' + p.nome + '" ainda não vende por metro: escolha a medida Metro em Editar.' };
    if ((tipo === 'medida' || tipo === 'embalagem') && !ehProdutoMedida(p)) return { erro: '"' + p.nome + '" ainda não vende por medida: escolha a medida em Editar.' };
    if ((tipo === 'metro' || tipo === 'medida') && it.precoUnit == null && !(precoMedidaDe(p) > 0)) return { erro: 'Falta definir o preço por ' + nomeMedida(medidaPrecoDe(p)) + ' de "' + p.nome + '" em Editar.' };
    if (!['unidade', 'metro', 'rolo', 'medida', 'embalagem'].includes(tipo)) tipo = ehProdutoMedida(p) && medidaPrecoDe(p) === 'un' ? 'medida' : 'unidade';
    const fracOrc = tipo === 'metro' || (tipo === 'medida' && medidaFracionada(medidaPrecoDe(p)));
    const qtd = fracOrc ? arredondarQtd(numeroFlexivel(it.qtd)) : Math.max(1, parseInt(it.qtd) || 1);
    if (!(qtd > 0)) return { erro: 'Informe uma quantidade maior que zero.' };
    const precoPadrao = (tipo === 'metro' || tipo === 'medida') ? precoMedidaDe(p) : tipo === 'embalagem' ? (p.precoPacote || p.preco || 0) : (p.preco || 0);
    const precoUnit = it.precoUnit != null && it.precoUnit !== '' ? Math.max(0, numeroFlexivel(it.precoUnit)) : precoPadrao;
    itens.push({ produtoId: p.id, nome: p.nome, tipo, qtd, precoUnit, medida: (tipo === 'medida' || tipo === 'embalagem' || tipo === 'metro') ? medidaPrecoDe(p) : undefined, total: Math.round(precoUnit * qtd * 100) / 100 });
  }
  const telDigitos = String((dados.cliente && dados.cliente.telefone) || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (telDigitos && ![10, 11].includes(telDigitos.length)) return { erro: 'Telefone inválido: use DDD + número (10 ou 11 dígitos) ou deixe em branco.' };
  const validadeDias = dados.validadeDias != null ? Math.max(0, parseInt(dados.validadeDias) || 0) : 7;
  const criadoEm = dados.criadoEm || hojeISO();
  const orcamento = {
    id: uid(), criadoEm, validadeDias, validoAte: somarDiasISO(criadoEm, validadeDias),
    cliente: { nome: String((dados.cliente && dados.cliente.nome) || '').trim().slice(0, 120), telefone: telDigitos ? formatarTelefone(telDigitos) : '' },
    itens, desconto: Math.max(0, parseFloat(String(dados.desconto || 0).replace(',', '.')) || 0),
    observacao: String(dados.observacao || '').trim().slice(0, 500), status: 'aberto', vendaId: null, ...carimboOperador(u)
  };
  orcamentosDe(u).push(orcamento);
  salvarDB();
  return { orcamento };
}
function textoOrcamento(o) {
  const linhas = ['Orçamento — NVPrint3D' + (o.cliente && o.cliente.nome ? ' para ' + o.cliente.nome : ''), 'Data: ' + formatarDataBR(o.criadoEm), ''];
  (o.itens || []).forEach(it => linhas.push('• ' + it.nome + ' × ' + formatarQtd(it.qtd, (it.tipo === 'metro' || it.tipo === 'medida') ? simboloMedida(it.medida || 'm') : it.tipo === 'rolo' ? 'rolo(s)' : it.tipo === 'embalagem' ? 'embalagem(ns)' : '') + ' — ' + BRL(it.total)));
  if (o.desconto) linhas.push('Desconto: − ' + BRL(o.desconto));
  linhas.push('Total: ' + BRL(totalOrcamento(o)));
  if (o.validoAte) linhas.push('Válido até ' + formatarDataBR(o.validoAte) + '.');
  if (o.observacao) linhas.push('', o.observacao);
  linhas.push('', 'Qualquer dúvida é só chamar. Obrigado!');
  return linhas.join('\n');
}
function linkWhatsAppOrcamento(o) {
  const tel = String((o.cliente && o.cliente.telefone) || '').replace(/\D/g, '');
  return 'https://wa.me/' + (tel ? '55' + tel : '') + '?text=' + encodeURIComponent(textoOrcamento(o));
}
function orcamentoImpressaoHTML(o) {
  return `<div class="orcamento-impresso"><h1>Orçamento — NVPrint3D</h1>
    <p>Data: ${formatarDataBR(o.criadoEm)}${o.cliente && o.cliente.nome ? ' · Cliente: ' + esc(o.cliente.nome) : ''}${o.cliente && o.cliente.telefone ? ' · ' + esc(o.cliente.telefone) : ''}</p>
    <table><tr><th>Item</th><th>Qtd</th><th>Preço unit.</th><th>Total</th></tr>
    ${(o.itens || []).map(it => `<tr><td>${esc(it.nome)}</td><td>${formatarQtd(it.qtd, (it.tipo === 'metro' || it.tipo === 'medida') ? simboloMedida(it.medida || 'm') : it.tipo === 'rolo' ? 'rolo(s)' : it.tipo === 'embalagem' ? 'embalagem(ns)' : '')}</td><td>${BRLMedida(it.precoUnit)}${(it.tipo === 'metro' || it.tipo === 'medida') ? '/' + simboloMedida(it.medida || 'm') : ''}</td><td>${BRL(it.total)}</td></tr>`).join('')}</table>
    ${o.desconto ? `<p style="text-align:right">Desconto: − ${BRL(o.desconto)}</p>` : ''}
    <p class="total">Total: ${BRL(totalOrcamento(o))}</p>
    ${o.validoAte ? `<p>Válido até ${formatarDataBR(o.validoAte)}.</p>` : ''}
    ${o.observacao ? `<p>${esc(o.observacao)}</p>` : ''}
    <p>Obrigado!</p></div>`;
}
function gerarEtiquetasHTML(produtos, copias) {
  const n = Math.max(1, parseInt(copias) || 1);
  const etiquetas = [];
  (produtos || []).forEach(p => {
    for (let i = 0; i < n; i++)
      etiquetas.push(ehMedidaExibicao(p) && precoMedidaDe(p) > 0 ? `<div class="etiqueta"><div class="nome">${esc(p.nome)}</div><div class="preco">${BRLMedida(precoMedidaDe(p))}<span style="font-size:13px">/${simboloMedida(medidaPrecoDe(p))}</span></div><div class="codigo">${textoEmbalagemSecundaria(p)}${textoConversaoMedida(p) ? ' · ' + textoConversaoMedida(p) : ''}</div>${p.codigo ? `<div class="codigo">${esc(p.codigo)}</div>` : ''}</div>` : `<div class="etiqueta"><div class="nome">${esc(p.nome)}</div><div class="preco">${BRL(p.preco)}</div>${p.codigo ? `<div class="codigo">${esc(p.codigo)}</div>` : ''}</div>`);
  });
  return `<div class="etiquetas">${etiquetas.join('')}</div>`;
}
function imprimirHTML(html) {
  const area = $('areaImpressao'); if (!area) return;
  area.innerHTML = html;
  if (typeof window !== 'undefined' && window.print) window.print();
}
function imprimirOrcamento(id) {
  const u = usuarioAtual(); const o = u && orcamentosDe(u).find(x => x.id === id);
  if (o) imprimirHTML(orcamentoImpressaoHTML(o));
}
function imprimirEtiquetas(produtos, copias) {
  if (!produtos || !produtos.length) return alert('Nenhum produto para imprimir etiqueta.');
  imprimirHTML(gerarEtiquetasHTML(produtos, copias));
}
function alterarStatusOrcamento(id, status) {
  const u = usuarioAtual(); const o = u && orcamentosDe(u).find(x => x.id === id);
  if (!o || !['aberto', 'aprovado', 'recusado'].includes(status)) return null;
  o.status = status; salvarDB(); renderizarOrcamentos();
  return o;
}
function excluirOrcamento(id) {
  const u = usuarioAtual(); if (!u) return;
  u.orcamentos = orcamentosDe(u).filter(x => x.id !== id);
  salvarDB(); renderizarOrcamentos();
}
/* Converter orçamento aprovado em venda: carrega os itens no carrinho
   (com o preço combinado no orçamento) e finaliza pelo fluxo normal
   da aba Vendas — mesma validação e baixa de estoque, sem duplicar. */
function converterOrcamentoEmVenda(id) {
  const u = usuarioAtual(); if (!u) return { erro: 'Entre na conta primeiro.' };
  const o = orcamentosDe(u).find(x => x.id === id);
  if (!o) return { erro: 'Orçamento não encontrado.' };
  if (o.status === 'convertido') return { erro: 'Este orçamento já virou venda.' };
  if (statusOrcamento(o) !== 'aprovado') return { erro: 'Só orçamento aprovado vira venda. Aprove o orçamento antes de converter.' };
  if (carrinhoDe(u).length) return { erro: 'O carrinho da aba Vendas não está vazio. Finalize ou limpe o carrinho antes de converter o orçamento.' };
  for (const it of o.itens) {
    const p = u.produtos.find(x => x.id === it.produtoId);
    if (!p) return { erro: 'Produto fora do catálogo: ' + it.nome + '. Não dá para converter.' };
    const precisa = unidadesDoItem(p, it);
    if (bloquearVendaSemEstoque(u) && precisa > arredondarQtd(p.estoque)) return { erro: 'Estoque insuficiente de "' + p.nome + '": orçamento pede ' + formatarQtd(precisa, simboloEstoque(p)) + ', estoque tem ' + estoqueTextoProduto(p) + '.' };
  }
  const vendasAntes = u.vendas.length;
  u.carrinho = o.itens.map(it => ({ produtoId: it.produtoId, tipo: it.tipo || 'unidade', qtd: it.qtd, precoUnit: it.precoUnit, medida: it.medida }));
  if ($('carrinhoDesconto')) $('carrinhoDesconto').value = o.desconto || '';
  if ($('carrinhoCanal')) $('carrinhoCanal').value = 'Orçamento';
  if ($('carrinhoData')) $('carrinhoData').value = hojeISO();
  if ($('clienteNome')) $('clienteNome').value = (o.cliente && o.cliente.nome) || '';
  if ($('clienteCpf')) $('clienteCpf').value = '';
  if ($('clienteTelefone')) $('clienteTelefone').value = (o.cliente && o.cliente.telefone) || '';
  origemProximaVenda = 'orçamento convertido'; orcamentoProximaVendaId = o.id;
  finalizarVendaCarrinho();
  origemProximaVenda = null; orcamentoProximaVendaId = null;
  if (u.vendas.length === vendasAntes) {
    const msg = ($('msgFinalizarVenda') || {}).innerHTML || '';
    return { erro: 'Não consegui finalizar a venda do orçamento. Veja a aba Vendas: os itens ficaram no carrinho para você conferir. ' + msg.replace(/<[^>]+>/g, '') };
  }
  const venda = u.vendas[u.vendas.length - 1];
  o.status = 'convertido'; o.vendaId = venda.id;
  salvarDB(); renderizarOrcamentos();
  return { venda, orcamento: o };
}
/* itens do orçamento em montagem (ainda não salvo) */
let orcItensTemp = [];
function atualizarSeletorOrcamento(u) {
  u = u || usuarioAtual(); if (!u) return;
  const sel = $('orcProduto'); if (!sel) return;
  const anterior = sel.value;
  const ordenados = u.produtos.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  sel.innerHTML = '<option value="">Selecione um produto…</option>' + ordenados
    .map(p => `<option value="${esc(p.id)}">${esc(p.nome)} — ${ehMedidaExibicao(p) ? precoPrincipalTexto(p) + ' · ' + nomeEmbalagemDe(p) + ' ' + BRL(p.preco) : BRL(p.preco)} (estoque ${estoqueTextoProduto(p)})</option>`).join('')
    + (ordenados.length ? '' : '<option value="" disabled>Nenhum produto cadastrado — cadastre no catálogo</option>');
  sel.value = ordenados.some(p => p.id === anterior) ? anterior : '';
  atualizarTipoOrcamento(u);
}
function atualizarTipoOrcamento(u) {
  u = u || usuarioAtual(); if (!u) return;
  const sel = $('orcProduto'), tipo = $('orcTipo'); if (!sel || !tipo) return;
  const p = u.produtos.find(x => x.id === sel.value);
  const temMetro = ehProdutoMetro(p);
  const temMedida = ehProdutoMedida(p);
  const op = v => tipo.querySelector ? tipo.querySelector('option[value="' + v + '"]') : null;
  if (op('metro')) { op('metro').disabled = !temMetro; op('metro').textContent = temMetro ? 'Metro (' + BRL(precoMedidaDe(p)) + '/m)' : 'Metro (rolo)'; }
  if (op('rolo')) { op('rolo').disabled = !temMetro; op('rolo').textContent = temMetro ? 'Rolo inteiro ' + formatarQtd(comprimentoRoloDe(p), 'm') : 'Rolo inteiro'; }
  if (op('medida')) { op('medida').disabled = !temMedida || temMetro; op('medida').textContent = temMedida && !temMetro ? 'Por ' + nomeMedida(medidaPrecoDe(p)) + ' (' + BRLMedida(precoMedidaDe(p)) + '/' + simboloMedida(medidaPrecoDe(p)) + ')' : 'Por medida'; }
  if (op('embalagem')) { op('embalagem').disabled = !temMedida || temMetro; op('embalagem').textContent = temMedida && !temMetro ? 'Embalagem inteira ' + formatarQtd(quantidadeEmbalagemDe(p), simboloMedida(medidaPrecoDe(p))) : 'Embalagem inteira'; }
  if (op('unidade')) op('unidade').disabled = temMedida && medidaPrecoDe(p) !== 'un';
  if (temMetro && !['metro', 'rolo'].includes(tipo.value)) tipo.value = 'metro';
  if (temMedida && !temMetro && !['medida', 'embalagem'].includes(tipo.value)) tipo.value = 'medida';
  if (!temMedida && ['metro', 'rolo', 'medida', 'embalagem'].includes(tipo.value)) tipo.value = 'unidade';
  if (p && $('orcPreco') && document.activeElement !== $('orcPreco'))
    $('orcPreco').value = (tipo.value === 'metro' || tipo.value === 'medida' || (tipo.value === 'unidade' && ehProdutoMedida(p) && medidaPrecoDe(p) === 'un')) ? precoMedidaDe(p) : tipo.value === 'embalagem' ? (p.precoPacote || p.preco || '') : (p.preco || '');
  const qtdEl = $('orcQtd');
  const frac = tipo.value === 'metro' || (tipo.value === 'medida' && p && medidaFracionada(medidaPrecoDe(p)));
  if (qtdEl) { qtdEl.step = frac ? '0.1' : '1'; qtdEl.min = frac ? '0.1' : '1'; }
}
function renderizarItensOrcamentoTemp() {
  const u = usuarioAtual();
  const el = $('listaItensOrcamento'); if (!el || !u) return;
  el.innerHTML = orcItensTemp.length ? orcItensTemp.map((it, i) => {
    const p = u.produtos.find(x => x.id === it.produtoId);
    return `<div class="produto"><div class="info"><strong>${esc(p ? p.nome : it.nome || 'Produto')}</strong>
      <div class="meta">${formatarQtd(it.qtd, (it.tipo === 'metro' || it.tipo === 'medida') ? simboloMedida(it.medida || 'm') : it.tipo === 'rolo' ? 'rolo(s)' : it.tipo === 'embalagem' ? 'embalagem(ns)' : '')} × ${BRLMedida(it.precoUnit)}${(it.tipo === 'metro' || it.tipo === 'medida') ? '/' + simboloMedida(it.medida || 'm') : ''}</div></div>
      <div class="preco">${BRL(it.precoUnit * it.qtd)}</div>
      <button class="btn sec peq" data-orc-remover-item="${i}">Remover</button></div>`;
  }).join('') : '<p class="sub">Nenhum item ainda. Escolha o produto acima e toque em Adicionar item.</p>';
  el.querySelectorAll('[data-orc-remover-item]').forEach(b => b.onclick = () => { orcItensTemp.splice(+b.dataset.orcRemoverItem, 1); renderizarItensOrcamentoTemp(); });
  const subtotal = orcItensTemp.reduce((s, it) => s + it.precoUnit * it.qtd, 0);
  const desconto = Math.min(subtotal, Math.max(0, parseFloat(String(($('orcDesconto') || {}).value || '').replace(',', '.')) || 0));
  const resumo = $('resumoOrcamento');
  if (resumo) resumo.innerHTML = orcItensTemp.length
    ? avisoAbaixoDoCustoHTML(u, orcItensTemp, desconto) + `<p>Subtotal: <strong>${BRL(subtotal)}</strong>${desconto ? ' · Desconto: <strong>− ' + BRL(desconto) + '</strong>' : ''}</p><p style="font-size:20px">Total do orçamento: <strong>${BRL(subtotal - desconto)}</strong></p>` : '';
}
function adicionarItemOrcamentoTemp() {
  const u = usuarioAtual(); if (!u) return;
  const p = u.produtos.find(x => x.id === $('orcProduto').value);
  if (!p) return mostrarMsg($('msgOrcamento'), 'Selecione um produto primeiro.', 'erro');
  let tipo = (($('orcTipo') || {}).value) || (ehProdutoMedida(p) ? (medidaPrecoDe(p) === 'm' ? 'metro' : 'medida') : 'unidade');
  if (ehProdutoMedida(p) && medidaPrecoDe(p) === 'un') { if (tipo === 'unidade') tipo = 'medida'; else if (tipo === 'pacote') tipo = 'embalagem'; } /* v46 */
  if ((tipo === 'metro' || tipo === 'rolo') && !ehProdutoMetro(p)) return mostrarMsg($('msgOrcamento'), 'Este produto ainda não vende por metro: escolha a medida Metro em Editar.', 'erro');
  if ((tipo === 'medida' || tipo === 'embalagem') && !ehProdutoMedida(p)) return mostrarMsg($('msgOrcamento'), 'Este produto ainda não vende por medida: escolha a medida em Editar.', 'erro');
  const qtd = (tipo === 'metro' || (tipo === 'medida' && medidaFracionada(medidaPrecoDe(p)))) ? arredondarQtd(numeroFlexivel($('orcQtd').value)) : Math.max(1, parseInt($('orcQtd').value) || 1);
  if (!(qtd > 0)) return mostrarMsg($('msgOrcamento'), 'Informe uma quantidade maior que zero.', 'erro');
  const precoDigitado = String($('orcPreco').value || '').trim();
  const precoUnit = precoDigitado ? Math.max(0, numeroFlexivel(precoDigitado)) : ((tipo === 'metro' || tipo === 'medida') ? precoMedidaDe(p) : tipo === 'embalagem' ? (p.precoPacote || p.preco || 0) : (p.preco || 0));
  const existente = orcItensTemp.find(it => it.produtoId === p.id && it.tipo === tipo && it.precoUnit === precoUnit);
  if (existente) existente.qtd = arredondarQtd(existente.qtd + qtd);
  else orcItensTemp.push({ produtoId: p.id, nome: p.nome, tipo, qtd, precoUnit, medida: (tipo === 'medida' || tipo === 'embalagem' || tipo === 'metro') ? medidaPrecoDe(p) : undefined });
  mostrarMsg($('msgOrcamento'), '', '');
  renderizarItensOrcamentoTemp();
}
function salvarOrcamentoDaTela() {
  const r = criarOrcamento({
    itens: orcItensTemp,
    cliente: { nome: $('orcClienteNome').value, telefone: $('orcClienteTelefone').value },
    desconto: $('orcDesconto').value, validadeDias: $('orcValidade').value, observacao: $('orcObservacao').value
  });
  if (r.erro) return mostrarMsg($('msgOrcamento'), r.erro, 'erro');
  orcItensTemp = [];
  ['orcClienteNome', 'orcClienteTelefone', 'orcDesconto', 'orcObservacao', 'orcPreco'].forEach(id => { if ($(id)) $(id).value = ''; });
  if ($('orcQtd')) $('orcQtd').value = 1;
  renderizarOrcamentos();
  mostrarMsg($('msgOrcamento'), '✅ Orçamento salvo: ' + BRL(totalOrcamento(r.orcamento)) + ', válido até ' + formatarDataBR(r.orcamento.validoAte) + '. Envie pelo WhatsApp na lista abaixo.', 'ok');
}
const ROTULO_STATUS_ORCAMENTO = { aberto: 'Aberto', aprovado: 'Aprovado', recusado: 'Recusado', expirado: 'Expirado', convertido: 'Virou venda' };
function renderizarOrcamentos() {
  const u = usuarioAtual(); if (!u) return;
  ligarBotoesQtdRapida();
  atualizarSeletorOrcamento(u);
  renderizarItensOrcamentoTemp();
  const el = $('listaOrcamentos'); if (!el) return;
  const lista = orcamentosDe(u).slice().reverse();
  el.innerHTML = lista.length ? lista.map(o => {
    const st = statusOrcamento(o);
    return `<div class="produto"><div class="info">
      <strong>${o.cliente && o.cliente.nome ? esc(o.cliente.nome) : 'Orçamento sem cliente'}</strong>
      <span class="badge ${st}">${ROTULO_STATUS_ORCAMENTO[st] || st}</span>
      ${(o.itens || []).map(it => `<div class="meta">• ${esc(it.nome)} × ${formatarQtd(it.qtd, (it.tipo === 'metro' || it.tipo === 'medida') ? simboloMedida(it.medida || 'm') : it.tipo === 'rolo' ? 'rolo(s)' : it.tipo === 'embalagem' ? 'embalagem(ns)' : '')} — ${BRL(it.total)}</div>`).join('')}
      ${o.desconto ? `<div class="meta">Desconto: − ${BRL(o.desconto)}</div>` : ''}
      <div class="meta">${formatarDataBR(o.criadoEm)} · válido até ${formatarDataBR(o.validoAte)}${o.cliente && o.cliente.telefone ? ' · ' + esc(o.cliente.telefone) : ''}${o.observacao ? ' · ' + esc(o.observacao) : ''}</div>
      </div>
      <div class="preco">${BRL(totalOrcamento(o))}</div>
      <div class="linha" style="flex-wrap:wrap;gap:4px">
        <button class="btn sec peq" data-orc-whats="${o.id}">WhatsApp</button>
        <button class="btn sec peq" data-orc-imprimir="${o.id}">Imprimir/PDF</button>
        ${st === 'aberto' || st === 'expirado' ? `<button class="btn peq" data-orc-aprovar="${o.id}">Aprovar</button><button class="btn sec peq" data-orc-recusar="${o.id}">Recusar</button>` : ''}
        ${st === 'aprovado' ? `<button class="btn peq" data-orc-converter="${o.id}">✅ Converter em venda</button><button class="btn sec peq" data-orc-recusar="${o.id}">Recusar</button>` : ''}
        <button class="btn sec peq" data-orc-excluir="${o.id}">Excluir</button>
      </div></div>`;
  }).join('') : '<p class="sub">Nenhum orçamento salvo ainda.</p>';
  const porId = id => orcamentosDe(u).find(x => x.id === id);
  el.querySelectorAll('[data-orc-whats]').forEach(b => b.onclick = () => { const o = porId(b.dataset.orcWhats); if (o) window.open(linkWhatsAppOrcamento(o), '_blank'); });
  el.querySelectorAll('[data-orc-imprimir]').forEach(b => b.onclick = () => imprimirOrcamento(b.dataset.orcImprimir));
  el.querySelectorAll('[data-orc-aprovar]').forEach(b => b.onclick = () => alterarStatusOrcamento(b.dataset.orcAprovar, 'aprovado'));
  el.querySelectorAll('[data-orc-recusar]').forEach(b => b.onclick = () => alterarStatusOrcamento(b.dataset.orcRecusar, 'recusado'));
  el.querySelectorAll('[data-orc-excluir]').forEach(b => b.onclick = () => { if (confirm('Excluir este orçamento?')) excluirOrcamento(b.dataset.orcExcluir); });
  el.querySelectorAll('[data-orc-converter]').forEach(b => b.onclick = () => {
    if (!confirm('Converter este orçamento em venda? O estoque baixa agora, pelo fluxo da aba Vendas.')) return;
    const r = converterOrcamentoEmVenda(b.dataset.orcConverter);
    if (r.erro) { alert(r.erro); if (carrinhoDe(u).length) mostrarAba('vendas'); }
    else alert('✅ Venda registrada: ' + BRL(r.venda.total) + '. Estoque baixado e venda no relatório.');
  });
}
/* ---------- contas a pagar ---------- */
function situacaoConta(c) {
  if (!c) return 'confirmada';
  if (c.situacao === 'ignorada') return 'ignorada';
  if (c.pago || c.situacao === 'paga') return 'paga';
  return c.situacao === 'a-confirmar' ? 'a-confirmar' : 'confirmada';
}
function contaAConfirmar(c) { return situacaoConta(c) === 'a-confirmar'; }
function contaIgnorada(c) { return situacaoConta(c) === 'ignorada'; }
function statusConta(c, hoje) {
  if (situacaoConta(c) === 'ignorada') return 'ignorada';
  if (situacaoConta(c) === 'paga') return 'pago';
  if (contaAConfirmar(c)) return 'a-confirmar';
  return c.vencimento && c.vencimento < (hoje || hojeISO()) ? 'vencida' : 'pendente';
}
function adicionarContaPagar(dados) {
  const u = usuarioAtual(); if (!u) return { erro: 'Entre na conta primeiro.' };
  dados = dados || {};
  const fornecedor = String(dados.fornecedor || '').trim().slice(0, 120);
  const valor = Math.round((parseFloat(String(dados.valor || 0).replace(',', '.')) || 0) * 100) / 100;
  if (!fornecedor) return { erro: 'Informe o fornecedor ou nome da conta.' };
  if (!(valor > 0)) return { erro: 'Informe um valor maior que zero.' };
  if (!dados.vencimento) return { erro: 'Informe a data de vencimento.' };
  const situacao = ['a-confirmar', 'confirmada', 'paga'].includes(dados.situacao) ? dados.situacao : 'confirmada';
  const carimbo = carimboOperador(u);
  const conta = { id: uid(), fornecedor, descricao: String(dados.descricao || '').trim().slice(0, 200), valor, vencimento: dados.vencimento, situacao, pago: situacao === 'paga', pagoEm: situacao === 'paga' ? hojeISO() : null, criadoEm: hojeISO(), ...carimbo, baixaOperadorId: situacao === 'paga' ? carimbo.operadorId : null, baixaOperadorNome: situacao === 'paga' ? carimbo.operadorNome : null, confirmacaoOperadorId: situacao === 'confirmada' ? carimbo.operadorId : null, confirmacaoOperadorNome: situacao === 'confirmada' ? carimbo.operadorNome : null, confirmadaEm: situacao === 'confirmada' ? hojeISO() : null, origem: dados.origem || 'manual', origemChaveNfe: dados.origemChaveNfe || null, origemDuplicata: dados.origemDuplicata || null, origemId: dados.origemId || null };
  contasPagarDe(u).push(conta);
  salvarDB();
  return { conta };
}
function confirmarContaPagar(id) {
  const u = usuarioAtual(); const c = u && contasPagarDe(u).find(x => x.id === id);
  if (!c || c.pago || contaIgnorada(c)) return null;
  c.situacao = 'confirmada'; c.confirmadaEm = hojeISO();
  const carimbo = carimboOperador(u);
  c.confirmacaoOperadorId = carimbo.operadorId; c.confirmacaoOperadorNome = carimbo.operadorNome;
  salvarDB(); renderizarContas();
  return c;
}
/* Ignorar: só a partir de a-confirmar. Valor desconsiderado: sai de
   lista principal/totais/fluxo/central, fica no filtro Ignoradas e
   não é recriado ao reimportar a mesma nota. Carimba quem ignorou. */
function desfazerIgnorarContaPagar(id) {
  const u = usuarioAtual(); const c = u && contasPagarDe(u).find(x => x.id === id);
  if (!c || !contaIgnorada(c)) return null;
  c.situacao = 'a-confirmar'; c.pago = false; c.pagoEm = null;
  delete c.ignoradaEm; c.ignoracaoOperadorId = null; c.ignoracaoOperadorNome = null;
  salvarDB(); renderizarContas();
  return c;
}
let toastIgnorarTimer = null;
function mostrarToastIgnorar(conta) {
  if (typeof document === 'undefined' || !document.body) return null;
  let t = document.getElementById('toastIgnorarConta');
  if (!t) { t = document.createElement('div'); t.id = 'toastIgnorarConta'; t.className = 'toast-desfazer'; document.body.appendChild(t); }
  t.innerHTML = '<span>🚫 Conta ignorada: ' + esc(conta.fornecedor) + ' · ' + BRL(conta.valor) + ' (valor desconsiderado)</span> <button type="button" class="btn peq" id="btnDesfazerIgnorar">Desfazer</button>';
  t.style.display = '';
  const btn = t.querySelector('#btnDesfazerIgnorar');
  if (btn) btn.onclick = () => { desfazerIgnorarContaPagar(conta.id); t.style.display = 'none'; };
  clearTimeout(toastIgnorarTimer);
  toastIgnorarTimer = setTimeout(() => { t.style.display = 'none'; }, 8000);
  return t;
}
function ignorarContaPagar(id) {
  const u = usuarioAtual(); const c = u && contasPagarDe(u).find(x => x.id === id);
  if (!c || !contaAConfirmar(c)) return null;
  c.situacao = 'ignorada'; c.pago = false; c.pagoEm = null; c.ignoradaEm = hojeISO();
  const carimbo = carimboOperador(u);
  c.ignoracaoOperadorId = carimbo.operadorId; c.ignoracaoOperadorNome = carimbo.operadorNome;
  salvarDB(); renderizarContas(); mostrarToastIgnorar(c);
  return c;
}
/* Duplicatas da NF-e -> contas A CONFIRMAR (regra do MARCO: só entra
   como compromisso depois que Marco/Flávia confirmarem que é deles;
   ignorada, o valor é desconsiderado e não volta). Anti-duplicidade
   pela chave da nota + nº da duplicata, em qualquer situação. */
/* Conversão NF-e -> medida do produto já configurado: nota em embalagem
   (CX/PCT/FD/RL/PT...) de produto vendido por kg/g/L/ml/cm/m entra
   multiplicada pela quantidade na embalagem; custo por medida =
   custo da embalagem ÷ quantidade. Sem embalagem conhecida, não inventa. */
function conversaoMedidaNfe(produto, item) {
  if (!produto || !item || !ehProdutoMedida(produto)) return null;
  const qtdEmb = quantidadeEmbalagemDe(produto);
  if (!(qtdEmb > 0) || medidaPrecoDe(produto) === 'un' || medidaPrecoDe(produto) === 'pct') return null;
  const unNota = String(item.unidadeNota || '').trim().toUpperCase();
  if (!UNIDADES_EMBALAGEM_NFE.includes(unNota)) return null;
  return { fator: qtdEmb, medida: medidaPrecoDe(produto),
    qtdEntrada: arredondarQtd(numeroFlexivel(item.qtd) * qtdEmb),
    custoEmbalagem: numeroFlexivel(item.custo),
    custoMedida: qtdEmb > 0 ? numeroFlexivel(item.custo) / qtdEmb : 0 };
}
function duplicataOrigemId(nota, dup) {
  const valor = Math.round((parseFloat(dup && dup.valor) || 0) * 100) / 100;
  return nota.chave + '|' + ((dup && dup.numero) || ((dup && dup.vencimento) + '|' + valor));
}
/* Classifica duplicatas da prévia: nova (futura, ainda sem conta),
   já existente (mesma chave+duplicata em qualquer situação) ou vencida. */
function classificarDuplicatasNfe(u, nota, hojeRef) {
  const ref = hojeRef || hojeISO();
  const existentes = new Set(contasPagarDe(u).map(c => c.origemId).filter(Boolean));
  const novas = [], jaExistentes = [], vencidas = [], vistas = new Set();
  for (const dup of (nota && nota.duplicatas) || []) {
    const valor = Math.round((parseFloat(dup.valor) || 0) * 100) / 100;
    if (!(valor > 0) || !dup.vencimento) continue;
    const id = duplicataOrigemId(nota, dup);
    if (vistas.has(id)) { jaExistentes.push(dup); continue; }
    vistas.add(id);
    if (existentes.has(id)) jaExistentes.push(dup);
    else if (dup.vencimento < ref) vencidas.push(dup);
    else novas.push(dup);
  }
  return { novas, jaExistentes, vencidas };
}
function registrarDuplicatasNfe(u, nota) {
  const criadas = [], jaExistiam = [];
  let desconsideradasVencidas = 0;
  for (const dup of (nota && nota.duplicatas) || []) {
    const valor = Math.round((parseFloat(dup.valor) || 0) * 100) / 100;
    if (!(valor > 0) || !dup.vencimento) continue;
    const origemId = duplicataOrigemId(nota, dup);
    const existente = contasPagarDe(u).find(c => c.origemId === origemId);
    if (existente) { jaExistiam.push(existente); continue; }
    /* Duplicata já vencida é considerada já paga: não cria conta. */
    if (dup.vencimento < hojeISO()) { desconsideradasVencidas++; continue; }
    const conta = { id: uid(), fornecedor: String(nota.fornecedor || 'Fornecedor NF-e').slice(0, 120),
      descricao: ('Duplicata ' + (dup.numero || '') + ' da NF-e ' + (nota.numero || '') + (nota.pedido ? ' · pedido ' + nota.pedido : '') + ' — conferir se é nossa').slice(0, 200),
      valor, vencimento: dup.vencimento, situacao: 'a-confirmar', pago: false, pagoEm: null,
      criadoEm: hojeISO(), ...carimboOperador(u),
      baixaOperadorId: null, baixaOperadorNome: null,
      confirmacaoOperadorId: null, confirmacaoOperadorNome: null, confirmadaEm: null,
      origem: 'nfe', origemChaveNfe: nota.chave, origemDuplicata: dup.numero || '', origemId };
    contasPagarDe(u).push(conta); criadas.push(conta);
  }
  return { criadas, jaExistiam, desconsideradasVencidas };
}
function alterarSituacaoConta(id, situacao) {
  const u = usuarioAtual(); const c = u && contasPagarDe(u).find(x => x.id === id);
  if (!c || contaIgnorada(c) || !['a-confirmar', 'confirmada', 'paga', 'ignorada'].includes(situacao)) return null;
  if (situacao === 'ignorada') return ignorarContaPagar(id);
  if (situacao === 'confirmada') return confirmarContaPagar(id);
  /* A confirmar não pode ser paga direto: confirmar antes (ou ignorar). */
  if (situacao === 'paga') { if (contaAConfirmar(c)) return null; if (!c.pago) return alternarContaPaga(id); return c; }
  c.situacao = 'a-confirmar'; c.pago = false; c.pagoEm = null;
  c.baixaOperadorId = null; c.baixaOperadorNome = null;
  salvarDB(); renderizarContas();
  return c;
}
function alternarContaPaga(id) {
  const u = usuarioAtual(); const c = u && contasPagarDe(u).find(x => x.id === id);
  if (!c || contaAConfirmar(c) || contaIgnorada(c)) return null;
  c.pago = !c.pago; c.pagoEm = c.pago ? hojeISO() : null;
  c.situacao = c.pago ? 'paga' : 'confirmada';
  const carimboBaixa = c.pago ? carimboOperador(u) : { operadorId: null, operadorNome: null };
  c.baixaOperadorId = carimboBaixa.operadorId; c.baixaOperadorNome = carimboBaixa.operadorNome;
  salvarDB(); renderizarContas();
  return c;
}
function excluirContaPagar(id) {
  const u = usuarioAtual(); if (!u) return;
  u.contasPagar = contasPagarDe(u).filter(x => x.id !== id);
  salvarDB(); renderizarContas();
}
function resumoContasPagar(u, hoje) {
  const ref = hoje || hojeISO(), mes = ref.slice(0, 7);
  const contas = contasPagarDe(u);
  const soma = lista => Math.round(lista.reduce((s, c) => s + (c.valor || 0), 0) * 100) / 100;
  const pendentes = contas.filter(c => situacaoConta(c) === 'confirmada');
  const aConfirmar = contas.filter(c => contaAConfirmar(c));
  const vencidas = pendentes.filter(c => statusConta(c, ref) === 'vencida');
  const vencemMes = pendentes.filter(c => (c.vencimento || '').slice(0, 7) === mes);
  const ignoradas = contas.filter(c => contaIgnorada(c));
  return { pendente: soma(pendentes), qtdPendente: pendentes.length, vencido: soma(vencidas), qtdVencido: vencidas.length, mes: soma(vencemMes), qtdMes: vencemMes.length, aConfirmar: soma(aConfirmar), qtdAConfirmar: aConfirmar.length, ignorada: soma(ignoradas), qtdIgnorada: ignoradas.length };
}
function renderizarContas() {
  const u = usuarioAtual(); if (!u) return;
  const filtroEl = $('filtroContas');
  if (filtroEl && !filtroEl.dataset.ligado) { filtroEl.dataset.ligado = '1'; filtroEl.addEventListener('change', renderizarContas); }
  if ($('contaVencimento') && !$('contaVencimento').value) $('contaVencimento').value = hojeISO();
  const r = resumoContasPagar(u);
  const resumo = $('resumoContas');
  if (resumo) resumo.innerHTML = `<div class="grid2">
    <div class="card"><strong>A pagar (pendente)</strong><div class="preco">${BRL(r.pendente)}</div><div class="meta">${r.qtdPendente} conta(s)</div></div>
    <div class="card"><strong>Vencidas</strong><div class="preco ${r.qtdVencido ? 'estoque-baixo' : ''}">${BRL(r.vencido)}</div><div class="meta">${r.qtdVencido} conta(s)${r.qtdVencido ? ' — ⚠ pague ou renegocie' : ''}</div></div>
    <div class="card"><strong>Vencem este mês</strong><div class="preco">${BRL(r.mes)}</div><div class="meta">${r.qtdMes} conta(s) confirmada(s)</div></div>
    <div class="card"><strong>❓ A confirmar</strong><div class="preco">${BRL(r.aConfirmar)}</div><div class="meta">${r.qtdAConfirmar} conta(s) aguardando confirmação — fora dos totais e do fluxo previsto</div></div>
  </div>`;
  const el = $('listaContas'); if (!el) return;
  const filtro = (($('filtroContas') || {}).value) || '';
  const ordemSituacao = c => contaAConfirmar(c) ? 0 : (situacaoConta(c) === 'confirmada' ? 1 : (situacaoConta(c) === 'paga' ? 2 : 3));
  const lista = contasPagarDe(u).filter(c => filtro ? situacaoConta(c) === filtro : !contaIgnorada(c))
    .slice().sort((a, b) => (ordemSituacao(a) - ordemSituacao(b)) || String(a.vencimento).localeCompare(String(b.vencimento)));
  el.innerHTML = lista.length ? lista.map(c => {
    const st = statusConta(c);
    return `<div class="produto"><div class="info">
      <strong>${esc(c.fornecedor)}</strong> <span class="badge ${st}">${st === 'pago' ? 'Pago' : st === 'a-confirmar' ? '❓ A confirmar' : st === 'ignorada' ? '🚫 Ignorada' : st === 'vencida' ? '⚠ Vencida' : 'Confirmada'}</span>
      <div class="meta">Vencimento: ${formatarDataBR(c.vencimento)}${c.descricao ? ' · ' + esc(c.descricao) : ''}${c.pago && c.pagoEm ? ' · pago em ' + formatarDataBR(c.pagoEm) : ''}${contaAConfirmar(c) ? ' · <strong>conta a confirmar</strong>: é nossa mesmo? Confirme para entrar nos totais/fluxo, ou ignore para desconsiderar o valor' : ''}${contaIgnorada(c) ? ' · ignorada' + (c.ignoracaoOperadorNome ? ' por ' + esc(c.ignoracaoOperadorNome) : '') + (c.ignoradaEm ? ' em ' + formatarDataBR(c.ignoradaEm) : '') + ' · valor desconsiderado, não volta' : ''}${c.confirmacaoOperadorNome && situacaoConta(c) === 'confirmada' ? ' · confirmada por ' + esc(c.confirmacaoOperadorNome) : ''}</div>
      </div>
      <div class="preco">${BRL(c.valor)}</div>
      <div class="linha" style="flex-wrap:wrap;gap:4px">
        ${contaAConfirmar(c) ? `<button class="btn peq" data-conta-confirmar="${c.id}">✔ Confirmar — é nossa</button>
        <button class="btn peq perigo" data-conta-ignorar="${c.id}">🚫 Ignorar — não é nossa</button>` :
        contaIgnorada(c) ? `<button class="btn sec peq" data-conta-excluir="${c.id}">Excluir</button>` : `
        <button class="btn ${c.pago ? 'sec' : ''} peq" data-conta-pagar="${c.id}">${c.pago ? 'Desmarcar pago' : 'Marcar pago'}</button>
        <label style="margin:0">Situação <select data-conta-situacao="${c.id}" style="width:auto">
          <option value="a-confirmar">A confirmar</option>
          <option value="confirmada" ${situacaoConta(c) === 'confirmada' ? 'selected' : ''}>Confirmada</option>
          <option value="paga" ${situacaoConta(c) === 'paga' ? 'selected' : ''}>Paga</option>
        </select></label>
        <button class="btn sec peq" data-conta-excluir="${c.id}">Excluir</button>`}
      </div></div>`;
  }).join('') : '<p class="sub">Nenhuma conta neste filtro.</p>';
  el.querySelectorAll('[data-conta-confirmar]').forEach(b => b.onclick = () => confirmarContaPagar(b.dataset.contaConfirmar));
  el.querySelectorAll('[data-conta-ignorar]').forEach(b => b.onclick = () => ignorarContaPagar(b.dataset.contaIgnorar));
  el.querySelectorAll('[data-conta-situacao]').forEach(sel => sel.onchange = () => alterarSituacaoConta(sel.dataset.contaSituacao, sel.value));
  el.querySelectorAll('[data-conta-pagar]').forEach(b => b.onclick = () => alternarContaPaga(b.dataset.contaPagar));
  el.querySelectorAll('[data-conta-excluir]').forEach(b => b.onclick = () => { if (confirm('Excluir esta conta?')) excluirContaPagar(b.dataset.contaExcluir); });
  renderizarReceber();
  renderizarFluxoPrevisto();
}
/* ---------- lucro estimado ----------
   Receita = total da venda (já com desconto). Custo = custo cadastrado
   (foto do custo na venda, quando existe; senão o custo atual do
   produto) × unidades vendidas. Produto sem custo ou fora do catálogo
   entra com custo 0 e é sinalizado, para o lucro não parecer maior. */
function lucroPeriodo(u, vendas) {
  let receita = 0, custo = 0, itensSemCusto = 0;
  (vendas || []).forEach(v => {
    receita += v.total || 0;
    const itens = Array.isArray(v.itens) ? v.itens : [{ produtoId: v.produtoId, quantidade: v.quantidade || 0, custoUnit: v.custoUnit }];
    itens.forEach(it => {
      const p = it.produtoId ? u.produtos.find(x => x.id === it.produtoId) : null;
      const custoUnit = it.custoUnit != null ? it.custoUnit : (p ? custoUnitarioEstoque(p) : 0);
      if (!(custoUnit > 0)) itensSemCusto++;
      custo += (custoUnit || 0) * (it.quantidade || 0);
    });
  });
  receita = Math.round(receita * 100) / 100;
  custo = Math.round(custo * 100) / 100;
  const lucro = Math.round((receita - custo) * 100) / 100;
  return { receita, custo, lucro, margemPct: receita > 0 ? Math.round(lucro / receita * 1000) / 10 : 0, itensSemCusto };
}



/* ---------- 7. operadores internos (quem vendeu o quê) ----------
   Mesma conta Google nos dois aparelhos: perfil interno sem senha/PIN.
   Cadastro sincroniza (backup/Drive); a SELEÇÃO fica só neste aparelho
   (localStorage), para Marco e Flávia usarem ao mesmo tempo. */
const OPERADOR_LOCAL_KEY = 'nvprint3d_operador_atual_v1';
function garantirOperadores(u) {
  if (!u) return [];
  if (!Array.isArray(u.operadores) || !u.operadores.length) {
    u.operadores = [
      { id: 'op-marco', nome: 'Marco', cor: '#0d9488', ativo: true, criadoEm: hojeISO() },
      { id: 'op-flavia', nome: 'Flávia', cor: '#db2777', ativo: true, criadoEm: hojeISO() }
    ];
  }
  return u.operadores;
}
function operadoresAtivos(u) { return garantirOperadores(u).filter(o => o.ativo !== false); }
function selecaoOperadorLocal(u) {
  try {
    const mapa = JSON.parse(localStorage.getItem(OPERADOR_LOCAL_KEY)) || {};
    return mapa[String((u && u.email) || '').toLowerCase()] || null;
  } catch (e) { return null; }
}
function operadorSelecionadoExplicitamente(u) {
  const id = selecaoOperadorLocal(u);
  return id ? operadoresAtivos(u).find(o => o.id === id) || null : null;
}
/* Padrão sensato sem travar: sem seleção neste aparelho, vale o primeiro
   operador ativo (Marco) e a central pede para confirmar quem está usando. */
function operadorAtual(u) {
  u = u || usuarioAtual(); if (!u) return null;
  return operadorSelecionadoExplicitamente(u) || operadoresAtivos(u)[0] || null;
}
function selecionarOperador(id) {
  const u = usuarioAtual(); if (!u) return { erro: 'Entre na conta primeiro.' };
  const op = operadoresAtivos(u).find(o => o.id === id);
  if (!op) return { erro: 'Operador não encontrado ou desativado.' };
  try {
    const mapa = JSON.parse(localStorage.getItem(OPERADOR_LOCAL_KEY)) || {};
    mapa[String(u.email || '').toLowerCase()] = op.id;
    localStorage.setItem(OPERADOR_LOCAL_KEY, JSON.stringify(mapa));
  } catch (e) {}
  atualizarTopoOperador();
  return { operador: op };
}
function carimboOperador(u) {
  const op = operadorAtual(u || usuarioAtual());
  return op ? { operadorId: op.id, operadorNome: op.nome } : { operadorId: null, operadorNome: null };
}
function nomeOperadorRegistro(reg) {
  return (reg && reg.operadorNome) || 'Não identificado';
}
function adicionarOperador(dados) {
  const u = usuarioAtual(); if (!u) return { erro: 'Entre na conta primeiro.' };
  dados = dados || {};
  const nome = String(dados.nome || '').trim().slice(0, 60);
  if (!nome) return { erro: 'Informe o nome do operador.' };
  if (garantirOperadores(u).some(o => o.nome.toLowerCase() === nome.toLowerCase()))
    return { erro: 'Já existe um operador com esse nome.' };
  const cor = /^#[0-9a-f]{6}$/i.test(String(dados.cor || '')) ? dados.cor : '#0d9488';
  const operador = { id: uid(), nome, cor, ativo: true, criadoEm: hojeISO() };
  u.operadores.push(operador);
  salvarDB();
  return { operador };
}
function editarOperador(id, dados) {
  const u = usuarioAtual(); if (!u) return { erro: 'Entre na conta primeiro.' };
  const op = garantirOperadores(u).find(o => o.id === id);
  if (!op) return { erro: 'Operador não encontrado.' };
  dados = dados || {};
  const nome = String(dados.nome != null ? dados.nome : op.nome).trim().slice(0, 60);
  if (!nome) return { erro: 'Informe o nome do operador.' };
  if (u.operadores.some(o => o.id !== id && o.nome.toLowerCase() === nome.toLowerCase()))
    return { erro: 'Já existe um operador com esse nome.' };
  op.nome = nome;
  if (/^#[0-9a-f]{6}$/i.test(String(dados.cor || ''))) op.cor = dados.cor;
  salvarDB(); atualizarTopoOperador();
  return { operador: op };
}
function alternarOperadorAtivo(id) {
  const u = usuarioAtual(); if (!u) return { erro: 'Entre na conta primeiro.' };
  const op = garantirOperadores(u).find(o => o.id === id);
  if (!op) return { erro: 'Operador não encontrado.' };
  if (op.ativo !== false && operadoresAtivos(u).length <= 1)
    return { erro: 'Precisa sobrar pelo menos um operador ativo.' };
  op.ativo = op.ativo === false ? true : false;
  salvarDB(); atualizarTopoOperador();
  return { operador: op };
}
function atualizarTopoOperador() {
  const btn = $('btnOperadorTopo'); const u = usuarioAtual();
  if (!btn) return;
  if (!u) { btn.classList.add('escondido'); return; }
  const op = operadorAtual(u);
  btn.classList.remove('escondido');
  btn.textContent = '👤 ' + (op ? op.nome : 'Operador');
  btn.title = 'Operador neste aparelho: ' + (op ? op.nome : 'nenhum') + ' — toque para trocar';
  btn.style.borderColor = op && op.cor ? op.cor : '';
}
function renderizarOperadores() {
  const u = usuarioAtual(); const el = $('listaOperadores'); if (!u || !el) return;
  const atual = operadorAtual(u);
  el.innerHTML = garantirOperadores(u).map(o => {
    const inicial = esc((o.nome || '?').trim().charAt(0).toUpperCase());
    const cor = /^#[0-9a-f]{6}$/i.test(String(o.cor || '')) ? o.cor : '#0d9488';
    return '<div class="produto"><div class="info">' +
      '<span class="badge" style="background:' + cor + ';color:#fff">' + inicial + '</span> ' +
      '<strong>' + esc(o.nome) + '</strong>' +
      (atual && atual.id === o.id ? ' <span class="badge aprovado">neste aparelho</span>' : '') +
      (o.ativo === false ? ' <span class="badge expirado">desativado</span>' : '') +
      '<div class="linha" style="flex-wrap:wrap;gap:6px;margin-top:8px;align-items:end">' +
      '<label style="margin:0">Nome<input id="operadorNome-' + o.id + '" value="' + esc(o.nome) + '" style="width:160px"></label>' +
      '<label style="margin:0">Cor<input type="color" id="operadorCor-' + o.id + '" value="' + cor + '" style="width:70px;padding:4px"></label>' +
      '<button class="btn sec peq" data-operador-salvar="' + o.id + '">Salvar</button>' +
      (o.ativo !== false ? '<button class="btn peq" data-operador-usar="' + o.id + '">Usar neste aparelho</button>' : '') +
      '<button class="btn sec peq" data-operador-ativo="' + o.id + '">' + (o.ativo === false ? 'Reativar' : 'Desativar') + '</button>' +
      '</div></div></div>';
  }).join('');
  el.querySelectorAll('[data-operador-usar]').forEach(b => b.onclick = () => {
    const r = selecionarOperador(b.dataset.operadorUsar);
    if (r.erro) return mostrarMsg($('msgOperador'), r.erro, 'erro');
    renderizarOperadores(); renderizarInicio();
    mostrarMsg($('msgOperador'), '✅ Operador neste aparelho: ' + r.operador.nome + '.', 'ok');
  });
  el.querySelectorAll('[data-operador-salvar]').forEach(b => b.onclick = () => {
    const id = b.dataset.operadorSalvar;
    const r = editarOperador(id, { nome: (($('operadorNome-' + id) || {}).value), cor: (($('operadorCor-' + id) || {}).value) });
    if (r.erro) return mostrarMsg($('msgOperador'), r.erro, 'erro');
    renderizarOperadores();
    mostrarMsg($('msgOperador'), '✅ Operador atualizado: ' + r.operador.nome + ' (histórico antigo mantém o nome da época).', 'ok');
  });
  el.querySelectorAll('[data-operador-ativo]').forEach(b => b.onclick = () => {
    const r = alternarOperadorAtivo(b.dataset.operadorAtivo);
    if (r.erro) return mostrarMsg($('msgOperador'), r.erro, 'erro');
    renderizarOperadores();
    mostrarMsg($('msgOperador'), r.operador.ativo ? 'Operador reativado: ' + r.operador.nome : 'Operador desativado: ' + r.operador.nome + ' (histórico preservado).', 'ok');
  });
}
function vendasPorOperador(u, vendas) {
  const mapa = {};
  (vendas || []).forEach(v => {
    const nome = nomeOperadorRegistro(v);
    const k = v.operadorId || 'nao-identificado';
    if (!mapa[k]) mapa[k] = { operadorId: v.operadorId || null, nome, vendas: 0, total: 0 };
    mapa[k].vendas++;
    mapa[k].total = Math.round((mapa[k].total + (v.total || 0)) * 100) / 100;
  });
  return Object.values(mapa).sort((a, b) => b.total - a.total);
}


/* ---------- fase 1: central, estoque, reposição, receber, caixa, decisão ----------
   Sem servidor e
   sem custo: tudo mora nos dados da conta (backup + Drive), com padrões
   seguros para backup antigo. Histórico de estoque começa nesta versão. */
let origemProximaVenda = null;
let orcamentoProximaVendaId = null; /* v52: liga venda ao orçamento p/ merge */
let caixaSangriasTemp = [];
let caixaDataCarregada = '';
function dinheiro(v) { return Math.round((parseFloat(String(v ?? 0).replace(',', '.')) || 0) * 100) / 100; }
function dataValidaISO(d) { return /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !isNaN(Date.parse(d + 'T12:00:00')); }
function diasEntreISO(de, ate) {
  if (!dataValidaISO(de) || !dataValidaISO(ate)) return 0;
  return Math.round((Date.parse(ate + 'T12:00:00') - Date.parse(de + 'T12:00:00')) / 86400000);
}
function estoqueIdealDe(p) { return p && p.estoqueIdeal != null ? Math.max(0, numeroFlexivel(p.estoqueIdeal)) : 0; }
function movimentacoesDe(u) { if (!Array.isArray(u.movimentacoesEstoque)) u.movimentacoesEstoque = []; return u.movimentacoesEstoque; }
function fechamentosDe(u) { if (!Array.isArray(u.fechamentosCaixa)) u.fechamentosCaixa = []; return u.fechamentosCaixa; }
function garantirFase1(u) { movimentacoesDe(u); fechamentosDe(u); return u; }
/* ---------- v52: sincronização sem perder venda ----------
   Merge seguro no conflito: só listas append-only entram (vendas,
   pagamentos de fiado, movimentações). Produtos/contas/fechamentos/
   ajustes/carrinho continuam valendo o vencedor; o perdedor inteiro
   segue guardado no backup de conflito. */
function vendasExcluidasDe(u) {
  if (!Array.isArray(u.vendasExcluidas)) u.vendasExcluidas = [];
  const vistos = new Set();
  u.vendasExcluidas = u.vendasExcluidas.filter(x => {
    const id = x && (typeof x === 'string' ? x : x.id);
    if (!id || vistos.has(id)) return false;
    vistos.add(id); return true;
  }).map(x => typeof x === 'string' ? { id: x, em: null } : { id: x.id, em: x.em || null });
  return u.vendasExcluidas;
}
function registrarVendaExcluida(u, id) {
  const lista = vendasExcluidasDe(u);
  if (id && !lista.some(x => x.id === id)) lista.push({ id, em: new Date().toISOString() });
  return lista;
}
function chavePagamentoFiado(pg) {
  if (pg && pg.id) return 'id:' + pg.id;
  return 'semid:' + [pg && pg.data || '', dinheiro(pg && pg.valor), pg && (pg.operadorId || pg.operadorNome) || '', pg && pg.formaPagamento || ''].join('|');
}
function recalcularRecebidoFiado(v) {
  if (!v || v.pagamento !== 'Fiado') return v;
  const pagamentos = pagamentosFiadoDe(v);
  if (pagamentos.length) {
    const pago = pagamentos.reduce((soma, pg) => soma + (pg.valor || 0), 0);
    v.recebido = pago >= (v.total || 0) - 0.005;
    v.recebidoEm = v.recebido ? pagamentos.map(pg => pg.data || '').sort().pop() || null : null;
  }
  return v;
}
const ORIGENS_MOV_OPERACIONAIS = ['venda', 'orçamento convertido', 'exclusão de venda', 'importação NF-e', 'devolução'];
function mesclarDadosConflito(vencedor, perdedor) {
  const resumo = { vendasIncorporadas: 0, pagamentosFiadoIncorporados: 0, movimentacoesIncorporadas: 0,
    deltasAplicados: 0, ajustesManuais: [], orcamentosConvertidos: 0, vendasExcluidasAplicadas: 0,
    datasCaixaReconferir: [], movSemProduto: 0 };
  if (!vencedor || !perdedor) return resumo;
  ['produtos', 'vendas', 'orcamentos', 'movimentacoesEstoque'].forEach(k => {
    if (!Array.isArray(vencedor[k])) vencedor[k] = [];
    if (!Array.isArray(perdedor[k])) perdedor[k] = [];
  });
  /* tombstones dos dois lados */
  const excluidas = new Map();
  [...vendasExcluidasDe(vencedor), ...vendasExcluidasDe(perdedor)].forEach(x => {
    if (!excluidas.has(x.id) || (x.em && (!excluidas.get(x.id).em || x.em < excluidas.get(x.id).em))) excluidas.set(x.id, x);
  });
  vencedor.vendasExcluidas = [...excluidas.values()];
  const antesVendas = vencedor.vendas.length;
  vencedor.vendas = vencedor.vendas.filter(v => v && !excluidas.has(v.id));
  resumo.vendasExcluidasAplicadas = antesVendas - vencedor.vendas.length;
  /* vendas: união por id + união de pagamentos de fiado */
  const porId = new Map(vencedor.vendas.map(v => [v.id, v]));
  perdedor.vendas.forEach(vp => {
    if (!vp || !vp.id || excluidas.has(vp.id)) return;
    const atual = porId.get(vp.id);
    if (!atual) {
      const nova = recalcularRecebidoFiado(JSON.parse(JSON.stringify(vp)));
      vencedor.vendas.push(nova); porId.set(nova.id, nova);
      resumo.vendasIncorporadas++;
      if (nova.data && !resumo.datasCaixaReconferir.includes(nova.data)) resumo.datasCaixaReconferir.push(nova.data);
      return;
    }
    const chaves = new Set(pagamentosFiadoDe(atual).map(chavePagamentoFiado));
    pagamentosFiadoDe(vp).forEach(pg => {
      const chave = chavePagamentoFiado(pg);
      if (chaves.has(chave)) return;
      chaves.add(chave);
      if (!Array.isArray(atual.pagamentosFiado)) atual.pagamentosFiado = [];
      atual.pagamentosFiado.push(JSON.parse(JSON.stringify(pg)));
      resumo.pagamentosFiadoIncorporados++;
      const dataPg = pg.data || atual.data;
      if (dataPg && !resumo.datasCaixaReconferir.includes(dataPg)) resumo.datasCaixaReconferir.push(dataPg);
    });
    /* fiado antigo quitado sem lista de pagamentos em um dos lados */
    if (!pagamentosFiadoDe(atual).length && !pagamentosFiadoDe(vp).length && vp.recebido && !atual.recebido) {
      atual.recebido = true; atual.recebidoEm = vp.recebidoEm || atual.recebidoEm || null;
      resumo.pagamentosFiadoIncorporados++;
    }
    recalcularRecebidoFiado(atual);
  });
  /* movimentações novas: histórico append-only; delta só operacional
     e só em produto que existe no vencedor (nunca ressuscita apagado) */
  const movIds = new Set(vencedor.movimentacoesEstoque.map(m => m && m.id));
  const produtosPorId = new Map(vencedor.produtos.map(p => [p.id, p]));
  perdedor.movimentacoesEstoque.forEach(mp => {
    if (!mp || !mp.id || movIds.has(mp.id)) return;
    movIds.add(mp.id);
    vencedor.movimentacoesEstoque.push(JSON.parse(JSON.stringify(mp)));
    resumo.movimentacoesIncorporadas++;
    const delta = numeroFlexivel(mp.delta);
    if (!delta) return;
    if (mp.origem === 'ajuste manual') {
      resumo.ajustesManuais.push({ produtoNome: mp.produtoNome || 'Produto', delta });
      return;
    }
    if (!ORIGENS_MOV_OPERACIONAIS.includes(mp.origem) && mp.tipo !== 'devolucao') return;
    const p = produtosPorId.get(mp.produtoId);
    if (!p) { resumo.movSemProduto++; return; }
    p.estoque = arredondarQtd((p.estoque || 0) + delta);
    resumo.deltasAplicados++;
  });
  /* orçamento cuja venda já existe não pode converter de novo */
  const vendaIds = new Set(vencedor.vendas.map(v => v.id));
  const orcConvertidos = new Map();
  vencedor.vendas.forEach(v => { if (v.orcamentoId) orcConvertidos.set(v.orcamentoId, v.id); });
  perdedor.orcamentos.forEach(o => {
    if (o && o.status === 'convertido' && o.vendaId && vendaIds.has(o.vendaId)) orcConvertidos.set(o.id, o.vendaId);
  });
  vencedor.orcamentos.forEach(o => {
    if (o && o.status !== 'convertido' && orcConvertidos.has(o.id)) {
      o.status = 'convertido'; o.vendaId = orcConvertidos.get(o.id);
      resumo.orcamentosConvertidos++;
    }
  });
  resumo.datasCaixaReconferir.sort();
  return resumo;
}
function textoResumoMergeSync(r) {
  if (!r) return '';
  const partes = [];
  if (r.vendasIncorporadas) partes.push(r.vendasIncorporadas + ' venda(s) do outro aparelho incorporada(s)');
  if (r.pagamentosFiadoIncorporados) partes.push(r.pagamentosFiadoIncorporados + ' pagamento(s) de fiado incorporado(s)');
  if (r.movimentacoesIncorporadas) partes.push(r.movimentacoesIncorporadas + ' movimentação(ões) de estoque incorporada(s)');
  if (r.vendasExcluidasAplicadas) partes.push(r.vendasExcluidasAplicadas + ' venda(s) excluída(s) mantida(s) excluída(s)');
  if (r.orcamentosConvertidos) partes.push(r.orcamentosConvertidos + ' orçamento(s) marcado(s) como convertido(s)');
  let txt = partes.length ? 'Merge seguro: ' + partes.join('; ') + '.' : 'Nenhuma venda/movimentação nova para incorporar.';
  if (r.ajustesManuais && r.ajustesManuais.length)
    txt += ' ⚠ Ajuste(s) manual(is) de estoque do outro aparelho NÃO aplicado(s), confira: ' +
      r.ajustesManuais.map(a => a.produtoNome + ' (' + (a.delta > 0 ? '+' : '') + a.delta + ')').join(', ') + '.';
  if (r.datasCaixaReconferir && r.datasCaixaReconferir.length)
    txt += ' Reconferir o caixa do(s) dia(s): ' + r.datasCaixaReconferir.map(formatarDataBR).join(', ') + '.';
  return txt;
}

const ROTULO_MOVIMENTO = { entrada: 'Entrada', saida: 'Saída', ajuste: 'Ajuste', perda: 'Perda', devolucao: 'Devolução' };
function registrarMovimentacaoEstoque(u, p, delta, tipo, motivo, origem, refId, antes, depois) {
  if (!u || !p || !delta) return null;
  const mov = {
    id: uid(), em: new Date().toISOString(), data: hojeISO(),
    produtoId: p.id, produtoNome: p.nome || 'Produto',
    tipo: ROTULO_MOVIMENTO[tipo] ? tipo : 'ajuste',
    delta, antes: antes != null ? antes : (p.estoque || 0) - delta,
    depois: depois != null ? depois : (p.estoque || 0),
    unidadeEstoque: simboloEstoque(p), motivo: String(motivo || '').slice(0, 200), origem: String(origem || '').slice(0, 80), refId: refId || null,
    ...carimboOperador(u)
  };
  movimentacoesDe(u).push(mov);
  return mov;
}
function alterarEstoque(u, p, delta, tipo, motivo, origem, refId) {
  if (!u || !p) return { erro: 'Produto não encontrado.' };
  delta = ehMedidaFracionada(p) ? arredondarQtd(numeroFlexivel(delta)) : parseInt(delta) || 0;
  if (!delta) return { antes: p.estoque || 0, depois: p.estoque || 0, movimento: null };
  const antes = p.estoque || 0;
  const depois = arredondarQtd(antes + delta);
  if (depois < 0 && (bloquearVendaSemEstoque(u) || !['venda', 'orçamento convertido'].includes(origem))) return { erro: 'Estoque de "' + p.nome + '" ficaria negativo (' + formatarQtd(antes) + ' → ' + formatarQtd(depois) + '). Nada foi alterado.' };
  p.estoque = depois;
  const movimento = registrarMovimentacaoEstoque(u, p, delta, tipo, motivo, origem, refId, antes, depois);
  return { antes, depois, movimento };
}
function aplicarAjusteEstoque(dados) {
  const u = usuarioAtual(); if (!u) return { erro: 'Entre na conta primeiro.' };
  dados = dados || {};
  const p = u.produtos.find(x => x.id === dados.produtoId);
  if (!p) return { erro: 'Selecione um produto.' };
  const tipo = ROTULO_MOVIMENTO[dados.tipo] ? dados.tipo : 'ajuste';
  const qtd = ehMedidaFracionada(p) ? arredondarQtd(numeroFlexivel(dados.quantidade)) : parseInt(dados.quantidade);
  if (!isFinite(qtd) || qtd === 0) return { erro: 'Informe uma quantidade diferente de zero.' };
  let delta;
  if (tipo === 'entrada' || tipo === 'devolucao') {
    if (qtd < 0) return { erro: 'Para entrada/devolução, a quantidade deve ser positiva.' };
    delta = qtd;
  } else if (tipo === 'saida' || tipo === 'perda') {
    if (qtd < 0) return { erro: 'Para saída/perda, a quantidade deve ser positiva.' };
    delta = -qtd;
  } else delta = qtd;
  const motivo = String(dados.motivo || '').trim() || ROTULO_MOVIMENTO[tipo] + ' manual';
  const r = alterarEstoque(u, p, delta, tipo, motivo, 'ajuste manual');
  if (r.erro) return r;
  salvarDB();
  return { produto: p, antes: r.antes, depois: r.depois, movimento: r.movimento };
}

/* ----- 4. fiado / contas a receber (helpers usados pela central) ----- */
function pagamentosFiadoDe(v) { return Array.isArray(v.pagamentosFiado) ? v.pagamentosFiado : []; }
function saldoFiado(v) {
  if (!v || v.pagamento !== 'Fiado') return 0;
  const pagamentos = pagamentosFiadoDe(v);
  if (!pagamentos.length && v.recebido) return 0;
  const pago = pagamentos.reduce((s, pg) => s + (pg.valor || 0), 0);
  return Math.max(0, Math.round(((v.total || 0) - pago) * 100) / 100);
}
function vencimentoFiado(v) {
  if (v && dataValidaISO(v.fiadoVencimento)) return v.fiadoVencimento;
  return somarDiasISO((v && v.data) || hojeISO(), 30);
}
function fiadoVencido(v, hoje) { return saldoFiado(v) > 0 && vencimentoFiado(v) < (hoje || hojeISO()); }
function registrarPagamentoFiado(vendaId, dados) {
  const u = usuarioAtual(); if (!u) return { erro: 'Entre na conta primeiro.' };
  const v = u.vendas.find(x => x.id === vendaId);
  if (!v || v.pagamento !== 'Fiado') return { erro: 'Venda no fiado não encontrada.' };
  dados = dados || {};
  const saldo = saldoFiado(v);
  if (!(saldo > 0)) return { erro: 'Este fiado já está quitado.' };
  const valor = dinheiro(dados.valor);
  if (!(valor > 0)) return { erro: 'Informe um valor de pagamento maior que zero.' };
  if (valor > saldo + 0.005) return { erro: 'Pagamento maior que o saldo do fiado (' + BRL(saldo) + '). Confira o valor.' };
  const forma = ['Pix', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito', 'Outro'].includes(dados.formaPagamento) ? dados.formaPagamento : 'Pix';
  if (!Array.isArray(v.pagamentosFiado)) v.pagamentosFiado = [];
  const pagamento = { id: uid(), data: dataValidaISO(dados.data) ? dados.data : hojeISO(), valor, formaPagamento: forma, observacao: String(dados.observacao || '').trim().slice(0, 200), ...carimboOperador(u) };
  v.pagamentosFiado.push(pagamento);
  const novoSaldo = saldoFiado(v);
  v.recebido = novoSaldo <= 0;
  v.recebidoEm = v.recebido ? pagamento.data : null;
  salvarDB();
  return { venda: v, pagamento, saldo: novoSaldo };
}
function textoLembreteFiado(v) {
  const nome = v.cliente && v.cliente.nome ? v.cliente.nome : '';
  return 'Olá' + (nome ? ' ' + nome : '') + '! Passando para lembrar do fiado de ' + BRL(saldoFiado(v)) +
    ' (compra de ' + formatarDataBR(v.data) + ', vencimento ' + formatarDataBR(vencimentoFiado(v)) + ').' +
    ' Quando puder, me chama para acertarmos. Obrigado!';
}
function linkLembreteFiado(v) {
  const tel = String((v.cliente && v.cliente.telefone) || '').replace(/\D/g, '');
  return 'https://wa.me/' + (tel ? '55' + tel : '') + '?text=' + encodeURIComponent(textoLembreteFiado(v));
}
function fiadosAbertos(u) {
  return (u.vendas || []).filter(v => v.pagamento === 'Fiado' && saldoFiado(v) > 0)
    .slice().sort((a, b) => vencimentoFiado(a).localeCompare(vencimentoFiado(b)));
}
function resumoReceber(u, hoje) {
  const ref = hoje || hojeISO();
  const abertos = fiadosAbertos(u);
  const vencidos = abertos.filter(v => fiadoVencido(v, ref));
  const porCliente = {};
  abertos.forEach(v => {
    const nome = (v.cliente && v.cliente.nome) || 'Sem cliente';
    const tel = (v.cliente && v.cliente.telefone) || '';
    const k = (tel || nome).toLowerCase();
    if (!porCliente[k]) porCliente[k] = { nome, telefone: tel, saldo: 0, vendas: 0 };
    porCliente[k].saldo = Math.round((porCliente[k].saldo + saldoFiado(v)) * 100) / 100;
    porCliente[k].vendas++;
  });
  return {
    saldo: Math.round(abertos.reduce((s, v) => s + saldoFiado(v), 0) * 100) / 100, qtd: abertos.length,
    vencido: Math.round(vencidos.reduce((s, v) => s + saldoFiado(v), 0) * 100) / 100, qtdVencido: vencidos.length,
    clientes: Object.values(porCliente).sort((a, b) => b.saldo - a.saldo)
  };
}
function fluxoPrevisto(u, hoje, dias) {
  const ref = hoje || hojeISO();
  const limite = somarDiasISO(ref, dias == null ? 30 : dias);
  const receberLista = fiadosAbertos(u).filter(v => vencimentoFiado(v) <= limite);
  const pagarLista = contasPagarDe(u).filter(c => situacaoConta(c) === 'confirmada' && c.vencimento && c.vencimento <= limite);
  const aConfirmarLista = contasPagarDe(u).filter(c => contaAConfirmar(c) && c.vencimento && c.vencimento <= limite);
  const receber = Math.round(receberLista.reduce((s, v) => s + saldoFiado(v), 0) * 100) / 100;
  const pagar = Math.round(pagarLista.reduce((s, c) => s + (c.valor || 0), 0) * 100) / 100;
  const aConfirmar = Math.round(aConfirmarLista.reduce((s, c) => s + (c.valor || 0), 0) * 100) / 100;
  return { de: ref, ate: limite, receber, qtdReceber: receberLista.length, pagar, qtdPagar: pagarLista.length, aConfirmar, qtdAConfirmar: aConfirmarLista.length, saldo: Math.round((receber - pagar) * 100) / 100 };
}

/* ----- 3. reposição inteligente ----- */
function itensDaVenda(v) {
  if (Array.isArray(v.itens) && v.itens.length) return v.itens;
  return [{ produtoId: v.produtoId || null, nome: v.nome || 'Produto', quantidade: v.quantidade || 0, qtdItens: v.quantidade || 0, total: v.total || 0, custoUnit: v.custoUnit }];
}
function giroProduto30(u, produtoId, hoje) {
  const ref = hoje || hojeISO();
  const inicio = somarDiasISO(ref, -29);
  let qtd = 0;
  (u.vendas || []).forEach(v => {
    if (!v.data || v.data < inicio || v.data > ref) return;
    itensDaVenda(v).forEach(it => { if (it.produtoId === produtoId) qtd += it.quantidade || 0; });
  });
  return qtd;
}
function sugestaoReposicao(u, hoje) {
  const ref = hoje || hojeISO();
  const lista = [];
  (u.produtos || []).forEach(p => {
    const estoque = p.estoque || 0;
    const ideal = estoqueIdealDe(p);
    const minimo = estoqueMinimoDe(p);
    const giro30 = giroProduto30(u, p.id, ref);
    const alvo = ideal > 0 ? ideal : Math.max(minimo, giro30);
    const sugerida = arredondarQtd(Math.max(0, alvo - estoque));
    if (!sugerida) return;
    if (!(estoque < 0 || ideal > 0 || minimo > 0 || giro30 > 0)) return;
    const unTxt = simboloEstoque(p);
    const base = estoque < 0 ? 'estoque negativo para regularizar (alvo ' + formatarQtd(alvo, unTxt) + ')' : ideal > 0 ? 'estoque ideal ' + formatarQtd(ideal, unTxt) : (giro30 >= minimo && giro30 > 0 ? 'giro de 30 dias: ' + formatarQtd(giro30, unTxt) : 'estoque mínimo ' + formatarQtd(minimo, unTxt));
    lista.push({
      produtoId: p.id, nome: p.nome, fornecedor: (p.fornecedor || '').trim() || 'Sem fornecedor',
      estoque, minimo, ideal, giro30, alvo, sugerida, base, unidadeEstoque: simboloEstoque(p),
      custoUnit: custoUnitarioEstoque(p), custoEstimado: Math.round(custoUnitarioEstoque(p) * sugerida * 100) / 100
    });
  });
  return lista.sort((a, b) => a.fornecedor.localeCompare(b.fornecedor, 'pt-BR') || a.nome.localeCompare(b.nome, 'pt-BR'));
}
function agruparReposicao(lista) {
  const grupos = {};
  (lista || []).filter(it => (it.sugerida || 0) > 0).forEach(it => {
    const f = it.fornecedor || 'Sem fornecedor';
    if (!grupos[f]) grupos[f] = { fornecedor: f, itens: [], total: 0 };
    grupos[f].itens.push(it);
    grupos[f].total = Math.round((grupos[f].total + (it.custoUnit || 0) * it.sugerida) * 100) / 100;
  });
  return Object.values(grupos).sort((a, b) => a.fornecedor.localeCompare(b.fornecedor, 'pt-BR'));
}
function textoReposicao(grupos) {
  const linhas = ['Lista de reposição — NVPrint3D', 'Data: ' + formatarDataBR(hojeISO()), ''];
  let geral = 0;
  (grupos || []).forEach(g => {
    linhas.push('Fornecedor: ' + g.fornecedor);
    g.itens.forEach(it => linhas.push('• ' + it.nome + ' — ' + formatarQtd(it.sugerida, it.unidadeEstoque || 'un.') + ' (estoque ' + formatarQtd(it.estoque, it.unidadeEstoque || 'un.') + ', alvo ' + formatarQtd(it.alvo, it.unidadeEstoque || 'un.') + ')'));
    linhas.push('Custo estimado: ' + BRL(g.total), '');
    geral += g.total;
  });
  linhas.push('Custo estimado total: ' + BRL(Math.round(geral * 100) / 100));
  return linhas.join('\n');
}
function linkWhatsReposicao(grupos) {
  return 'https://wa.me/?text=' + encodeURIComponent(textoReposicao(grupos));
}
function reposicaoImpressaoHTML(grupos) {
  let geral = 0;
  const blocos = (grupos || []).map(g => {
    geral += g.total;
    return '<h2>Fornecedor: ' + esc(g.fornecedor) + '</h2><table><tr><th>Produto</th><th>Estoque</th><th>Alvo</th><th>Comprar</th><th>Custo est.</th></tr>' +
      g.itens.map(it => '<tr><td>' + esc(it.nome) + '</td><td>' + formatarQtd(it.estoque, it.unidadeEstoque || 'un.') + '</td><td>' + formatarQtd(it.alvo, it.unidadeEstoque || 'un.') + '</td><td>' + formatarQtd(it.sugerida, it.unidadeEstoque || 'un.') + '</td><td>' + BRL((it.custoUnit || 0) * it.sugerida) + '</td></tr>').join('') +
      '</table><p><strong>Custo estimado: ' + BRL(g.total) + '</strong></p>';
  }).join('');
  return '<div class="reposicao-impressa"><h1>Lista de reposição — NVPrint3D</h1><p>Data: ' + formatarDataBR(hojeISO()) + '</p>' +
    (blocos || '<p>Nada para repor.</p>') + '<p><strong>Custo estimado total: ' + BRL(Math.round(geral * 100) / 100) + '</strong></p></div>';
}

/* ----- 1. central de pendências ----- */
function centralPendencias(u, hoje) {
  const ref = hoje || hojeISO();
  const em7 = somarDiasISO(ref, 7);
  const vendasHoje = (u.vendas || []).filter(v => v.data === ref);
  const contas = contasPagarDe(u).filter(c => situacaoConta(c) === 'confirmada');
  const contasAConfirmar = contasPagarDe(u).filter(c => contaAConfirmar(c));
  const contasVencidas = contas.filter(c => c.vencimento && c.vencimento < ref);
  const contasVencendo = contas.filter(c => c.vencimento && c.vencimento >= ref && c.vencimento <= em7);
  const receber = resumoReceber(u, ref);
  const reposicao = sugestaoReposicao(u, ref);
  const orcamentos = orcamentosDe(u);
  const soma = lista => Math.round(lista.reduce((s, c) => s + (c.valor || 0), 0) * 100) / 100;
  return {
    vendasHoje: { qtd: vendasHoje.length, total: Math.round(vendasHoje.reduce((s, v) => s + (v.total || 0), 0) * 100) / 100 },
    contasVencidas: { qtd: contasVencidas.length, total: soma(contasVencidas), lista: contasVencidas },
    contasVencendo7: { qtd: contasVencendo.length, total: soma(contasVencendo), lista: contasVencendo },
    contasAConfirmar: { qtd: contasAConfirmar.length, total: soma(contasAConfirmar), lista: contasAConfirmar },
    fiado: receber,
    repor: { qtd: reposicao.length, lista: reposicao },
    estoqueNegativo: { qtd: produtosEstoqueNegativo(u).length, lista: produtosEstoqueNegativo(u) },
    orcamentosAbertos: orcamentos.filter(o => statusOrcamento(o, ref) === 'aberto').length,
    orcamentosVencendo7: orcamentos.filter(o => statusOrcamento(o, ref) === 'aberto' && o.validoAte && o.validoAte >= ref && o.validoAte <= em7).length,
    orcamentosExpirados: orcamentos.filter(o => statusOrcamento(o, ref) === 'expirado').length,
    orcamentosAprovados: orcamentos.filter(o => statusOrcamento(o, ref) === 'aprovado').length
  };
}
function renderizarInicio() {
  const u = usuarioAtual(); const el = $('centralPendencias'); if (!u || !el) return;
  garantirFase1(u);
  atualizarBadgeCarrinho();
  const c = centralPendencias(u);
  const card = (titulo, numero, detalhe, aba, alerta) =>
    '<button type="button" class="card card-pendencia' + (alerta ? ' alerta' : '') + '" data-ir-aba="' + aba + '">' +
    '<strong>' + esc(titulo) + '</strong><div class="numero">' + esc(numero) + '</div><div class="meta">' + esc(detalhe) + '</div></button>';
  const alertas = c.contasVencidas.qtd + c.fiado.qtdVencido + c.orcamentosExpirados;
  const conflitosPend = conflitosNaoRevisados();
  const explicito = operadorSelecionadoExplicitamente(u);
  el.innerHTML =
    (!explicito ? '<div class="card"><strong>Quem está usando este aparelho?</strong><p class="sub">Sem senha: toque no seu nome para as vendas saírem no operador certo. Enquanto não escolher, vale o padrão ' + esc((operadorAtual(u) || {}).nome || 'Marco') + '.</p><div class="linha" style="flex-wrap:wrap;gap:8px">' +
      operadoresAtivos(u).map(o => '<button class="btn peq" data-escolher-operador="' + o.id + '">Sou ' + esc(o.nome) + '</button>').join('') + '</div></div>' : '') +
    (conflitosPend.length ? '<div class="card" style="border:2px solid var(--perigo)"><strong>🔴 Conflito de sincronização não revisado (' + conflitosPend.length + ')</strong><p class="sub">Os dois aparelhos alteraram ao mesmo tempo e uma versão perdeu a disputa. Ela está guardada neste aparelho e pode conter venda/alteração que não está no app. Baixe o backup para conferir e só marque revisado depois. Não use “Liberar espaço” antes de revisar.</p>' +
      conflitosPend.map(cf => '<p class="sub">' + (cf.guardadoEm ? 'Guardado em ' + esc(new Date(cf.guardadoEm).toLocaleString('pt-BR')) + ' · ' : '') + 'vale a versão ' + (cf.vencedor === 'drive' ? 'do Drive (outro aparelho)' : 'deste aparelho') + '</p><div class="linha" style="gap:6px;flex-wrap:wrap"><button class="btn peq" data-conflito-baixar="' + esc(cf.chave) + '">⬇ Baixar backup do conflito</button><button class="btn sec peq" data-conflito-revisado="' + esc(cf.chave) + '">✔ Já revisei</button></div>').join('') + '</div>' : '') +
    (alertas ? '<div class="aviso">⚠ ' + alertas + ' pendência(s) vencida(s) para resolver: contas, fiado ou orçamentos expirados.</div>'
             : '<div class="ok">Nenhuma pendência vencida. Confira abaixo o que vence nos próximos dias.</div>') +
    '<div class="grid-cards">' +
    card('Vendas de hoje', BRL(c.vendasHoje.total), c.vendasHoje.qtd + ' venda(s) hoje', 'relatorio', false) +
    card('Contas vencidas', BRL(c.contasVencidas.total), c.contasVencidas.qtd + ' conta(s) vencida(s)', 'contas', c.contasVencidas.qtd > 0) +
    card('Contas vencendo em 7 dias', BRL(c.contasVencendo7.total), c.contasVencendo7.qtd + ' conta(s) confirmada(s) a vencer', 'contas', false) +
    card('❓ Contas a confirmar', BRL(c.contasAConfirmar.total), c.contasAConfirmar.qtd + ' conta(s) aguardando confirmação — fora dos vencimentos e do fluxo', 'contas', c.contasAConfirmar.qtd > 0) +
    card('Fiado em aberto', BRL(c.fiado.saldo), c.fiado.qtd + ' venda(s) · vencido ' + BRL(c.fiado.vencido), 'contas', c.fiado.qtdVencido > 0) +
    card('Produtos para repor', String(c.repor.qtd), c.repor.qtd ? 'ver lista de reposição' : 'estoque dentro do alvo', 'estoque', c.repor.qtd > 0) +
    card('🔴 Estoque negativo para regularizar', String(c.estoqueNegativo.qtd), c.estoqueNegativo.qtd ? 'vendeu com estoque zerado: conferir e corrigir' : 'nenhum produto negativo', 'catalogo-negativo', c.estoqueNegativo.qtd > 0) +
    card('Orçamentos abertos', String(c.orcamentosAbertos), c.orcamentosVencendo7 + ' vencendo em 7 dias · ' + c.orcamentosAprovados + ' aprovado(s)', 'orcamentos', false) +
    card('Orçamentos expirados', String(c.orcamentosExpirados), c.orcamentosExpirados ? 'renovar ou recusar' : 'nenhum expirado', 'orcamentos', c.orcamentosExpirados > 0) +
    card('Caixa do dia', 'Fechar', 'conferir dinheiro, Pix e cartão', 'caixa', false) +
    '</div>' +
    (c.contasAConfirmar.lista.length ? '<div class="card"><h2>❓ Contas a confirmar</h2><p class="sub">Surgiram para pagar, mas ainda não foram confirmadas. Confirme na aba Contas para entrarem nos vencimentos e no fluxo previsto.</p><ul class="lista-simples">' +
      c.contasAConfirmar.lista.slice(0, 5).map(x => '<li>' + esc(x.fornecedor) + ' — ' + BRL(x.valor) + ' · vencimento ' + formatarDataBR(x.vencimento) + '</li>').join('') + '</ul></div>' : '') +
    (c.contasVencidas.lista.length ? '<div class="card"><h2>Contas vencidas</h2><ul class="lista-simples">' +
      c.contasVencidas.lista.slice(0, 5).map(x => '<li>' + esc(x.fornecedor) + ' — ' + BRL(x.valor) + ' · venceu ' + formatarDataBR(x.vencimento) + '</li>').join('') + '</ul></div>' : '') +
    (c.repor.lista.length ? '<div class="card"><h2>Repor primeiro</h2><ul class="lista-simples">' +
      c.repor.lista.slice(0, 5).map(x => '<li>' + esc(x.nome) + ' — estoque ' + x.estoque + ', comprar ' + x.sugerida + ' un. (' + esc(x.fornecedor) + ')</li>').join('') + '</ul></div>' : '');
  el.querySelectorAll('[data-ir-aba]').forEach(b => b.onclick = () => {
    if (b.dataset.irAba === 'catalogo-negativo') { filtroNegativoCatalogo = true; mostrarAba('catalogo'); renderizarCatalogo(); }
    else mostrarAba(b.dataset.irAba);
  });
  el.querySelectorAll('[data-escolher-operador]').forEach(b => b.onclick = () => { selecionarOperador(b.dataset.escolherOperador); renderizarInicio(); });
  el.querySelectorAll('[data-conflito-baixar]').forEach(b => b.onclick = () => baixarBackupConflito(b.dataset.conflitoBaixar));
  el.querySelectorAll('[data-conflito-revisado]').forEach(b => b.onclick = () => { if (confirm('Marcar como revisado? O alerta some, mas o backup continua neste aparelho até liberar espaço.')) { marcarConflitoRevisado(b.dataset.conflitoRevisado); renderizarInicio(); } });
}

/* ----- 2/3. tela de estoque ----- */
function atualizarPreviaAjuste() {
  const u = usuarioAtual(); const el = $('ajustePrevia'); if (!u || !el) return;
  const p = u.produtos.find(x => x.id === (($('ajusteProduto') || {}).value || ''));
  if (!p) { el.textContent = 'Selecione o produto e a quantidade para ver antes → depois.'; return; }
  const tipo = ($('ajusteTipo') || {}).value || 'entrada';
  const qtd = ehMedidaFracionada(p) ? numeroFlexivel(($('ajusteQtd') || {}).value) : parseInt(($('ajusteQtd') || {}).value);
  if (!isFinite(qtd) || qtd === 0) { el.textContent = p.nome + ': estoque atual ' + estoqueTextoProduto(p) + '. Informe a quantidade.'; return; }
  const delta = (tipo === 'saida' || tipo === 'perda') ? -Math.abs(qtd) : (tipo === 'ajuste' ? qtd : Math.abs(qtd));
  const depois = arredondarQtd((p.estoque || 0) + delta);
  el.innerHTML = '<strong>Prévia:</strong> ' + esc(p.nome) + ' — ' + estoqueTextoProduto(p) + ' → ' + formatarQtd(depois, simboloEstoque(p)) +
    (depois < 0 ? ' <span class="estoque-baixo">⚠ ficaria negativo' + (bloquearVendaSemEstoque(u) ? ': o app vai recusar (bloqueio ligado em Ajustes).' : ' (permitido por enquanto; regularize quando conferir).') + '</span>' : '');
}
function renderizarHistorico() {
  const u = usuarioAtual(); const el = $('listaMovimentacoes'); if (!u || !el) return;
  const termo = ((($('historicoBusca') || {}).value) || '').toLowerCase();
  const tipo = (($('historicoTipo') || {}).value) || '';
  const lista = movimentacoesDe(u).slice().reverse()
    .filter(m => (!tipo || m.tipo === tipo) && (!termo || (m.produtoNome + ' ' + m.motivo + ' ' + m.origem).toLowerCase().includes(termo)))
    .slice(0, 100);
  el.innerHTML = lista.length ? lista.map(m =>
    '<div class="produto"><div class="info"><strong>' + esc(m.produtoNome) + '</strong> ' +
    '<span class="badge ' + esc(m.tipo) + '">' + esc(ROTULO_MOVIMENTO[m.tipo] || m.tipo) + ' ' + (m.delta > 0 ? '+' : '') + formatarQtd(m.delta, m.unidadeEstoque || '') + '</span>' +
    '<div class="meta">' + formatarDataBR(m.data) + ' · estoque ' + formatarQtd(m.antes) + ' → ' + formatarQtd(m.depois, m.unidadeEstoque || 'un.') +
    (m.motivo ? ' · ' + esc(m.motivo) : '') + (m.origem ? ' · origem: ' + esc(m.origem) : '') + ' · operador: ' + esc(nomeOperadorRegistro(m)) + '</div></div></div>').join('')
    : '<p class="sub">Nenhuma movimentação registrada ainda neste filtro. O histórico começa a partir desta versão — venda, importação de NF-e ou ajuste manual aparecem aqui.</p>';
}
function gruposReposicaoDaTela() {
  const u = usuarioAtual(); if (!u) return [];
  const base = sugestaoReposicao(u);
  const lista = base.map(it => {
    const campo = document.querySelector ? document.querySelector('[data-reposicao-qtd="' + it.produtoId + '"]') : null;
    const qtd = campo ? Math.max(0, numeroFlexivel(campo.value)) : it.sugerida;
    return { ...it, sugerida: qtd, custoEstimado: Math.round(it.custoUnit * qtd * 100) / 100 };
  });
  return agruparReposicao(lista);
}
function atualizarTotaisReposicao() {
  const grupos = gruposReposicaoDaTela();
  let geral = 0;
  grupos.forEach(g => {
    geral += g.total;
    document.querySelectorAll('[data-subtotal-fornecedor]').forEach(el => {
      if (el.dataset.subtotalFornecedor === g.fornecedor) el.textContent = BRL(g.total);
    });
  });
  const el = $('reposicaoTotalGeral');
  if (el) el.textContent = BRL(Math.round(geral * 100) / 100);
}
function renderizarReposicao() {
  const u = usuarioAtual(); const el = $('listaReposicao'); if (!u || !el) return;
  const grupos = agruparReposicao(sugestaoReposicao(u));
  if (!grupos.length) {
    el.innerHTML = '<p class="sub">Nada para repor agora: nenhum produto abaixo do estoque ideal, do mínimo ou do giro de 30 dias. Defina estoque mínimo/ideal no cadastro para a sugestão ficar mais certeira.</p>';
    return;
  }
  el.innerHTML = grupos.map(g =>
    '<h3 style="margin-top:14px">' + esc(g.fornecedor) + ' — custo estimado <span data-subtotal-fornecedor="' + esc(g.fornecedor) + '">' + BRL(g.total) + '</span></h3>' +
    g.itens.map(it =>
      '<div class="produto"><div class="info"><strong>' + esc(it.nome) + '</strong>' +
      '<div class="meta">Estoque ' + formatarQtd(it.estoque, it.unidadeEstoque || 'un.') + ' · alvo ' + formatarQtd(it.alvo, it.unidadeEstoque || 'un.') + ' (' + esc(it.base) + ') · custo ' + BRL(it.custoUnit) + (it.unidadeEstoque === 'm' ? '/m' : '/un.') + '</div></div>' +
      '<label style="margin:0">Comprar <input type="number" min="0" step="0.1" value="' + it.sugerida + '" data-reposicao-qtd="' + it.produtoId + '" style="width:90px;display:inline-block"></label></div>').join('')
  ).join('') + '<p style="margin-top:10px"><strong>Custo estimado total: <span id="reposicaoTotalGeral">' +
    BRL(Math.round(grupos.reduce((s, g) => s + g.total, 0) * 100) / 100) + '</span></strong></p>';
  el.querySelectorAll('[data-reposicao-qtd]').forEach(inp => inp.addEventListener('input', atualizarTotaisReposicao));
}
function renderizarEstoque() {
  const u = usuarioAtual(); if (!u) return;
  garantirFase1(u);
  const sel = $('ajusteProduto');
  if (sel) {
    const anterior = sel.value;
    const ordenados = u.produtos.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
    sel.innerHTML = '<option value="">Selecione um produto…</option>' +
      ordenados.map(p => '<option value="' + esc(p.id) + '">' + esc(p.nome) + ' (estoque ' + estoqueTextoProduto(p) + ')</option>').join('') +
      (ordenados.length ? '' : '<option value="" disabled>Nenhum produto cadastrado</option>');
    sel.value = ordenados.some(p => p.id === anterior) ? anterior : '';
  }
  atualizarPreviaAjuste();
  renderizarReposicao();
  renderizarHistorico();
}

/* ----- 4. tela de contas a receber + fluxo ----- */
function renderizarFluxoPrevisto() {
  const u = usuarioAtual(); const el = $('fluxoPrevisto'); if (!u || !el) return;
  const f = fluxoPrevisto(u, hojeISO(), 30);
  el.innerHTML = '<div class="grid-cards">' +
    '<div class="card"><strong>A receber (fiado)</strong><div class="numero" style="font-size:22px;font-weight:800;color:var(--teal)">' + BRL(f.receber) + '</div><div class="meta">' + f.qtdReceber + ' venda(s) vencendo até ' + formatarDataBR(f.ate) + ' (inclui vencido)</div></div>' +
    '<div class="card"><strong>A pagar (confirmadas)</strong><div class="numero" style="font-size:22px;font-weight:800;color:var(--perigo)">' + BRL(f.pagar) + '</div><div class="meta">' + f.qtdPagar + ' conta(s) confirmada(s) vencendo até ' + formatarDataBR(f.ate) + ' (inclui vencida)</div></div>' +
    '<div class="card"><strong>❓ A confirmar (fora do fluxo)</strong><div class="numero" style="font-size:22px;font-weight:800">' + BRL(f.aConfirmar || 0) + '</div><div class="meta">' + (f.qtdAConfirmar || 0) + ' conta(s) a confirmar até ' + formatarDataBR(f.ate) + ' — só entra no saldo depois de confirmar</div></div>' +
    '<div class="card"><strong>Saldo previsto</strong><div class="numero" style="font-size:22px;font-weight:800;color:' + (f.saldo >= 0 ? 'var(--teal)' : 'var(--perigo)') + '">' + BRL(f.saldo) + '</div><div class="meta">receber − pagar nos próximos 30 dias</div></div>' +
    '</div>';
}
function renderizarReceber() {
  const u = usuarioAtual(); const el = $('listaReceber'); if (!u || !el) return;
  const r = resumoReceber(u);
  const resumo = $('resumoReceber');
  if (resumo) resumo.innerHTML = '<div class="grid-cards">' +
    '<div class="card"><strong>Fiado em aberto</strong><div class="preco">' + BRL(r.saldo) + '</div><div class="meta">' + r.qtd + ' venda(s)</div></div>' +
    '<div class="card"><strong>Fiado vencido</strong><div class="preco ' + (r.qtdVencido ? 'estoque-baixo' : '') + '">' + BRL(r.vencido) + '</div><div class="meta">' + r.qtdVencido + ' venda(s)' + (r.qtdVencido ? ' — ⚠ cobrar' : '') + '</div></div>' +
    '</div>' + (r.clientes.length ? '<h3 style="margin-top:12px">Saldo por cliente</h3>' + r.clientes.slice(0, 10).map(c =>
      '<div class="produto"><div class="info"><strong>' + esc(c.nome) + '</strong><div class="meta">' + (c.telefone ? esc(c.telefone) + ' · ' : '') + c.vendas + ' venda(s) em aberto</div></div><div class="preco">' + BRL(c.saldo) + '</div></div>').join('') : '');
  const abertos = fiadosAbertos(u);
  el.innerHTML = abertos.length ? abertos.map(v => {
    const saldo = saldoFiado(v);
    const vencido = fiadoVencido(v);
    return '<div class="produto"><div class="info">' +
      '<strong>' + esc((v.cliente && v.cliente.nome) || 'Sem cliente') + '</strong> ' +
      '<span class="badge ' + (vencido ? 'vencida' : 'pendente') + '">' + (vencido ? '⚠ Vencido' : 'Em aberto') + '</span>' +
      '<div class="meta">Compra ' + formatarDataBR(v.data) + ' · vence ' + formatarDataBR(vencimentoFiado(v)) + ' · total ' + BRL(v.total) + ' · saldo <strong>' + BRL(saldo) + '</strong>' +
      (v.cliente && v.cliente.telefone ? ' · ' + esc(v.cliente.telefone) : '') + '</div>' +
      itensDaVenda(v).map(it => '<div class="meta">• ' + esc(it.nome) + ' × ' + (it.qtdItens || it.quantidade || 0) + '</div>').join('') +
      pagamentosFiadoDe(v).map(pg => '<div class="meta">Pagamento: ' + BRL(pg.valor) + ' em ' + formatarDataBR(pg.data) + ' (' + esc(pg.formaPagamento || 'Pix') + ')</div>').join('') +
      '<div class="linha" style="flex-wrap:wrap;gap:6px;margin-top:8px;align-items:end">' +
      '<label style="margin:0">Receber (R$)<input type="number" min="0" step="0.01" value="' + saldo.toFixed(2) + '" id="receberValor-' + v.id + '" style="width:120px"></label>' +
      '<label style="margin:0">Data<input type="date" value="' + hojeISO() + '" id="receberData-' + v.id + '" style="width:160px"></label>' +
      '<label style="margin:0">Forma<select id="receberForma-' + v.id + '" style="width:auto"><option>Pix</option><option>Dinheiro</option><option>Cartão de débito</option><option>Cartão de crédito</option><option>Outro</option></select></label>' +
      '<button class="btn peq" data-receber-fiado="' + v.id + '">Registrar recebimento</button>' +
      (v.cliente && v.cliente.telefone ? '<button class="btn sec peq" data-lembrete-receber="' + v.id + '">Lembrete WhatsApp</button>' : '') +
      '</div></div><div class="preco">' + BRL(saldo) + '</div></div>';
  }).join('') : '<p class="sub">Nenhum fiado em aberto. Venda no fiado aparece aqui com vencimento e saldo.</p>';
  el.querySelectorAll('[data-receber-fiado]').forEach(b => b.onclick = () => {
    const id = b.dataset.receberFiado;
    b.disabled = true;
    const r2 = registrarPagamentoFiado(id, {
      valor: (($('receberValor-' + id) || {}).value),
      data: (($('receberData-' + id) || {}).value),
      formaPagamento: (($('receberForma-' + id) || {}).value)
    });
    if (r2.erro) { b.disabled = false; return alert(r2.erro); }
    renderizarContas();
    alert(r2.saldo > 0 ? 'Recebimento registrado. Saldo restante: ' + BRL(r2.saldo) : '✅ Fiado quitado.');
  });
  el.querySelectorAll('[data-lembrete-receber]').forEach(b => b.onclick = () => {
    const v = u.vendas.find(x => x.id === b.dataset.lembreteReceber);
    if (v) window.open(linkLembreteFiado(v), '_blank');
  });
}

/* ----- 5. fechamento de caixa ----- */
function resumoCaixaDia(u, data) {
  const ref = dataValidaISO(data) ? data : hojeISO();
  const totais = { Pix: 0, Dinheiro: 0, 'Cartão de débito': 0, 'Cartão de crédito': 0, Outro: 0 };
  let fiadoVendido = 0, qtdVendas = 0;
  (u.vendas || []).forEach(v => {
    if (v.data === ref) {
      qtdVendas++;
      if (v.pagamento === 'Fiado') fiadoVendido += v.total || 0;
      else {
        const forma = totais[v.pagamento] != null ? v.pagamento : 'Outro';
        totais[forma] += v.total || 0;
      }
    }
    pagamentosFiadoDe(v).forEach(pg => {
      if (pg.data === ref) {
        const forma = totais[pg.formaPagamento] != null ? pg.formaPagamento : 'Outro';
        totais[forma] += pg.valor || 0;
      }
    });
  });
  Object.keys(totais).forEach(k => { totais[k] = Math.round(totais[k] * 100) / 100; });
  const recebido = Math.round(Object.values(totais).reduce((s, x) => s + x, 0) * 100) / 100;
  return { data: ref, totais, recebido, fiadoVendido: Math.round(fiadoVendido * 100) / 100, qtdVendas };
}
function salvarFechamentoCaixa(dados) {
  const u = usuarioAtual(); if (!u) return { erro: 'Entre na conta primeiro.' };
  dados = dados || {};
  if (!dataValidaISO(dados.data)) return { erro: 'Informe a data do fechamento.' };
  if (dados.dinheiroContado == null || dados.dinheiroContado === '' || !isFinite(parseFloat(String(dados.dinheiroContado).replace(',', '.'))))
    return { erro: 'Informe o dinheiro contado na gaveta (pode ser 0).' };
  const contado = dinheiro(dados.dinheiroContado);
  if (contado < 0) return { erro: 'Dinheiro contado não pode ser negativo.' };
  const sangrias = [];
  for (const sg of (Array.isArray(dados.sangrias) ? dados.sangrias : [])) {
    const valor = dinheiro(sg.valor);
    if (!(valor > 0)) return { erro: 'Sangria/despesa precisa de valor maior que zero.' };
    sangrias.push({ id: sg.id || uid(), descricao: String(sg.descricao || 'Sangria/despesa').trim().slice(0, 200) || 'Sangria/despesa', valor });
  }
  const lista = fechamentosDe(u);
  const existente = lista.find(f => f.data === dados.data);
  if (existente && !dados.confirmarAtualizar)
    return { erro: 'Já existe fechamento em ' + formatarDataBR(dados.data) + '. Confirme para atualizar sem duplicar.', precisaConfirmacao: true, existente };
  const resumo = resumoCaixaDia(u, dados.data);
  const totalSangrias = Math.round(sangrias.reduce((s, x) => s + x.valor, 0) * 100) / 100;
  const esperado = Math.round((resumo.totais.Dinheiro - totalSangrias) * 100) / 100;
  const fechamento = existente || { id: uid(), criadoEm: new Date().toISOString() };
  Object.assign(fechamento, {
    data: dados.data, atualizadoEm: new Date().toISOString(),
    totais: resumo.totais, recebido: resumo.recebido, fiadoVendido: resumo.fiadoVendido, qtdVendas: resumo.qtdVendas,
    sangrias, totalSangrias, dinheiroEsperado: esperado, dinheiroContado: contado,
    diferenca: Math.round((contado - esperado) * 100) / 100,
    observacao: String(dados.observacao || '').trim().slice(0, 500), ...carimboOperador(u)
  });
  if (!existente) lista.push(fechamento);
  salvarDB();
  return { fechamento, atualizado: !!existente };
}
function renderizarResumoCaixa() {
  const u = usuarioAtual(); const el = $('resumoCaixa'); if (!u || !el) return;
  const data = (($('caixaData') || {}).value) || hojeISO();
  const r = resumoCaixaDia(u, data);
  const totalSangrias = Math.round(caixaSangriasTemp.reduce((s, x) => s + (x.valor || 0), 0) * 100) / 100;
  const esperado = Math.round((r.totais.Dinheiro - totalSangrias) * 100) / 100;
  const contadoTxt = (($('caixaContado') || {}).value);
  const temContado = contadoTxt !== '' && contadoTxt != null && isFinite(parseFloat(String(contadoTxt).replace(',', '.')));
  const diferenca = temContado ? Math.round((dinheiro(contadoTxt) - esperado) * 100) / 100 : null;
  el.innerHTML = '<div class="grid-cards">' +
    Object.entries(r.totais).map(([forma, valor]) =>
      '<div class="card"><strong>' + esc(forma) + '</strong><div class="preco">' + BRL(valor) + '</div></div>').join('') +
    '<div class="card"><strong>Recebido no dia</strong><div class="preco">' + BRL(r.recebido) + '</div><div class="meta">' + r.qtdVendas + ' venda(s) · fiado vendido (fora do caixa): ' + BRL(r.fiadoVendido) + '</div></div>' +
    '</div>' +
    '<p style="margin-top:10px">Dinheiro esperado na gaveta: <strong>' + BRL(esperado) + '</strong> (dinheiro ' + BRL(r.totais.Dinheiro) + ' − sangrias/despesas ' + BRL(totalSangrias) + ')' +
    (diferenca != null ? '<br>Diferença: <strong class="' + (diferenca === 0 ? '' : 'estoque-baixo') + '">' + BRL(diferenca) + '</strong>' +
      (diferenca === 0 ? ' — caixa bateu ✅' : diferenca > 0 ? ' — sobrou dinheiro' : ' — faltou dinheiro') : '<br><span class="meta">Informe o dinheiro contado para ver a diferença.</span>') + '</p>';
  const ls = $('listaSangrias');
  if (ls) {
    ls.innerHTML = caixaSangriasTemp.length ? caixaSangriasTemp.map((sg, i) =>
      '<div class="produto"><div class="info"><strong>' + esc(sg.descricao) + '</strong></div><div class="preco">− ' + BRL(sg.valor) + '</div>' +
      '<button class="btn sec peq" data-remover-sangria="' + i + '">Remover</button></div>').join('')
      : '<p class="sub">Nenhuma sangria/despesa em dinheiro neste fechamento.</p>';
    ls.querySelectorAll('[data-remover-sangria]').forEach(b => b.onclick = () => {
      caixaSangriasTemp.splice(+b.dataset.removerSangria, 1);
      renderizarResumoCaixa();
    });
  }
}
function renderizarCaixa() {
  const u = usuarioAtual(); if (!u) return;
  garantirFase1(u);
  const campoData = $('caixaData');
  if (campoData && !campoData.value) campoData.value = hojeISO();
  const data = campoData ? campoData.value : hojeISO();
  if (caixaDataCarregada !== data) {
    caixaDataCarregada = data;
    const existente = fechamentosDe(u).find(f => f.data === data);
    caixaSangriasTemp = existente ? (existente.sangrias || []).map(sg => ({ ...sg })) : [];
    if ($('caixaContado')) $('caixaContado').value = existente ? existente.dinheiroContado : '';
    if ($('caixaObservacao')) $('caixaObservacao').value = existente ? (existente.observacao || '') : '';
  }
  renderizarResumoCaixa();
  const el = $('listaFechamentos'); if (!el) return;
  const lista = fechamentosDe(u).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
  el.innerHTML = lista.length ? lista.map(f =>
    '<div class="produto"><div class="info"><strong>' + formatarDataBR(f.data) + '</strong>' +
    '<div class="meta">Recebido ' + BRL(f.recebido) + ' · dinheiro esperado ' + BRL(f.dinheiroEsperado) + ' · contado ' + BRL(f.dinheiroContado) +
    ' · diferença <strong class="' + (f.diferenca ? 'estoque-baixo' : '') + '">' + BRL(f.diferenca) + '</strong>' +
    (f.totalSangrias ? ' · sangrias ' + BRL(f.totalSangrias) : '') + (f.observacao ? ' · ' + esc(f.observacao) : '') + '</div></div>' +
    '<button class="btn sec peq" data-carregar-caixa="' + esc(f.data) + '">Abrir</button></div>').join('')
    : '<p class="sub">Nenhum fechamento salvo ainda. Confira a gaveta e salve o primeiro.</p>';
  el.querySelectorAll('[data-carregar-caixa]').forEach(b => b.onclick = () => {
    if ($('caixaData')) $('caixaData').value = b.dataset.carregarCaixa;
    caixaDataCarregada = '';
    renderizarCaixa();
  });
}

/* ----- 6. relatórios para decidir ----- */
function receitaItensVenda(v) {
  const itens = itensDaVenda(v);
  const bruto = itens.reduce((s, it) => s + (it.total != null ? it.total : (it.precoUnit || 0) * (it.qtdItens || it.quantidade || 0)), 0);
  const fator = bruto > 0 ? (v.total || 0) / bruto : 1;
  return itens.map(it => {
    const receita = Math.round((it.total != null ? it.total : (it.precoUnit || 0) * (it.qtdItens || it.quantidade || 0)) * fator * 100) / 100;
    return { ...it, receita };
  });
}
function serieReceita30Dias(u, fim) {
  const ref = dataValidaISO(fim) ? fim : hojeISO();
  const dias = [];
  for (let i = 29; i >= 0; i--) dias.push({ data: somarDiasISO(ref, -i), receita: 0, vendas: 0 });
  const mapa = {}; dias.forEach(d => { mapa[d.data] = d; });
  (u.vendas || []).forEach(v => {
    if (mapa[v.data]) { mapa[v.data].receita = Math.round((mapa[v.data].receita + (v.total || 0)) * 100) / 100; mapa[v.data].vendas++; }
  });
  return dias;
}
function comparativoPeriodo(u, ini, fim) {
  const refIni = dataValidaISO(ini) ? ini : hojeISO();
  const refFim = dataValidaISO(fim) ? fim : refIni;
  const tamanho = Math.max(1, diasEntreISO(refIni, refFim) + 1);
  const antFim = somarDiasISO(refIni, -1);
  const antIni = somarDiasISO(antFim, -(tamanho - 1));
  const atual = (u.vendas || []).filter(v => v.data >= refIni && v.data <= refFim);
  const anterior = (u.vendas || []).filter(v => v.data >= antIni && v.data <= antFim);
  const resumo = lista => {
    const lucro = lucroPeriodo(u, lista);
    return { receita: lucro.receita, vendas: lista.length, lucro: lucro.lucro };
  };
  const a = resumo(atual), b = resumo(anterior);
  const variacao = (x, y) => y ? Math.round(((x - y) / Math.abs(y)) * 1000) / 10 : null;
  return {
    atual: { ...a, ini: refIni, fim: refFim },
    anterior: { ...b, ini: antIni, fim: antFim },
    variacao: { receita: variacao(a.receita, b.receita), vendas: variacao(a.vendas, b.vendas), lucro: variacao(a.lucro, b.lucro) }
  };
}
function curvaABC(u, vendas) {
  const mapa = {};
  (vendas || []).forEach(v => receitaItensVenda(v).forEach(it => {
    const k = it.produtoId || it.nome || 'Produto';
    if (!mapa[k]) mapa[k] = { produtoId: it.produtoId || null, nome: it.nome || 'Produto', quantidade: 0, receita: 0 };
    mapa[k].quantidade += it.quantidade || 0;
    mapa[k].receita = Math.round((mapa[k].receita + it.receita) * 100) / 100;
  }));
  const lista = Object.values(mapa).sort((a, b) => b.receita - a.receita);
  const total = lista.reduce((s, x) => s + x.receita, 0);
  let acumulado = 0;
  lista.forEach(x => {
    acumulado += x.receita;
    x.participacao = total ? Math.round((x.receita / total) * 1000) / 10 : 0;
    x.acumulado = total ? Math.round((acumulado / total) * 1000) / 10 : 0;
    x.classe = x.acumulado <= 80 ? 'A' : x.acumulado <= 95 ? 'B' : 'C';
  });
  return lista;
}
function giroEParados(u, hoje) {
  const ref = dataValidaISO(hoje) ? hoje : hojeISO();
  const inicio30 = somarDiasISO(ref, -29);
  const inicio90 = somarDiasISO(ref, -89);
  const porProduto = {};
  (u.vendas || []).forEach(v => {
    if (!v.data || v.data > ref) return;
    itensDaVenda(v).forEach(it => {
      if (!it.produtoId) return;
      if (!porProduto[it.produtoId]) porProduto[it.produtoId] = { ultimaVenda: '', qtd30: 0, qtd90: 0 };
      const m = porProduto[it.produtoId];
      if (v.data > m.ultimaVenda) m.ultimaVenda = v.data;
      if (v.data >= inicio30) m.qtd30 += it.quantidade || 0;
      if (v.data >= inicio90) m.qtd90 += it.quantidade || 0;
    });
  });
  const lista = (u.produtos || []).map(p => {
    const m = porProduto[p.id] || { ultimaVenda: '', qtd30: 0, qtd90: 0 };
    const diasSemVenda = m.ultimaVenda ? diasEntreISO(m.ultimaVenda, ref) : null;
    return {
      produtoId: p.id, nome: p.nome, estoque: p.estoque || 0,
      ultimaVenda: m.ultimaVenda || null, diasSemVenda, qtd30: m.qtd30, qtd90: m.qtd90,
      valorParadoCusto: Math.round(custoUnitarioEstoque(p) * (p.estoque || 0) * 100) / 100
    };
  });
  const parados = lista.filter(x => x.estoque > 0 && (x.diasSemVenda == null || x.diasSemVenda >= 60))
    .sort((a, b) => b.valorParadoCusto - a.valorParadoCusto);
  return { lista, parados };
}
function margensAgrupadas(u, vendas) {
  const grupos = { produto: {}, categoria: {}, canal: {} };
  const somar = (mapa, chave, receita, custo, qtd) => {
    if (!mapa[chave]) mapa[chave] = { nome: chave, receita: 0, custo: 0, quantidade: 0 };
    mapa[chave].receita = Math.round((mapa[chave].receita + receita) * 100) / 100;
    mapa[chave].custo = Math.round((mapa[chave].custo + custo) * 100) / 100;
    mapa[chave].quantidade += qtd || 0;
  };
  (vendas || []).forEach(v => receitaItensVenda(v).forEach(it => {
    const p = it.produtoId ? u.produtos.find(x => x.id === it.produtoId) : null;
    const custoUnit = it.custoUnit != null ? it.custoUnit : (p ? custoUnitarioEstoque(p) : 0);
    const custo = Math.round(custoUnit * (it.quantidade || 0) * 100) / 100;
    somar(grupos.produto, it.nome || 'Produto', it.receita, custo, it.quantidade);
    somar(grupos.categoria, (p && p.categoria) || 'Sem categoria', it.receita, custo, it.quantidade);
    somar(grupos.canal, v.canal || 'Sem canal', it.receita, custo, it.quantidade);
  }));
  const finalizar = mapa => Object.values(mapa).map(x => ({
    ...x,
    lucro: Math.round((x.receita - x.custo) * 100) / 100,
    margemPct: x.receita ? Math.round(((x.receita - x.custo) / x.receita) * 1000) / 10 : 0
  })).sort((a, b) => b.receita - a.receita);
  return { produto: finalizar(grupos.produto), categoria: finalizar(grupos.categoria), canal: finalizar(grupos.canal) };
}
function relatorioDecisaoHTML(u, ini, fim, vendas) {
  const serie = serieReceita30Dias(u, fim);
  const max = Math.max(1, ...serie.map(d => d.receita));
  const comp = comparativoPeriodo(u, ini, fim);
  const abc = curvaABC(u, vendas);
  const giro = giroEParados(u, fim);
  const margens = margensAgrupadas(u, vendas);
  const pct = v => v == null ? '—' : (v > 0 ? '+' : '') + String(v).replace('.', ',') + '%';
  const classeDelta = v => v == null || v === 0 ? '' : v > 0 ? 'delta-positivo' : 'delta-negativo';
  const tabelaMargem = (titulo, lista, limite) => lista.length
    ? '<h3>' + esc(titulo) + '</h3><div class="tabela-rolavel"><table><tr><th>Nome</th><th>Receita</th><th>Custo</th><th>Lucro</th><th>Margem</th></tr>' +
      lista.slice(0, limite || 10).map(x => '<tr><td>' + esc(x.nome) + '</td><td>' + BRL(x.receita) + '</td><td>' + BRL(x.custo) + '</td><td>' + BRL(x.lucro) + '</td><td>' + String(x.margemPct).replace('.', ',') + '%</td></tr>').join('') + '</table></div>'
    : '';
  return '<h3>Receita dos últimos 30 dias</h3>' +
    '<div class="grafico30" role="img" aria-label="Gráfico de receita diária dos últimos 30 dias">' +
    serie.map((d, i) => '<div class="coluna" title="' + formatarDataBR(d.data) + ': ' + BRL(d.receita) + ' (' + d.vendas + ' venda(s))">' +
      '<div class="barra-dia" style="height:' + Math.max(2, Math.round(d.receita / max * 100)) + '%"></div>' +
      '<div class="dia">' + (i % 5 === 0 || i === serie.length - 1 ? d.data.slice(8) : '') + '</div></div>').join('') + '</div>' +
    '<p class="meta">De ' + formatarDataBR(serie[0].data) + ' a ' + formatarDataBR(serie[serie.length - 1].data) + ' · maior dia: ' + BRL(max === 1 && !serie.some(d => d.receita) ? 0 : max) + '</p>' +
    '<h3>Comparativo com o período anterior</h3>' +
    '<div class="tabela-rolavel"><table><tr><th></th><th>Atual<br>' + formatarDataBR(comp.atual.ini) + ' a ' + formatarDataBR(comp.atual.fim) + '</th><th>Anterior<br>' + formatarDataBR(comp.anterior.ini) + ' a ' + formatarDataBR(comp.anterior.fim) + '</th><th>Variação</th></tr>' +
    '<tr><td>Receita</td><td>' + BRL(comp.atual.receita) + '</td><td>' + BRL(comp.anterior.receita) + '</td><td class="' + classeDelta(comp.variacao.receita) + '">' + pct(comp.variacao.receita) + '</td></tr>' +
    '<tr><td>Nº de vendas</td><td>' + comp.atual.vendas + '</td><td>' + comp.anterior.vendas + '</td><td class="' + classeDelta(comp.variacao.vendas) + '">' + pct(comp.variacao.vendas) + '</td></tr>' +
    '<tr><td>Lucro estimado</td><td>' + BRL(comp.atual.lucro) + '</td><td>' + BRL(comp.anterior.lucro) + '</td><td class="' + classeDelta(comp.variacao.lucro) + '">' + pct(comp.variacao.lucro) + '</td></tr></table></div>' +
    (abc.length ? '<h3>Curva ABC por receita (período)</h3><p class="sub">A = produtos que somam até 80% da receita · B = até 95% · C = restante.</p>' +
      '<div class="tabela-rolavel"><table><tr><th>Classe</th><th>Produto</th><th>Qtd</th><th>Receita</th><th>%</th><th>Acumulado</th></tr>' +
      abc.slice(0, 15).map(x => '<tr><td><strong>' + x.classe + '</strong></td><td>' + esc(x.nome) + '</td><td>' + x.quantidade + '</td><td>' + BRL(x.receita) + '</td><td>' + String(x.participacao).replace('.', ',') + '%</td><td>' + String(x.acumulado).replace('.', ',') + '%</td></tr>').join('') + '</table></div>'
      : '<h3>Curva ABC por receita (período)</h3><p class="sub">Sem vendas no período para montar a curva.</p>') +
    '<h3>Produtos parados (sem venda há 60 dias ou mais)</h3>' +
    (giro.parados.length ? '<div class="tabela-rolavel"><table><tr><th>Produto</th><th>Estoque</th><th>Última venda</th><th>Sem vender</th><th>Valor parado (custo)</th></tr>' +
      giro.parados.slice(0, 15).map(x => '<tr><td>' + esc(x.nome) + '</td><td>' + x.estoque + '</td><td>' + (x.ultimaVenda ? formatarDataBR(x.ultimaVenda) : 'nunca vendeu') + '</td><td>' + (x.diasSemVenda == null ? '—' : x.diasSemVenda + ' dias' + (x.diasSemVenda >= 90 ? ' ⚠ 90+' : '')) + '</td><td>' + BRL(x.valorParadoCusto) + '</td></tr>').join('') + '</table></div>' +
      '<p class="meta">Total parado a custo: <strong>' + BRL(Math.round(giro.parados.reduce((s, x) => s + x.valorParadoCusto, 0) * 100) / 100) + '</strong> em ' + giro.parados.length + ' produto(s).</p>'
      : '<p class="sub">Nenhum produto com estoque parado há 60 dias ou mais. Giro saudável.</p>') +
    tabelaMargem('Margem por produto (período)', margens.produto, 10) +
    tabelaMargem('Margem por categoria (período)', margens.categoria, 10) +
    tabelaMargem('Margem por canal/feira (período)', margens.canal, 10);
}

/* ----- eventos da fase 1 ----- */
async function copiarTexto(texto) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(texto); return true; }
  } catch (e) {}
  if (typeof prompt === 'function') prompt('Copie a lista:', texto);
  return false;
}
function ligarEventosFase1() {
  const ligar = (id, evento, fn) => { const el = $(id); if (el) el.addEventListener(evento, fn); };
  ['ajusteProduto', 'ajusteTipo', 'ajusteQtd'].forEach(id => { ligar(id, 'change', atualizarPreviaAjuste); ligar(id, 'input', atualizarPreviaAjuste); });
  const btnAjuste = $('btnAplicarAjusteEstoque');
  if (btnAjuste) btnAjuste.onclick = () => {
    const dados = {
      produtoId: ($('ajusteProduto') || {}).value, tipo: ($('ajusteTipo') || {}).value,
      quantidade: ($('ajusteQtd') || {}).value, motivo: ($('ajusteMotivo') || {}).value
    };
    const previa = (($('ajustePrevia') || {}).textContent) || '';
    if (!confirm('Aplicar este ajuste de estoque?\n' + previa)) return;
    btnAjuste.disabled = true;
    const r = aplicarAjusteEstoque(dados);
    btnAjuste.disabled = false;
    if (r.erro) return mostrarMsg($('msgAjusteEstoque'), r.erro, 'erro');
    if ($('ajusteMotivo')) $('ajusteMotivo').value = '';
    renderizarEstoque(); renderizarCatalogo();
    mostrarMsg($('msgAjusteEstoque'), '✅ Estoque de ' + r.produto.nome + ': ' + formatarQtd(r.antes) + ' → ' + formatarQtd(r.depois, simboloEstoque(r.produto)) + '. Registrado no histórico.', 'ok');
  };
  ligar('historicoBusca', 'input', renderizarHistorico);
  ligar('historicoTipo', 'change', renderizarHistorico);
  const btnWhats = $('btnReposicaoWhats');
  if (btnWhats) btnWhats.onclick = () => {
    const grupos = gruposReposicaoDaTela();
    if (!grupos.length) return mostrarMsg($('msgReposicao'), 'Nada para repor: a lista está vazia (ou todas as quantidades estão zeradas).', 'aviso');
    window.open(linkWhatsReposicao(grupos), '_blank');
  };
  const btnCopiar = $('btnReposicaoCopiar');
  if (btnCopiar) btnCopiar.onclick = async () => {
    const grupos = gruposReposicaoDaTela();
    if (!grupos.length) return mostrarMsg($('msgReposicao'), 'Nada para repor: a lista está vazia (ou todas as quantidades estão zeradas).', 'aviso');
    const copiou = await copiarTexto(textoReposicao(grupos));
    mostrarMsg($('msgReposicao'), copiou ? '✅ Lista de reposição copiada.' : 'Lista pronta na janela para copiar.', 'ok');
  };
  const btnImprimir = $('btnReposicaoImprimir');
  if (btnImprimir) btnImprimir.onclick = () => {
    const grupos = gruposReposicaoDaTela();
    if (!grupos.length) return mostrarMsg($('msgReposicao'), 'Nada para repor: a lista está vazia (ou todas as quantidades estão zeradas).', 'aviso');
    imprimirHTML(reposicaoImpressaoHTML(grupos));
  };
  ligar('caixaData', 'change', () => { caixaDataCarregada = ''; renderizarCaixa(); });
  ligar('caixaContado', 'input', renderizarResumoCaixa);
  const btnSangria = $('btnAdicionarSangria');
  if (btnSangria) btnSangria.onclick = () => {
    const valor = dinheiro(($('sangriaValor') || {}).value);
    if (!(valor > 0)) return mostrarMsg($('msgCaixa'), 'Informe o valor da sangria/despesa.', 'erro');
    caixaSangriasTemp.push({ id: uid(), descricao: (($('sangriaDescricao') || {}).value || '').trim() || 'Sangria/despesa', valor });
    if ($('sangriaDescricao')) $('sangriaDescricao').value = '';
    if ($('sangriaValor')) $('sangriaValor').value = '';
    mostrarMsg($('msgCaixa'), '', '');
    renderizarResumoCaixa();
  };
  const btnTopoOp = $('btnOperadorTopo');
  if (btnTopoOp) btnTopoOp.onclick = () => {
    const u = usuarioAtual(); if (!u) return;
    const ativos = operadoresAtivos(u); if (!ativos.length) return;
    const atual = operadorAtual(u);
    const idx = ativos.findIndex(o => atual && o.id === atual.id);
    const proximo = ativos[(idx + 1) % ativos.length];
    selecionarOperador(proximo.id);
    renderizarOperadores(); renderizarInicio();
    alert('Operador neste aparelho: ' + proximo.nome);
  };
  const btnAddOp = $('btnAdicionarOperador');
  if (btnAddOp) btnAddOp.onclick = () => {
    const r = adicionarOperador({ nome: ($('operadorNome') || {}).value, cor: ($('operadorCor') || {}).value });
    if (r.erro) return mostrarMsg($('msgOperador'), r.erro, 'erro');
    if ($('operadorNome')) $('operadorNome').value = '';
    renderizarOperadores();
    mostrarMsg($('msgOperador'), '✅ Operador cadastrado: ' + r.operador.nome + '.', 'ok');
  };
  ligar('relOperador', 'change', () => gerarRelatorio());
  const btnCaixa = $('btnSalvarCaixa');
  if (btnCaixa) btnCaixa.onclick = () => {
    const dados = {
      data: ($('caixaData') || {}).value, dinheiroContado: ($('caixaContado') || {}).value,
      sangrias: caixaSangriasTemp, observacao: ($('caixaObservacao') || {}).value, confirmarAtualizar: false
    };
    btnCaixa.disabled = true;
    let r = salvarFechamentoCaixa(dados);
    if (r.precisaConfirmacao) {
      if (confirm(r.erro)) r = salvarFechamentoCaixa({ ...dados, confirmarAtualizar: true });
      else { btnCaixa.disabled = false; return mostrarMsg($('msgCaixa'), 'Fechamento não alterado.', 'aviso'); }
    }
    btnCaixa.disabled = false;
    if (r.erro) return mostrarMsg($('msgCaixa'), r.erro, 'erro');
    caixaDataCarregada = '';
    renderizarCaixa();
    mostrarMsg($('msgCaixa'), '✅ Fechamento de ' + formatarDataBR(r.fechamento.data) + (r.atualizado ? ' atualizado' : ' salvo') +
      ': esperado ' + BRL(r.fechamento.dinheiroEsperado) + ', contado ' + BRL(r.fechamento.dinheiroContado) +
      ', diferença ' + BRL(r.fechamento.diferenca) + '.', 'ok');
  };
}


/* ---------- conta ilimitada (uso particular) ----------
   Não há planos nem limites: produtos, vendas e fotos são ilimitados
   para qualquer conta local. O campo antigo `plano` pode existir em
   backup/dados antigos e é simplesmente ignorado. */
function limiteProdutos() { return Infinity; }
function limiteFotos() { return Infinity; }
function erroLimiteVendas() { return null; }
function estadoDriveTexto(u, r) {
  const d = u ? garantirDrive(u) : null;
  if (r && r.acao === 'erro') return 'desconectado (erro: ' + r.erro + ')';
  if (r && r.acao === 'pendente-reconectar') return 'desconectado — alterações aguardando envio, toque em Conectar Drive';
  if (d && d.dirty) return 'aguardando envio das alterações deste aparelho';
  if (d && (d.lastSyncAt || d.conectadoAntes)) return 'conectado' + (d.lastSyncAt ? ' (sincronizado em ' + new Date(d.lastSyncAt).toLocaleString('pt-BR') + ')' : '');
  if (u && u.servidor === 'drive') return 'desconectado — toque em Conectar Drive';
  return 'desconectado (dados só neste aparelho)';
}
function renderizarContaLogada(r) {
  const el = $('contaLogadaInfo'); if (!el) return;
  const u = usuarioAtual();
  if (!u) { el.innerHTML = '<p class="sub">Nenhuma conta logada.</p>'; return; }
  normalizarProprietario();
  el.innerHTML = '<p><strong>Nome:</strong> ' + esc(u.nome || '—') + '<br>' +
    '<strong>E-mail:</strong> ' + esc(u.email || '—') + '<br>' +
    '<strong>Papel:</strong> ' + (ehProprietario(u) ? 'Proprietário' : 'Usuário') + '<br>' +
    (ehProprietario(u) ? '<strong>Proprietários:</strong> Marco e Flávia<br>' : '') +
    '<strong>Conta:</strong> Conta ilimitada (uso particular) — sem limite de produtos, vendas ou fotos<br>' +
    '<strong>Google Drive:</strong> ' + esc(estadoDriveTexto(u, r)) + '</p>';
}

/* ---------- ajustes ---------- */
function carregarAjustesNaTela() {
  atualizarCardEspaco();
  const u = usuarioAtual(); if (!u) return;
  const a = u.ajustes;
  $('ajPla').value = a.pla; $('ajPetg').value = a.petg; $('ajMaquina').value = a.maquina;
  $('ajMontagem').value = a.montagem; $('ajMargem').value = a.margem; $('ajPerda').value = a.perda;
  $('ajEmbalagem').value = a.embalagem; $('ajCanais').value = a.canais.join('\n');
  if ($('ajBloquearVendaSemEstoque')) $('ajBloquearVendaSemEstoque').checked = !!a.bloquearVendaSemEstoque;
  $('selServidor').value = u.servidor || 'local';
  renderizarContaLogada();
  atualizarStatusDrive();
  atualizarStatusSalvamento();
  renderizarBackupsDrive();
}
function salvarAjustes() {
  const u = usuarioAtual(); const a = u.ajustes;
  a.pla = parseFloat($('ajPla').value) || 120; a.petg = parseFloat($('ajPetg').value) || 80;
  a.maquina = parseFloat($('ajMaquina').value) || 5; a.montagem = parseFloat($('ajMontagem').value) || 0;
  a.margem = parseFloat($('ajMargem').value) || 1.5; a.perda = parseFloat($('ajPerda').value) || 0;
  a.embalagem = parseFloat($('ajEmbalagem').value) || 0;
  a.canais = $('ajCanais').value.split('\n').map(s => s.trim()).filter(Boolean);
  if ($('ajBloquearVendaSemEstoque')) a.bloquearVendaSemEstoque = !!$('ajBloquearVendaSemEstoque').checked;
  u.servidor = $('selServidor').value;
  salvarDB(); mostrarMsg($('msgAjustes'), 'Ajustes salvos.', 'ok'); const mp=$('msgPrecos3d'); if(mp) mostrarMsg(mp,'Preços base salvos.','ok');
}

/* ---------- backup: arquivo manual + foto diária no Drive ----------
   Alteração salva na hora neste aparelho e sincroniza com o Drive em
   ~8s. Backup de segurança é outra coisa: uma foto por dia, versionada,
   sem sobrescrever a cada alteração (ver garantirBackupDiario). */
function montarDadosBackup(tipo) {
  const u = usuarioAtual();
  const agora = new Date().toISOString();
  return { app: 'NVPrint3d Comercial', versao: 2, exportadoEm: agora,
    backup: { tipo: tipo || 'arquivo', data: hojeLocalISO(), criadoEm: agora,
      produtos: (u.produtos || []).length, vendas: (u.vendas || []).length },
    usuario: { nome: u.nome, email: u.email, senhaHash: u.senhaHash, papel: u.papel, termosAceitosEm: u.termosAceitosEm, googleSub: u.googleSub || null, provedor: u.provedor || 'email' },
    ajustes: u.ajustes, produtos: u.produtos, vendas: u.vendas, vendasExcluidas: vendasExcluidasDe(u), carrinho: carrinhoDe(u),
    orcamentos: orcamentosDe(u), contasPagar: contasPagarDe(u),
    movimentacoesEstoque: movimentacoesDe(u), fechamentosCaixa: fechamentosDe(u),
    operadores: garantirOperadores(u), nfeImportadas: u.nfeImportadas || [],
    ultimaImportacaoNfe: u.ultimaImportacaoNfe || null, plano: 'ilimitada', planoAte: null,
    sync: { revision: garantirDrive(u).baseRevision || 0, updatedAt: agora, appVersao: APP_VERSAO, recursos: RECURSOS_APP } };
}
/* Aplica dados de backup/snapshot na conta logada, sem trocar a
   identidade dela (e-mail/papel/Google continuam os da sessão). */
function aplicarDadosBackup(dados) {
  if (!dados || !Array.isArray(dados.produtos) || !Array.isArray(dados.vendas))
    throw new Error('formato inválido');
  const u = usuarioAtual();
  u.produtos = dados.produtos.map(normalizarProdutoMetro);
  u.vendasExcluidas = Array.isArray(dados.vendasExcluidas) ? dados.vendasExcluidas : [];
  vendasExcluidasDe(u);
  u.vendas = dados.vendas.filter(v => v && !u.vendasExcluidas.some(x => x.id === v.id));
  u.carrinho = dados.carrinho || [];
  u.orcamentos = dados.orcamentos || []; u.contasPagar = dados.contasPagar || [];
  u.movimentacoesEstoque = dados.movimentacoesEstoque || [];
  u.fechamentosCaixa = dados.fechamentosCaixa || [];
  u.operadores = dados.operadores || []; garantirOperadores(u);
  u.nfeImportadas = dados.nfeImportadas || []; u.ultimaImportacaoNfe = dados.ultimaImportacaoNfe || null;
  if (dados.ajustes) u.ajustes = { ...u.ajustes, ...dados.ajustes, canais: dados.ajustes.canais || u.ajustes.canais || [] };
  u.plano = 'ilimitada'; u.planoAte = null;
  normalizarProprietario(); // papel/plano/donoId antigos não elevam outra conta
  salvarDB(); carregarAjustesNaTela(); renderizarCatalogo();
  if (typeof renderizarInicio === 'function') renderizarInicio();
  if (typeof renderizarContas === 'function') renderizarContas();
  return u;
}
/* v51: exportação manual reidrata nvfoto: com a foto local disponível;
   indisponível mantém a referência e conta p/ avisar (nunca apaga). */
async function reidratarFotosBackup(dados) {
  let faltando = 0;
  const produtos = [];
  for (const p of (dados.produtos || [])) {
    const fotos = [];
    for (const f of (p.fotos || [])) {
      if (ehReferenciaFoto(f)) {
        const local = await carregarFotoLocal(idFotoReferencia(f));
        if (local) fotos.push(local); else { fotos.push(f); faltando++; }
      } else fotos.push(f);
    }
    produtos.push({ ...p, fotos });
  }
  return { dados: { ...dados, produtos }, faltando };
}
async function exportarBackup() {
  const u = usuarioAtual();
  const { dados, faltando } = await reidratarFotosBackup(montarDadosBackup('arquivo'));
  const blob = new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'backup-nvprint3d-' + hojeLocalISO() + '-' + u.email.replace(/[^a-z0-9]/gi, '_') + '.json';
  a.click();
  mostrarMsg($('msgBackup') || $('msgServidor'),
    'Backup em arquivo baixado (' + u.produtos.length + ' produto(s), ' + u.vendas.length +
    ' venda(s)). Guarde fora do Google — sugestão: 1x por mês.' +
    (faltando ? ' ⚠ ' + faltando + ' foto(s) separada(s) não estavam neste aparelho: a referência foi mantida no arquivo, baixe a foto no app e exporte de novo para incluí-la.' : ''), faltando ? 'aviso' : 'ok');
}
function importarBackup(arquivo) {
  const leitor = new FileReader();
  leitor.onload = async () => {
    try {
      const dados = JSON.parse(leitor.result);
      if (!dados.produtos || !dados.vendas) throw new Error('formato inválido');
      if (!confirm('Restaurar o backup? Os dados atuais (produtos, vendas, contas e ajustes) serão substituídos pelos do arquivo.')) return;
      const u = aplicarDadosBackup(dados);
      const msg = 'Backup restaurado: ' + u.produtos.length + ' produto(s) e ' + u.vendas.length + ' venda(s).';
      mostrarMsg($('msgBackup'), msg, 'ok'); mostrarMsg($('msgServidor'), msg, 'ok');
      /* v53: igual à restauração do Drive — backup manual confirmado força
         o envio, senão o próximo sync pode sobrescrever o restaurado. */
      const d = garantirDrive(u);
      if (window.NVDrive && NVDrive.configurado() && (d.conectadoAntes || d.fileId)) {
        await Promise.resolve(); /* deixa a msg de restaurado aparecer antes do status de sync */
        mostrarMsg($('msgBackup'), msg + ' Sincronizando com o Drive…', 'ok');
        await acaoDrive({ interativo: true, forcarEnvio: true });
      }
    } catch (e) { mostrarMsg($('msgBackup'), 'Arquivo de backup inválido.', 'erro'); mostrarMsg($('msgServidor'), 'Arquivo de backup inválido.', 'erro'); }
  };
  leitor.readAsText(arquivo);
}

function migrarDados() {
  const u = usuarioAtual();
  const origem = u.servidor === 'drive' ? 'Google Drive' : 'nuvem do app';
  const destino = u.servidor === 'drive' ? 'nuvem do app' : 'Google Drive';
  if (!confirm('Migrar seus dados de ' + origem + ' para ' + destino + '?\n\nSerão migrados ' + u.produtos.length + ' produto(s) e ' + u.vendas.length + ' venda(s). A origem não será apagada.')) return;
  if (u.servidor === 'local') {
    // local -> Drive: baixa o arquivo para guardar no Drive
    exportarBackup();
    u.servidor = 'drive'; salvarDB(); carregarAjustesNaTela();
    mostrarMsg($('msgServidor'), 'Migração para o Google Drive concluída: backup baixado com ' + u.produtos.length + ' produto(s) e ' + u.vendas.length + ' venda(s). Guarde o arquivo na sua conta do Google Drive.', 'ok');
  } else {
    // Drive -> nuvem: pede o arquivo do Drive para importar
    mostrarMsg($('msgServidor'), 'Para migrar do Google Drive para a nuvem, escolha o arquivo de backup do seu Drive.', 'aviso');
    $('inputBackup').click();
    const aoImportar = () => { u.servidor = 'local'; salvarDB(); carregarAjustesNaTela(); mostrarMsg($('msgServidor'), 'Migração para a nuvem concluída.', 'ok'); $('inputBackup').removeEventListener('change', aoImportar); };
    $('inputBackup').addEventListener('change', aoImportar);
  }
}


/* ---------- Google Drive (appDataFolder do próprio cliente) ---------- */
function garantirDrive(u) {
  if (!u.drive) u.drive = { auto: true, dirty: false, baseRevision: 0, fileId: null, lastSyncAt: null, localUpdatedAt: null, conectadoAntes: false };
  return u.drive;
}
function deviceIdAtual() {
  try {
    let d = localStorage.getItem('nvprint3d_device_id');
    if (!d) { d = uid(); localStorage.setItem('nvprint3d_device_id', d); }
    return d;
  } catch (e) { return 'sem-device-id'; }
}
function montarPayloadDrive(revision, syncToken) {
  const u = usuarioAtual();
  const d = garantirDrive(u);
  /* v52: token único por upload — se a resposta do Drive cair depois de
     gravar, o aparelho reconhece o próprio envio e não gera autoconflito. */
  if (syncToken) d.ultimoSyncToken = syncToken;
  return { app: 'NVPrint3d Comercial', versao: 2, exportadoEm: new Date().toISOString(),
    usuario: { nome: u.nome, email: u.email, senhaHash: u.senhaHash, papel: u.papel, termosAceitosEm: u.termosAceitosEm, googleSub: u.googleSub || null, provedor: u.provedor || 'email' }, ajustes: u.ajustes, produtos: u.produtos, vendas: u.vendas, vendasExcluidas: vendasExcluidasDe(u), orcamentos: orcamentosDe(u), contasPagar: contasPagarDe(u), movimentacoesEstoque: movimentacoesDe(u), fechamentosCaixa: fechamentosDe(u), operadores: garantirOperadores(u), carrinho: carrinhoDe(u), nfeImportadas: u.nfeImportadas || [], ultimaImportacaoNfe: u.ultimaImportacaoNfe || null,
    plano: 'ilimitada', planoAte: null,
    sync: { revision, updatedAt: new Date().toISOString(), appVersao: APP_VERSAO, recursos: RECURSOS_APP, deviceId: deviceIdAtual(), syncToken: syncToken || d.ultimoSyncToken || null } };
}
window.NVDriveContexto = function () {
  const u = usuarioAtual(); if (!u) return null;
  const d = garantirDrive(u);
  return {
    email: u.email, dirty: !!d.dirty, baseRevision: d.baseRevision || 0, localUpdatedAt: d.localUpdatedAt, deviceId: deviceIdAtual(), ultimoSyncToken: d.ultimoSyncToken || null,
    guardarBackupConflito: function (perdedor, vencedor) {
      try {
        const chave = 'nvprint3d_conflito_backup_' + u.email;
        localStorage.setItem(chave, JSON.stringify({ guardadoEm: new Date().toISOString(), vencedor, dados: perdedor }));
      } catch (e) {}
    },
    montarPayload: montarPayloadDrive,
    /* v52: incorpora vendas/movimentações do perdedor no vencedor antes
       de baixar/enviar; perdedor inteiro continua no backup de conflito. */
    mesclarConflito: function (vencedor, remoto) {
      if (vencedor === 'drive') return mesclarDadosConflito(remoto, montarPayloadDrive(d.baseRevision));
      const resumo = mesclarDadosConflito(u, remoto);
      salvarDB(); /* incorporado neste aparelho: sobe no envio seguinte */
      return resumo;
    },
    aplicarRemoto: function (remoto, revision, fileId) {
      if (!remoto || !Array.isArray(remoto.produtos) || !Array.isArray(remoto.vendas)) throw new Error('Arquivo do Drive inválido.');
      let reconciliouRemoto = false;
      window.__nvAplicandoRemoto = true;
      try {
        u.produtos = (remoto.produtos || []).map(normalizarProdutoMetro); u.vendasExcluidas = Array.isArray(remoto.vendasExcluidas) ? remoto.vendasExcluidas : []; vendasExcluidasDe(u); u.vendas = remoto.vendas.filter(v => v && !u.vendasExcluidas.some(x => x.id === v.id)); u.orcamentos = remoto.orcamentos || []; u.contasPagar = remoto.contasPagar || []; u.movimentacoesEstoque = remoto.movimentacoesEstoque || []; u.fechamentosCaixa = remoto.fechamentosCaixa || []; u.operadores = remoto.operadores || []; garantirOperadores(u); u.nfeImportadas = remoto.nfeImportadas || u.nfeImportadas || []; u.ultimaImportacaoNfe = remoto.ultimaImportacaoNfe || null;
        if (remoto.ajustes) u.ajustes = { ...u.ajustes, ...remoto.ajustes, canais: remoto.ajustes.canais || u.ajustes.canais || [] };
        if (remoto.usuario && remoto.usuario.googleSub) u.googleSub = remoto.usuario.googleSub;
        u.plano = 'ilimitada'; u.planoAte = null; // plano antigo do Drive é ignorado
        normalizarProprietario();
        d.baseRevision = revision; d.fileId = fileId; d.dirty = false; d.lastSyncAt = new Date().toISOString(); d.conectadoAntes = true;
        u.servidor = 'drive';
        localStorage.setItem(DB_KEY, JSON.stringify(db));
        /* v48: render/normalização pós-download DENTRO da flag — abrir o
           catálogo depois de baixar não marca dirty nem agenda upload. */
        reconciliouRemoto = u.produtos.some(p => p._medidaReconciliada);
        u.produtos.forEach(p => delete p._medidaReconciliada);
        carregarAjustesNaTela(); renderizarCatalogo();
      } finally { window.__nvAplicandoRemoto = false; }
      /* v55: remoto veio com medida errada e foi corrigido aqui: sobe a
         correção p/ o outro aparelho não devolver o estado errado. */
      if (reconciliouRemoto) salvarDB();
    },
    marcarSincronizado: function (revision, fileId) {
      d.baseRevision = revision; if (fileId) d.fileId = fileId;
      d.dirty = false; d.lastSyncAt = new Date().toISOString(); d.conectadoAntes = true; u.servidor = 'drive';
      localStorage.setItem(DB_KEY, JSON.stringify(db));
    }
  };
};
window.NVDriveConflito = function (remoto) {
  const quando = remoto && remoto.sync && remoto.sync.updatedAt ? new Date(remoto.sync.updatedAt).toLocaleString('pt-BR') : 'data desconhecida';
  if (confirm('Conflito de sincronização: o Drive tem uma versão mais nova (' + quando + ') e este aparelho também tem alterações não enviadas.\n\nOK = usar a versão do Drive (descarta as alterações deste aparelho)\nCancelar = escolher manter este aparelho')) return 'drive';
  if (confirm('Manter as alterações DESTE aparelho e sobrescrever o Drive?')) return 'aparelho';
  return 'cancelar';
};
function verificarAtualizacaoPendenteAposSync() {
  try {
    if (window.__nvAtualizacaoPendente && !temTrabalhoNaoSalvo()) {
      window.__nvAtualizacaoPendente = false;
      if (typeof location !== 'undefined') location.reload();
      return true;
    }
  } catch (e) {}
  return false;
}
window.NVDriveStatus = function (r) {
  atualizarStatusDrive(r);
  if (r && (r.acao === 'enviou' || r.acao === 'nada' || r.acao === 'baixou')) verificarAtualizacaoPendenteAposSync();
  if (r && (r.acao === 'enviou' || r.acao === 'nada' || r.acao === 'baixou')) garantirBackupDiario();
};
function atualizarStatusDrive(r) {
  const u = usuarioAtual(); const d = u ? garantirDrive(u) : null;
  if (d && r && (r.acao === 'enviou' || r.acao === 'nada' || r.acao === 'baixou')) {
    d.dirty = false; d.lastSyncAt = new Date().toISOString(); d.conectadoAntes = true;
    try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch (e) {}
  }
  const el = $('statusDrive'); if (!el) { atualizarStatusSalvamento(r); return; }
  let txt;
  if (!window.NVDrive || !NVDrive.configurado()) txt = 'Drive ainda não configurado (falta o Client ID do Google). Seus dados seguem salvos neste aparelho.';
  else if (r && r.acao === 'erro') txt = 'Erro no Drive: ' + r.erro;
  else if (r && r.acao === 'pendente-reconectar') txt = 'Alterações pendentes: toque em Conectar Drive para enviar.';
  else if (r && r.acao === 'conflito-cancelado') txt = 'Conflito não resolvido: nada foi sobrescrito.';
  else if (d && d.dirty) txt = 'Alterações neste aparelho aguardando envio ao Drive.';
  else if (d && d.lastSyncAt) txt = 'Sincronizado com seu Google Drive em ' + new Date(d.lastSyncAt).toLocaleString('pt-BR') + '.';
  else txt = 'Conecte seu Google Drive para guardar os dados fora do aparelho.';
  el.textContent = txt;
  const inp = $('driveClientId'); if (inp && document.activeElement !== inp) inp.value = window.NVDrive ? NVDrive.clientId() : '';
  const chk = $('driveAuto'); if (chk && d) chk.checked = !!d.auto;
  renderizarContaLogada(r);
  atualizarStatusSalvamento(r);
}

window.NVDriveAvisoConflito = function (vencedor, remoto, merge) {
  alert('Conflito entre aparelhos resolvido pela última alteração: valeu a versão ' +
    (vencedor === 'drive' ? 'do Drive (outro aparelho)' : 'deste aparelho') +
    '. A outra versão ficou guardada como backup de conflito neste aparelho.' +
    (merge ? '\n\n' + textoResumoMergeSync(merge) : ''));
};
async function recuperarContaDrive() {
  const email = ($('loginEmail').value || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    return mostrarMsg($('msgLogin'), 'Digite seu e-mail acima e toque em "Já tenho conta no Drive" para baixar sua conta neste aparelho.', 'aviso');
  try {
    mostrarMsg($('msgLogin'), 'Conectando ao seu Google Drive…', 'aviso');
    const r = await NVDrive.baixarPorEmail(email);
    if (!r) return mostrarMsg($('msgLogin'), 'Não achei dados deste e-mail no seu Drive. Confira se conectou a mesma conta Google do outro aparelho.', 'erro');
    const dados = r.dados;
    let u = db.usuarios.find(x => x.email === email);
    if (!u) {
      u = novoUsuario((dados.usuario && dados.usuario.nome) || email, email,
        (dados.usuario && dados.usuario.senhaHash) || '', 'usuario');
      u.termosAceitosEm = (dados.usuario && dados.usuario.termosAceitosEm) || null;
      u.googleSub = (dados.usuario && dados.usuario.googleSub) || null;
      db.usuarios.push(u);
    }
    u.produtos = (dados.produtos || []).map(normalizarProdutoMetro); u.vendasExcluidas = Array.isArray(dados.vendasExcluidas) ? dados.vendasExcluidas : []; vendasExcluidasDe(u); u.vendas = (dados.vendas || []).filter(v => v && !u.vendasExcluidas.some(x => x.id === v.id));
    u.orcamentos = dados.orcamentos || []; u.contasPagar = dados.contasPagar || [];
    u.movimentacoesEstoque = dados.movimentacoesEstoque || []; u.fechamentosCaixa = dados.fechamentosCaixa || []; u.operadores = dados.operadores || []; garantirOperadores(u);
    u.nfeImportadas = dados.nfeImportadas || []; u.ultimaImportacaoNfe = dados.ultimaImportacaoNfe || null;
    if (dados.ajustes) u.ajustes = dados.ajustes;
    u.plano = 'ilimitada'; u.planoAte = null; // plano antigo do backup é ignorado
    normalizarProprietario();
    const d = garantirDrive(u);
    d.baseRevision = r.revision; d.fileId = r.fileId; d.dirty = false;
    d.lastSyncAt = new Date().toISOString(); d.conectadoAntes = true; u.servidor = 'drive';
    localStorage.setItem(DB_KEY, JSON.stringify(db));
    mostrarMsg($('msgLogin'), 'Conta baixada do Drive: ' + u.produtos.length + ' produto(s). Agora entre com sua senha.', 'ok');
  } catch (e) { mostrarMsg($('msgLogin'), e.message, 'erro'); }
}

/* ---------- status de salvamento + backup diário versionado ----------
   Salvar != backup: alteração salva na hora e sincroniza em ~8s;
   backup é a foto do dia no Drive (últimos 30 dias), criada ao
   abrir/sincronizar se ainda não houver a de hoje. Sem servidor: se o
   app não abrir num dia, a foto daquele dia nasce na próxima abertura,
   com a data da abertura. */
let sincronizandoAgora = false;
let backupDiarioEmAndamento = false;
let ultimoBackupDiarioOk = ''; // data local já conferida nesta sessão
let ultimoErroBackup = '';
let ultimoAvisoBackup = '';
let timerBackupMeiaNoite = null;
let listaBackupsDrive = null; // cache da lista p/ Ajustes > Backup

function horaCurta(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
function atualizarStatusSalvamento(r) {
  const el = $('statusSalvamento'); if (!el) return;
  const u = usuarioAtual();
  if (!u) { el.classList.add('escondido'); return; }
  el.classList.remove('escondido');
  const d = garantirDrive(u);
  let texto, classe = 'salvo';
  if (sincronizandoAgora) { texto = '⏳ Sincronizando…'; classe = 'sincronizando'; }
  else if ((r && (r.acao === 'erro' || r.acao === 'pendente-reconectar')) || d.dirty) {
    texto = '⚠ Aguardando envio — toque para enviar'; classe = 'aguardando';
  } else if (d.lastSyncAt) { texto = '☁ Salvo no Drive às ' + horaCurta(d.lastSyncAt); }
  else { texto = '💾 Salvo neste aparelho'; }
  el.textContent = texto;
  el.className = 'status-salvamento ' + classe;
  el.title = texto + ' · Toque para sincronizar agora';
  const elAjustes = $('statusSalvamentoAjustes');
  if (elAjustes) elAjustes.textContent = texto +
    (ultimoErroBackup ? ' · Backup de hoje ainda não foi feito (' + ultimoErroBackup + '); tento de novo na próxima abertura/sincronização.' : '');
}
/* Tentativa às 00:00 com o app aberto. Sem servidor: aparelho/app
   fechado à meia-noite faz o backup na primeira abertura/sincronização
   depois dela, nomeado pela data do backup — o dia nunca se perde. */
function msAteMeiaNoite(agora) {
  agora = agora || new Date();
  const alvo = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1, 0, 0, 5);
  return Math.max(1000, alvo - agora);
}
function agendarBackupMeiaNoite() {
  if (typeof setTimeout !== 'function') return;
  if (typeof clearTimeout === 'function') clearTimeout(timerBackupMeiaNoite);
  timerBackupMeiaNoite = setTimeout(async () => {
    ultimoBackupDiarioOk = '';
    try { await sincronizarAoAbrir(); } catch (e) {}
    await garantirBackupDiario();
    agendarBackupMeiaNoite();
  }, msAteMeiaNoite());
  if (timerBackupMeiaNoite && timerBackupMeiaNoite.unref) timerBackupMeiaNoite.unref();
}
async function garantirBackupDiario() {
  const u = usuarioAtual();
  if (!u || backupDiarioEmAndamento) return null;
  if (!window.NVDrive || !NVDrive.backupDiario || !NVDrive.conectado()) return null;
  const hoje = hojeLocalISO();
  if (ultimoBackupDiarioOk === hoje) return null;
  backupDiarioEmAndamento = true;
  try {
    const r = await NVDrive.backupDiario(u.email, montarDadosBackup('diario'), hoje, {});
    ultimoBackupDiarioOk = hoje;
    ultimoErroBackup = '';
    ultimoAvisoBackup = (r && r.aviso) || '';
    if (r && r.lista) listaBackupsDrive = r.lista;
    renderizarBackupsDrive();
    atualizarStatusSalvamento();
    return r;
  } catch (e) {
    // Falha de backup nunca trava o uso: aviso discreto e nova tentativa
    // na próxima abertura/sincronização.
    ultimoErroBackup = e.message || 'erro no Drive';
    atualizarStatusSalvamento();
    renderizarBackupsDrive();
    return null;
  } finally { backupDiarioEmAndamento = false; }
}
function formatarDataHoraBR(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function renderizarBackupsDrive() {
  const el = $('listaBackupsDrive'); if (!el) return;
  const u = usuarioAtual();
  if (!u) { el.innerHTML = '<p class="sub">Entre na conta para ver os backups.</p>'; return; }
  let html = '';
  if (ultimoErroBackup)
    html += '<div class="aviso">Backup automático de hoje ainda não foi feito (' + esc(ultimoErroBackup) +
      '). Não trava nada: tento de novo na próxima abertura/sincronização.</div>';
  if (ultimoAvisoBackup) html += '<div class="aviso">' + esc(ultimoAvisoBackup) + '</div>';
  if (!listaBackupsDrive) {
    html += '<p class="sub">Toque em “Atualizar lista de backups” para ver as fotos diárias guardadas no Drive desta conta (últimos 30 dias).</p>';
  } else if (!listaBackupsDrive.length) {
    html += '<p class="sub">Nenhum backup diário ainda. Ele é criado sozinho ao abrir/sincronizar com o Drive conectado.</p>';
  } else {
    html += '<table><thead><tr><th>Backup do dia</th><th>Produtos</th><th>Vendas</th><th></th></tr></thead><tbody>' +
      listaBackupsDrive.map((b, i) => '<tr><td>' + (i === 0 ? '<span class="badge ativo">⭐ Último backup</span><br>' : '') +
        esc(formatarDataBR(b.data)) + (b.destino === 'oculta' ? ' <span class="meta">(pasta oculta — reserva)</span>' : ' <span class="meta">(pasta NVPrint3D Backup)</span>') +
        (b.criadoEm ? '<br><span class="meta">criado ' + esc(formatarDataHoraBR(b.criadoEm)) + '</span>' : '') +
        '</td><td>' + (b.produtos == null ? '—' : b.produtos) + '</td><td>' + (b.vendas == null ? '—' : b.vendas) +
        '</td><td><button class="btn sec peq" data-restaurar-backup="' + esc(b.id) + '">Restaurar</button></td></tr>').join('') +
      '</tbody></table>';
  }
  el.innerHTML = html;
  el.querySelectorAll('[data-restaurar-backup]').forEach(btn => {
    btn.onclick = () => restaurarBackupDrive(btn.dataset.restaurarBackup);
  });
}
async function atualizarListaBackupsDrive(interativo) {
  const u = usuarioAtual(); if (!u) return;
  if (!window.NVDrive || !NVDrive.listarBackups)
    return mostrarMsg($('msgBackup'), 'Drive não disponível neste aparelho.', 'erro');
  try {
    mostrarMsg($('msgBackup'), 'Buscando backups no Drive…', 'aviso');
    listaBackupsDrive = await NVDrive.listarBackups(u.email, { interativo: !!interativo });
    renderizarBackupsDrive();
    mostrarMsg($('msgBackup'), listaBackupsDrive.length + ' backup(s) diário(s) no Drive (últimos 30 dias).', 'ok');
  } catch (e) {
    mostrarMsg($('msgBackup'), 'Não consegui listar os backups: ' + e.message, 'erro');
  }
}
async function restaurarBackupDrive(id) {
  const u = usuarioAtual(); if (!u) return;
  const b = (listaBackupsDrive || []).find(x => x.id === id);
  const rotulo = b ? formatarDataBR(b.data) : 'selecionado';
  if (!confirm('Restaurar o backup de ' + rotulo + '?\n\nOs dados atuais serão substituídos pelos daquele dia. ' +
    'Antes, guardo uma foto de segurança do estado atual no Drive.')) return;
  try {
    mostrarMsg($('msgBackup'), 'Guardando foto de segurança do estado atual…', 'aviso');
    await NVDrive.criarBackupSeguranca(u.email, montarDadosBackup('antes-restaurar'), { interativo: true });
    mostrarMsg($('msgBackup'), 'Baixando backup de ' + rotulo + '…', 'aviso');
    const dados = await NVDrive.baixarBackup(id, { interativo: true });
    aplicarDadosBackup(dados);
    mostrarMsg($('msgBackup'), '✅ Backup de ' + rotulo + ' restaurado: ' + u.produtos.length +
      ' produto(s) e ' + u.vendas.length + ' venda(s). Sincronizando com o Drive…', 'ok');
    await acaoDrive({ interativo: true, forcarEnvio: true });
  } catch (e) {
    mostrarMsg($('msgBackup'), 'Não restaurei nada: ' + e.message, 'erro');
  }
}

let sincronizandoAuto = false;
async function sincronizarAoAbrir() {
  const u = usuarioAtual(); if (!u || sincronizandoAuto) return;
  const d = garantirDrive(u);
  if (!d.auto || !d.conectadoAntes || !window.NVDrive || !NVDrive.configurado()) return;
  sincronizandoAuto = true; sincronizandoAgora = true; atualizarStatusSalvamento();
  try {
    const r = await NVDrive.sincronizar({ interativo: false });
    sincronizandoAgora = false;
    atualizarStatusDrive(r);
    if (r.acao !== 'ocupado') await garantirBackupDiario();
  } catch (e) { sincronizandoAgora = false; atualizarStatusDrive({ acao: 'pendente-reconectar' }); }
  finally { sincronizandoAuto = false; sincronizandoAgora = false; atualizarStatusSalvamento(); }
}
if (document.addEventListener) document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizarAoAbrir(); });
if (window.addEventListener) window.addEventListener('focus', sincronizarAoAbrir);

async function acaoDrive(opcoes, msgOk) {
  sincronizandoAgora = true; atualizarStatusSalvamento();
  try {
    mostrarMsg($('msgServidor'), 'Sincronizando com o Google Drive…', 'aviso');
    const r = await NVDrive.sincronizar(opcoes);
    sincronizandoAgora = false;
    atualizarStatusDrive(r);
    if (r.acao !== 'ocupado') await garantirBackupDiario();
    mostrarMsg($('msgServidor'), r.acao === 'baixou' ? 'Dados baixados do seu Google Drive.' :
      r.acao === 'enviou' ? 'Dados enviados ao seu Google Drive.' :
      r.acao === 'conflito-cancelado' ? 'Conflito: nada foi sobrescrito.' : (msgOk || 'Drive já estava atualizado.'), 'ok');
  } catch (e) { sincronizandoAgora = false; atualizarStatusDrive({ acao: 'erro', erro: e.message }); mostrarMsg($('msgServidor'), e.message, 'erro'); }
  finally { sincronizandoAgora = false; atualizarStatusSalvamento(); }
}

/* ---------- inicialização / eventos ---------- */
function ligarEventos() {
  ligarEventosFase1();
  document.addEventListener('click', e => {
    const ajuda = e.target && e.target.closest ? e.target.closest('[data-ajuda]') : null;
    if (ajuda) { e.preventDefault(); e.stopPropagation(); abrirAjuda(ajuda.dataset.ajuda, ajuda); return; }
    const img = e.target && e.target.closest ? e.target.closest('img[data-ampliar]') : null;
    if (img) abrirImagemGrande(img.dataset && img.dataset.nvfoto ? 'nvfoto:' + img.dataset.nvfoto : img.getAttribute('src'), img.getAttribute('data-ampliar'));
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { fecharAjuda(); fecharImagemGrande(); } });
  instalarAjudaContextual();
  $('btnEntrar').onclick = entrar;
  const bGoogle = $('btnGoogle'); if (bGoogle) bGoogle.onclick = entrarComGoogle;
  try { if (localStorage.getItem('nvprint3d_google_aceite') && $('googleAceite')) $('googleAceite').checked = true; } catch (e) {}
  $('loginSenha').addEventListener('keydown', e => { if (e.key === 'Enter') entrar(); });
  $('btnSair').onclick = sair;
  const bRec = $('btnRecuperarDrive'); if (bRec) bRec.onclick = recuperarContaDrive;
  document.querySelectorAll('#abas button').forEach(b => b.onclick = () => mostrarAba(b.dataset.aba));
  $('buscaTexto').addEventListener('input', renderizarCatalogo);
  $('btnNovoProduto').onclick = () => abrirFormProduto(null);
  if ($('btnDestravarCusto')) $('btnDestravarCusto').onclick = destravarCustoForm;
  if ($('btnVoltarCustoNota')) $('btnVoltarCustoNota').onclick = voltarCustoNotaForm;
  if ($('btnRecalcularPrecoMetro')) $('btnRecalcularPrecoMetro').onclick = recalcularPrecoMetroForm;
  if ($('btnLiberarEspaco')) $('btnLiberarEspaco').onclick = liberarEspacoAparelhoUI;
  $('btnCancelarProduto').onclick = () => { mostrarAba('catalogo'); renderizarCatalogo(); };
  $('btnSalvarProduto').onclick = salvarProduto;
  $('pTipo').onchange = () => { $('campos3d').style.display = $('pTipo').value === '3d' ? '' : 'none'; };
  ['pVendePorMetro', 'pMedidaPreco', 'pComprimentoRolo', 'pPrecoMetro', 'pCusto'].forEach(id => {
    const el = $(id); if (el) { el.addEventListener('input', atualizarCamposMetroForm); el.addEventListener('change', atualizarCamposMetroForm); }
  });
  [['pPreco', 'preco'], ['pCusto', 'custo'], ['pPercentualCusto', 'percentual'],
   ['pPrecoMetro', 'precoMedida'], ['pPercentualMetro', 'percentualMedida'], ['pComprimentoRolo', 'comprimento'], ['pMedidaPreco', 'medida']
  ].forEach(([id, origem]) => {
    const el = $(id); if (el) el.addEventListener('input', () => sincronizarPercentualForm(origem));
  });
  $('btnFotoCamera').onclick = () => $('inputFotoCamera').click();
  $('btnFotoGaleria').onclick = () => $('inputFotoGaleria').click();
  $('inputFotoCamera').onchange = e => adicionarFotos(e.target.files);
  $('inputFotoGaleria').onchange = e => adicionarFotos(e.target.files);
  $('btnBuscarFoto').onclick = () => $('inputBuscarFoto').click();
  $('inputBuscarFoto').onchange = e => { if (e.target.files[0]) buscarPorFoto(e.target.files[0]); };
  $('btnIdentificarFoto').onclick = () => $('inputIdentificarFoto').click();
  $('inputIdentificarFoto').onchange = e => { if (e.target.files[0]) identificarPelaFoto(e.target.files[0]); };
  $('btnLerCodigo').onclick = () => mostrarAba('codigo');
  $('btnIniciarCamera').onclick = iniciarCamera;
  $('btnPararCamera').onclick = pararCamera;
  $('btnBuscarCodigo').onclick = () => buscarCodigo($('codigoManual').value);
  $('btnVoltarCodigo').onclick = () => { pararCamera(); mostrarAba('catalogo'); };
  $('btnImportarNfe').onclick = () => mostrarAba('nfe');
  const bRemImg = $('btnRemoverImagensAjustes'); if (bRemImg) bRemImg.onclick = acaoRemoverImagensAutomaticas;
  const bBusImg = $('btnBuscarImagensAjustes'); if (bBusImg) bBusImg.onclick = () => buscarImagensImportados($('msgImagensAjustes'));
  const bBusEan = $('btnBuscarFotosEanAjustes'); if (bBusEan) bBusEan.onclick = () => buscarFotosPorEan($('msgImagensAjustes'));
  const bPasta = $('btnPastaImagens'); if (bPasta) bPasta.onclick = () => $('inputPastaImagens').click();
  const bArqImg = $('btnArquivosImagens'); if (bArqImg) bArqImg.onclick = () => $('inputArquivosImagens').click();
  const inpPasta = $('inputPastaImagens'); if (inpPasta) inpPasta.onchange = e => { selecionarImagensPasta(e.target.files); e.target.value = ''; };
  const inpArqImg = $('inputArquivosImagens'); if (inpArqImg) inpArqImg.onchange = e => { selecionarImagensPasta(e.target.files); e.target.value = ''; };
  const bZipImg = $('btnZipImagens'); if (bZipImg) bZipImg.onclick = () => $('inputZipImagens').click();
  const inpZipImg = $('inputZipImagens'); if (inpZipImg) inpZipImg.onchange = e => { selecionarZipImagens(e.target.files[0]); e.target.value = ''; };
  $('btnVoltarNfe').onclick = () => mostrarAba('ajustes');
  $('inputNfe').onchange = e => { if (e.target.files.length) importarNfe(e.target.files); };
  $('btnCalcular').onclick = mostrarCalculo;
  $('btnSalvarCalc').onclick = salvarCalculoComoProduto;
  $('btnGerarRelatorio').onclick = gerarRelatorio;
  $('btnRegistrarVenda').onclick = registrarVenda;
  const bAddCarrinho = $('btnAdicionarCarrinho');
  const selCarrinho = $('carrinhoProduto');
  if (selCarrinho) selCarrinho.addEventListener('change', () => atualizarTipoCarrinho());
  const selTipoCarrinho = $('carrinhoTipo');
  if (selTipoCarrinho) selTipoCarrinho.addEventListener('change', () => atualizarTipoCarrinho());
  if (bAddCarrinho) bAddCarrinho.onclick = () => {
    if (!$('carrinhoProduto').value) return mostrarMsg($('msgCarrinho'), 'Selecione um produto primeiro (toque na lista “Selecione um produto…”).', 'erro');
    const erro = adicionarAoCarrinho($('carrinhoProduto').value, $('carrinhoTipo').value, $('carrinhoQtd').value);
    if (erro) return mostrarMsg($('msgCarrinho'), erro, 'erro');
    mostrarMsg($('msgCarrinho'), 'Adicionado ao carrinho.', 'ok'); renderizarVendas();
  };
  const bFinalizar = $('btnFinalizarVenda'); if (bFinalizar) bFinalizar.onclick = finalizarVendaCarrinho;
  const bLimpar = $('btnLimparCarrinho');
  if (bLimpar) bLimpar.onclick = () => { const u = usuarioAtual(); if (u && carrinhoDe(u).length && confirm('Limpar o carrinho inteiro?')) { u.carrinho = []; salvarDB(); renderizarVendas(); } };
  const bVoltarCat = $('btnVoltarCatalogoCarrinho'); if (bVoltarCat) bVoltarCat.onclick = () => mostrarAba('catalogo');
  const inpDesconto = $('carrinhoDesconto'); if (inpDesconto) inpDesconto.addEventListener('input', renderizarVendas);
  const inpRecebido = $('carrinhoRecebido'); if (inpRecebido) inpRecebido.addEventListener('input', renderizarVendas);
  const bCsvP = $('btnCsvProdutos'); if (bCsvP) bCsvP.onclick = () => { const u = usuarioAtual(); if (u) baixarTexto('produtos-nvprint3d.csv', gerarCsvProdutos(u)); };
  const bCsvV = $('btnCsvVendas'); if (bCsvV) bCsvV.onclick = () => { const u = usuarioAtual(); if (u) baixarTexto('vendas-nvprint3d.csv', gerarCsvVendas(u)); };
  $('btnSalvarAjustes').onclick = salvarAjustes; const b3=$('btnSalvarPrecos3d'); if(b3) b3.onclick = salvarAjustes;
  const stTopo = $('statusSalvamento');
  if (stTopo) stTopo.onclick = () => { if (usuarioAtual()) acaoDrive({ interativo: true }); };
  const bListaBkp = $('btnListarBackupsDrive');
  if (bListaBkp) bListaBkp.onclick = () => atualizarListaBackupsDrive(true);
  const bAtivarBkp = $('btnAtivarPastaBackup');
  if (bAtivarBkp) bAtivarBkp.onclick = async () => {
    try {
      mostrarMsg($('msgBackup'), 'Abrindo o Google para autorizar a pasta visível de backup…', 'aviso');
      const r = await NVDrive.ativarPastaBackup();
      ultimoBackupDiarioOk = ''; ultimoAvisoBackup = '';
      await garantirBackupDiario();
      await atualizarListaBackupsDrive(false);
      mostrarMsg($('msgBackup'), '✅ Pasta "' + r.pasta + '" ativa no seu Drive. O backup de hoje já foi guardado lá.', 'ok');
    } catch (e) {
      mostrarMsg($('msgBackup'), 'Sem a permissão da pasta visível, o backup continua na pasta oculta do app como reserva. (' + e.message + ')', 'aviso');
    }
  };
  $('btnExportarBackup').onclick = exportarBackup;
  $('btnImportarBackup').onclick = () => $('inputBackup').click();
  $('inputBackup').onchange = e => { if (e.target.files[0]) importarBackup(e.target.files[0]); };
  $('btnMigrarDados').onclick = migrarDados;
  $('btnDriveConectar').onclick = () => acaoDrive({ interativo: true });
  $('btnDriveEnviar').onclick = () => acaoDrive({ interativo: true });
  $('btnDriveBaixar').onclick = () => { if (confirm('Baixar do Drive e substituir os dados deste aparelho?')) acaoDrive({ interativo: true, forcarBaixar: true }); };
  $('btnDriveDesconectar').onclick = () => { NVDrive.desconectar(); atualizarStatusDrive(); mostrarMsg($('msgServidor'), 'Desconectado do Google Drive neste aparelho. Os dados continuam no seu Drive.', 'ok'); };
  $('btnDriveClientId').onclick = () => {
    try { NVDrive.definirClientId($('driveClientId').value); atualizarStatusDrive(); mostrarMsg($('msgServidor'), NVDrive.configurado() ? 'Client ID salvo. Agora toque em Conectar Drive.' : 'Client ID removido.', 'ok'); }
    catch (e) { mostrarMsg($('msgServidor'), e.message, 'erro'); }
  };
  $('driveAuto').onchange = () => { const u = usuarioAtual(); garantirDrive(u).auto = $('driveAuto').checked; salvarDB(); atualizarStatusDrive(); };
  const bOrcAdd = $('btnOrcAdicionarItem'); if (bOrcAdd) bOrcAdd.onclick = adicionarItemOrcamentoTemp;
  const selOrcBind = $('orcProduto');
  if (selOrcBind) selOrcBind.addEventListener('change', () => atualizarTipoOrcamento());
  const tipoOrc = $('orcTipo'); if (tipoOrc) tipoOrc.addEventListener('change', () => atualizarTipoOrcamento());
  const inpOrcDesc = $('orcDesconto'); if (inpOrcDesc) inpOrcDesc.addEventListener('input', renderizarItensOrcamentoTemp);
  const bOrcSalvar = $('btnSalvarOrcamento'); if (bOrcSalvar) bOrcSalvar.onclick = salvarOrcamentoDaTela;
  const bOrcLimpar = $('btnLimparOrcamento');
  if (bOrcLimpar) bOrcLimpar.onclick = () => {
    orcItensTemp = [];
    ['orcClienteNome', 'orcClienteTelefone', 'orcDesconto', 'orcObservacao', 'orcPreco'].forEach(id => { if ($(id)) $(id).value = ''; });
    if ($('orcQtd')) $('orcQtd').value = 1;
    if ($('orcValidade')) $('orcValidade').value = 7;
    mostrarMsg($('msgOrcamento'), '', '');
    renderizarItensOrcamentoTemp();
  };
  const bContaAdd = $('btnAdicionarConta');
  if (bContaAdd) bContaAdd.onclick = () => {
    const r = adicionarContaPagar({ fornecedor: $('contaFornecedor').value, valor: $('contaValor').value, vencimento: $('contaVencimento').value, descricao: $('contaDescricao').value, situacao: ($('contaSituacao') || {}).value || 'confirmada' });
    if (r.erro) return mostrarMsg($('msgConta'), r.erro, 'erro');
    ['contaFornecedor', 'contaValor', 'contaDescricao'].forEach(id => { if ($(id)) $(id).value = ''; });
    if ($('contaSituacao')) $('contaSituacao').value = 'confirmada';
    renderizarContas();
    mostrarMsg($('msgConta'), '✅ Conta adicionada: ' + r.conta.fornecedor + ' — ' + BRL(r.conta.valor) + ' vencendo em ' + formatarDataBR(r.conta.vencimento) + '.', 'ok');
  };
}

/* ---------- atualização automática do app (service worker) ----------
   Ao abrir/entrar/voltar, procura versão nova ativamente. Quando a
   versão nova assume, recarrega uma única vez para mostrar o código
   novo — sem Ctrl+F5. Se houver trabalho não salvo (formulário
   digitado, orçamento montando, carrinho com itens), não recarrega no
   meio: mostra aviso e atualiza ao tocar ou na próxima entrada. */
let formularioSujo = false;
let atualizacaoPendente = false;
function marcarFormularioSujo() { formularioSujo = true; }
function limparFormularioSujo() { formularioSujo = false; }
function aguardandoEnvioDrive() {
  try {
    if (typeof sincronizandoAgora !== 'undefined' && sincronizandoAgora) return true;
    if (typeof sincronizandoAuto !== 'undefined' && sincronizandoAuto) return true;
    const u = (typeof usuarioAtual === 'function') ? usuarioAtual() : null;
    return !!(u && u.drive && u.drive.dirty);
  } catch (e) { return false; }
}
function temTrabalhoNaoSalvo() {
  if (aguardandoEnvioDrive()) return true; /* não recarrega com alteração aguardando envio/sincronizando */
  if (formularioSujo) return true;
  try { if (typeof orcItensTemp !== 'undefined' && orcItensTemp.length) return true; } catch (e) {}
  try {
    const u = (typeof usuarioAtual === 'function') ? usuarioAtual() : null;
    if (u && Array.isArray(u.carrinho) && u.carrinho.length) return true;
  } catch (e) {}
  return false;
}
function mostrarAvisoNovaVersao(aoTocar) {
  if (typeof document === 'undefined' || !document.body || !document.createElement) return null;
  let aviso = document.getElementById ? document.getElementById('avisoNovaVersao') : null;
  if (!aviso) {
    aviso = document.createElement('button');
    aviso.id = 'avisoNovaVersao';
    aviso.type = 'button';
    aviso.className = 'aviso-nova-versao';
    aviso.textContent = 'Nova versão disponível — toque para atualizar';
    document.body.appendChild(aviso);
  }
  aviso.onclick = aoTocar;
  return aviso;
}
function iniciarAtualizacaoAutomatica(opcoes) {
  const op = opcoes || {};
  const nav = op.navigator || (typeof navigator !== 'undefined' ? navigator : null);
  const doc = op.document || (typeof document !== 'undefined' ? document : null);
  const win = op.window || (typeof window !== 'undefined' ? window : null);
  const storage = op.sessionStorage || (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
  const recarregar = op.recarregar || (() => { if (win && win.location) win.location.reload(); });
  const trabalhoNaoSalvo = op.temTrabalhoNaoSalvo || temTrabalhoNaoSalvo;
  const mostrarAviso = op.mostrarAviso || mostrarAvisoNovaVersao;
  const intervaloMs = op.intervaloMs || 5 * 60 * 1000;
  if (!nav || !nav.serviceWorker || typeof nav.serviceWorker.register !== 'function') return null;
  const sw = nav.serviceWorker;
  const tinhaControlador = !!sw.controller;
  let registro = null;
  let verificando = false;
  let recarregandoPorAtualizacao = false;

  function jaRecarregouRecente() {
    try {
      const t = storage && Number(storage.getItem('nv_atualizou_em'));
      return !!t && (Date.now() - t) < 60 * 1000;
    } catch (e) { return false; }
  }
  function recarregarUmaVez() {
    if (recarregandoPorAtualizacao || jaRecarregouRecente()) return false;
    recarregandoPorAtualizacao = true;
    try { if (storage) storage.setItem('nv_atualizou_em', String(Date.now())); } catch (e) {}
    recarregar();
    return true;
  }
  function versaoNovaAssumiu() {
    if (!tinhaControlador) return; // primeira instalação: nada a recarregar
    if (trabalhoNaoSalvo()) {
      atualizacaoPendente = true;
      try { window.__nvAtualizacaoPendente = true; } catch (e) {}
      const aviso = mostrarAviso(() => { atualizacaoPendente = false; try { window.__nvAtualizacaoPendente = false; } catch (e) {} limparFormularioSujo(); recarregarUmaVez(); });
      if (aviso && aguardandoEnvioDrive()) aviso.textContent = 'Nova versão pronta — atualiza sozinha após sincronizar (ou toque para atualizar agora)';
      return;
    }
    recarregarUmaVez();
  }
  function verificarAtualizacao() {
    if (!registro || verificando || typeof registro.update !== 'function') return Promise.resolve(false);
    verificando = true;
    return Promise.resolve().then(() => registro.update())
      .then(() => true).catch(() => false)
      .then(r => { verificando = false; return r; });
  }

  if (typeof sw.addEventListener === 'function') sw.addEventListener('controllerchange', versaoNovaAssumiu);
  if (doc && typeof doc.addEventListener === 'function') {
    doc.addEventListener('input', e => {
      const el = e && e.target;
      if (el && /INPUT|SELECT|TEXTAREA/.test(el.tagName || '') && el.id !== 'buscaTexto') marcarFormularioSujo();
    }, true);
    doc.addEventListener('visibilitychange', () => { if (!doc.hidden) verificarAtualizacao(); });
  }
  if (win && typeof win.addEventListener === 'function') win.addEventListener('focus', verificarAtualizacao);
  const timer = (typeof setInterval === 'function') ? setInterval(verificarAtualizacao, intervaloMs) : null;

  const pronto = Promise.resolve()
    .then(() => sw.register('sw.js', { updateViaCache: 'none' }))
    .then(reg => { registro = reg; return verificarAtualizacao(); })
    .catch(() => false);
  return { pronto, verificarAtualizacao, versaoNovaAssumiu, recarregarUmaVez, timer, get registro() { return registro; } };
}

document.addEventListener('DOMContentLoaded', () => {
  iniciarAtualizacaoAutomatica();
  ligarEventos();
  normalizarProprietario();
  /* v55: cadastrados locais reconciliados na abertura, qualquer estado */
  let reconciliouBoot = false;
  (db.usuarios || []).forEach(u => (u.produtos || []).forEach(p => { normalizarProdutoMetro(p); if (p._medidaReconciliada) { reconciliouBoot = true; delete p._medidaReconciliada; } }));
  if (reconciliouBoot) { if (usuarioAtual()) salvarDB(); else { try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch (e) {} } }
  if (usuarioAtual()) mostrarTelaApp();
});
