/* NVPrint3d Comercial — sincronização Google Drive.
   Dados principais na pasta oculta do app (drive.appdata). Backup diário
   vai para a pasta VISÍVEL "NVPrint3D Backup" no Drive da conta, o que
   pede o escopo drive.file (só arquivos criados/abertos por este app)
   num consentimento único; se a pessoa recusar, o backup cai para a
   pasta oculta como reserva. Token fica só na memória da aba. */
'use strict';
(function (global) {
  const ESCOPO = 'https://www.googleapis.com/auth/drive.appdata';
  /* Login Google: mesmo consentimento pede identidade + Drive, então a
     pessoa entra sem criar senha e já sai com a sincronização conectada. */
  const ESCOPO_LOGIN = 'openid email profile ' + ESCOPO;
  const ESCOPO_FILE = 'https://www.googleapis.com/auth/drive.file';
  const ESCOPO_BACKUP = ESCOPO + ' ' + ESCOPO_FILE;
  const PASTA_BACKUP = 'NVPrint3D Backup';
  const CHAVE_CLIENT_ID = 'nvprint3d_drive_client_id';
  // Marco: cole aqui o Client ID público (ou no campo em Ajustes > Drive).
  const CLIENT_ID_PADRAO = '82790286133-5rfd1lsf8k5n25sig7djf8hin1mignar.apps.googleusercontent.com';
  let token = null, tokenExpiraEm = 0, clienteToken = null, escopoClienteToken = '', escopoConcedido = '', sincronizando = false, timerAuto = null, pendente = null, carregandoGIS = null;
  const etagsPorId = {}; /* v52: ETag capturado no download p/ If-Match */

  function clientId() {
    try { return (localStorage.getItem(CHAVE_CLIENT_ID) || CLIENT_ID_PADRAO || '').trim(); }
    catch (e) { return CLIENT_ID_PADRAO; }
  }
  function definirClientId(v) {
    v = String(v || '').trim();
    if (v && !/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(v))
      throw new Error('Client ID inválido. Ele termina com .apps.googleusercontent.com');
    try { v ? localStorage.setItem(CHAVE_CLIENT_ID, v) : localStorage.removeItem(CHAVE_CLIENT_ID); } catch (e) {}
    clienteToken = null; escopoClienteToken = ''; escopoConcedido = ''; token = null;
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
      const pronto = () => { clearTimeout(limite); if (global.google && google.accounts && google.accounts.oauth2) ok(); else { carregandoGIS = null; falha(new Error('Login do Google não carregou. Confira a internet e tente de novo.')); } };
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
    if (conectado() && escopo.split(' ').every(e => (escopoConcedido || escopoClienteToken).split(' ').includes(e))) return token;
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
            escopoConcedido = r.scope || escopoClienteToken;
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
    token = null; tokenExpiraEm = 0; escopoConcedido = '';
  }
  function temEscopoBackup() {
    return conectado() && (escopoConcedido || '').split(' ').includes(ESCOPO_FILE);
  }
  /* Pede drive.file (consentimento único do Google). Se a pessoa recusar
     essa parte, lança erro com codigo='escopo-recusado' p/ cair na reserva. */
  async function conectarBackup(interativo) {
    await conectar(!!interativo, { escopo: ESCOPO_BACKUP, prompt: interativo ? 'consent' : '' });
    if (!temEscopoBackup()) {
      const e = new Error('permissão da pasta visível não concedida');
      e.codigo = 'escopo-recusado';
      throw e;
    }
    return token;
  }
  async function api(url, opcoes) {
    const r = await fetch(url, Object.assign({}, opcoes, {
      headers: Object.assign({ Authorization: 'Bearer ' + token }, (opcoes && opcoes.headers) || {})
    }));
    if (r.status === 401) { token = null; throw new Error('Sessão do Google expirou. Toque em Conectar Drive de novo.'); }
    if (!r.ok) {
      let detalhe = '';
      try { const j = await r.json(); detalhe = (j.error && (j.error.message || j.error.status)) || ''; } catch (e) {}
      const erro = new Error('Drive respondeu ' + r.status + (detalhe ? ' (' + detalhe + ')' : '') + '. Tente de novo.');
      erro.status = r.status;
      if (r.status === 412) erro.codigo = 'drive-412';
      throw erro;
    }
    return r;
  }
  async function prefixoArquivo(email) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(email).toLowerCase()));
    const h = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
    return 'nvprint3d-comercial-' + h;
  }
  async function nomeArquivo(email) { return (await prefixoArquivo(email)) + '.json'; }
  /* Backup diário versionado: arquivo separado do principal, um por dia
     (foto do dia). Nome: <prefixo>-backup-AAAA-MM-DD.json */
  async function nomeBackup(email, dataISO) {
    return (await prefixoArquivo(email)) + '-backup-' + dataISO + '.json';
  }
  function dataDoNomeBackup(nome) {
    const m = /(?:-backup-|backup-nvprint3d-)(\d{4}-\d{2}-\d{2})(?:_\d{2}-\d{2}(?:-\d{2})?)?\.json$/.exec(String(nome || ''));
    return m ? m[1] : null;
  }
  /* Nome com data e hora: backup-nvprint3d-2026-12-22_00-00.json.
     Backup NUNCA sobrescreve arquivo: se o nome já existir, acrescenta
     segundos (e sufixo numérico se precisar) até ficar único. */
  function nomeBackupVisivel(dataISO, hora) {
    return 'backup-nvprint3d-' + dataISO + '_' + (hora || '00-00') + '.json';
  }
  function nomeUnicoBackup(nomeBase, nomesExistentes) {
    const existentes = new Set(nomesExistentes || []);
    if (!existentes.has(nomeBase)) return nomeBase;
    const semExt = nomeBase.replace(/\.json$/, '');
    const seg = String(new Date().getSeconds()).padStart(2, '0');
    let candidato = semExt + '-' + seg + '.json';
    let n = 2;
    while (existentes.has(candidato)) candidato = semExt + '-' + seg + '-' + (n++) + '.json';
    return candidato;
  }
  function horaLocalHHMM(d) {
    d = d || new Date();
    return String(d.getHours()).padStart(2, '0') + '-' + String(d.getMinutes()).padStart(2, '0');
  }
  /* Retenção: últimos 30 dias (hoje + 29 anteriores) + o primeiro backup
     de cada mês guardado por 12 meses (erro silencioso descoberto tarde). */
  function backupsParaApagar(lista, hojeISO) {
    const limite = new Date(hojeISO + 'T12:00:00Z');
    limite.setUTCDate(limite.getUTCDate() - 29);
    const corte = limite.toISOString().slice(0, 10);
    const limiteMensal = new Date(hojeISO + 'T12:00:00Z');
    limiteMensal.setUTCMonth(limiteMensal.getUTCMonth() - 12);
    const corteMensal = limiteMensal.toISOString().slice(0, 10);
    const primeiroDoMes = new Map();
    (lista || []).forEach(b => {
      const d = b.data || dataDoNomeBackup(b.name); if (!d) return;
      const mes = d.slice(0, 7);
      if (!primeiroDoMes.has(mes) || d < primeiroDoMes.get(mes)) primeiroDoMes.set(mes, d);
    });
    return (lista || []).filter(b => {
      const d = b.data || dataDoNomeBackup(b.name); if (!d || d >= corte) return false;
      const mensal = primeiroDoMes.get(d.slice(0, 7)) === d && d >= corteMensal;
      return !mensal;
    });
  }
  /* v52 trava otimista: pede headRevisionId na listagem e captura o ETag
     do download. O PATCH vai com If-Match quando há ETag; sem ETag, a
     rechecagem de headRevisionId/modifiedTime antes do PATCH é a trava
     (a API nem sempre devolve ETag utilizável no appDataFolder). */
  function cabecalhosEnvio(etag) {
    return etag ? { 'If-Match': etag } : {};
  }
  function arquivoDriveMudou(antes, depois) {
    if (!antes || !depois) return !!antes !== !!depois;
    if (antes.id !== depois.id) return true;
    if (antes.headRevisionId && depois.headRevisionId) return antes.headRevisionId !== depois.headRevisionId;
    return (antes.modifiedTime || '') !== (depois.modifiedTime || '');
  }
  function ehConflito412(e) { return !!(e && (e.status === 412 || e.codigo === 'drive-412')); }
  async function acharArquivo(nome) {
    const q = encodeURIComponent("name='" + nome + "' and trashed=false");
    const r = await api('https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=' + q + '&fields=files(id,name,modifiedTime,size,headRevisionId)');
    const j = await r.json();
    const arq = (j.files && j.files[0]) || null;
    if (arq && etagsPorId[arq.id]) arq.etag = etagsPorId[arq.id];
    return arq;
  }
  async function baixarArquivo(id) {
    const r = await api('https://www.googleapis.com/drive/v3/files/' + id + '?alt=media');
    try {
      const etag = r.headers && r.headers.get && r.headers.get('etag');
      if (etag) etagsPorId[id] = etag;
    } catch (e) {}
    return r.json();
  }
  /* v51 Etapa A: leitura de foto separada nvfoto-<id>.json no
     appDataFolder. Só baixa; nunca apaga nem entra na retenção de
     backups (nome não casa o padrão de backup). Sem conexão = null. */
  function nomeFotoDrive(id) { return 'nvfoto-' + String(id || '').replace(/[^A-Za-z0-9_-]/g, '') + '.json'; }
  async function baixarFoto(id) {
    if (!conectado() || !id) return null;
    const arq = await acharArquivo(nomeFotoDrive(id));
    if (!arq) return null;
    const dados = await baixarArquivo(arq.id);
    const dataUrl = typeof dados === 'string' ? dados : (dados && (dados.dataUrl || dados.foto)) || null;
    return dataUrl && /^data:image\//i.test(dataUrl) ? dataUrl : null;
  }
  async function enviarArquivo(nome, idExistente, dados, appProperties, parents, opcoes) {
    const corpo = JSON.stringify(dados);
    if (idExistente && !appProperties) {
      await api('https://www.googleapis.com/upload/drive/v3/files/' + idExistente + '?uploadType=media',
        { method: 'PATCH', headers: Object.assign({ 'Content-Type': 'application/json' }, cabecalhosEnvio(opcoes && opcoes.ifMatch)), body: corpo });
      return idExistente;
    }
    const limite = 'nvprint3d' + Date.now();
    const meta = idExistente
      ? { name: nome, mimeType: 'application/json', appProperties: appProperties || {} }
      : { name: nome, parents: parents || ['appDataFolder'], mimeType: 'application/json', appProperties: appProperties || {} };
    const multipart = '--' + limite + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(meta) + '\r\n--' + limite + '\r\nContent-Type: application/json\r\n\r\n' +
      corpo + '\r\n--' + limite + '--';
    const url = idExistente
      ? 'https://www.googleapis.com/upload/drive/v3/files/' + idExistente + '?uploadType=multipart&fields=id'
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id';
    const r = await api(url,
      { method: idExistente ? 'PATCH' : 'POST', headers: Object.assign({ 'Content-Type': 'multipart/related; boundary=' + limite }, idExistente ? cabecalhosEnvio(opcoes && opcoes.ifMatch) : {}), body: multipart });
    return (await r.json()).id;
  }
  function mapearBackup(f, destino) {
    return { id: f.id, name: f.name, data: dataDoNomeBackup(f.name), destino,
      modifiedTime: f.modifiedTime || null, size: f.size || null,
      produtos: f.appProperties && f.appProperties.produtos != null ? +f.appProperties.produtos : null,
      vendas: f.appProperties && f.appProperties.vendas != null ? +f.appProperties.vendas : null,
      criadoEm: (f.appProperties && f.appProperties.criadoEm) || f.modifiedTime || null };
  }
  const ordenarBackups = lista => lista.sort((a, b) =>
    String(b.criadoEm || b.modifiedTime || b.data).localeCompare(String(a.criadoEm || a.modifiedTime || a.data)) ||
    b.data.localeCompare(a.data));
  async function listarArquivosPorPrefixo(prefixo) {
    const q = encodeURIComponent("name contains '" + prefixo + "-backup-' and trashed=false");
    const r = await api('https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=' + q +
      '&fields=files(id,name,modifiedTime,size,appProperties)&orderBy=modifiedTime desc&pageSize=100');
    const j = await r.json();
    return ordenarBackups((j.files || []).filter(f => dataDoNomeBackup(f.name)).map(f => mapearBackup(f, 'oculta')));
  }
  async function apagarArquivo(id) {
    await api('https://www.googleapis.com/drive/v3/files/' + id, { method: 'DELETE' });
  }
  /* Pasta VISÍVEL "NVPrint3D Backup" no Drive da conta (drive.file só
     enxerga o que este app criou, então a pasta é criada uma vez e
     reaproveitada em todos os aparelhos da mesma conta). */
  async function acharOuCriarPastaBackup() {
    const q = encodeURIComponent("name='" + PASTA_BACKUP +
      "' and mimeType='application/vnd.google-apps.folder' and trashed=false");
    const r = await api('https://www.googleapis.com/drive/v3/files?q=' + q +
      '&fields=files(id,name,modifiedTime)&orderBy=createdTime&pageSize=10');
    const j = await r.json();
    if (j.files && j.files.length) return j.files[0].id;
    const rc = await api('https://www.googleapis.com/drive/v3/files?fields=id', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: PASTA_BACKUP, mimeType: 'application/vnd.google-apps.folder' })
    });
    return (await rc.json()).id;
  }
  async function listarBackupsVisiveis(pastaId) {
    const q = encodeURIComponent("'" + pastaId + "' in parents and name contains 'backup-nvprint3d-' and trashed=false");
    const r = await api('https://www.googleapis.com/drive/v3/files?q=' + q +
      '&fields=files(id,name,modifiedTime,size,appProperties)&orderBy=modifiedTime desc&pageSize=100');
    const j = await r.json();
    return ordenarBackups((j.files || []).filter(f => dataDoNomeBackup(f.name)).map(f => mapearBackup(f, 'pasta')));
  }
  async function listarBackups(email, opcoes) {
    opcoes = opcoes || {};
    // Pasta visível primeiro; sem permissão dela, mostra a reserva oculta.
    try {
      await conectarBackup(!!opcoes.interativo);
      const pastaId = await acharOuCriarPastaBackup();
      return await listarBackupsVisiveis(pastaId);
    } catch (e) {
      await conectar(!!opcoes.interativo);
      return listarArquivosPorPrefixo(await prefixoArquivo(email));
    }
  }
  /* Núcleo da foto do dia num destino: não duplica no dia entre
     aparelhos, corrida mantém a mais recente, retenção 30 dias + mensal 12 meses. */
  async function backupDiarioEm(lista, hojeISO, criar) {
    const doDia = lista.filter(b => b.data === hojeISO);
    let resultado;
    if (doDia.length) {
      const manter = doDia[0];
      for (const extra of doDia.slice(1)) { try { await apagarArquivo(extra.id); } catch (e) {} }
      resultado = { acao: 'ja-existe', backup: manter };
    } else {
      resultado = { acao: 'criado', backup: await criar(lista) };
      lista = [resultado.backup].concat(lista);
    }
    const velhos = backupsParaApagar(lista, hojeISO);
    let apagados = 0;
    for (const v of velhos) { try { await apagarArquivo(v.id); apagados++; } catch (e) {} }
    resultado.apagados = apagados;
    resultado.lista = lista.filter(b => !velhos.includes(b) &&
      !(b.data === hojeISO && resultado.backup && b.id !== resultado.backup.id));
    return resultado;
  }
  function metaBackup(dados) {
    return { produtos: String((dados.produtos || []).length),
      vendas: String((dados.vendas || []).length),
      criadoEm: (dados.backup && dados.backup.criadoEm) || new Date().toISOString() };
  }
  /* Foto do dia na pasta visível "NVPrint3D Backup"
     (backup-nvprint3d-AAAA-MM-DD.json). Sem a permissão drive.file
     (recusada ou ainda não ativada), cai para a pasta oculta como
     reserva e avisa em resultado.aviso/destino. */
  async function backupDiario(email, dados, hojeISO, opcoes) {
    opcoes = opcoes || {};
    const meta = metaBackup(dados);
    try {
      await conectarBackup(!!opcoes.interativo);
      const pastaId = await acharOuCriarPastaBackup();
      const lista = await listarBackupsVisiveis(pastaId);
      const r = await backupDiarioEm(lista, hojeISO, async listaAtual => {
        const nome = nomeUnicoBackup(nomeBackupVisivel(hojeISO, horaLocalHHMM()),
          listaAtual.map(b => b.name));
        const id = await enviarArquivo(nome, null, dados, meta, [pastaId]);
        return { id, name: nome, data: hojeISO, destino: 'pasta',
          produtos: +meta.produtos, vendas: +meta.vendas, criadoEm: meta.criadoEm };
      });
      r.destino = 'pasta'; r.pasta = PASTA_BACKUP;
      return r;
    } catch (e) {
      await conectar(!!opcoes.interativo);
      const prefixo = await prefixoArquivo(email);
      const lista = await listarArquivosPorPrefixo(prefixo);
      const r = await backupDiarioEm(lista, hojeISO, async listaAtual => {
        const nome = nomeUnicoBackup(prefixo + '-backup-' + hojeISO + '_' + horaLocalHHMM() + '.json',
          listaAtual.map(b => b.name));
        const id = await enviarArquivo(nome, null, dados, meta);
        return { id, name: nome, data: hojeISO, destino: 'oculta',
          produtos: +meta.produtos, vendas: +meta.vendas, criadoEm: meta.criadoEm };
      });
      r.destino = 'oculta';
      r.aviso = 'Backup guardado na pasta oculta do app (reserva). Para ver a pasta "' +
        PASTA_BACKUP + '" no seu Drive, ative em Ajustes > Backup.';
      return r;
    }
  }
  /* Foto de segurança do estado atual, fora da rotação diária, criada
     antes de restaurar um snapshot (pasta visível se der, senão oculta). */
  async function criarBackupSeguranca(email, dados, opcoes) {
    opcoes = opcoes || {};
    const meta = metaBackup(dados);
    const carimbo = new Date().toISOString().replace(/[:.]/g, '-');
    try {
      await conectarBackup(!!opcoes.interativo);
      const pastaId = await acharOuCriarPastaBackup();
      const nome = 'backup-nvprint3d-antes-restaurar-' + carimbo + '.json';
      const id = await enviarArquivo(nome, null, dados, meta, [pastaId]);
      return { id, name: nome, destino: 'pasta', criadoEm: meta.criadoEm };
    } catch (e) {
      await conectar(!!opcoes.interativo);
      const nome = (await prefixoArquivo(email)) + '-antes-restaurar-' + carimbo + '.json';
      const id = await enviarArquivo(nome, null, dados, meta);
      return { id, name: nome, destino: 'oculta', criadoEm: meta.criadoEm };
    }
  }
  async function baixarBackup(id, opcoes) {
    opcoes = opcoes || {};
    // arquivo pode estar na pasta visível ou na oculta: token com os dois
    try { await conectarBackup(!!opcoes.interativo); }
    catch (e) { await conectar(!!opcoes.interativo); }
    return baixarArquivo(id);
  }
  /* Ativar a pasta visível: consentimento único do Google (drive.file). */
  async function ativarPastaBackup() {
    await conectarBackup(true);
    const pastaId = await acharOuCriarPastaBackup();
    return { pasta: PASTA_BACKUP, pastaId };
  }

  /* sincroniza o usuário atual usando os ganchos do app.js */
  function novoSyncToken() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  async function sincronizar(opcoes) {
    opcoes = opcoes || {};
    if (sincronizando) return { acao: 'ocupado' };
    const ctx = global.NVDriveContexto && global.NVDriveContexto();
    if (!ctx) throw new Error('Entre na sua conta antes de sincronizar.');
    sincronizando = true;
    try {
      await conectar(!!opcoes.interativo);
      const nome = await nomeArquivo(ctx.email);
      let arq = await acharArquivo(nome);
      let remoto = arq ? await baixarArquivo(arq.id) : null;
      let revRemota = remoto && remoto.sync ? (remoto.sync.revision || 0) : (remoto ? 1 : 0);
      const tLocal = () => Date.parse(ctx.localUpdatedAt || 0) || 0;
      const tRemoto = () => Date.parse(remoto && remoto.sync && remoto.sync.updatedAt || 0) || 0;
      /* v52: upload anterior gravou no Drive mas a resposta caiu —
         remoto é do próprio aparelho/token e não há alteração mais
         nova aqui: só marca sincronizado, sem autoconflito. */
      if (remoto && remoto.sync && ctx.deviceId && remoto.sync.deviceId === ctx.deviceId &&
          ctx.ultimoSyncToken && remoto.sync.syncToken === ctx.ultimoSyncToken &&
          revRemota > ctx.baseRevision && (!ctx.dirty || tLocal() <= tRemoto())) {
        ctx.marcarSincronizado(revRemota, arq.id);
        return { acao: 'nada', revision: revRemota, autoconflitoEvitado: true };
      }
      let acao = decidir({ dirty: ctx.dirty, baseRevision: ctx.baseRevision }, remoto ? { revision: revRemota } : null);
      if (opcoes.forcarEnvio) acao = 'enviar';
      if (opcoes.forcarBaixar && remoto) acao = 'baixar';
      let merge = null;
      const resolverConflito = () => {
        // Marco: vale a última alteração, com aviso, backup da versão
        // perdedora e merge seguro de vendas/movimentações (v52).
        const vencedor = tLocal() >= tRemoto() ? 'aparelho' : 'drive';
        if (ctx.guardarBackupConflito) ctx.guardarBackupConflito(vencedor === 'drive' ? ctx.montarPayload(ctx.baseRevision) : remoto, vencedor);
        if (ctx.mesclarConflito) merge = ctx.mesclarConflito(vencedor, remoto);
        if (global.NVDriveAvisoConflito) global.NVDriveAvisoConflito(vencedor, remoto, merge);
        opcoes._conflitoResolvido = vencedor;
        return vencedor === 'drive' ? 'baixar' : 'enviar';
      };
      if (acao === 'conflito') acao = resolverConflito();
      if (acao === 'baixar') {
        ctx.aplicarRemoto(remoto, revRemota, arq.id);
        return { acao: 'baixou', revision: revRemota, conflito: opcoes._conflitoResolvido || null, merge };
      }
      if (acao === 'enviar') {
        for (let tentativa = 0; tentativa < 2; tentativa++) {
          const novaRev = Math.max(ctx.baseRevision, revRemota) + 1;
          const tokenUpload = novoSyncToken();
          const dados = ctx.montarPayload(novaRev, tokenUpload);
          try {
            /* trava otimista: rechecagem antes do PATCH */
            if (arq && tentativa === 0) {
              const conferido = await acharArquivo(nome);
              if (arquivoDriveMudou(arq, conferido)) {
                const e = new Error('Arquivo do Drive mudou durante a sincronização.');
                e.codigo = 'drive-412'; e.status = 412;
                throw e;
              }
              arq = conferido || arq;
            }
            const id = await enviarArquivo(nome, arq && arq.id, dados, null, null,
              { ifMatch: (arq && (arq.etag || etagsPorId[arq.id])) || null });
            ctx.marcarSincronizado(novaRev, id);
            return { acao: 'enviou', revision: novaRev, conflito: opcoes._conflitoResolvido || null, merge };
          } catch (e) {
            if (!ehConflito412(e) || tentativa === 1) throw e;
            /* 412/mudou no meio: relê o remoto e resolve como conflito
               (merge + backup), nunca sobrescreve no escuro. */
            arq = await acharArquivo(nome);
            remoto = arq ? await baixarArquivo(arq.id) : null;
            revRemota = remoto && remoto.sync ? (remoto.sync.revision || 0) : (remoto ? 1 : 0);
            if (!remoto) continue;
            acao = resolverConflito();
            if (acao === 'baixar') {
              ctx.aplicarRemoto(remoto, revRemota, arq.id);
              return { acao: 'baixou', revision: revRemota, conflito: opcoes._conflitoResolvido || null, merge };
            }
          }
        }
        throw new Error('Conflito de sincronização repetido: nada foi sobrescrito. Tente sincronizar de novo.');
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

  const apiPublica = { ESCOPO, ESCOPO_LOGIN, clientId, definirClientId, configurado, conectado, conectar, entrarComGoogle, desconectar, sincronizar, agendarAuto, decidir, nomeArquivo, nomeBackup, dataDoNomeBackup, backupsParaApagar, listarBackups, backupDiario, criarBackupSeguranca, baixarBackup, ativarPastaBackup, temEscopoBackup, nomeBackupVisivel, nomeUnicoBackup, horaLocalHHMM, PASTA_BACKUP, ESCOPO_BACKUP, baixarPorEmail, nomeFotoDrive, baixarFoto, cabecalhosEnvio, arquivoDriveMudou, ehConflito412, novoSyncToken };
  global.NVDrive = apiPublica;
  if (typeof module !== 'undefined' && module.exports) module.exports = apiPublica;
})(typeof window !== 'undefined' ? window : globalThis);
