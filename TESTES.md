# Relatório de testes — NVPrint3d Comercial (standalone)

Data: 2026-12-08. Pasta: `~/workspace/nvprint3d-comercial-standalone/`.

## Como foi testado

Não havia navegador (Chromium/Playwright) disponível neste ambiente, então os
testes foram executados de duas formas:

1. **Teste funcional automatizado** do `app.js` real, com um harness Node
   (`/tmp/teste-app.js`, não incluído na pasta do app) que carrega o arquivo
   com um DOM mínimo e executa os fluxos principais de ponta a ponta.
2. **Verificação estática e de publicação**: `node --check app.js`, checagem de
   que todos os IDs usados no JS existem no HTML e servidor HTTP local
   (`python3 -m http.server`) com todos os arquivos respondendo HTTP 200.

## Resultado: 13/13 testes passaram

| # | Teste | Resultado |
|---|-------|-----------|
| 1 | Criar conta do dono | PASS |
| 2 | Login do dono e abertura da tela do app | PASS |
| 3 | Cadastrar cliente | PASS |
| 4 | Precificação PLA 100 g / 4 h com montagem = R$ 70,00 | PASS |
| 5 | Precificação PETG 250 g / 10 h sem montagem = R$ 115,00 | PASS |
| 6 | Cadastro de produto 3D + venda baixa estoque (5→4) + relatório total R$ 70,00 | PASS |
| 7 | Excluir venda devolve o estoque | PASS |
| 8 | Isolamento de dados: cliente B não vê produtos/vendas do dono | PASS |
| 9 | Senha errada é recusada | PASS |
| 10 | Plano mensal ativa com vencimento +30 dias | PASS |
| 11 | Backup JSON (exportar/restaurar) com produtos, vendas e ajustes | PASS |
| 12 | Busca por código inexistente oferece cadastro | PASS |
| 13 | Cliente bloqueado não consegue entrar | PASS |

Verificação estática: todos os arquivos servem HTTP 200
(`index.html`, `app.js`, `styles.css`, `manifest.json`, `sw.js`, `icon.svg`).
Os únicos IDs "ausentes" no HTML (`btnAbrirProdutoCodigo`, `btnCadastrarCodigo`)
são criados dinamicamente pelo próprio JS ao exibir o resultado do código de
barras — não é erro.

## Correção feita durante os testes

- **Contratação de plano**: antes, clicar em "Contratar" ativava o plano na
  hora mesmo com link de pagamento configurado. Corrigido: com link configurado,
  o app só abre o pagamento e **o plano só é ativado pelo dono** após confirmar
  o pagamento; sem link, registra a escolha e orienta combinar com o
  administrador.

## Não foi possível testar neste ambiente (requer celular/navegador real)

- Abertura da câmera de verdade (leitura de código de barras e fotos) — o
  código usa `getUserMedia` + API nativa `BarcodeDetector` (Chrome/Android).
- Instalação do PWA ("Adicionar à tela inicial") e funcionamento offline via
  service worker.
- Importação real de XML de NF-e e de backup JSON (a lógica de leitura existe;
  só o seletor de arquivo não foi exercido).
- Busca por foto com imagens reais (a comparação por histograma de cores existe;
  a precisão depende das fotos).

Recomenda-se que o Marco teste esses pontos no celular antes de vender o app.
