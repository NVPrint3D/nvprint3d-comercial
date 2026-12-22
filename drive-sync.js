/* NVPrint3d Comercial — sincronização Google Drive (appDataFolder)
   Escopo mínimo drive.appdata: só a pasta oculta deste app no Drive do
   próprio cliente. Token fica só na memória da aba (nunca salvo).
   Sem Client ID configurado, o recurso fica desligado e o app segue local. */
'use strict';
(function (global) {
  const ESCOPO = 'https://www.googleapis.com/auth/drive.appdata';
  /* Login Google: mesmo consentimento pede identidade + Drive, então a
     pessoa entra sem criar senha e já sai com a sincronização conectada. */
  const ESCOPO_LOGIN = 'openid email profile ' + ESCOPO;
  const CHAVE_CLIENT_ID = 'nvprint3d_drive_client_id';
  // Marco: cole aqui o Client ID público (ou no campo em Ajustes > Drive).
  const CLIENT_ID_PADRAO = '82790286133-5rfd1lsf8k5n25sig7djf8hin1mignar.apps.googleusercontent.com';
  let token = null, tokenExpiraEm = 0, clienteToken = null, escopoClienteToken = '', sincronizando = false, timerAuto = null, pendente = null, carregandoGIS = null;

  function clientId() {
    try { return (localStorage.getItem(CHAVE_CLIENT_ID) || CLIENT_ID_PADRAO || '').trim(); }
    catch (e) { return CLIENT_ID_PADRAO; }
  }
  function definirClientId(v) {
    v = String(v || '').trim();
    if (v && !/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(v))
      throw new Error('Client ID inválido. Ele termina com .apps.googleusercontent.com');
    try { v ? localStorage.setItem(CHAVE_CLIENT_ID, v) : localStorage.removeItem(CHAVE_CLIENT_ID); } catch (e) {}
    clienteToken = null; escopoClienteToken = ''; token = null;
    return v;
  }
  function configurado() { return !!clientId(); }
  function conectado() { return !!token && Date.now() < tokenExpiraEm - 30000; }

  /* decisão pura de conflito (testável sem Google) */
  function decidir(local, remoto) {
    // local: {dirty, baseRevision}  remoto: null | {revision}
    if (!remoto) return local.dirty || !local.baseRevision ? 'enviar' : 'nada';
    if (remoto.revision === local.baseRevision) return local.dirty ? 'enviar' : 'nada';
    if (remoto.revision > local.baseRevision) return local.dirty ? 'conflito' : 'baixar';
    return local.dirty ? 'enviar' : 'nada';
  }

  function carregarGIS() {
    if (global.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    if (carregandoGIS) return carregandoGIS;
    carregandoGIS = new Promise((ok, falha) => {
      const limite = setTimeout(() => { carregandoGIS = null; falha(new Error('O login do Google demorou demais para carregar. Confira a internet e tente de novo.')); }, 12000);
      const pronto = () => { clearTimeout(limite); (global.google && google.accounts && google.accounts.oauth2) ? ok() : falha(new Error('Login do Google não carregou. Recarregue a página e tente de novo.')); };
      const existente = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
      if (existente) { existente.addEventListener('load', pronto); existente.addEventListener('error', () => { clearTimeout(limite); carregandoGIS = null; falha(new Error('Não consegui carregar o login do Google. Confira a internet.')); }); return; }
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.defer = true;
      s.onload = pronto; s.onerror = () => { clearTimeout(limite); carregandoGIS = null; falha(new Error('Não consegui carregar o login do Google. Confira a internet.')); };
      document.head.appendChild(s);
    });
    return carregandoGIS;
  }
  async function conectar(interativo, opcoes) {
    opcoes = opcoes || {};
    const escopo = opcoes.escopo || ESCOPO;
    if (!configurado()) throw new Error('Drive ainda não configurado pelo dono (falta o Client ID do Google).');
    // token do login já inclui o Drive: reaproveita sem novo popup
    if (conectado() && escopo.split(' ').every(e => escopoClienteToken.split(' ').includes(e))) return token;
    await carregarGIS();
    return new Promise((ok, falha) => {
      // callback do cliente é fixo: quem resolve é sempre o pedido atual
      pendente = { ok, falha };
      if (!clienteToken || escopoClienteToken !== escopo) {
        escopoClienteToken = escopo;
        clienteToken = google.accounts.oauth2.initTokenClient({
          client_id: clientId(), scope: escopo,
          callback: r => {
            const p = pendente; pendente = null; if (!p) return;
            if (r.error) return p.falha(new Error('Google recusou a conexão: ' + r.error));
            token = r.access_token; tokenExpiraEm = Date.now() + (r.expires_in || 3600) * 1000;
            p.ok(token);
          },
          error_callback: e => {
            const p = pendente; pendente = null; if (!p) return;
            const tipo = e && e.type || 'erro';
            p.falha(new Error(tipo === 'popup_closed' ? 'A janela do Google foi fechada antes de entrar.'
              : tipo === 'popup_failed_to_open' ? 'O navegador bloqueou a janela do Google. Permita pop-ups para este site e tente de novo.'
              : 'Conexão com o Google cancelada ou bloqueada (' + tipo + ').'));
          }
        });
      }
      try {
        clienteToken.requestAccessToken({ prompt: opcoes.prompt !== undefined ? opcoes.prompt : (interativo ? 'consent' : '') });
      } catch (e) { pendente = null; falha(new Error('Não consegui abrir a janela do Google (' + e.message + ').')); }
    });
  }
  /* Entrar pelo Google: pede identidade + Drive num consentimento só e
     devolve quem é a pessoa. O token fica valendo p/ sincronizar em seguida,
     sem segundo popup. */
  async function entrarComGoogle() {
    await conectar(true, { escopo: ESCOPO_LOGIN, prompt: 'select_account' });
    const r = await fetch('https://openidconnect.googleapis.com/v1/userinfo',
      { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error('Google não confirmou sua identidade (' + r.status + '). Tente de novo.');
    const p = await r.json();
    if (!p.sub || !p.email || p.email_verified === false)
      throw new Error('Sua conta Google não tem e-mail verificado. Use outra conta ou entre com e-mail e senha.');
    return { sub: p.sub, email: String(p.email).toLowerCase(), nome: p.name || p.given_name || p.email, foto: p.picture || '' };
  }
  function desconectar() {
    if (token && global.google && google.accounts) google.accounts.oauth2.revoke(token, () => {});
    token = null; tokenExpiraEm = 0;
  }
  async function api(url, opcoes) {
    const r = await fetch(url, Object.assign({}, opcoes, {
      headers: Object.assign({ Authorization: 'Bearer ' + token }, (opcoes && opcoes.headers) || {})
    }));
    if (r.status === 401) { token = null; throw new Error('Sessão do Google expirou. Toque em Conectar Drive de novo.'); }
    if (!r.ok) {
      let detalhe = '';
      try { const j = await r.json(); if (j && j.error && j.error.message) detalhe = ': ' + String(j.error.message).replace(/\.$/, ''); } catch (e) {}
      throw new Error('Drive respondeu ' + r.status + detalhe + '. Tente de novo.');
    }
    return r;
  }
  async function nomeArquivo(email) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(email).toLowerCase()));
    const h = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
    return 'nvprint3d-comercial-' + h + '.json';
  }
  async function acharArquivo(nome) {
    const q = encodeURIComponent("name='" + nome + "' and trashed=false");
    const r = await api('https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=' + q + '&fields=files(id,name,modifiedTime,size)');
    const j = await r.json();
    return (j.files && j.files[0]) || null;
  }
  async function baixarArquivo(id) {
    const r = await api('https://www.googleapis.com/drive/v3/files/' + id + '?alt=media');
    return r.json();
  }
  async function enviarArquivo(nome, idExistente, dados) {
    const corpo = JSON.stringify(dados);
    if (idExistente) {
      await api('https://www.googleapis.com/upload/drive/v3/files/' + idExistente + '?uploadType=media',
        { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: corpo });
      return idExistente;
    }
    const limite = 'nvprint3d' + Date.now();
    const meta = { name: nome, parents: ['appDataFolder'], mimeType: 'application/json' };
    const multipart = '--' + limite + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(meta) + '\r\n--' + limite + '\r\nContent-Type: application/json\r\n\r\n' +
      corpo + '\r\n--' + limite + '--';
    const r = await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + limite }, body: multipart });
    return (await r.json()).id;
  }

  /* sincroniza o usuário atual usando os ganchos do app.js */
  async function sincronizar(opcoes) {
    opcoes = opcoes || {};
    if (sincronizando) return { acao: 'ocupado' };
    const ctx = global.NVDriveContexto && global.NVDriveContexto();
    if (!ctx) throw new Error('Entre na sua conta antes de sincronizar.');
    sincronizando = true;
    try {
      await conectar(!!opcoes.interativo);
      const nome = await nomeArquivo(ctx.email);
      const arq = await acharArquivo(nome);
      const remoto = arq ? await baixarArquivo(arq.id) : null;
      const revRemota = remoto && remoto.sync ? (remoto.sync.revision || 0) : (remoto ? 1 : 0);
      let acao = decidir({ dirty: ctx.dirty, baseRevision: ctx.baseRevision }, remoto ? { revision: revRemota } : null);
      if (opcoes.forcarEnvio) acao = 'enviar';
      if (opcoes.forcarBaixar && remoto) acao = 'baixar';
      if (acao === 'conflito') {
        // Marco: vale a última alteração, com aviso e backup da versão perdedora.
        const tRemoto = Date.parse(remoto && remoto.sync && remoto.sync.updatedAt || 0) || 0;
        const tLocal = Date.parse(ctx.localUpdatedAt || 0) || 0;
        const vencedor = tLocal >= tRemoto ? 'aparelho' : 'drive';
        if (ctx.guardarBackupConflito) ctx.guardarBackupConflito(vencedor === 'drive' ? ctx.montarPayload(ctx.baseRevision) : remoto, vencedor);
        if (global.NVDriveAvisoConflito) global.NVDriveAvisoConflito(vencedor, remoto);
        acao = vencedor === 'drive' ? 'baixar' : 'enviar';
        opcoes._conflitoResolvido = vencedor;
      }
      if (acao === 'baixar') {
        ctx.aplicarRemoto(remoto, revRemota, arq.id);
        return { acao: 'baixou', revision: revRemota, conflito: opcoes._conflitoResolvido || null };
      }
      if (acao === 'enviar') {
        const novaRev = Math.max(ctx.baseRevision, revRemota) + 1;
        const dados = ctx.montarPayload(novaRev);
        const id = await enviarArquivo(nome, arq && arq.id, dados);
        ctx.marcarSincronizado(novaRev, id);
        return { acao: 'enviou', revision: novaRev, conflito: opcoes._conflitoResolvido || null };
      }
      ctx.marcarSincronizado(ctx.baseRevision, arq && arq.id);
      return { acao: 'nada', revision: ctx.baseRevision };
    } finally { sincronizando = false; }
  }
  async function baixarPorEmail(email) {
    await conectar(true);
    const nome = await nomeArquivo(email);
    const arq = await acharArquivo(nome);
    if (!arq) return null;
    const dados = await baixarArquivo(arq.id);
    return { dados, fileId: arq.id, revision: dados && dados.sync ? (dados.sync.revision || 0) : 1 };
  }
  function agendarAuto() {
    clearTimeout(timerAuto);
    timerAuto = setTimeout(() => {
      if (conectado()) sincronizar({}).then(r => global.NVDriveStatus && global.NVDriveStatus(r))
        .catch(e => global.NVDriveStatus && global.NVDriveStatus({ acao: 'erro', erro: e.message }));
      else if (global.NVDriveStatus) global.NVDriveStatus({ acao: 'pendente-reconectar' });
    }, 8000);
  }

  const apiPublica = { ESCOPO, ESCOPO_LOGIN, clientId, definirClientId, configurado, conectado, conectar, entrarComGoogle, desconectar, sincronizar, agendarAuto, decidir, nomeArquivo, baixarPorEmail };
  global.NVDrive = apiPublica;
  if (typeof module !== 'undefined' && module.exports) module.exports = apiPublica;
})(typeof window !== 'undefined' ? window : globalThis);
