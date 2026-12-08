# LiveFlow – TikTok Live Assistant

LiveFlow é uma extensão para Google Chrome (Manifest V3) que funciona como uma **central de controle para lives no TikTok Shop**. Com ela você:

- organiza **vídeos de demonstração**, **áudios de apresentação** e **produtos**;
- monta **filas e playlists** que tocam sozinhas;
- controla em tempo real o que aparece no **OBS**, que faz a transmissão para o TikTok.

Os arquivos ficam **somente no seu computador**. A extensão não pede senha do TikTok e não usa APIs privadas.

---

## 1. Arquitetura e comunicação entre os componentes

### O problema

O OBS exibe páginas web com a fonte **Navegador** (*Browser Source*), que usa um navegador embutido (CEF) separado do Chrome. Essa fonte **não consegue abrir páginas `chrome-extension://`** e não enxerga o armazenamento da extensão (IndexedDB). Por isso a extensão sozinha não consegue entregar vídeo ao OBS. É preciso uma URL `http://` local.

### A solução: extensão + LiveFlow Bridge (Node.js local)

```
┌──────────────────────── Google Chrome ────────────────────────┐
│                                                                │
│  Painel LiveFlow (aba/janela da extensão)                      │
│  ├─ React UI: Dashboard, Produtos, Vídeos, Áudios, Playlists,  │
│  │            Painel da Live, Configurações                    │
│  ├─ IndexedDB: metadados + arquivos (Blobs) — persistente      │
│  └─ Motor de reprodução (fila, playlists, intervalo, loop…)    │
│        │  BroadcastChannel               │ WebSocket + HTTP    │
│        ▼                                 │ (127.0.0.1)         │
│  Janela de saída (opcional)              │                     │
│  chrome-extension://…/output.html        │                     │
└──────────────────────────────────────────┼─────────────────────┘
                                           ▼
                        ┌────────── LiveFlow Bridge (Node.js) ──────────┐
                        │  http://127.0.0.1:17890                        │
                        │  • /ws          comandos ⇄ eventos (tempo real)│
                        │  • /api/media   recebe cópia local da mídia    │
                        │  • /media/:id   entrega a mídia (com Range)    │
                        │  • /output      página de saída                │
                        │  Arquivos em ~/.liveflow/media                 │
                        └───────────────────────┬────────────────────────┘
                                                ▼
                        ┌──────────────────── OBS ───────────────────────┐
                        │ Fonte "Navegador": http://127.0.0.1:17890/output│
                        │ 1080×1920 (9:16) → transmissão para o TikTok    │
                        └─────────────────────────────────────────────────┘
```

**Fluxo de uma troca de produto:**

1. No Painel da Live, você clica em **No ar** em "Vestido vermelho".
2. O **motor** monta o item (vídeo + áudio, volumes, loop, nome e preço) e envia `load` para todas as saídas.
3. O **Bridge** garante que os arquivos já foram copiados para a pasta local dele. A cópia roda em segundo plano assim que você envia um arquivo, então normalmente já estão lá. Depois ele repassa o comando pelo WebSocket.
4. A **página de saída no OBS** pré-carrega o vídeo e o áudio num buffer reserva. Quando os dois estão prontos, ela troca **sem tela preta** e inicia os dois **no mesmo instante**. Se vídeo e áudio se afastarem mais de 0,25 s, ela corrige.
5. A saída devolve eventos (`progress`, `finished`, `error`) para o motor. Ele atualiza o painel e, quando o conteúdo termina, avança a fila respeitando o intervalo, a repetição e o modo aleatório.

**Pontos de robustez para lives longas:**

| Situação | Comportamento |
|---|---|
| OBS recarrega a fonte (ex.: ao ativar a cena) | A saída reconecta e recebe o item atual **na mesma posição** |
| Bridge reinicia | Extensão e saída reconectam sozinhas (backoff exponencial) |
| Duas abas do painel abertas | Só uma executa o motor (eleição por *Web Locks*); as outras viram controles remotos |
| Aba do painel fechada/recarregada | Outra aba assume, ou a mesma restaura fila e estado salvos no IndexedDB |
| Vídeo com codec não suportado | Mensagem de erro no painel; avança sozinho (configurável) |
| Várias saídas (OBS + janela) | Eventos de fim duplicados são ignorados |
| Navegador bloqueia som automático (janela) | Vídeo continua mudo e aparece aviso "clique para liberar o áudio" |

**Por que o motor não roda no service worker?** No MV3, o service worker é encerrado quando fica ocioso, o que não serve para lives de horas. O motor roda na página do painel, que fica aberta durante a live.

**Alternativa sem Bridge:** abra a **Janela de saída** da extensão e capture-a no OBS com **Captura de janela**. A comunicação é por `BroadcastChannel` e a mídia é lida direto do IndexedDB.

---

## 2. Instalação

### Requisitos

- Google Chrome 116 ou mais novo (ou Edge/Brave baseados em Chromium)
- [Node.js](https://nodejs.org) 18 ou mais novo (para o Bridge)
- OBS Studio 28 ou mais novo

### 2.1 Extensão no Chrome (modo desenvolvedor)

A pasta `extension/dist` já vem compilada.

1. Abra `chrome://extensions`.
2. Ative **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** e selecione a pasta **`liveflow/extension/dist`**.
4. Fixe o ícone do LiveFlow na barra. O painel abre sozinho na primeira instalação.

Para recompilar depois de alterar o código:

```bash
cd liveflow/extension
npm install
npm run build        # gera extension/dist
npm test             # testes do motor de reprodução
```

Depois de recompilar, clique em ⟳ (recarregar) no card da extensão em `chrome://extensions`.

### 2.2 LiveFlow Bridge

```bash
cd liveflow/bridge
npm install          # só na primeira vez
npm start
```

No Windows, você também pode dar dois cliques em `bridge/iniciar-windows.bat`. No macOS, use `bridge/iniciar-mac-linux.command`.

Deixe essa janela aberta durante a live. O terminal mostra:

```
  ▶ LiveFlow Bridge v1.0.0
  Browser Source OBS  http://127.0.0.1:17890/output
```

Em **Configurações** do LiveFlow, o Bridge deve aparecer como **Conectado**. Se a porta 17890 estiver ocupada, use `LIVEFLOW_PORT=17891 npm start` e ajuste o endereço em Configurações.

### 2.3 Configurar o OBS

1. **Configurações › Vídeo**: Resolução base e de saída **1080×1920** (ou a resolução escolhida em Configurações do LiveFlow).
2. Na cena: **+ › Navegador**
   - URL: `http://127.0.0.1:17890/output`
   - Largura `1080`, Altura `1920`
   - ✅ **Controlar áudio via OBS**: o som do vídeo e do áudio entra no mixer do OBS.
   - ⬜ Desmarque "Desligar fonte quando não estiver visível".
3. No LiveFlow, o Dashboard deve mostrar **OBS conectado**.
4. Transmita para o TikTok pelo OBS como você já faz (chave de transmissão do TikTok / LIVE Studio).

> O botão **URL do OBS** no Painel da Live copia o endereço.

---

## 3. Como usar

1. **Biblioteca de vídeos**: arraste os vídeos. Recomendado: MP4 (H.264/AAC) ou WebM (VP9/Opus). MOV funciona se usar H.264. Você pode renomear, definir categoria, produto, loop, volume do som original e o que acontece ao terminar (avançar, congelar ou parar).
2. **Biblioteca de áudios**: envie as apresentações gravadas (MP3, WAV, M4A, OGG…). Cada áudio tem volume, **Auto** (inicia sozinho), **Repetir** e **Com vídeo** (sincronizado).
3. **Produtos**: nome, foto, preço, descrição, categoria, vídeo, áudio, observações e ativo/inativo. Também dá para enviar o vídeo e o áudio direto do formulário.
4. **Playlists**: ex.: *LIVE DE MODA*. Adicione produtos ou pares vídeo + áudio e configure aleatório, repetição e intervalo.
5. **Painel da Live**:
   - PLAY/PAUSE, STOP, ANTERIOR, PRÓXIMO, REINICIAR, Loop do item, Vídeo + Áudio, volume e mudo
   - Fila: automático, repetir, aleatório, intervalo, reordenar, remover, carregar playlist
   - Lado direito: busque e clique em **No ar** para interromper e trocar de produto na hora
   - O painel pode ser aberto numa **janela separada** (botão "Abrir em janela")

**Atalhos de teclado no Painel da Live:**

| Tecla | Ação |
|---|---|
| Espaço | Play/Pause |
| → ou N | Próximo |
| ← ou P | Anterior |
| R | Reiniciar |
| S | Stop |
| L | Loop do item |
| M | Mudo |
| ↑ / ↓ | Volume |
| 1–9 | Tocar item da fila |

**Regra de término de um item:** o item termina quando **todas as faixas sem loop** acabam.

- Vídeo em loop + áudio sem loop: o vídeo repete por baixo e o item termina quando a apresentação acaba.
- Os dois em loop: o item fica no ar até você trocar.

---

## 4. Armazenamento e segurança

- Vídeos, áudios e capas ficam no **IndexedDB** da extensão, que tem permissão `unlimitedStorage`. Eles continuam salvos depois de fechar o navegador.
- O Bridge guarda uma cópia em `~/.liveflow/media` (configurável com `LIVEFLOW_DATA`) e escuta **apenas em 127.0.0.1**. Arquivos que você apaga na extensão também são removidos do Bridge na próxima sincronização.
- O Bridge só aceita alterações vindas da extensão (origem `chrome-extension://`). Sites comuns são bloqueados.
- Toda exclusão pede confirmação (desligável em Configurações).
- Nenhum dado vai para servidores externos e nenhuma senha é armazenada.

> ⚠️ Remover a extensão do Chrome apaga a biblioteca local.

---

## 5. Estrutura do projeto

```
liveflow/
├── extension/                 # Extensão Chrome (React + TS + Vite + Tailwind)
│   ├── public/manifest.json   # Manifest V3
│   ├── app.html / popup.html / output.html
│   ├── src/
│   │   ├── background.ts      # service worker (abre/foca páginas)
│   │   ├── shared/            # tipos, IndexedDB, biblioteca, protocolo, utilitários
│   │   ├── engine/            # motor de reprodução, transportes, eleição de líder (+ testes)
│   │   ├── output/            # player da página de saída (OBS/janela)
│   │   ├── app/               # painel React (páginas e componentes)
│   │   └── popup/             # popup da extensão
│   ├── scripts/make-icons.mjs # gera os ícones PNG
│   └── dist/                  # build pronto para "Carregar sem compactação"
├── bridge/                    # LiveFlow Bridge (Node.js + ws)
│   ├── server.js
│   └── test/bridge.test.js
└── e2e/smoke.cjs              # teste ponta a ponta (Playwright + extensão + Bridge)
```

### Testes

```bash
cd extension && npm test                 # 13 testes do motor (fila, playlists, loop, erros…)
cd bridge && npm test                    # upload/Range/segurança/retransmissão/reconexão
node e2e/smoke.cjs <pasta-de-midias>     # fluxo completo no Chromium (requer Playwright)
```

---

## 6. Solução de problemas

| Problema | Solução |
|---|---|
| "Bridge offline" | Verifique se o terminal do Bridge está aberto. Clique em **Reconectar** em Configurações. |
| OBS não mostra nada | Confira a URL `/output`, use **Atualizar a página** nas propriedades da fonte e veja se o Dashboard indica "OBS conectado". |
| Sem som no OBS | Marque **Controlar áudio via OBS** na fonte e confira o mixer. Verifique o volume e o mudo no Painel da Live. |
| "Codec não suportado" | Converta para MP4 H.264/AAC ou WebM VP9. Exemplo: `ffmpeg -i entrada.mov -c:v libx264 -c:a aac saida.mp4` |
| Janela de saída sem áudio | Clique uma vez na janela (política de autoplay do navegador). |
| Primeiro uso após enviar vídeos grandes | Aguarde "Copiando mídia para o Bridge… x/y" terminar no Painel da Live. |
