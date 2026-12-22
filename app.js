/* NVPrint3d Comercial — versão independente (PWA estático, pt-BR)
   Dados salvos localmente no navegador (localStorage). Cada conta só vê os
   próprios produtos, vendas e ajustes. Sem servidor próprio, sem Muse. */
'use strict';

/* ---------- utilidades ---------- */
const $ = id => document.getElementById(id);
const BRL = v => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const hojeISO = () => new Date().toISOString().slice(0, 10);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
/* URL de foto segura p/ entrar em src="...": foto vem de backup importado,
   Drive e API de imagem (dado não confiável). Só http(s), data:image e blob;
   qualquer outro esquema (javascript:, data:text/html...) vira vazio, e o
   resultado ainda passa por esc() p/ aspas não quebrarem o atributo. */
function urlFotoSegura(u) {
  const s = String(u ?? '').trim();
  if (/^https?:\/\/[^\s"'<>]+$/i.test(s)) return esc(s);
  if (/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(s)) return esc(s);
  if (/^blob:[^\s"'<>]+$/i.test(s)) return esc(s);
  return '';
}
function mostrarMsg(el, texto, tipo) {
  if (!el) return;
  el.innerHTML = texto ? `<div class="${tipo || 'aviso'}">${esc(texto)}</div>` : '';
}
async function sha256(texto) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* ---------- armazenamento ---------- */
const DB_KEY = 'nvprint3d_comercial_db_v1';
const SESSAO_KEY = 'nvprint3d_comercial_sessao_v1';
function carregarDB() {
  try { return JSON.parse(localStorage.getItem(DB_KEY)) || { usuarios: [], donoId: null, linkPagamento: '' }; }
  catch (e) { return { usuarios: [], donoId: null, linkPagamento: '' }; }
}
function salvarDB() {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
  const u = (typeof usuarioAtual === 'function') ? usuarioAtual() : null;
  if (u && u.drive && u.drive.auto && !window.__nvAplicandoRemoto) {
    u.drive.dirty = true; u.drive.localUpdatedAt = new Date().toISOString();
    localStorage.setItem(DB_KEY, JSON.stringify(db));
    if (window.NVDrive) NVDrive.agendarAuto();
    atualizarStatusDrive();
  }
}
let db = carregarDB();
let sessao = null; // { usuarioId }
try { sessao = JSON.parse(localStorage.getItem(SESSAO_KEY)); } catch (e) {}
function usuarioAtual() { return sessao ? db.usuarios.find(u => u.id === sessao.usuarioId) : null; }
function ehDono() { return usuarioAtual() && db.donoId === usuarioAtual().id; }
function novoUsuario(nome, email, senhaHash, papel) {
  return {
    id: uid(), nome, email: email.toLowerCase(), senhaHash, papel: papel || 'cliente', googleSub: null, provedor: senhaHash ? 'email' : 'google',
    ativo: true, criadoEm: hojeISO(), ultimoAcesso: null, plano: 'gratis', planoAte: null, termosAceitosEm: null, planoSolicitado: null,
    servidor: 'local', drive: { auto: true, dirty: false, baseRevision: 0, fileId: null, lastSyncAt: null, localUpdatedAt: null, conectadoAntes: false },
    ajustes: { pla: 120, petg: 80, maquina: 5, montagem: 10, margem: 1.5, margemRevenda: 100, perda: 15, embalagem: 1.5, canais: ['Feira da Lua', 'Hidrolândia', 'Abadia', 'Encomenda'] },
    produtos: [], vendas: [], carrinho: [], orcamentos: [], contasPagar: [], nfeImportadas: [], ultimaImportacaoNfe: null
  };
}
function novoProduto(d) {
  return { id: uid(), nome: d.nome || '', tipo: d.tipo || '3d', filamento: d.filamento || 'PLA', peso: +d.peso || 0, tempo: +d.tempo || 0, codigo: d.codigo || '', categoria: d.categoria || '', preco: +d.preco || 0, custo: +d.custo || 0, estoque: +d.estoque || 0, estoqueMinimo: d.estoqueMinimo != null ? Math.max(0, parseInt(d.estoqueMinimo) || 0) : 0, unidadesPacote: Math.max(1, parseInt(d.unidadesPacote) || 1), custoPacote: +d.custoPacote || 0, precoPacote: +d.precoPacote || 0, margemPct: d.margemPct != null ? d.margemPct : null, fornecedor: d.fornecedor || '', codigoFornecedor: d.codigoFornecedor || '', descricao: d.descricao || '', fotos: d.fotos || [] };
}

/* ---------- autenticação ---------- */
async function entrar() {
  const email = $('loginEmail').value.trim().toLowerCase();
  const senha = $('loginSenha').value;
  const u = db.usuarios.find(x => x.email === email);
  if (!u) return mostrarMsg($('msgLogin'), 'E-mail não encontrado neste aparelho. Crie sua conta grátis abaixo ou, se já tem plano pago, fale com o dono do app.', 'erro');
  if (!u.ativo) return mostrarMsg($('msgLogin'), 'Sua conta está bloqueada. Fale com o administrador.', 'erro');
  if (!u.senhaHash) return mostrarMsg($('msgLogin'), 'Esta conta entra pelo Google. Toque em "Entrar pelo Google" acima.', 'erro');
  if (u.senhaHash !== await sha256(senha)) return mostrarMsg($('msgLogin'), 'Senha incorreta.', 'erro');
  aplicarVencimento(u);
  u.ultimoAcesso = new Date().toISOString();
  sessao = { usuarioId: u.id };
  localStorage.setItem(SESSAO_KEY, JSON.stringify(sessao));
  salvarDB();
  mostrarTelaApp();
}
async function criarDono() {
  if (db.donoId) return mostrarMsg($('msgLogin'), 'A conta do dono já existe.', 'erro');
  const nome = $('donoNome').value.trim(), email = $('donoEmail').value.trim().toLowerCase(), senha = $('donoSenha').value;
  if (!nome || !email || senha.length < 4) return mostrarMsg($('msgLogin'), 'Preencha nome, e-mail e uma senha com pelo menos 4 caracteres.', 'erro');
  const dono = novoUsuario(nome, email, await sha256(senha), 'dono');
  db.usuarios.push(dono); db.donoId = dono.id;
  sessao = { usuarioId: dono.id };
  localStorage.setItem(SESSAO_KEY, JSON.stringify(sessao));
  salvarDB();
  mostrarTelaApp();
}
async function criarContaGratis() {
  const nome = $('gratisNome').value.trim(), email = $('gratisEmail').value.trim().toLowerCase(), senha = $('gratisSenha').value;
  if (!nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || senha.length < 4)
    return mostrarMsg($('msgGratis'), 'Preencha nome, um e-mail válido e uma senha com pelo menos 4 caracteres.', 'erro');
  if (!$('gratisAceite').checked)
    return mostrarMsg($('msgGratis'), 'Para criar a conta grátis, aceite os termos de uso e a privacidade.', 'erro');
  if (db.usuarios.some(u => u.email === email))
    return mostrarMsg($('msgGratis'), 'Já existe uma conta com este e-mail neste aparelho. Entre com sua senha acima.', 'erro');
  const u = novoUsuario(nome, email, await sha256(senha), 'cliente');
  u.plano = 'gratis'; u.planoAte = null; // R$ 0, sem vencimento
  u.termosAceitosEm = new Date().toISOString();
  u.ultimoAcesso = new Date().toISOString();
  db.usuarios.push(u);
  sessao = { usuarioId: u.id };
  localStorage.setItem(SESSAO_KEY, JSON.stringify(sessao));
  salvarDB();
  mostrarTelaApp();
}
/* Entrar pelo Google: sem criar senha. Conta nova nasce no Grátis com o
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
        (dados && dados.usuario && dados.usuario.senhaHash) || '', (dados && dados.usuario && dados.usuario.papel) || 'cliente');
      u.plano = (dados && dados.plano) || 'gratis'; u.planoAte = (dados && dados.planoAte) || null;
      u.termosAceitosEm = (dados && dados.usuario && dados.usuario.termosAceitosEm) || new Date().toISOString();
      if (dados) {
        u.produtos = dados.produtos || []; u.vendas = dados.vendas || []; u.orcamentos = dados.orcamentos || []; u.contasPagar = dados.contasPagar || []; u.orcamentos = dados.orcamentos || []; u.contasPagar = dados.contasPagar || [];
        if (dados.ajustes) u.ajustes = dados.ajustes;
        const d = garantirDrive(u);
        d.baseRevision = r.revision; d.fileId = r.fileId; d.dirty = false; d.lastSyncAt = new Date().toISOString();
      }
      db.usuarios.push(u);
    }
    u.googleSub = g.sub;
    if (!u.senhaHash) u.provedor = 'google';
    if (EMAILS_INTEGRAIS.includes(g.email)) { u.plano = 'integral'; u.planoAte = null; u.planoSolicitado = null; }
    if (!u.termosAceitosEm) u.termosAceitosEm = new Date().toISOString();
    aplicarVencimento(u);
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
}
function mostrarTelaApp() {
  const u = usuarioAtual();
  if (!u) return;
  if (aplicarVencimento(u)) salvarDB();
  $('telaLogin').classList.add('escondido');
  $('telaApp').classList.remove('escondido');
  $('btnSair').classList.remove('escondido');
  $('topoUsuario').textContent = u.nome + (ehDono() ? ' (dono)' : '');
  $('abaClientes').classList.toggle('escondido', !ehDono());
  $('cardPagamento').style.display = ehDono() ? '' : 'none';
  carregarAjustesNaTela();
  mostrarAba('catalogo');
  if (typeof setTimeout === 'function') setTimeout(sincronizarAoAbrir, 500);
  renderizarCatalogo();
}

/* ---------- navegação entre abas ---------- */
function mostrarAba(nome) {
  document.querySelectorAll('#abas button').forEach(b => b.classList.toggle('ativa', b.dataset.aba === nome));
  document.querySelectorAll('#telaApp .painel').forEach(p => p.classList.add('escondido'));
  const painel = $('aba-' + nome);
  if (painel) painel.classList.remove('escondido');
  if (nome === 'relatorio') renderizarRelatorio();
  if (nome === 'vendas') renderizarVendas();
  if (nome === 'catalogo') atualizarBadgeCarrinho();
  if (nome === 'precificacao' || nome === 'ajustes') { carregarAjustesNaTela(); atualizarCardImagensAjustes(); }
  if (nome === 'planos') renderizarPlanos();
  if (nome === 'clientes') renderizarClientes();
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
    const novo = precoMarcadosModo === 'margem' ? (p.custo || 0) * (1 + pct / 100) : (p.preco || 0) * (1 + pct / 100);
    return '• ' + p.nome + ': ' + BRL(p.preco) + ' → ' + BRL(Math.round(novo * 100) / 100);
  }).join('\n');
  const rotulo = precoMarcadosModo === 'margem' ? ('margem de ' + pct + '% sobre o custo') : ((pct >= 0 ? 'aumento de ' : 'desconto de ') + Math.abs(pct) + '% no preço atual');
  if (!confirm('Aplicar ' + rotulo + ' em ' + marcados.length + ' produto(s) marcados?\n' + exemplos + (marcados.length > 3 ? '\n• …e mais ' + (marcados.length - 3) : ''))) return;
  let semCusto = 0;
  marcados.forEach(p => {
    if (precoMarcadosModo === 'margem') {
      if (!(p.custo > 0)) { semCusto++; return; }
      p.preco = Math.round(p.custo * (1 + pct / 100) * 100) / 100;
      if ((p.unidadesPacote || 1) > 1) p.precoPacote = Math.round(p.preco * p.unidadesPacote * 100) / 100;
    } else {
      p.preco = Math.round((p.preco || 0) * (1 + pct / 100) * 100) / 100;
      if (p.precoPacote > 0) p.precoPacote = Math.round(p.precoPacote * (1 + pct / 100) * 100) / 100;
    }
  });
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
function abrirImagemGrande(src, legenda) {
  if (!src || typeof document === 'undefined' || !document.body) return;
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
  return f ? `<img src="${urlFotoSegura(f)}" alt="" class="img-ampliavel" data-ampliar="${esc(p.nome)}" title="Toque para ver maior">`
           : '<div style="width:76px;height:76px;background:#eee;border-radius:8px"></div>';
}
/* Estoque mínimo (padrão dos gerenciadores: Bling/Conta Azul/Kyte avisam
   antes de faltar). Produto antigo sem o campo usa 2 como mínimo. */
function estoqueMinimoDe(p) { return p.estoqueMinimo != null ? Math.max(0, parseInt(p.estoqueMinimo) || 0) : 0; }
function precisaRepor(p) { const m = estoqueMinimoDe(p); return m > 0 && (p.estoque || 0) <= m; }
/* valor do estoque sempre por UNIDADE: se preco/custo ainda for do pacote
   (produto antigo nao convertido), divide pelas unidades do pacote */
function precoUnitarioEstoque(p) { const up = Math.max(1, parseInt(p.unidadesPacote) || 1); return (up > 1 && p.precoPacote > 0 && Math.abs((p.preco||0) - p.precoPacote) < 0.01) ? p.preco / up : (p.preco || 0); }
function custoUnitarioEstoque(p) { const up = Math.max(1, parseInt(p.unidadesPacote) || 1); return (up > 1 && p.custoPacote > 0 && Math.abs((p.custo||0) - p.custoPacote) < 0.01) ? p.custo / up : (p.custo || 0); }
let filtroReporCatalogo = false;
/* Conversão automática dos pacotes importados ANTES da função existir
   (foto do Marco: caixa c/12 com estoque 1 e preço da caixa R$ 53,87).
   Roda ao abrir o catálogo, uma única vez por produto: estoque vira
   unidades, custo e preço por unidade, preço do pacote preservado ao
   lado. Edição manual no cadastro (pacoteManual) é respeitada. */
function converterPacotesAutomatico(u) {
  let converteu = 0;
  (u.produtos || []).forEach(p => {
    if (p.tipo === '3d' || p.pacoteManual || p.pacoteConvertido) return;
    if (!(p.descricao || '').startsWith('Importado NF-e')) return;
    if ((p.unidadesPacote || 1) > 1) { p.pacoteConvertido = true; return; }
    const un = detectarUnidadesPacote(p.nome);
    if (un <= 1) return;
    const custoPacote = (p.custoPacote > 0 && Math.abs(p.custoPacote - p.custo) > 0.001) ? p.custoPacote : (p.custo || 0);
    const precoPacote = p.precoPacote > 0 ? p.precoPacote : (p.preco || 0);
    p.unidadesPacote = un;
    p.custoPacote = custoPacote;
    p.custo = custoUnitario(custoPacote, un);
    p.estoque = (p.estoque || 0) * un;
    p.precoPacote = precoPacote > 0 ? precoPacote : precoSugerido(custoPacote, p.margemPct != null ? p.margemPct : margemRevenda(u));
    p.preco = precoPacote > 0 ? Math.round((precoPacote / un) * 100) / 100 : precoSugerido(p.custo, p.margemPct != null ? p.margemPct : margemRevenda(u));
    p.categoria = detectarCategoria(p.nome);
    p.pacoteConvertido = true;
    converteu++;
  });
  return converteu;
}
function renderizarCatalogo() {
  const u = usuarioAtual(); if (!u) return;
  /* SEM busca automática de imagem: a v21 aplicava foto ilustrativa por
     nome sem conferir e errou (50 fotos). Busca só manual, com revisão. */
  atualizarBadgeCarrinho();
  // Pacotes antigos (CX.C/12 etc.) convertem sozinhos p/ unidade
  const converteuPacotes = converterPacotesAutomatico(u);
  // Categoria automática p/ produtos antigos/importados sem categoria
  let preencheu = false;
  u.produtos.forEach(p => { const certa = detectarCategoria(p.nome); if (!p.categoria || (p.tipo !== '3d' && p.categoria === 'Impressão 3D' && certa !== 'Impressão 3D')) { p.categoria = certa; preencheu = true; } });
  if (preencheu || converteuPacotes) salvarDB();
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
        <select id="filtroCategoria" style="width:auto">
          <option value="">Todas as categorias</option>
          ${categorias.map(c=>`<option value="${esc(c)}" ${c===filtroCategoriaCatalogo?'selected':''}>${esc(c)} (${u.produtos.filter(p=>p.categoria===c).length})</option>`).join('')}
        </select>
      </div>
      <div class="linha" style="flex-wrap:wrap;gap:6px;align-items:center">
        <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="selecionarTodosProdutos"> Selecionar tudo (da lista filtrada)</label>
        <button class="btn peq perigo" id="btnExcluirSelecionados">Excluir marcados (<span id="qtdSelecionados">${produtosSelecionados.size}</span>)</button>
        <button class="btn sec peq" id="btnEtiquetasSelecionados">🏷 Imprimir etiquetas dos marcados</button>
      </div>
      <div class="linha" style="flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px">
        <strong>Preço dos marcados:</strong>
        <select id="precoMarcadosModo" style="width:auto">
          <option value="aumentar" ${precoMarcadosModo==='aumentar'?'selected':''}>Aumentar preço atual</option>
          <option value="margem" ${precoMarcadosModo==='margem'?'selected':''}>Margem sobre o custo</option>
        </select>
        <input id="precoMarcadosPct" type="number" step="any" placeholder="%" value="${esc(precoMarcadosPct)}" style="width:80px">
        <span>%</span>
        <button class="btn peq" id="btnPrecoSelecionados">Aplicar % nos marcados</button>
        <span class="meta">Marque 1, alguns ou Selecionar tudo. Ex.: 10, 20, 40, 50.</span>
      </div>`;
    barra.querySelectorAll('[data-filtro-tipo]').forEach(b => b.onclick = () => { filtroTipoCatalogo = b.dataset.filtroTipo; renderizarCatalogo(); });
    const btnRepor = $('btnFiltroRepor'); if (btnRepor) btnRepor.onclick = () => { filtroReporCatalogo = !filtroReporCatalogo; renderizarCatalogo(); };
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
    (!filtroReporCatalogo || precisaRepor(p)) &&
    (filtroTipoCatalogo === 'todos' || (filtroTipoCatalogo === '3d' ? p.tipo === '3d' : p.tipo !== '3d')) &&
    (!filtroCategoriaCatalogo || p.categoria === filtroCategoriaCatalogo) &&
    (!termo || (p.nome + ' ' + p.categoria + ' ' + (p.descricao || '')).toLowerCase().includes(termo)));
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
  el.innerHTML = lista.map(p => `
    <div class="produto">
      <input type="checkbox" data-selecionar="${p.id}" ${produtosSelecionados.has(p.id)?'checked':''} style="width:22px;height:22px;align-self:center" title="Marcar produto">
      ${imgAmpliavel(p)}
      <div class="info">
        <strong>${esc(p.nome)}</strong> ${p.fotos && p.fotos.length > 1 ? `<span class="meta">· ${p.fotos.length} fotos</span>` : ''}
        <div class="preco">${BRL(p.preco)}${(p.unidadesPacote||1)>1?' <span class="meta">/ unidade</span>':''}</div>
        ${(p.unidadesPacote||1)>1?`<div class="meta">Pacote c/${p.unidadesPacote}: ${p.precoPacote?BRL(p.precoPacote):'—'} · custo un. ${BRL(p.custo)} · custo pacote ${BRL(p.custoPacote||p.custo*p.unidadesPacote)}</div>`:''}
        <div class="meta">${esc(p.categoria || '')} · ${p.tipo === '3d' ? 'Impressão 3D' : 'Outros produtos'} · ${p.tipo === '3d' ? esc(p.filamento) + ' ' + (p.peso || 0) + 'g · ' + (p.tempo || 0) + 'h · ' : ''}Estoque: <span class="${precisaRepor(p) ? 'estoque-baixo' : ''}">${p.estoque}${precisaRepor(p) ? ' ⚠ repor (mín. ' + estoqueMinimoDe(p) + ')' : ''}${(p.unidadesPacote||1)>1?' un. (≈'+(p.estoque/p.unidadesPacote).toFixed(1).replace('.',',')+' pacotes)':''}</span></div>
      </div>
      <div class="linha">
        <button class="btn peq" data-vender="${p.id}">🛒 Vender</button>
        <button class="btn sec peq" data-editar="${p.id}">Editar</button>
        <button class="btn sec peq" data-etiqueta="${p.id}">🏷 Etiqueta</button>
        ${produtoTemFotoAutomatica(p) ? `<button class="btn sec peq" data-remover-foto-auto="${p.id}">Remover foto da internet</button>` : ''}
        <button class="btn peq perigo" data-excluir="${p.id}">Excluir</button>
      </div>
    </div>`).join('');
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
    u.produtos = u.produtos.filter(p => p.id !== b.dataset.excluir);
    produtosSelecionados.delete(b.dataset.excluir);
    salvarDB(); renderizarCatalogo();
  });
}
/* ---------- vendas / carrinho ----------
   No catálogo, "🛒 Vender" vai montando o carrinho (salvo na conta,
   sincroniza pelo Drive). Na aba Vendas ajusta quantidade, soma tudo
   e finaliza: uma venda só no relatório, estoque baixa de uma vez. */
function carrinhoDe(u) { if (!Array.isArray(u.carrinho)) u.carrinho = []; return u.carrinho; }
function unidadesDoItem(p, item) { return item.tipo === 'pacote' ? item.qtd * (p.unidadesPacote || 1) : item.qtd; }
function precoDoItem(p, item) { if (item.precoUnit != null) return item.precoUnit; return item.tipo === 'pacote' ? (p.precoPacote || 0) : (p.preco || 0); }
function totalCarrinho(u) {
  return carrinhoDe(u).reduce((s, item) => {
    const p = u.produtos.find(x => x.id === item.produtoId);
    return p ? s + precoDoItem(p, item) * item.qtd : s;
  }, 0);
}
function atualizarBadgeCarrinho() {
  const u = usuarioAtual(); const b = $('badgeCarrinho'); if (!b) return;
  const n = u ? carrinhoDe(u).reduce((s, i) => s + i.qtd, 0) : 0;
  b.textContent = n ? '(' + n + ' · ' + BRL(totalCarrinho(u)) + ')' : '';
}
function adicionarAoCarrinho(id, tipo, qtd) {
  const u = usuarioAtual(); if (!u) return 'Entre na conta primeiro.';
  const p = u.produtos.find(x => x.id === id);
  if (!p) return 'Produto não encontrado.';
  if (p.estoque <= 0) return 'Produto sem estoque: ' + p.nome;
  tipo = (tipo === 'pacote' && (p.unidadesPacote || 1) > 1 && p.precoPacote > 0) ? 'pacote' : 'unidade';
  qtd = Math.max(1, parseInt(qtd) || 1);
  const carrinho = carrinhoDe(u);
  const jaNoCarrinho = carrinho.filter(i => i.produtoId === id)
    .reduce((s, i) => s + unidadesDoItem(p, i), 0);
  const pedidas = tipo === 'pacote' ? qtd * p.unidadesPacote : qtd;
  if (jaNoCarrinho + pedidas > p.estoque)
    return 'Estoque insuficiente de "' + p.nome + '": tem ' + p.estoque + ' un.' + (jaNoCarrinho ? ' e já há ' + jaNoCarrinho + ' un. no carrinho.' : '.');
  const existente = carrinho.find(i => i.produtoId === id && i.tipo === tipo);
  if (existente) existente.qtd += qtd; else carrinho.push({ produtoId: id, tipo, qtd });
  salvarDB(); atualizarBadgeCarrinho();
  return null;
}
function venderRapido(id) {
  const u = usuarioAtual();
  const p = u.produtos.find(x => x.id === id);
  if (!p || p.estoque <= 0) return alert('Produto sem estoque.');
  let tipo = 'unidade';
  if ((p.unidadesPacote || 1) > 1 && p.precoPacote > 0) {
    const escolha = prompt('Adicionar ao carrinho: 1 UNIDADE (' + BRL(p.preco) + ') ou 1 PACOTE c/' + p.unidadesPacote + ' (' + BRL(p.precoPacote) + ')?\nDigite: unidade ou pacote', 'unidade');
    if (escolha === null) return;
    if (/pacote|caixa/i.test(escolha)) tipo = 'pacote';
  }
  const erro = adicionarAoCarrinho(id, tipo, 1);
  if (erro) return alert(erro);
  renderizarCatalogo();
  if (confirm('Adicionado ao carrinho: ' + p.nome + (tipo === 'pacote' ? ' (pacote c/' + p.unidadesPacote + ')' : '') + '\nCarrinho: ' + BRL(totalCarrinho(u)) + '\n\nOK = ir para a aba Vendas finalizar · Cancelar = continuar adicionando no catálogo'))
    mostrarAba('vendas');
}
function alterarQtdCarrinho(indice, delta) {
  const u = usuarioAtual(); if (!u) return;
  const item = carrinhoDe(u)[indice]; if (!item) return;
  const nova = item.qtd + delta;
  if (nova <= 0) { u.carrinho.splice(indice, 1); }
  else {
    const p = u.produtos.find(x => x.id === item.produtoId);
    if (p && delta > 0) {
      const outras = u.carrinho.filter((i, ix) => ix !== indice && i.produtoId === item.produtoId)
        .reduce((s, i) => s + unidadesDoItem(p, i), 0);
      if (outras + unidadesDoItem(p, { tipo: item.tipo, qtd: nova }) > p.estoque)
        return mostrarMsg($('msgCarrinho'), 'Estoque insuficiente de "' + p.nome + '" (' + p.estoque + ' un.).', 'erro');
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
    .map(p => `<option value="${esc(p.id)}"${p.estoque > 0 ? '' : ' disabled'}>${esc(p.nome)} — ${BRL(p.preco)}${(p.unidadesPacote||1)>1 && p.precoPacote ? ' · pacote c/' + p.unidadesPacote + ' ' + BRL(p.precoPacote) : ''} (${p.estoque > 0 ? 'estoque ' + p.estoque : 'sem estoque'})</option>`).join('')
    + (ordenados.length ? '' : '<option value="" disabled>Nenhum produto cadastrado — cadastre no catálogo</option>');
  const aindaValido = ordenados.some(p => p.id === anterior && p.estoque > 0);
  sel.value = aindaValido ? anterior : '';
  atualizarTipoCarrinho(u);
}
function atualizarTipoCarrinho(u) {
  u = u || usuarioAtual(); if (!u) return;
  const sel = $('carrinhoProduto'), tipo = $('carrinhoTipo'); if (!sel || !tipo) return;
  const p = u.produtos.find(x => x.id === sel.value);
  const temPacote = !!(p && (p.unidadesPacote || 1) > 1 && p.precoPacote > 0);
  const opPacote = tipo.querySelector ? tipo.querySelector('option[value="pacote"]') : null;
  if (opPacote) { opPacote.disabled = !temPacote; opPacote.textContent = temPacote ? 'Pacote/caixa c/' + p.unidadesPacote : 'Pacote/caixa'; }
  if (!temPacote) tipo.value = 'unidade';
}
function renderizarVendas() {
  const u = usuarioAtual(); if (!u) return;
  atualizarBadgeCarrinho();
  atualizarSeletorCarrinho(u);
  const canais = $('listaCanais'); if (canais) canais.innerHTML = u.ajustes.canais.map(c => `<option value="${esc(c)}">`).join('');
  const lc = $('listaClientes'); if (lc) lc.innerHTML = [...new Set(u.vendas.map(v => v.cliente && v.cliente.nome).filter(Boolean))].map(n => `<option value="${esc(n)}">`).join('');
  if ($('carrinhoData') && !$('carrinhoData').value) $('carrinhoData').value = hojeISO();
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
        <div class="info"><strong>${esc(p.nome)}</strong>${item.tipo === 'pacote' ? ' <span class="meta">(pacote c/' + p.unidadesPacote + ')</span>' : ''}
          <div class="meta">${BRL(preco)} ${item.tipo === 'pacote' ? '/ pacote' : '/ unidade'} · estoque ${p.estoque} un.</div>
          <div class="linha" style="gap:6px;align-items:center;margin-top:4px">
            <button class="btn sec peq" data-carrinho-menos="${i}">−</button>
            <strong>${item.qtd}</strong>
            <button class="btn sec peq" data-carrinho-mais="${i}">+</button>
            <button class="btn sec peq" data-carrinho-remover="${i}">Remover</button>
          </div>
        </div>
        <div class="preco">${BRL(preco * item.qtd)}</div>
      </div>`;
    }).join('');
    el.querySelectorAll('[data-carrinho-mais]').forEach(b => b.onclick = () => alterarQtdCarrinho(+b.dataset.carrinhoMais, 1));
    el.querySelectorAll('[data-carrinho-menos]').forEach(b => b.onclick = () => alterarQtdCarrinho(+b.dataset.carrinhoMenos, -1));
    el.querySelectorAll('[data-carrinho-remover]').forEach(b => b.onclick = () => { carrinhoDe(u).splice(+b.dataset.carrinhoRemover, 1); salvarDB(); renderizarVendas(); });
  }
  const subtotal = totalCarrinho(u);
  const desconto = Math.min(subtotal, Math.max(0, parseFloat(String(($('carrinhoDesconto') || {}).value || '').replace(',', '.')) || 0));
  const qtdItens = carrinho.reduce((s, i) => s + i.qtd, 0);
  const resumo = $('resumoCarrinho');
  const recebido = parseFloat(String(($('carrinhoRecebido') || {}).value || '').replace(',', '.')) || 0;
  const totalVenda = subtotal - desconto;
  if (resumo) resumo.innerHTML = carrinho.length
    ? `<p>Subtotal (${qtdItens} item(ns)): <strong>${BRL(subtotal)}</strong>${desconto ? ' · Desconto: <strong>− ' + BRL(desconto) + '</strong>' : ''}</p><p style="font-size:20px">Total da venda: <strong>${BRL(totalVenda)}</strong></p>${recebido ? (recebido >= totalVenda ? `<p>Troco: <strong>${BRL(recebido - totalVenda)}</strong></p>` : `<p class="estoque-baixo">Falta: <strong>${BRL(totalVenda - recebido)}</strong></p>`) : ''}`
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
  const erroLimite = erroLimiteVendas(u, data);
  if (erroLimite) return mostrarMsg($('msgFinalizarVenda'), erroLimite, 'erro');
  const { cliente, erro: erroCliente } = lerClienteVenda();
  if (erroCliente) return mostrarMsg($('msgFinalizarVenda'), erroCliente, 'erro');
  // valida estoque agregado por produto (unidade + pacote do mesmo produto)
  const porProduto = {};
  for (const item of carrinho) {
    const p = u.produtos.find(x => x.id === item.produtoId);
    if (!p) return mostrarMsg($('msgFinalizarVenda'), 'Um produto do carrinho foi removido do catálogo. Remova-o do carrinho e tente de novo.', 'erro');
    porProduto[p.id] = (porProduto[p.id] || 0) + unidadesDoItem(p, item);
    if (porProduto[p.id] > p.estoque)
      return mostrarMsg($('msgFinalizarVenda'), 'Estoque insuficiente de "' + p.nome + '": carrinho pede ' + porProduto[p.id] + ' un., estoque tem ' + p.estoque + '.', 'erro');
  }
  const subtotal = totalCarrinho(u);
  const desconto = Math.min(subtotal, Math.max(0, parseFloat(String(($('carrinhoDesconto') || {}).value || '').replace(',', '.')) || 0));
  const total = Math.round((subtotal - desconto) * 100) / 100;
  const canal = (($('carrinhoCanal') || {}).value || '').trim() || 'Feira da Lua';
  const pagamento = (($('carrinhoPagamento') || {}).value || 'Pix').trim() || 'Pix';
  const itens = carrinho.map(item => {
    const p = u.produtos.find(x => x.id === item.produtoId);
    const preco = precoDoItem(p, item);
    return { produtoId: p.id, nome: p.nome + (item.tipo === 'pacote' ? ' (pacote c/' + p.unidadesPacote + ')' : ''),
      tipo: item.tipo, qtdItens: item.qtd, quantidade: unidadesDoItem(p, item),
      precoUnit: preco, custoUnit: custoUnitarioEstoque(p), total: Math.round(preco * item.qtd * 100) / 100 };
  });
  itens.forEach(it => { const p = u.produtos.find(x => x.id === it.produtoId); p.estoque -= it.quantidade; });
  const qtdItens = itens.reduce((s, i) => s + i.qtdItens, 0);
  u.vendas.push({ id: uid(), nome: 'Carrinho · ' + qtdItens + ' item(ns)', quantidade: itens.reduce((s, i) => s + i.quantidade, 0),
    precoUnit: qtdItens ? total / qtdItens : total, subtotal, desconto, total, canal, data, itens, cliente, pagamento, recebido: pagamento !== 'Fiado' });
  u.carrinho = [];
  if ($('carrinhoDesconto')) $('carrinhoDesconto').value = '';
  if ($('carrinhoRecebido')) $('carrinhoRecebido').value = '';
  ['clienteNome','clienteCpf','clienteTelefone'].forEach(id => { if ($(id)) $(id).value = ''; });
  salvarDB(); renderizarVendas(); renderizarCatalogo();
  mostrarMsg($('msgFinalizarVenda'), '✅ Venda finalizada: ' + qtdItens + ' item(ns) — ' + BRL(total) + ' (' + canal + ')' + (cliente && cliente.nome ? ' para ' + cliente.nome : '') + ' · ' + pagamento + (pagamento === 'Fiado' ? ' (em aberto no relatório)' : '') + '. Estoque baixado e venda no relatório.', 'ok');
}
function abrirFormProduto(id) {
  const u = usuarioAtual();
  produtoEditandoId = id || null;
  const p = id ? u.produtos.find(x => x.id === id) : null;
  $('tituloProduto').textContent = p ? 'Editar produto' : 'Novo produto';
  $('pNome').value = p ? p.nome : '';
  $('pTipo').value = p ? p.tipo : '3d'; $('campos3d').style.display = $('pTipo').value === '3d' ? '' : 'none';
  $('pFilamento').value = p ? p.filamento : 'PLA';
  $('pPeso').value = p ? p.peso : '';
  $('pTempo').value = p ? p.tempo : '';
  $('pCodigo').value = p ? p.codigo : '';
  $('pCategoria').value = p ? p.categoria : '';
  $('pPreco').value = p ? p.preco : '';
  $('pEstoque').value = p ? p.estoque : '';
  if ($('pEstoqueMinimo')) $('pEstoqueMinimo').value = p ? estoqueMinimoDe(p) : 0;
  if ($('pUnidadesPacote')) $('pUnidadesPacote').value = p ? (p.unidadesPacote || 1) : 1;
  if ($('pPrecoPacote')) $('pPrecoPacote').value = p ? (p.precoPacote || '') : '';
  $('pFornecedor').value = p ? p.fornecedor : '';
  $('pDescricao').value = p ? p.descricao : '';
  fotosTemporarias = p ? [...p.fotos] : [];
  const lf = limiteFotos(u);
  $('limiteFotosTexto').textContent = lf === Infinity ? '(sem limite de fotos)' : '(até ' + lf + (planoEfetivo(u) === 'gratis' ? ' no plano Grátis' : '') + ')';
  renderizarGaleriaForm();
  mostrarAba('produto');
}
function renderizarGaleriaForm() {
  const g = $('galeriaProduto');
  g.innerHTML = fotosTemporarias.map((f, i) => `
    <div class="foto ${i === 0 ? 'principal' : ''}">
      <img src="${urlFotoSegura(f)}" alt="Foto ${i + 1}" class="img-ampliavel" data-ampliar="Foto ${i + 1}" title="Toque para ver maior">
      <button class="x" data-remover-foto="${i}" title="Remover">×</button>
      <button class="estrela" data-principal-foto="${i}" title="Tornar principal">${i === 0 ? '★' : '☆'}</button>
    </div>`).join('');
  g.querySelectorAll('[data-remover-foto]').forEach(b => b.onclick = () => { fotosTemporarias.splice(+b.dataset.removerFoto, 1); renderizarGaleriaForm(); });
  g.querySelectorAll('[data-principal-foto]').forEach(b => b.onclick = () => { const f = fotosTemporarias.splice(+b.dataset.principalFoto, 1)[0]; fotosTemporarias.unshift(f); renderizarGaleriaForm(); });
}
function salvarProduto() {
  const u = usuarioAtual();
  const nome = $('pNome').value.trim();
  const preco = parseFloat($('pPreco').value) || 0;
  if (!nome) return alert('Informe o nome do produto.');
  if (fotosTemporarias.length > 10) return alert('No máximo 10 fotos por produto.');
  const existente = produtoEditandoId ? u.produtos.find(x => x.id === produtoEditandoId) : null;
  if (!existente && u.produtos.length >= limiteProdutos(u))
    return alert('Limite do plano Grátis atingido: ' + limiteProdutos(u) + ' produtos. Para cadastrar mais, fale com o dono do app sobre um plano pago (aba Planos). Seus produtos atuais continuam salvos.');
  // Editar produto que já tinha fotos acima do teto não trava: só não pode passar do que já tinha.
  const tetoFotos = Math.max(limiteFotos(u), existente ? (existente.fotos || []).length : 0);
  if (fotosTemporarias.length > tetoFotos)
    return alert('Limite do plano Grátis: ' + limiteFotos(u) + ' fotos por produto. Remova fotos ou fale com o dono do app sobre um plano pago (aba Planos).');
  const dados = {
    nome, tipo: $('pTipo').value, filamento: $('pFilamento').value,
    peso: parseFloat($('pPeso').value) || 0, tempo: parseFloat($('pTempo').value) || 0,
    codigo: $('pCodigo').value.trim(), categoria: $('pCategoria').value.trim() || detectarCategoria(nome),
    preco, estoque: parseInt($('pEstoque').value) || 0, estoqueMinimo: Math.max(0, parseInt(($('pEstoqueMinimo')||{}).value) || 0), unidadesPacote: Math.max(1, parseInt(($('pUnidadesPacote')||{}).value) || 1), precoPacote: parseFloat(($('pPrecoPacote')||{}).value) || 0, custoPacote: existente ? (existente.custoPacote || 0) : 0, fornecedor: $('pFornecedor').value.trim(),
    descricao: $('pDescricao').value.trim(), fotos: [...fotosTemporarias], pacoteManual: true, pacoteConvertido: true
  };
  if (produtoEditandoId) {
    const p = existente;
    Object.assign(p, dados);
  } else {
    u.produtos.push(novoProduto(dados));
  }
  salvarDB(); mostrarAba('catalogo'); renderizarCatalogo();
}
async function adicionarFotos(arquivos) {
  const u = usuarioAtual();
  const existente = produtoEditandoId ? u.produtos.find(x => x.id === produtoEditandoId) : null;
  const teto = Math.max(limiteFotos(u), existente ? (existente.fotos || []).length : 0);
  if (fotosTemporarias.length >= teto)
    return alert('Limite de fotos atingido (' + teto + (planoEfetivo(u) === 'gratis' ? ' no plano Grátis' : '') + '). Para mais fotos por produto, fale com o dono do app sobre um plano pago (aba Planos).');
  for (const arq of [...arquivos].slice(0, teto - fotosTemporarias.length)) {
    const dataUrl = await reduzirImagem(arq, 900);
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
      res(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => res(null);
    img.src = URL.createObjectURL(arquivo);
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
function carregarImagemDataUrl(dataUrl) {
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => res(img); img.onerror = rej; img.src = dataUrl; });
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
    const imgP = await carregarImagemDataUrl(p.fotos[0]);
    resultados.push({ p, sim: similaridade(hBusca, histograma(imgP)) });
  }
  resultados.sort((a, b) => b.sim - a.sim);
  el.innerHTML = '<h2>Resultados da busca por foto</h2>' + resultados.slice(0, 5).map(r => `
    <div class="produto">
      ${fotoPrincipal(r.p) ? `<img src="${urlFotoSegura(fotoPrincipal(r.p))}" alt="">` : ''}
      <div class="info"><strong>${esc(r.p.nome)}</strong>
        <div class="preco">${BRL(r.p.preco)}</div>
        <div class="meta">Similaridade: ${r.sim}% · Estoque: ${r.p.estoque} · ${esc(r.p.categoria || '')}</div>
      </div>
      <button class="btn sec peq" data-ver="${r.p.id}">Ver produto</button>
    </div>`).join('');
  el.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => abrirFormProduto(b.dataset.ver));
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
  const existente = codigo ? u.produtos.find(p => p.codigo === codigo) : null;
  if (existente) {
    el.innerHTML = `<div class="aviso">Código ${esc(codigo)} já está no catálogo: <strong>${esc(existente.nome)}</strong>.</div>`;
    abrirFormProduto(existente.id);
    return;
  }
  const nomeBase = (arquivo.name || '').replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
  const dataUrl = await reduzirImagem(arquivo, 900);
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
function buscarCodigo(codigo) {
  const u = usuarioAtual();
  codigo = (codigo || '').trim();
  const el = $('resultadoCodigo');
  if (!codigo) { el.innerHTML = '<div class="erro">Informe um código.</div>'; return; }
  const p = u.produtos.find(x => x.codigo === codigo);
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

/* ---------- importar NF-e (XML) ---------- */
function parseNfe(texto) {
  const xml = new DOMParser().parseFromString(texto, 'text/xml');
  if (xml.getElementsByTagName('parsererror').length) throw new Error('XML inválido');
  const tag = (el,t) => el.getElementsByTagName(t)[0]?.textContent?.trim() || '';
  const fornecedor = tag(xml.getElementsByTagName('emit')[0] || xml, 'xNome');
  const itens = [...xml.getElementsByTagName('det')].map(det => {
    const prod = det.getElementsByTagName('prod')[0]; const txt=t=>tag(prod,t);
    const ean = txt('cEAN'); const codigo = (/^\d{8,14}$/.test(ean) ? ean : txt('cProd'));
    return { nome: txt('xProd'), codigo, codigoFornecedor: txt('cProd'), qtd: parseFloat(txt('qCom'))||0, custo: parseFloat(txt('vUnCom'))||0, total: parseFloat(txt('vProd'))||0, fornecedor };
  }).filter(i=>i.nome);
  const inf = xml.getElementsByTagName('infNFe')[0];
  const idAttr = inf ? (inf.getAttribute('Id') || '') : '';
  const chave = (idAttr.replace(/^NFe/i,'').match(/\d{44}/) || [tag(xml,'chNFe').match(/\d{44}/)?.[0] || ''])[0];
  const cnpj = tag(xml.getElementsByTagName('emit')[0] || xml, 'CNPJ');
  return { chave: chave || ('sem-chave:' + cnpj + ':' + tag(xml,'nNF') + ':' + tag(xml,'dhEmi')), numero: tag(xml,'nNF'), emissao: tag(xml,'dhEmi'), fornecedor, total: parseFloat(tag(xml,'vNF'))||itens.reduce((a,i)=>a+i.total,0), itens };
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
    itens.push({ nome, codigo: '', codigoFornecedor: m[1], unidade: m[6], qtd, custo, total: total || qtd * custo, fornecedor });
  }
  if (!itens.length) throw new Error('não consegui ler os itens deste PDF (DANFE fora do padrão ou PDF escaneado/imagem). Peça o XML da NF-e ao fornecedor — é o formato certo e importa exato.');
  return { chave: chaveOk || ('pdf-sem-chave:' + fornecedor + ':' + numero + ':' + itens.length + ':' + itens.reduce((a, i) => a + i.total, 0).toFixed(2)),
           numero, emissao: '', fornecedor, total: itens.reduce((a, i) => a + i.total, 0), itens, viaPdf: true };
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
    /\b(?:CX|PCT|CT|CONJ|CAIXA|PACOTE|CARTELA|BLISTER)\.?\s*C\s*\/\s*(\d{1,4})\b/,
    /\bCONJ\s*\/\s*(\d{1,4})\b/,
    /\bPOTE\s*[- ]\s*(\d{1,4})\b/,
    /\bC\s*\/\s*(\d{1,4})\s*(?:UN|UND|UNIDADES|ETIQ|ETIQUETAS)\b/,
    /\bC\s*\/\s*(\d{1,4})\b(?!\s*(?:MM|CM|ML|G|KG|FLS|PAG|PGS)\b)/,
  ];
  for (const re of padroes) { const m = n.match(re); if (m) { const v = parseInt(m[1]); if (v >= 2 && v <= 5000) return v; } }
  return 1;
}
function custoUnitario(custoPacote, unidades) { return (parseFloat(custoPacote) || 0) / Math.max(1, parseInt(unidades) || 1); }
function aplicarMargemImportados(el) {
  const u = garantirNfe(usuarioAtual());
  const campo = $('margemNfeMassa') || $('margemNfe'); const pct = campo ? parseFloat(campo.value) : margemRevenda(u);
  if (!isFinite(pct) || pct < 0) { if (el) el.innerHTML = '<div class="erro">Informe uma porcentagem válida (ex.: 40).</div>' + botoesNfeHTML(u), ligarBotoesNfe(el); return; }
  u.ajustes.margemRevenda = pct;
  const importados = u.produtos.filter(x => (x.descricao || '').startsWith('Importado NF-e'));
  importados.forEach(x => { x.preco = precoSugerido(x.custo, pct); if ((x.unidadesPacote||1)>1) x.precoPacote = precoSugerido(x.custoPacote || x.custo*x.unidadesPacote, pct); });
  salvarDB(); renderizarCatalogo();
  if (el) { el.innerHTML = `<div class="ok">Preço de venda recalculado em ${importados.length} produto(s) importados: custo + ${pct}% (arredondado p/ ,90). Para um valor diferente num produto, ajuste manual na lista abaixo ou no cadastro dele.</div>` + botoesNfeHTML(u); ligarBotoesNfe(el); }
}
function aplicarPctProdutoNfe(id, pctValor, el) {
  const u = garantirNfe(usuarioAtual()); const prod = u.produtos.find(x => x.id === id); if (!prod) return;
  const pct = parseFloat(String(pctValor).replace(',', '.'));
  if (!isFinite(pct) || pct < 0) { alert('Informe uma porcentagem válida (ex.: 50 ou 30).'); return; }
  prod.preco = precoSugerido(prod.custo, pct); if ((prod.unidadesPacote||1)>1) prod.precoPacote = precoSugerido(prod.custoPacote || prod.custo*prod.unidadesPacote, pct); prod.margemPct = pct;
  salvarDB(); renderizarCatalogo();
  if (el) { el.innerHTML = `<div class="ok">Preço de "${esc(prod.nome)}": custo un. ${BRL(prod.custo)} + ${pct}% = ${BRL(prod.preco)}/unidade. Só este produto mudou; o resto ficou como estava.</div>` + botoesNfeHTML(u); ligarBotoesNfe(el); }
}
function salvarPrecoManualNfe(id, valor, el) {
  const u = garantirNfe(usuarioAtual()); const prod = u.produtos.find(x => x.id === id); if (!prod) return;
  const v = parseFloat(String(valor).replace(',', '.'));
  if (!isFinite(v) || v < 0) { alert('Informe um preço válido.'); return; }
  prod.preco = v; prod.margemPct = null; salvarDB(); renderizarCatalogo();
  if (el) { el.innerHTML = `<div class="ok">Preço de "${esc(prod.nome)}" salvo manualmente: ${BRL(v)}.</div>` + botoesNfeHTML(u); ligarBotoesNfe(el); }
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
  const codigo = String(prod.codigo || '').replace(/\D/g, '');
  if (!/^\d{8,14}$/.test(codigo)) return null;
  for (const host of ['world.openproductsfacts.org', 'world.openfoodfacts.org', 'world.openbeautyfacts.org']) {
    const d = await buscarJsonTimeout(`https://${host}/api/v2/product/${codigo}.json?fields=product_name,image_front_url,image_url`);
    const img = d && d.product && (d.product.image_front_url || d.product.image_url);
    if (img) return { url: img, tipo: 'ean', fonte: host.replace('world.', '').replace('.org', '') + ' (código de barras ' + codigo + ')' };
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
function htmlRevisaoImagens(comEan, soNome, semNada) {
  if (!propostasImagem.length)
    return `<div class="aviso">🖼 Nenhuma candidata encontrada nas fontes livres (${semNada} produto(s) sem foto). Papelaria brasileira quase não está nessas bases — o certo é fotografar: Catálogo &gt; Editar &gt; foto.</div>`;
  const linha = pr => `<div class="produto"><div class="info"><strong>${esc(pr.nome)}</strong>
      <div class="meta">${pr.candidatas[0].tipo === 'ean' ? '✅ Código de barras exato — confira e aplique' : '⚠ Só busca por nome (ilustrativa) — só use se for MESMO este produto'}</div>
      <div class="linha" style="flex-wrap:wrap;gap:8px;margin-top:6px">${pr.candidatas.map((c, ci) => `
        <span style="text-align:center"><img src="${urlFotoSegura(c.url)}" alt="" class="img-ampliavel" data-ampliar="${esc(pr.nome)}" style="width:76px;height:76px;object-fit:cover;border-radius:8px" title="Toque para ver maior"><br>
        <button class="btn sec peq" data-usar-imagem="${pr.produtoId}:${ci}">Usar esta</button></span>`).join('')}
      </div></div></div>`;
  return `<div class="card" style="margin:10px 0"><strong>🖼 Revisar imagens antes de aplicar</strong>
    <p class="sub">${comEan} por código de barras exato · ${soNome} só por nome (ilustrativa, confira uma a uma) · ${semNada} sem candidata. Toque na foto para ver maior. Nada entra sem você tocar em "Usar esta".</p>
    ${comEan ? `<p><button class="btn" id="btnAplicarEanImagens">Aplicar as ${comEan} de código de barras exato</button></p>` : ''}
    <div id="listaRevisaoImagens">${propostasImagem.map(linha).join('')}</div></div>`;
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
   foto manual (data:) nunca é trocada. Redimensiona p/ 900px (reduzirImagem). */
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
    const codFornArq = (base.match(/\d{4,7}/g) || []).sort((a,b)=>b.length-a.length)[0] || '';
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
    const teto = Math.max(1, limiteFotos(u) === Infinity ? 10 : limiteFotos(u));
    p.fotos = urls.slice(0, teto);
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
      <div class="linha" style="flex-wrap:wrap;gap:8px;margin-top:6px">${g.arquivos.map(a => `<span style="text-align:center"><img src="${urlFotoSegura(URL.createObjectURL(a))}" alt="" class="img-ampliavel" data-ampliar="${esc(g.nome)}" style="width:76px;height:76px;object-fit:cover;border-radius:8px" title="Toque para ver maior"><br><span class="meta">${esc(String(a.name || '').split(/[\\/]/).pop())}</span></span>`).join('')}</div>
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
      const d = await reduzirImagem(arq, 900);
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
        ${semFoto ? `<button class="btn sec" id="btnImagensNfe">Buscar imagens e revisar (${semFoto} sem foto)</button>` : ''}
        ${contarFotosAutomaticas(u) ? `<button class="btn sec" id="btnRemoverImagensAuto">🧹 Remover imagens automáticas (${contarFotosAutomaticas(u)})</button>` : ''}
      </p>
      <details><summary>Ajustar preço manual por produto</summary>
      <table><tr><th>Produto</th><th>Custo un. (pacote)</th><th>% só neste</th><th></th><th>Preço venda manual (R$)</th><th></th></tr>
      ${importados.map(x=>`<tr><td>${esc(x.nome)}${x.fotoFonte?`<div class="meta">Foto: ${esc(x.fotoFonte)}</div>`:''}</td><td>${BRL(x.custo)}${(x.unidadesPacote||1)>1?`<div class="meta">pacote c/${x.unidadesPacote}: ${BRL(x.custoPacote||x.custo*x.unidadesPacote)} · venda pacote ${BRL(x.precoPacote||0)}</div>`:''}</td><td><input type="number" min="0" step="1" value="${x.margemPct != null ? x.margemPct : margemRevenda(u)}" id="pctProduto-${x.id}" style="width:70px"> %</td><td><button class="btn sec peq" data-pct-produto="${x.id}">Aplicar %</button></td><td><input type="number" min="0" step="0.01" value="${(+x.preco||0).toFixed(2)}" id="precoManual-${x.id}" style="width:110px"></td><td><button class="btn sec peq" data-preco-manual="${x.id}">Salvar</button></td></tr>`).join('')}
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
  const bi = $('btnImagensNfe'); if (bi) bi.onclick = () => buscarImagensImportados(el);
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
    if (m.criado && !u.vendas.some(v => v.produtoId === prod.id)) { u.produtos = u.produtos.filter(x => x.id !== prod.id); removidos++; }
    else { prod.estoque = Math.max(0, (prod.estoque || 0) - m.qtd); if (m.custoAnterior != null) prod.custo = m.custoAnterior; ajustados++; }
  }
  const chaves = new Set(ult.notas.map(n => n.chave));
  u.nfeImportadas = u.nfeImportadas.filter(n => !chaves.has(n.chave));
  u.ultimaImportacaoNfe = null;
  salvarDB(); renderizarCatalogo();
  el.innerHTML = `<div class="ok">Importação desfeita: ${removidos} produto(s) removido(s), ${ajustados} estoque(s) ajustado(s). A nota pode ser importada de novo, uma vez.</div>` + botoesNfeHTML(u);
  ligarBotoesNfe(el);
}
function zerarEstoqueImportadoNfe(el) {
  const u = garantirNfe(usuarioAtual());
  const importados = u.produtos.filter(x => (x.descricao || '').startsWith('Importado NF-e'));
  if (!importados.length) return;
  if (!confirm('Zerar o estoque de ' + importados.length + ' produto(s) importados de NF-e? Use só para limpar teste duplicado. Depois importe a nota uma única vez para somar o estoque certo.')) return;
  importados.forEach(x => { x.estoque = 0; });
  salvarDB(); renderizarCatalogo();
  el.innerHTML = `<div class="ok">Estoque zerado em ${importados.length} produto(s) importados. Agora selecione o XML da nota e importe uma única vez.</div>` + botoesNfeHTML(u);
  ligarBotoesNfe(el);
}
function converterPacotesImportados(el) {
  const u = garantirNfe(usuarioAtual());
  const alvos = u.produtos.filter(x => (x.descricao || '').startsWith('Importado NF-e') && detectarUnidadesPacote(x.nome) > 1 && (x.unidadesPacote || 1) === 1);
  if (!alvos.length) return;
  if (!confirm('Converter ' + alvos.length + ' produto(s) de pacote para unidade?\nEx.: caixa c/12 a R$ 39,90 vira custo R$ 3,33/un., estoque ×12 e preço por unidade.\nO estoque atual será tratado como nº de pacotes.')) return;
  alvos.forEach(x => {
    const un = detectarUnidadesPacote(x.nome);
    x.unidadesPacote = un; x.custoPacote = x.custo; x.custo = custoUnitario(x.custoPacote, un);
    x.estoque = (x.estoque || 0) * un;
    const pct = x.margemPct != null ? x.margemPct : margemRevenda(u);
    x.preco = precoSugerido(x.custo, pct); x.precoPacote = precoSugerido(x.custoPacote, pct);
    x.categoria = detectarCategoria(x.nome); x.pacoteConvertido = true;
  });
  salvarDB(); renderizarCatalogo();
  el.innerHTML = `<div class="ok">${alvos.length} produto(s) convertidos: custo, estoque e preço agora por unidade, com preço do pacote ao lado no catálogo.</div>` + botoesNfeHTML(u);
  ligarBotoesNfe(el);
}
async function importarNfe(arquivos) {
  const el = $('resultadoNfe'); const u = garantirNfe(usuarioAtual());
  el.innerHTML = '<div class="aviso">Lendo nota(s)…</div>'; // limpa mensagens antigas
  const lidas = [], erros = [];
  for (const arq of [...arquivos]) {
    try {
      const nota = /\.pdf$/i.test(arq.name) || arq.type === 'application/pdf' ? await parseNfePdf(arq) : parseNfe(await arq.text());
      lidas.push({ arquivo: arq.name, ...nota });
    } catch (e) { erros.push(arq.name + ': ' + e.message); }
  }
  const jaImportadas = new Set(u.nfeImportadas.map(n => n.chave));
  const vistas = new Set(), notas = [], duplicadas = [];
  for (const n of lidas) {
    if (jaImportadas.has(n.chave) || vistas.has(n.chave)) duplicadas.push(n);
    else { vistas.add(n.chave); notas.push(n); }
  }
  const itens = notas.flatMap(n => n.itens.map(it => ({ ...it, chaveNota: n.chave })));
  const avisoDup = duplicadas.length
    ? `<div class="aviso">⚠️ ${duplicadas.length === 1 ? 'Esta nota já foi importada' : duplicadas.length + ' notas já importadas'} (NF-e ${esc([...new Set(duplicadas.map(n=>n.numero))].join(', '))}) — bloqueado para não somar o estoque de novo. Se o estoque ficou multiplicado em teste, use "Zerar estoque" abaixo e importe uma única vez.</div>` : '';
  if (!itens.length) {
    el.innerHTML = avisoDup + (erros.length ? `<div class="erro">${esc(erros.join(' '))}</div>` : '') + botoesNfeHTML(u);
    ligarBotoesNfe(el); return;
  }
  el.innerHTML = avisoDup +
    notas.map(n => `<div class="ok">NF-e ${esc(n.numero)} · ${esc(n.fornecedor)} · ${n.itens.length} itens · total ${BRL(n.total)}${n.viaPdf ? ' · <strong>lida do PDF (DANFE): confira item a item — PDF não traz código de barras; o XML importa exato</strong>' : ''}</div>`).join('') +
    (erros.length ? `<div class="erro">${esc(erros.join(' '))}</div>` : '') +
    `<div id="msgImportacaoNfe"></div>
     <p style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><label>Margem sobre o custo:</label>
       <input id="margemNfe" type="number" min="0" step="1" value="${margemRevenda(u)}" style="width:90px"> <span>% (ex.: 40)</span>
       <button class="btn sec" id="btnRecalcularPrecosNfe">Recalcular preços sugeridos</button></p>
     <p><button class="btn" id="btnImportarTodosNfe">Importar todos (${itens.length}) somando estoque dos repetidos</button></p>
     <p class="sub">Pacote detectado pelo nome (CX.C/12, POTE-24, C/48UN…): estoque entra em <strong>unidades</strong>, custo e preço por unidade, com preço do pacote ao lado. Se a detecção errar, corrija <strong>Un./pacote</strong> (1 = vende o pacote inteiro).</p>
     <table><tr><th>Produto</th><th>Categoria</th><th>Código</th><th>Qtd pacotes</th><th>Un./pacote</th><th>Custo pacote</th><th>Custo un.</th><th>Preço venda un. (editável)</th><th>Preço pacote</th><th></th></tr>
     ${itens.map((it,i)=>{const un=detectarUnidadesPacote(it.nome);return `<tr><td>${esc(it.nome)}</td><td>${esc(detectarCategoria(it.nome))}</td><td>${esc(it.codigo)}</td><td>${it.qtd}</td><td><input type="number" min="1" step="1" id="unidadesNfe-${i}" value="${un}" style="width:70px"></td><td>${BRL(it.custo)}</td><td id="custoUnNfe-${i}">${BRL(custoUnitario(it.custo,un))}</td><td><input type="number" min="0" step="0.01" id="precoNfe-${i}" value="${precoSugerido(custoUnitario(it.custo,un), margemRevenda(u)).toFixed(2)}" style="width:110px"></td><td id="precoPacoteNfe-${i}">${un>1?BRL(precoSugerido(it.custo, margemRevenda(u))):'—'}</td><td><button class="btn sec peq" data-nfe="${i}">Cadastrar</button></td></tr>`}).join('')}</table>` +
    botoesNfeHTML(u);
  ligarBotoesNfe(el);
  const br = $('btnRecalcularPrecosNfe');
  const unidadesItem = i => Math.max(1, parseInt(($('unidadesNfe-' + i) || {}).value) || detectarUnidadesPacote(itens[i].nome));
  const recalcularItem = (it, i, pct) => { const un = unidadesItem(i); const c = $('precoNfe-' + i); if (c) c.value = precoSugerido(custoUnitario(it.custo, un), pct).toFixed(2);
    const cu = $('custoUnNfe-' + i); if (cu) cu.textContent = BRL(custoUnitario(it.custo, un));
    const pp = $('precoPacoteNfe-' + i); if (pp) pp.textContent = un > 1 ? BRL(precoSugerido(it.custo, pct)) : '—'; };
  itens.forEach((it, i) => { const campo = $('unidadesNfe-' + i); if (campo) campo.onchange = () => recalcularItem(it, i, margemRevenda(u)); });
  if (br) br.onclick = () => { const pct = parseFloat($('margemNfe').value); if (!isFinite(pct) || pct < 0) return alert('Informe uma porcentagem válida (ex.: 40).'); u.ajustes.margemRevenda = pct; salvarDB(); itens.forEach((it, i) => recalcularItem(it, i, pct)); };
  $('btnImportarTodosNfe').onclick = (ev) => {
    ev.target.disabled = true; ev.target.textContent = 'Importando…';
    // Reconfere a trava no clique (outra aba/aparelho pode ter importado)
    const jaAgora = new Set(u.nfeImportadas.map(n => n.chave));
    const notasValidas = notas.filter(n => !jaAgora.has(n.chave));
    if (!notasValidas.length) {
      $('msgImportacaoNfe').innerHTML = '<div class="aviso">⚠️ Esta nota já foi importada — nada foi somado de novo.</div>';
      ev.target.textContent = 'Já importada'; return;
    }
    const chavesValidas = new Set(notasValidas.map(n => n.chave));
    let novos = 0, somados = 0, barrados = 0; const movimentos = [];
    const pctMargem = parseFloat(($('margemNfe') || {}).value);
    if (isFinite(pctMargem) && pctMargem >= 0) u.ajustes.margemRevenda = pctMargem;
    for (const it of itens.filter(i => chavesValidas.has(i.chaveNota))) {
      const idx = itens.indexOf(it);
      const un = Math.max(1, parseInt(($('unidadesNfe-' + idx) || {}).value) || detectarUnidadesPacote(it.nome));
      const qtd = Math.round(it.qtd) * un; // estoque em unidades
      const custoUn = custoUnitario(it.custo, un);
      const campoPreco = $('precoNfe-' + idx);
      const precoManual = campoPreco ? parseFloat(campoPreco.value) : NaN;
      const precoVenda = isFinite(precoManual) && precoManual >= 0 ? precoManual : precoSugerido(custoUn, margemRevenda(u));
      const precoPacote = un > 1 ? precoSugerido(it.custo, margemRevenda(u)) : 0;
      const ex = u.produtos.find(x => x.codigo && it.codigo && x.codigo === it.codigo)
        || (!it.codigo ? u.produtos.find(x => (x.nome || '').trim().toUpperCase() === (it.nome || '').trim().toUpperCase() && (x.fornecedor || '') === (it.fornecedor || '')) : null);
      if (ex) { movimentos.push({ produtoId: ex.id, qtd, criado: false, custoAnterior: ex.custo }); ex.estoque += qtd; ex.custo = custoUn; ex.unidadesPacote = un; ex.custoPacote = it.custo; if (precoPacote) ex.precoPacote = precoPacote; ex.preco = precoVenda; ex.categoria = detectarCategoria(it.nome); somados++; continue; }
      if (u.produtos.length >= limiteProdutos(u)) { barrados++; continue; }
      const novo = novoProduto({ nome: it.nome, codigo: it.codigo, tipo: 'outro', categoria: detectarCategoria(it.nome), estoque: qtd, custo: custoUn, custoPacote: it.custo, unidadesPacote: un, preco: precoVenda, precoPacote, fornecedor: it.fornecedor, codigoFornecedor: it.codigoFornecedor, descricao: 'Importado NF-e · cód. fornecedor ' + it.codigoFornecedor + ' · custo ' + (un > 1 ? BRL(it.custo) + '/pacote c/' + un + ' = ' + BRL(custoUn) + '/un.' : BRL(it.custo)) + ' · preço sugerido custo+' + margemRevenda(u) + '%' });
      u.produtos.push(novo); movimentos.push({ produtoId: novo.id, qtd, criado: true }); novos++;
    }
    const registro = notasValidas.map(n => ({ chave: n.chave, numero: n.numero, fornecedor: n.fornecedor, total: n.total, em: new Date().toISOString() }));
    u.nfeImportadas.push(...registro);
    u.ultimaImportacaoNfe = { em: new Date().toISOString(), notas: registro, movimentos };
    salvarDB(); renderizarCatalogo();
    ev.target.textContent = 'Importado ✓';
    $('msgImportacaoNfe').innerHTML = `<div class="${barrados ? 'aviso' : 'ok'}">Importação concluída uma única vez: ${novos} novos · ${somados} estoque somado${barrados ? ' · ' + barrados + ' barrados pelo limite do plano Grátis (30 produtos)' : ''}. Estoque em unidades e preço por unidade (custo + ${margemRevenda(u)}%, pacote ao lado) já preenchidos — ajuste % em massa ou valor manual abaixo. Errou? Use "Desfazer última importação" abaixo.</div>`;
    const area = document.createElement('div'); area.innerHTML = botoesNfeHTML(u); el.appendChild(area); ligarBotoesNfe(el);
  };
  el.querySelectorAll('[data-nfe]').forEach(b => b.onclick = () => {
    const it = itens[+b.dataset.nfe]; abrirFormProduto(null);
    $('pNome').value = it.nome; $('pCategoria').value = detectarCategoria(it.nome); $('pCodigo').value = it.codigo; $('pFornecedor').value = it.fornecedor;
    const unCad = Math.max(1, parseInt(($('unidadesNfe-' + b.dataset.nfe) || {}).value) || detectarUnidadesPacote(it.nome));
    $('pTipo').value = 'outro'; $('pEstoque').value = Math.round(it.qtd) * unCad; const cp = $('precoNfe-' + b.dataset.nfe); $('pPreco').value = cp ? cp.value : precoSugerido(custoUnitario(it.custo, unCad), margemRevenda(u));
    if ($('pUnidadesPacote')) $('pUnidadesPacote').value = unCad;
    if ($('pPrecoPacote')) $('pPrecoPacote').value = unCad > 1 ? precoSugerido(it.custo, margemRevenda(u)).toFixed(2) : '';
    $('pDescricao').value = 'Custo NF-e ' + BRL(it.custo) + (unCad > 1 ? '/pacote c/' + unCad + ' = ' + BRL(custoUnitario(it.custo, unCad)) + '/un.' : '') + ' · cód. fornecedor ' + it.codigoFornecedor;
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
  $('pFilamento').value = $('calcFilamento').value;
  $('pPeso').value = $('calcPeso').value;
  $('pTempo').value = $('calcTempo').value;
  alert('Preço calculado aplicado. Complete o nome e salve o produto.');
}

/* ---------- relatórios e vendas ---------- */
function renderizarRelatorio() {
  const u = usuarioAtual(); if (!u) return;
  const sel = $('vendaProduto');
  sel.innerHTML = u.produtos.map(p => `<option value="${p.id}">${esc(p.nome)} — ${BRL(p.preco)} (estoque ${p.estoque})</option>`).join('');
  $('listaCanais').innerHTML = u.ajustes.canais.map(c => `<option value="${esc(c)}">`).join('');
  if (!$('relInicio').value) { const d = new Date(); $('relInicio').value = new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10); $('relFim').value = hojeISO(); }
  if (!$('vendaData').value) $('vendaData').value = hojeISO();
  gerarRelatorio();
  renderizarPainel(u);
  $('listaVendas').innerHTML = u.vendas.length ? u.vendas.slice().reverse().map(v => `
    <div class="produto"><div class="info"><strong>${esc(v.nome)}</strong> × ${v.quantidade}
      ${Array.isArray(v.itens) ? v.itens.map(it => `<div class="meta">• ${esc(it.nome)} × ${it.qtdItens} — ${BRL(it.total)}</div>`).join('') : ''}
      ${v.desconto ? `<div class="meta">Desconto: − ${BRL(v.desconto)}</div>` : ''}
      ${v.cliente && (v.cliente.nome || v.cliente.cpf || v.cliente.telefone) ? `<div class="meta">Cliente: ${esc(v.cliente.nome || '—')}${v.cliente.cpf ? ' · CPF ' + mascararCpf(v.cliente.cpf) : ''}${v.cliente.telefone ? ' · ' + esc(v.cliente.telefone) : ''}</div>` : ''}
      <div class="meta">${esc(v.canal)} · ${v.data}${v.pagamento ? ' · ' + esc(v.pagamento) : ''}${v.pagamento === 'Fiado' && !v.recebido ? ' · <strong class="estoque-baixo">fiado em aberto</strong>' : ''}</div></div>
      <div class="preco">${BRL(v.total)}</div>
      <div class="linha" style="flex-wrap:wrap;gap:4px">
        ${v.pagamento === 'Fiado' && !v.recebido ? `<button class="btn peq" data-receber-venda="${v.id}">Marcar recebido</button>` : ''}
        ${v.cliente && v.cliente.telefone ? `<button class="btn sec peq" data-comprovante="${v.id}">Comprovante WhatsApp</button>` : ''}
        <button class="btn sec peq" data-excluir-venda="${v.id}">Excluir</button>
      </div></div>`).join('')
    : '<p class="sub">Nenhuma venda registrada.</p>';
  document.querySelectorAll('[data-receber-venda]').forEach(b => b.onclick = () => {
    const v = u.vendas.find(x => x.id === b.dataset.receberVenda);
    if (v && confirm('Marcar o fiado de ' + BRL(v.total) + (v.cliente && v.cliente.nome ? ' de ' + v.cliente.nome : '') + ' como recebido?')) { v.recebido = true; v.recebidoEm = hojeISO(); salvarDB(); renderizarRelatorio(); }
  });
  document.querySelectorAll('[data-comprovante]').forEach(b => b.onclick = () => {
    const v = u.vendas.find(x => x.id === b.dataset.comprovante);
    if (v) window.open(linkComprovanteWhatsApp(v), '_blank');
  });
  document.querySelectorAll('[data-excluir-venda]').forEach(b => b.onclick = () => {
    const v = u.vendas.find(x => x.id === b.dataset.excluirVenda);
    if (v) {
      if (Array.isArray(v.itens)) v.itens.forEach(it => { const p = u.produtos.find(x => x.id === it.produtoId); if (p) p.estoque += it.quantidade; });
      else { const p = u.produtos.find(x => x.id === v.produtoId); if (p) p.estoque += v.quantidade; }
      u.vendas = u.vendas.filter(x => x.id !== v.id); salvarDB(); renderizarRelatorio();
    }
  });
}
function gerarRelatorio() {
  const u = usuarioAtual();
  const ini = $('relInicio').value, fim = $('relFim').value;
  const vendas = u.vendas.filter(v => v.data >= ini && v.data <= fim);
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
    ${top.length ? '<h3>Produtos que mais venderam no período</h3>' + top.map((t, i) => `<div>${i + 1}. ${esc(t.nome)} — ${t.quantidade} un. · ${BRL(t.total)}</div>`).join('') : ''}`;
}
function registrarVenda() {
  const u = usuarioAtual();
  const p = u.produtos.find(x => x.id === $('vendaProduto').value);
  if (!p) return mostrarMsg($('msgVenda'), 'Cadastre um produto primeiro.', 'erro');
  const qtd = parseInt($('vendaQtd').value) || 1;
  if (qtd > p.estoque) return mostrarMsg($('msgVenda'), 'Quantidade maior que o estoque (' + p.estoque + ').', 'erro');
  const erroLimite = erroLimiteVendas(u, $('vendaData').value || hojeISO());
  if (erroLimite) return mostrarMsg($('msgVenda'), erroLimite, 'erro');
  const canal = $('vendaCanal').value.trim() || 'Feira da Lua';
  p.estoque -= qtd;
  const pagamento = (($('vendaPagamento') || {}).value || 'Pix').trim() || 'Pix';
  u.vendas.push({ id: uid(), produtoId: p.id, nome: p.nome, quantidade: qtd, precoUnit: p.preco, custoUnit: custoUnitarioEstoque(p), total: p.preco * qtd, canal, data: $('vendaData').value || hojeISO(), pagamento, recebido: pagamento !== 'Fiado' });
  salvarDB(); renderizarRelatorio();
  mostrarMsg($('msgVenda'), 'Venda registrada: ' + p.nome + ' × ' + qtd + ' — ' + BRL(p.preco * qtd) + '.', 'ok');
}

/* ---------- painel, clientes compradores, CSV, comprovante ----------
   Inspirado nos gerenciadores BR (Bling/Olist/Conta Azul/Kyte): painel
   do dia, fiado em aberto, valor do estoque, clientes com histórico e
   exportação para planilha — sem mensalidade e sem servidor. */
function resumoPainel(u) {
  const hoje = hojeISO(), mes = hoje.slice(0, 7);
  const soma = lista => lista.reduce((s, v) => s + (v.total || 0), 0);
  const vendasHoje = u.vendas.filter(v => v.data === hoje);
  const vendasMes = u.vendas.filter(v => (v.data || '').slice(0, 7) === mes);
  const fiadoAberto = u.vendas.filter(v => v.pagamento === 'Fiado' && !v.recebido);
  return {
    hoje: soma(vendasHoje), qtdHoje: vendasHoje.length,
    mes: soma(vendasMes), qtdMes: vendasMes.length,
    fiado: soma(fiadoAberto), qtdFiado: fiadoAberto.length,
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
    if (v.pagamento === 'Fiado' && !v.recebido) m.fiado += v.total || 0;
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
function linkComprovanteWhatsApp(v) {
  const tel = String((v.cliente && v.cliente.telefone) || '').replace(/\D/g, '');
  return 'https://wa.me/' + (tel ? '55' + tel : '') + '?text=' + encodeURIComponent(textoComprovante(v));
}
function csvCelula(v) { return '"' + String(v ?? '').replace(/"/g, '""') + '"'; }
function gerarCsvProdutos(u) {
  const linhas = [['nome','categoria','codigo_barras','estoque','estoque_minimo','custo_un','preco_un','unidades_pacote','preco_pacote','fornecedor'].join(';')];
  u.produtos.forEach(p => linhas.push([p.nome, p.categoria || '', p.codigo || '', p.estoque || 0, estoqueMinimoDe(p), (p.custo || 0).toFixed(2).replace('.', ','), (p.preco || 0).toFixed(2).replace('.', ','), p.unidadesPacote || 1, (p.precoPacote || 0).toFixed(2).replace('.', ','), p.fornecedor || ''].map(csvCelula).join(';')));
  return '\uFEFF' + linhas.join('\r\n');
}
function gerarCsvVendas(u) {
  const linhas = [['data','produto','quantidade','total','canal','pagamento','recebido','cliente','telefone'].join(';')];
  u.vendas.forEach(v => linhas.push([v.data || '', v.nome || '', v.quantidade || 0, (v.total || 0).toFixed(2).replace('.', ','), v.canal || '', v.pagamento || '', v.pagamento === 'Fiado' ? (v.recebido ? 'sim' : 'não') : 'sim', (v.cliente && v.cliente.nome) || '', (v.cliente && v.cliente.telefone) || ''].map(csvCelula).join(';')));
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
    const qtd = Math.max(1, parseInt(it.qtd) || 1);
    const precoUnit = it.precoUnit != null && it.precoUnit !== '' ? Math.max(0, parseFloat(String(it.precoUnit).replace(',', '.')) || 0) : (p.preco || 0);
    itens.push({ produtoId: p.id, nome: p.nome, qtd, precoUnit, total: Math.round(precoUnit * qtd * 100) / 100 });
  }
  const telDigitos = String((dados.cliente && dados.cliente.telefone) || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (telDigitos && ![10, 11].includes(telDigitos.length)) return { erro: 'Telefone inválido: use DDD + número (10 ou 11 dígitos) ou deixe em branco.' };
  const validadeDias = dados.validadeDias != null ? Math.max(0, parseInt(dados.validadeDias) || 0) : 7;
  const criadoEm = dados.criadoEm || hojeISO();
  const orcamento = {
    id: uid(), criadoEm, validadeDias, validoAte: somarDiasISO(criadoEm, validadeDias),
    cliente: { nome: String((dados.cliente && dados.cliente.nome) || '').trim().slice(0, 120), telefone: telDigitos ? formatarTelefone(telDigitos) : '' },
    itens, desconto: Math.max(0, parseFloat(String(dados.desconto || 0).replace(',', '.')) || 0),
    observacao: String(dados.observacao || '').trim().slice(0, 500), status: 'aberto', vendaId: null
  };
  orcamentosDe(u).push(orcamento);
  salvarDB();
  return { orcamento };
}
function textoOrcamento(o) {
  const linhas = ['Orçamento — NVPrint3D' + (o.cliente && o.cliente.nome ? ' para ' + o.cliente.nome : ''), 'Data: ' + formatarDataBR(o.criadoEm), ''];
  (o.itens || []).forEach(it => linhas.push('• ' + it.nome + ' × ' + it.qtd + ' — ' + BRL(it.total)));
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
    ${(o.itens || []).map(it => `<tr><td>${esc(it.nome)}</td><td>${it.qtd}</td><td>${BRL(it.precoUnit)}</td><td>${BRL(it.total)}</td></tr>`).join('')}</table>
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
      etiquetas.push(`<div class="etiqueta"><div class="nome">${esc(p.nome)}</div><div class="preco">${BRL(p.preco)}</div>${p.codigo ? `<div class="codigo">${esc(p.codigo)}</div>` : ''}</div>`);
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
    if (it.qtd > p.estoque) return { erro: 'Estoque insuficiente de "' + p.nome + '": orçamento pede ' + it.qtd + ' un., estoque tem ' + p.estoque + '.' };
  }
  const vendasAntes = u.vendas.length;
  u.carrinho = o.itens.map(it => ({ produtoId: it.produtoId, tipo: 'unidade', qtd: it.qtd, precoUnit: it.precoUnit }));
  if ($('carrinhoDesconto')) $('carrinhoDesconto').value = o.desconto || '';
  if ($('carrinhoCanal')) $('carrinhoCanal').value = 'Orçamento';
  if ($('carrinhoData')) $('carrinhoData').value = hojeISO();
  if ($('clienteNome')) $('clienteNome').value = (o.cliente && o.cliente.nome) || '';
  if ($('clienteCpf')) $('clienteCpf').value = '';
  if ($('clienteTelefone')) $('clienteTelefone').value = (o.cliente && o.cliente.telefone) || '';
  finalizarVendaCarrinho();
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
    .map(p => `<option value="${esc(p.id)}">${esc(p.nome)} — ${BRL(p.preco)} (estoque ${p.estoque})</option>`).join('')
    + (ordenados.length ? '' : '<option value="" disabled>Nenhum produto cadastrado — cadastre no catálogo</option>');
  sel.value = ordenados.some(p => p.id === anterior) ? anterior : '';
}
function renderizarItensOrcamentoTemp() {
  const u = usuarioAtual();
  const el = $('listaItensOrcamento'); if (!el || !u) return;
  el.innerHTML = orcItensTemp.length ? orcItensTemp.map((it, i) => {
    const p = u.produtos.find(x => x.id === it.produtoId);
    return `<div class="produto"><div class="info"><strong>${esc(p ? p.nome : it.nome || 'Produto')}</strong>
      <div class="meta">${it.qtd} × ${BRL(it.precoUnit)}</div></div>
      <div class="preco">${BRL(it.precoUnit * it.qtd)}</div>
      <button class="btn sec peq" data-orc-remover-item="${i}">Remover</button></div>`;
  }).join('') : '<p class="sub">Nenhum item ainda. Escolha o produto acima e toque em Adicionar item.</p>';
  el.querySelectorAll('[data-orc-remover-item]').forEach(b => b.onclick = () => { orcItensTemp.splice(+b.dataset.orcRemoverItem, 1); renderizarItensOrcamentoTemp(); });
  const subtotal = orcItensTemp.reduce((s, it) => s + it.precoUnit * it.qtd, 0);
  const desconto = Math.min(subtotal, Math.max(0, parseFloat(String(($('orcDesconto') || {}).value || '').replace(',', '.')) || 0));
  const resumo = $('resumoOrcamento');
  if (resumo) resumo.innerHTML = orcItensTemp.length
    ? `<p>Subtotal: <strong>${BRL(subtotal)}</strong>${desconto ? ' · Desconto: <strong>− ' + BRL(desconto) + '</strong>' : ''}</p><p style="font-size:20px">Total do orçamento: <strong>${BRL(subtotal - desconto)}</strong></p>` : '';
}
function adicionarItemOrcamentoTemp() {
  const u = usuarioAtual(); if (!u) return;
  const p = u.produtos.find(x => x.id === $('orcProduto').value);
  if (!p) return mostrarMsg($('msgOrcamento'), 'Selecione um produto primeiro.', 'erro');
  const qtd = Math.max(1, parseInt($('orcQtd').value) || 1);
  const precoDigitado = String($('orcPreco').value || '').trim();
  const precoUnit = precoDigitado ? Math.max(0, parseFloat(precoDigitado.replace(',', '.')) || 0) : (p.preco || 0);
  const existente = orcItensTemp.find(it => it.produtoId === p.id && it.precoUnit === precoUnit);
  if (existente) existente.qtd += qtd;
  else orcItensTemp.push({ produtoId: p.id, nome: p.nome, qtd, precoUnit });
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
  atualizarSeletorOrcamento(u);
  renderizarItensOrcamentoTemp();
  const el = $('listaOrcamentos'); if (!el) return;
  const lista = orcamentosDe(u).slice().reverse();
  el.innerHTML = lista.length ? lista.map(o => {
    const st = statusOrcamento(o);
    return `<div class="produto"><div class="info">
      <strong>${o.cliente && o.cliente.nome ? esc(o.cliente.nome) : 'Orçamento sem cliente'}</strong>
      <span class="badge ${st}">${ROTULO_STATUS_ORCAMENTO[st] || st}</span>
      ${(o.itens || []).map(it => `<div class="meta">• ${esc(it.nome)} × ${it.qtd} — ${BRL(it.total)}</div>`).join('')}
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
function statusConta(c, hoje) {
  if (c.pago) return 'pago';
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
  const conta = { id: uid(), fornecedor, descricao: String(dados.descricao || '').trim().slice(0, 200), valor, vencimento: dados.vencimento, pago: false, pagoEm: null, criadoEm: hojeISO() };
  contasPagarDe(u).push(conta);
  salvarDB();
  return { conta };
}
function alternarContaPaga(id) {
  const u = usuarioAtual(); const c = u && contasPagarDe(u).find(x => x.id === id);
  if (!c) return null;
  c.pago = !c.pago; c.pagoEm = c.pago ? hojeISO() : null;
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
  const pendentes = contas.filter(c => !c.pago);
  const vencidas = pendentes.filter(c => statusConta(c, ref) === 'vencida');
  const vencemMes = pendentes.filter(c => (c.vencimento || '').slice(0, 7) === mes);
  return { pendente: soma(pendentes), qtdPendente: pendentes.length, vencido: soma(vencidas), qtdVencido: vencidas.length, mes: soma(vencemMes), qtdMes: vencemMes.length };
}
function renderizarContas() {
  const u = usuarioAtual(); if (!u) return;
  if ($('contaVencimento') && !$('contaVencimento').value) $('contaVencimento').value = hojeISO();
  const r = resumoContasPagar(u);
  const resumo = $('resumoContas');
  if (resumo) resumo.innerHTML = `<div class="grid2">
    <div class="card"><strong>A pagar (pendente)</strong><div class="preco">${BRL(r.pendente)}</div><div class="meta">${r.qtdPendente} conta(s)</div></div>
    <div class="card"><strong>Vencidas</strong><div class="preco ${r.qtdVencido ? 'estoque-baixo' : ''}">${BRL(r.vencido)}</div><div class="meta">${r.qtdVencido} conta(s)${r.qtdVencido ? ' — ⚠ pague ou renegocie' : ''}</div></div>
    <div class="card"><strong>Vencem este mês</strong><div class="preco">${BRL(r.mes)}</div><div class="meta">${r.qtdMes} conta(s) pendente(s)</div></div>
  </div>`;
  const el = $('listaContas'); if (!el) return;
  const lista = contasPagarDe(u).slice().sort((a, b) => (a.pago - b.pago) || String(a.vencimento).localeCompare(String(b.vencimento)));
  el.innerHTML = lista.length ? lista.map(c => {
    const st = statusConta(c);
    return `<div class="produto"><div class="info">
      <strong>${esc(c.fornecedor)}</strong> <span class="badge ${st}">${st === 'pago' ? 'Pago' : st === 'vencida' ? '⚠ Vencida' : 'Pendente'}</span>
      <div class="meta">Vencimento: ${formatarDataBR(c.vencimento)}${c.descricao ? ' · ' + esc(c.descricao) : ''}${c.pago && c.pagoEm ? ' · pago em ' + formatarDataBR(c.pagoEm) : ''}</div>
      </div>
      <div class="preco">${BRL(c.valor)}</div>
      <div class="linha" style="flex-wrap:wrap;gap:4px">
        <button class="btn ${c.pago ? 'sec' : ''} peq" data-conta-pagar="${c.id}">${c.pago ? 'Desmarcar pago' : 'Marcar pago'}</button>
        <button class="btn sec peq" data-conta-excluir="${c.id}">Excluir</button>
      </div></div>`;
  }).join('') : '<p class="sub">Nenhuma conta cadastrada ainda.</p>';
  el.querySelectorAll('[data-conta-pagar]').forEach(b => b.onclick = () => alternarContaPaga(b.dataset.contaPagar));
  el.querySelectorAll('[data-conta-excluir]').forEach(b => b.onclick = () => { if (confirm('Excluir esta conta?')) excluirContaPagar(b.dataset.contaExcluir); });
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

/* ---------- planos ---------- */
const PLANOS = {
  gratis: { nome: 'Grátis', preco: 0, dias: 0, limiteProdutos: 30, limiteVendasMes: 100, limiteFotos: 3 },
  mensal: { nome: 'Mensal', preco: 29.90, dias: 30, limiteProdutos: Infinity, limiteVendasMes: Infinity, limiteFotos: 10 },
  trimestral: { nome: 'Trimestral', preco: 79.90, dias: 90, limiteProdutos: Infinity, limiteVendasMes: Infinity, limiteFotos: 10 },
  anual: { nome: 'Anual', preco: 289.90, dias: 365, limiteProdutos: Infinity, limiteVendasMes: Infinity, limiteFotos: 10 },
  // cortesia do dono (Marco e Flávia): ilimitado, sem custo, fora da vitrine
  integral: { nome: 'Integral (cortesia)', preco: 0, dias: 0, limiteProdutos: Infinity, limiteVendasMes: Infinity, limiteFotos: Infinity }
};
/* Contas do dono e da Flávia: ao entrar pelo Google (e-mail verificado),
   o plano Integral ilimitado é liberado automático, sem custo. */
const EMAILS_INTEGRAIS = ['mnvteste@gmail.com', 'nv.papelariapresentes@gmail.com'];
function ehContaIntegral(u) {
  return !!(u && u.googleSub && EMAILS_INTEGRAIS.includes(String(u.email || '').toLowerCase()));
}
// Plano pago com vencimento passado cai para o Grátis, sem perder dados.
// Pago sem data registrada (contas antigas/dono) não é rebaixado.
function aplicarVencimento(u) {
  if (u && u.plano && u.plano !== 'gratis' && u.planoAte && u.planoAte < hojeISO()) {
    u.planoAnterior = u.plano; u.plano = 'gratis'; u.planoAte = null;
    return true;
  }
  return false;
}
function planoEfetivo(u) {
  if (!u) return 'gratis';
  if (db.donoId && u.id === db.donoId) return 'anual'; // dono: acesso total
  if (ehContaIntegral(u)) return 'integral'; // Marco/Flávia via Google: ilimitado
  aplicarVencimento(u);
  return PLANOS[u.plano] ? u.plano : 'gratis';
}
function limites(u) { return PLANOS[planoEfetivo(u)]; }
function limiteProdutos(u) { return limites(u).limiteProdutos; }
function limiteFotos(u) { return limites(u).limiteFotos; }
function vendasNoMes(u, dataISO) {
  const mes = (dataISO || hojeISO()).slice(0, 7);
  return u.vendas.filter(v => (v.data || '').slice(0, 7) === mes).length;
}
function erroLimiteVendas(u, dataISO) {
  const lim = limites(u).limiteVendasMes;
  if (vendasNoMes(u, dataISO) >= lim)
    return 'Limite do plano Grátis atingido: ' + lim + ' vendas neste mês. Para registrar mais vendas, fale com o dono do app sobre um plano pago (aba Planos). Suas vendas atuais continuam salvas.';
  return null;
}
function aplicarPlano(u, chave) {
  u.plano = chave; u.planoSolicitado = null;
  if (chave === 'gratis' || !PLANOS[chave].dias) { u.planoAte = null; return; }
  const ate = new Date(); ate.setDate(ate.getDate() + PLANOS[chave].dias);
  u.planoAte = ate.toISOString().slice(0, 10);
}
function renderizarPlanos() {
  const u = usuarioAtual(); if (!u) return;
  if (aplicarVencimento(u)) salvarDB();
  const chaveAtual = planoEfetivo(u);
  const plano = PLANOS[chaveAtual];
  const uso = chaveAtual === 'gratis' && !ehDono()
    ? ' · Uso: ' + u.produtos.length + '/' + plano.limiteProdutos + ' produtos · ' + vendasNoMes(u) + '/' + plano.limiteVendasMes + ' vendas neste mês · até ' + plano.limiteFotos + ' fotos/produto'
    : chaveAtual === 'integral' ? ' · produtos, vendas e fotos sem limite, sem custo'
    : ' · produtos, vendas e fotos (até 10/produto) sem limite do plano Grátis';
  $('meuPlano').innerHTML = `<div class="card"><strong>Seu plano atual:</strong> <span class="badge plano">${ehDono() ? 'Dono (acesso total)' : esc(plano.nome)}</span> ${chaveAtual === 'gratis' || chaveAtual === 'integral' || ehDono() ? '· sem vencimento' : (u.planoAte ? '· válido até ' + u.planoAte : '· sem vencimento registrado')}${uso}${u.planoSolicitado ? '<br><span class="meta">Plano ' + esc(PLANOS[u.planoSolicitado].nome) + ' solicitado — aguardando o dono confirmar o pagamento e liberar.</span>' : ''}</div>`;
  $('listaPlanos').innerHTML = Object.entries(PLANOS).filter(([chave]) => chave !== 'integral').map(([chave, p]) => `
    <div class="card">
      <h2>${p.nome}</h2>
      <p style="font-size:24px;font-weight:800;color:var(--teal)">${p.preco === 0 ? 'R$ 0' : BRL(p.preco)}</p>
      <p class="sub">${chave === 'gratis' ? 'para sempre, sem vencimento<br>30 produtos · 100 vendas/mês · 3 fotos/produto' : (p.dias === 30 ? 'por mês' : p.dias === 90 ? 'a cada 3 meses' : 'por ano') + '<br>sem os limites do Grátis (até 10 fotos/produto)'}</p>
      <button class="btn" data-contratar="${chave}" style="width:100%" ${chaveAtual === chave && !ehDono() ? 'disabled' : ''}>${chaveAtual === chave && !ehDono() ? 'Plano atual' : chave === 'gratis' ? 'Usar o Grátis' : 'Contratar'}</button>
    </div>`).join('');
  document.querySelectorAll('[data-contratar]').forEach(b => b.onclick = () => contratarPlano(b.dataset.contratar));
}
function contratarPlano(chave) {
  const u = usuarioAtual();
  const p = PLANOS[chave];
  if (chave === 'integral') return alert('O plano Integral é cortesia do dono e não é contratado por aqui.');
  if (chave === 'gratis') {
    if (planoEfetivo(u) === 'gratis') return alert('Você já está no plano Grátis (R$ 0, sem vencimento).');
    if (!confirm('Voltar para o plano Grátis? Seus dados continuam salvos, mas passam a valer os limites do Grátis (30 produtos, 100 vendas/mês, 3 fotos/produto).')) return;
    aplicarPlano(u, 'gratis'); salvarDB(); renderizarPlanos();
    return alert('Plano Grátis ativo, sem vencimento. Seus dados foram mantidos.');
  }
  // Plano pago NUNCA é ativado pelo cliente sozinho: registra a solicitação
  // e orienta o pagamento; só o dono libera (painel Clientes / cadastro).
  u.planoSolicitado = chave; u.planoSolicitadoEm = new Date().toISOString();
  salvarDB(); renderizarPlanos();
  if (db.linkPagamento) {
    const url = db.linkPagamento + (db.linkPagamento.includes('?') ? '&' : '?') + 'plano=' + chave;
    if (confirm('Você será levado ao pagamento do plano ' + p.nome + ' (' + BRL(p.preco) + '). O plano só é ativado pelo dono após a confirmação do pagamento. Continuar?')) window.open(url, '_blank');
    alert('Depois de pagar, avise o dono do app: ele confirma o pagamento e libera o plano ' + p.nome + ' na sua conta. Até lá, você continua no plano atual.');
    return;
  }
  alert('Para contratar o plano ' + p.nome + ' (' + BRL(p.preco) + '), combine o pagamento direto com o dono do app. Ele libera o plano na sua conta após confirmar o pagamento — por aqui o plano pago não é ativado sozinho. Até lá, você continua no plano atual.');
}

/* ---------- ajustes ---------- */
function carregarAjustesNaTela() {
  const u = usuarioAtual(); if (!u) return;
  const a = u.ajustes;
  $('ajPla').value = a.pla; $('ajPetg').value = a.petg; $('ajMaquina').value = a.maquina;
  $('ajMontagem').value = a.montagem; $('ajMargem').value = a.margem; $('ajPerda').value = a.perda;
  $('ajEmbalagem').value = a.embalagem; $('ajCanais').value = a.canais.join('\n');
  $('selServidor').value = u.servidor || 'local';
  $('ajLinkPagamento').value = db.linkPagamento || '';
  atualizarStatusDrive();
}
function salvarAjustes() {
  const u = usuarioAtual(); const a = u.ajustes;
  a.pla = parseFloat($('ajPla').value) || 120; a.petg = parseFloat($('ajPetg').value) || 80;
  a.maquina = parseFloat($('ajMaquina').value) || 5; a.montagem = parseFloat($('ajMontagem').value) || 0;
  a.margem = parseFloat($('ajMargem').value) || 1.5; a.perda = parseFloat($('ajPerda').value) || 0;
  a.embalagem = parseFloat($('ajEmbalagem').value) || 0;
  a.canais = $('ajCanais').value.split('\n').map(s => s.trim()).filter(Boolean);
  u.servidor = $('selServidor').value;
  salvarDB(); mostrarMsg($('msgAjustes'), 'Ajustes salvos.', 'ok'); const mp=$('msgPrecos3d'); if(mp) mostrarMsg(mp,'Preços base salvos.','ok');
}

/* ---------- servidor e migração de dados ---------- */
function exportarBackup() {
  const u = usuarioAtual();
  const dados = { app: 'NVPrint3d Comercial', versao: 1, exportadoEm: new Date().toISOString(), usuario: { nome: u.nome, email: u.email, senhaHash: u.senhaHash, papel: u.papel, termosAceitosEm: u.termosAceitosEm, googleSub: u.googleSub || null, provedor: u.provedor || 'email' }, ajustes: u.ajustes, produtos: u.produtos, vendas: u.vendas, orcamentos: orcamentosDe(u), contasPagar: contasPagarDe(u), nfeImportadas: u.nfeImportadas || [], ultimaImportacaoNfe: u.ultimaImportacaoNfe || null };
  const blob = new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'backup-nvprint3d-' + u.email.replace(/[^a-z0-9]/gi, '_') + '.json';
  a.click();
}
function importarBackup(arquivo) {
  const leitor = new FileReader();
  leitor.onload = () => {
    try {
      const dados = JSON.parse(leitor.result);
      if (!dados.produtos || !dados.vendas) throw new Error('formato inválido');
      const u = usuarioAtual();
      if (!confirm('Restaurar o backup? Os dados atuais (produtos, vendas e ajustes) serão substituídos.')) return;
      u.produtos = dados.produtos; u.vendas = dados.vendas; u.orcamentos = dados.orcamentos || []; u.contasPagar = dados.contasPagar || []; u.nfeImportadas = dados.nfeImportadas || []; u.ultimaImportacaoNfe = dados.ultimaImportacaoNfe || null;
      if (dados.ajustes) u.ajustes = dados.ajustes;
      salvarDB(); carregarAjustesNaTela(); renderizarCatalogo();
      mostrarMsg($('msgServidor'), 'Backup restaurado: ' + u.produtos.length + ' produto(s) e ' + u.vendas.length + ' venda(s).', 'ok');
    } catch (e) { mostrarMsg($('msgServidor'), 'Arquivo de backup inválido.', 'erro'); }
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
function montarPayloadDrive(revision) {
  const u = usuarioAtual();
  return { app: 'NVPrint3d Comercial', versao: 2, exportadoEm: new Date().toISOString(),
    usuario: { nome: u.nome, email: u.email, senhaHash: u.senhaHash, papel: u.papel, termosAceitosEm: u.termosAceitosEm, googleSub: u.googleSub || null, provedor: u.provedor || 'email' }, ajustes: u.ajustes, produtos: u.produtos, vendas: u.vendas, orcamentos: orcamentosDe(u), contasPagar: contasPagarDe(u), nfeImportadas: u.nfeImportadas || [], ultimaImportacaoNfe: u.ultimaImportacaoNfe || null,
    plano: u.plano, planoAte: u.planoAte,
    sync: { revision, updatedAt: new Date().toISOString(), deviceId: (localStorage.getItem('nvprint3d_device_id') || (() => { const d = uid(); localStorage.setItem('nvprint3d_device_id', d); return d; })()) } };
}
window.NVDriveContexto = function () {
  const u = usuarioAtual(); if (!u) return null;
  const d = garantirDrive(u);
  return {
    email: u.email, dirty: !!d.dirty, baseRevision: d.baseRevision || 0, localUpdatedAt: d.localUpdatedAt,
    guardarBackupConflito: function (perdedor, vencedor) {
      try {
        const chave = 'nvprint3d_conflito_backup_' + u.email;
        localStorage.setItem(chave, JSON.stringify({ guardadoEm: new Date().toISOString(), vencedor, dados: perdedor }));
      } catch (e) {}
    },
    montarPayload: montarPayloadDrive,
    aplicarRemoto: function (remoto, revision, fileId) {
      if (!remoto || !Array.isArray(remoto.produtos) || !Array.isArray(remoto.vendas)) throw new Error('Arquivo do Drive inválido.');
      window.__nvAplicandoRemoto = true;
      try {
        u.produtos = remoto.produtos; u.vendas = remoto.vendas; u.orcamentos = remoto.orcamentos || []; u.contasPagar = remoto.contasPagar || []; u.nfeImportadas = remoto.nfeImportadas || u.nfeImportadas || []; u.ultimaImportacaoNfe = remoto.ultimaImportacaoNfe || null;
        if (remoto.ajustes) u.ajustes = remoto.ajustes;
        if (remoto.usuario && remoto.usuario.googleSub) u.googleSub = remoto.usuario.googleSub;
        if (remoto.plano) { u.plano = remoto.plano; u.planoAte = remoto.planoAte || null; }
        d.baseRevision = revision; d.fileId = fileId; d.dirty = false; d.lastSyncAt = new Date().toISOString(); d.conectadoAntes = true;
        u.servidor = 'drive';
        localStorage.setItem(DB_KEY, JSON.stringify(db));
      } finally { window.__nvAplicandoRemoto = false; }
      carregarAjustesNaTela(); renderizarCatalogo();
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
window.NVDriveStatus = function (r) { atualizarStatusDrive(r); };
function atualizarStatusDrive(r) {
  const el = $('statusDrive'); if (!el) return;
  const u = usuarioAtual(); const d = u ? garantirDrive(u) : null;
  let txt;
  if (!window.NVDrive || !NVDrive.configurado()) txt = 'Drive ainda não configurado pelo dono (falta o Client ID do Google). Seus dados seguem salvos neste aparelho.';
  else if (r && r.acao === 'erro') txt = 'Erro no Drive: ' + r.erro;
  else if (r && r.acao === 'pendente-reconectar') txt = 'Alterações pendentes: toque em Conectar Drive para enviar.';
  else if (r && r.acao === 'conflito-cancelado') txt = 'Conflito não resolvido: nada foi sobrescrito.';
  else if (d && d.dirty) txt = 'Alterações neste aparelho aguardando envio ao Drive.';
  else if (d && d.lastSyncAt) txt = 'Sincronizado com seu Google Drive em ' + new Date(d.lastSyncAt).toLocaleString('pt-BR') + '.';
  else txt = 'Conecte seu Google Drive para guardar os dados fora do aparelho.';
  el.textContent = txt;
  const inp = $('driveClientId'); if (inp && document.activeElement !== inp) inp.value = window.NVDrive ? NVDrive.clientId() : '';
  const chk = $('driveAuto'); if (chk && d) chk.checked = !!d.auto;
}

window.NVDriveAvisoConflito = function (vencedor) {
  alert('Conflito entre aparelhos resolvido pela última alteração: valeu a versão ' +
    (vencedor === 'drive' ? 'do Drive (outro aparelho)' : 'deste aparelho') +
    '. A outra versão ficou guardada como backup de conflito neste aparelho.');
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
        (dados.usuario && dados.usuario.senhaHash) || '', (dados.usuario && dados.usuario.papel) || 'cliente');
      u.termosAceitosEm = (dados.usuario && dados.usuario.termosAceitosEm) || null;
      u.googleSub = (dados.usuario && dados.usuario.googleSub) || null;
      db.usuarios.push(u);
    }
    u.produtos = dados.produtos || []; u.vendas = dados.vendas || [];
    if (dados.ajustes) u.ajustes = dados.ajustes;
    if (dados.plano) { u.plano = dados.plano; u.planoAte = dados.planoAte || null; }
    const d = garantirDrive(u);
    d.baseRevision = r.revision; d.fileId = r.fileId; d.dirty = false;
    d.lastSyncAt = new Date().toISOString(); d.conectadoAntes = true; u.servidor = 'drive';
    localStorage.setItem(DB_KEY, JSON.stringify(db));
    mostrarMsg($('msgLogin'), 'Conta baixada do Drive: ' + u.produtos.length + ' produto(s). Agora entre com sua senha.', 'ok');
  } catch (e) { mostrarMsg($('msgLogin'), e.message, 'erro'); }
}
let sincronizandoAuto = false;
async function sincronizarAoAbrir() {
  const u = usuarioAtual(); if (!u || sincronizandoAuto) return;
  const d = garantirDrive(u);
  if (!d.auto || !d.conectadoAntes || !window.NVDrive || !NVDrive.configurado()) return;
  sincronizandoAuto = true;
  try { const r = await NVDrive.sincronizar({ interativo: false }); atualizarStatusDrive(r); }
  catch (e) { atualizarStatusDrive({ acao: 'pendente-reconectar' }); }
  finally { sincronizandoAuto = false; }
}
if (document.addEventListener) document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizarAoAbrir(); });
if (window.addEventListener) window.addEventListener('focus', sincronizarAoAbrir);

async function acaoDrive(opcoes, msgOk) {
  try {
    mostrarMsg($('msgServidor'), 'Sincronizando com o Google Drive…', 'aviso');
    const r = await NVDrive.sincronizar(opcoes);
    atualizarStatusDrive(r);
    mostrarMsg($('msgServidor'), r.acao === 'baixou' ? 'Dados baixados do seu Google Drive.' :
      r.acao === 'enviou' ? 'Dados enviados ao seu Google Drive.' :
      r.acao === 'conflito-cancelado' ? 'Conflito: nada foi sobrescrito.' : (msgOk || 'Drive já estava atualizado.'), 'ok');
  } catch (e) { atualizarStatusDrive({ acao: 'erro', erro: e.message }); mostrarMsg($('msgServidor'), e.message, 'erro'); }
}

/* ---------- painel do dono: clientes ---------- */
function renderizarClientes() {
  const el = $('listaClientesDono');
  const clientes = db.usuarios.filter(u => u.papel !== 'dono');
  const dono = db.usuarios.find(u => u.id === db.donoId);
  el.innerHTML = (dono ? `<p class="sub">Dono: ${esc(dono.nome)} (${esc(dono.email)})</p>` : '') +
    (clientes.length ? clientes.map(c => {
      const totalVendas = c.vendas.reduce((s, v) => s + v.total, 0);
      return `<div class="produto"><div class="info">
        <strong>${esc(c.nome)}</strong> · ${esc(c.email)}<br>
        <span class="badge ${c.ativo ? 'ativo' : 'bloqueado'}">${c.ativo ? 'Ativo' : 'Bloqueado'}</span>
        <span class="badge plano">${esc((PLANOS[c.plano] || {}).nome || c.plano)}${c.planoAte ? ' até ' + c.planoAte : ''}</span>
        ${c.planoSolicitado ? '<span class="badge">solicitou ' + esc(PLANOS[c.planoSolicitado].nome) + ' — liberar após pagamento</span>' : ''}<div class="meta">${c.produtos.length} produto(s) · ${c.vendas.length} venda(s) · ${BRL(totalVendas)} · último acesso: ${c.ultimoAcesso ? new Date(c.ultimoAcesso).toLocaleString('pt-BR') : 'nunca'}</div>
      </div>
      <div class="linha">
        ${c.planoSolicitado ? `<button class="btn sec peq" data-liberar-plano="${c.id}">Liberar ${esc(PLANOS[c.planoSolicitado].nome)}</button>` : ''}
        <button class="btn sec peq" data-plano-cliente="${c.id}">Trocar plano</button>
        <button class="btn sec peq" data-bloquear="${c.id}">${c.ativo ? 'Bloquear' : 'Liberar'}</button>
        <button class="btn sec peq" data-senha="${c.id}">Redefinir senha</button>
      </div></div>`;
    }).join('') : '<p class="sub">Nenhum cliente cadastrado ainda.</p>');
  el.querySelectorAll('[data-liberar-plano]').forEach(b => b.onclick = () => {
    const c = db.usuarios.find(x => x.id === b.dataset.liberarPlano);
    if (!confirm('Confirmar pagamento e liberar o plano ' + PLANOS[c.planoSolicitado].nome + ' para ' + c.email + '?')) return;
    aplicarPlano(c, c.planoSolicitado); salvarDB(); renderizarClientes();
  });
  el.querySelectorAll('[data-plano-cliente]').forEach(b => b.onclick = () => {
    const c = db.usuarios.find(x => x.id === b.dataset.planoCliente);
    const escolha = prompt('Plano para ' + c.email + ' (gratis, mensal, trimestral ou anual):', c.plano || 'gratis');
    if (!escolha || !PLANOS[escolha.trim().toLowerCase()]) return alert('Plano inválido. Use: gratis, mensal, trimestral ou anual.');
    aplicarPlano(c, escolha.trim().toLowerCase()); salvarDB(); renderizarClientes();
  });
  el.querySelectorAll('[data-bloquear]').forEach(b => b.onclick = () => {
    const c = db.usuarios.find(x => x.id === b.dataset.bloquear);
    c.ativo = !c.ativo; salvarDB(); renderizarClientes();
  });
  el.querySelectorAll('[data-senha]').forEach(b => b.onclick = async () => {
    const nova = prompt('Nova senha para o cliente:');
    if (!nova || nova.length < 4) return alert('Senha com pelo menos 4 caracteres.');
    const c = db.usuarios.find(x => x.id === b.dataset.senha);
    c.senhaHash = await sha256(nova); salvarDB();
    alert('Senha redefinida para ' + c.email + '.');
  });
}
async function cadastrarCliente() {
  const nome = $('cNome').value.trim(), email = $('cEmail').value.trim().toLowerCase(), senha = $('cSenha').value;
  if (!nome || !email || senha.length < 4) return mostrarMsg($('msgCliente'), 'Preencha nome, e-mail e senha (mín. 4 caracteres).', 'erro');
  if (db.usuarios.some(u => u.email === email)) return mostrarMsg($('msgCliente'), 'Já existe uma conta com este e-mail.', 'erro');
  const c = novoUsuario(nome, email, await sha256(senha), 'cliente');
  aplicarPlano(c, $('cPlano').value); // grátis: sem vencimento; pago: vencimento pelos dias do plano
  db.usuarios.push(c); salvarDB();
  $('cNome').value = ''; $('cEmail').value = ''; $('cSenha').value = '';
  mostrarMsg($('msgCliente'), 'Cliente cadastrado: ' + email + ' (plano ' + PLANOS[c.plano].nome + ').', 'ok');
  renderizarClientes();
}

/* ---------- inicialização / eventos ---------- */
function ligarEventos() {
  document.addEventListener('click', e => {
    const img = e.target && e.target.closest ? e.target.closest('img[data-ampliar]') : null;
    if (img) abrirImagemGrande(img.getAttribute('src'), img.getAttribute('data-ampliar'));
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharImagemGrande(); });
  $('btnEntrar').onclick = entrar;
  const bGoogle = $('btnGoogle'); if (bGoogle) bGoogle.onclick = entrarComGoogle;
  try { if (localStorage.getItem('nvprint3d_google_aceite') && $('googleAceite')) $('googleAceite').checked = true; } catch (e) {}
  $('loginSenha').addEventListener('keydown', e => { if (e.key === 'Enter') entrar(); });
  $('linkCriarDono').onclick = e => { e.preventDefault(); $('cardCriarDono').classList.remove('escondido'); };
  $('btnCriarDono').onclick = criarDono;
  $('btnCriarGratis').onclick = criarContaGratis;
  $('btnSair').onclick = sair;
  const bRec = $('btnRecuperarDrive'); if (bRec) bRec.onclick = recuperarContaDrive;
  document.querySelectorAll('#abas button').forEach(b => b.onclick = () => mostrarAba(b.dataset.aba));
  $('buscaTexto').addEventListener('input', renderizarCatalogo);
  $('btnNovoProduto').onclick = () => abrirFormProduto(null);
  $('btnCancelarProduto').onclick = () => { mostrarAba('catalogo'); renderizarCatalogo(); };
  $('btnSalvarProduto').onclick = salvarProduto;
  $('pTipo').onchange = () => { $('campos3d').style.display = $('pTipo').value === '3d' ? '' : 'none'; };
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
  const bPasta = $('btnPastaImagens'); if (bPasta) bPasta.onclick = () => $('inputPastaImagens').click();
  const bArqImg = $('btnArquivosImagens'); if (bArqImg) bArqImg.onclick = () => $('inputArquivosImagens').click();
  const inpPasta = $('inputPastaImagens'); if (inpPasta) inpPasta.onchange = e => { selecionarImagensPasta(e.target.files); e.target.value = ''; };
  const inpArqImg = $('inputArquivosImagens'); if (inpArqImg) inpArqImg.onchange = e => { selecionarImagensPasta(e.target.files); e.target.value = ''; };
  $('btnVoltarNfe').onclick = () => mostrarAba('ajustes');
  $('inputNfe').onchange = e => { if (e.target.files.length) importarNfe(e.target.files); };
  $('btnCalcular').onclick = mostrarCalculo;
  $('btnSalvarCalc').onclick = salvarCalculoComoProduto;
  $('btnGerarRelatorio').onclick = gerarRelatorio;
  $('btnRegistrarVenda').onclick = registrarVenda;
  const bAddCarrinho = $('btnAdicionarCarrinho');
  const selCarrinho = $('carrinhoProduto');
  if (selCarrinho) selCarrinho.addEventListener('change', () => atualizarTipoCarrinho());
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
  $('btnSalvarPagamento').onclick = () => { db.linkPagamento = $('ajLinkPagamento').value.trim(); salvarDB(); alert('Link de pagamento salvo.'); };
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
  $('btnCadastrarCliente').onclick = cadastrarCliente;
  const bOrcAdd = $('btnOrcAdicionarItem'); if (bOrcAdd) bOrcAdd.onclick = adicionarItemOrcamentoTemp;
  const selOrc = $('orcProduto');
  if (selOrc) selOrc.addEventListener('change', () => {
    const u = usuarioAtual(); const p = u && u.produtos.find(x => x.id === selOrc.value);
    if (p && $('orcPreco')) $('orcPreco').value = p.preco || '';
  });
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
    const r = adicionarContaPagar({ fornecedor: $('contaFornecedor').value, valor: $('contaValor').value, vencimento: $('contaVencimento').value, descricao: $('contaDescricao').value });
    if (r.erro) return mostrarMsg($('msgConta'), r.erro, 'erro');
    ['contaFornecedor', 'contaValor', 'contaDescricao'].forEach(id => { if ($(id)) $(id).value = ''; });
    renderizarContas();
    mostrarMsg($('msgConta'), '✅ Conta adicionada: ' + r.conta.fornecedor + ' — ' + BRL(r.conta.valor) + ' vencendo em ' + formatarDataBR(r.conta.vencimento) + '.', 'ok');
  };
}
document.addEventListener('DOMContentLoaded', () => {
  ligarEventos();
  if (db.donoId) $('cardCriarDono').classList.add('escondido');
  if (usuarioAtual()) mostrarTelaApp();
});
