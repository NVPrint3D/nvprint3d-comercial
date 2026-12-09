# NVPrint3d Comercial — versão independente (PWA estático)

Versão para venda do app NVPrint3d, **sem depender do Muse**. É um site estático
(PWA): abre direto no navegador do celular ou do PC, funciona offline depois da
primeira visita e pode ser instalado na tela inicial.

O app pessoal do Marco (NVPrint3d App, dentro do Muse) **não foi alterado** —
esta é uma pasta separada, com código próprio.

## O que o app faz

- **Login por e-mail e senha por cliente** — cada cliente só vê os próprios
  produtos, vendas e relatórios. Dados salvos localmente no navegador
  (localStorage) nesta versão standalone.
- **Catálogo** — produtos de impressão 3D e "Outros produtos", até **10 fotos**
  por produto (câmera ou galeria), foto principal com estrela, código de barras.
- **Precificação** — PLA R$ 120/kg, PETG R$ 80/kg, máquina R$ 5/h, montagem
  R$ 10, margem 1,5x, perda 15%, embalagem R$ 1,50 (tudo editável em Ajustes),
  com preço arredondado para R$ 5,00.
- **Relatórios** — vendas por período, total, ticket médio, quebra por feira/canal
  e registro de vendas com baixa de estoque (excluir uma venda devolve o estoque).
- **Busca por foto** — compara a foto com as fotos do catálogo e mostra os mais
  parecidos, com porcentagem de similaridade.
- **Identificar pela foto** — lê o código de barras da embalagem quando legível
  (API nativa `BarcodeDetector`, no Chrome/Android) e abre o cadastro
  pré-preenchido como "Outros produtos".
- **Código de barras** — leitura pela câmera (quando o navegador suporta) ou
  digitação manual, com busca no catálogo.
- **Nota fiscal (XML)** — importa o XML da NF-e e pré-preenche o cadastro com
  nome, código de barras, quantidade e fornecedor.
- **Painel do dono** — cadastrar clientes, bloquear/liberar acesso, redefinir
  senhas, ver produtos, vendas e último acesso de cada cliente.
- **Servidor de armazenamento** — escolha entre "Nuvem do app (local)" e
  "Google Drive (arquivo de backup JSON)", com botão **Migrar dados** entre
  eles (com confirmação, sem apagar a origem) e exportação/restauração de backup.
- **Planos** — Mensal R$ 29,90, Trimestral R$ 79,90, Anual R$ 289,90, com botão
  de contratar. O pagamento é um link a configurar pelo dono em
  Ajustes → Pagamento dos planos (ex.: link da InfinitePay). Sem link
  configurado, o app orienta o cliente a combinar direto com o administrador.
  Nenhuma integração de pagamento foi embutida.

## Como publicar no GitHub Pages (grátis)

1. Crie um repositório no GitHub (ex.: `nvprint3d-comercial`).
2. Envie **todos os arquivos desta pasta** para o repositório
   (`index.html`, `app.js`, `styles.css`, `manifest.json`, `sw.js`,
   `icon.svg`, `README.md`).
3. No GitHub, vá em **Settings → Pages** e, em "Build and deployment",
   escolha **Deploy from a branch**, branch `main` e pasta **/(root)**.
4. Salve. Em alguns minutos o app estará no ar em
   `https://SEU-USUARIO.github.io/nvprint3d-comercial/`.
5. No celular, abra esse endereço no navegador e toque em
   **⋮ → "Adicionar à tela inicial"** (ou "Instalar app") para instalar.

> Alternativa sem GitHub: os mesmos arquivos funcionam em qualquer hospedagem
> estática gratuita (Netlify Drop, Vercel, Cloudflare Pages) — basta enviar a
> pasta. Para testar localmente: `python3 -m http.server` dentro da pasta e
> abrir `http://localhost:8000`.

## Primeiro uso

1. Abra o app. Na primeira vez, crie a **conta do dono** (link na tela de login).
2. O dono entra e cadastra os clientes na aba **Clientes**.
3. Cada cliente entra com o próprio e-mail e senha e usa só os dados dele.

## Limites desta versão standalone

- Os dados vivem no navegador de cada aparelho (localStorage). Se limpar os
  dados do navegador, os dados se perdem — por isso existe o backup em JSON.
  Use **Ajustes → Baixar backup** com frequência e guarde o arquivo no
  Google Drive.
- A "nuvem do app" nesta versão é o armazenamento local do navegador; o
  Google Drive funciona via arquivo de backup (exportar/importar), não por
  sincronização automática.
- A identificação de produto pela foto lê código de barras quando legível e
  usa o nome do arquivo como sugestão; não há leitura de texto da embalagem
  (OCR) nesta versão.
- O bloqueio por plano vencido é manual: o dono bloqueia o cliente no painel.

## Testes

Ver `TESTES.md` com o relatório dos testes executados.
