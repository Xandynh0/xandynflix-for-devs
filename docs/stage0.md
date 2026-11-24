# Etapa 0 — Validação de streaming do Google Drive

Objetivo: provar, antes de qualquer interface, que dá para assistir aos vídeos direto do
Drive no player integrado (WebView2), com seek, sem baixar arquivos inteiros e com cache
limitado.

## Componentes

| Caminho | O que é |
|---|---|
| `crates/core` | Núcleo reutilizável: OAuth (PKCE + Gerenciador de Credenciais), cliente Drive com retry, varredura recursiva, inspeção de formatos por Range, cache em blocos LRU, proxy de streaming |
| `crates/stage0` | CLI de validação: `login`, `folders`, `scan`, `bench`, `probe-local`, `serve` |
| `crates/harness` | Janela Tauri mínima com `<video>` automatizado (mesma CSP do app final) |

## 1. Configurar o acesso ao Google (uma vez, gratuito)

1. <https://console.cloud.google.com/> → criar projeto **estudos-app**.
2. **APIs e serviços → Biblioteca → Google Drive API → Ativar.**
3. **Google Auth Platform**:
   - *Branding*: nome "Estudos", e-mail de suporte = seu e-mail.
   - *Público-alvo*: **Externo** → adicione seu e-mail como usuário de teste →
     **Publicar app** (status "Em produção"). Sem isso o login expira a cada 7 dias.
     Não é preciso enviar para verificação: o Google mostrará "app não verificado" no
     primeiro login → *Avançado → Acessar Estudos*.
   - *Acesso a dados*: adicionar o escopo `.../auth/drive.readonly`.
   - *Clientes* → **Criar cliente → App para computador (Desktop app)** → baixar o JSON.
4. Salvar o JSON como `%APPDATA%\estudos-app\client_secret.json`.

O JSON identifica o app (não é a sua senha). O refresh token fica no Gerenciador de
Credenciais do Windows (`estudos-app / google-refresh-token`); o access token nunca sai
do processo Rust.

## 2. Rodar a validação

```powershell
cd ~/Documents/estudos-app
cargo run -p stage0 -- login                       # abre o navegador
cargo run -p stage0 -- folders                     # lista pastas da raiz com IDs
cargo run -p stage0 -- scan --folder <ID> [--folder <ID2>]   # relatório de formatos
cargo run -p stage0 -- bench --file <ID>           # testes de streaming (rede real)
cargo run -p harness -- --file <ID>                # player WebView2 com Drive real
```

Saídas em `stage0-out/` (`scan-report.md`, `scan.json`, `bench-*.json`, `webview-*.json`).

## 3. Resultados até agora (sem Google — simulador local da API)

O simulador serve arquivos do disco com a mesma semântica de `files.get` / `alt=media` +
Range. Valida o pipeline completo; **não** mede a latência do Google.

### Proxy (testes automatizados, `cargo test -p estudos-core`)
- Bytes idênticos ao original em leituras que misturam cache e rede, sufixos, sem Range, 416.
- Queda simulada no meio do download → retomada transparente, bytes exatos.
- Limite de cache respeitado em disco (bug encontrado e corrigido: abandono no meio
  de uma gravação deixava bloco órfão fora da contabilidade).
- Abandono após 1 MB → 1,5 MB lidos da origem; nada continua baixando.

### Player WebView2 158 (harness)

| Arquivo | Início (tocando) | Seeks prontos | Consumo | Após pausar |
|---|---|---|---|---|
| MP4 de curso (H.264/AAC, 105 MB, 20 min) | 230 ms | 14–108 ms | 80 s assistidos → 7,3 MB (esperado ~8 MB) | +0 MB |
| MKV H.264 + E-AC3 (amostra local) | 568 ms | 62–106 ms | proporcional | +0 MB — **áudio 0 bytes (mudo, sem erro)** |
| MKV H.264 + E-AC3 + AAC (2 amostras locais) | 204–244 ms | 22–111 ms | proporcional | +0 MB — áudio OK (Chromium escolhe a faixa AAC) |

### Conclusões técnicas
- `<video>` → proxy 127.0.0.1 funciona sob a CSP de produção do Tauri (`media-src http://127.0.0.1:*`).
- O Chromium faz Range aberto + abandono em cada seek; o proxy cancela a origem corretamente.
- **MKV H.264/VP9/AV1 toca nativamente no WebView2 atual** — remux só é necessário em casos
  específicos. Áudio E-AC3/AC-3/DTS sem faixa alternativa = vídeo mudo silencioso; o
  inspetor de formatos marca esses casos como `transcode_audio`.
- Seleção de faixa de áudio (idioma) exigirá habilitar `AudioVideoTracks` no WebView2 —
  irrelevante para cursos, anotado para o futuro.

## 4. Resultados com o Google Drive real (24/11/2026) — Etapa 0 CONCLUÍDA

Fonte: somente a pasta de cursos selecionada pelo usuário (demais pastas do Drive não são lidas).

### Biblioteca (`stage0 scan`)
- 81 cursos, 505 pastas, **1.613 vídeos — 74,9 GB**, todos **MP4 H.264/AAC com moov no início**
  → 100% reprodução nativa no WebView2. Nenhum arquivo bloqueado, compactado ou atalho.
- Estrutura uniforme: `Curso/Mod NN - Título/N.N - Aula.mp4` (ou `NN.NN.NN - Aula.mp4`).
- Uma pasta auxiliar contém só um `.txt` — a heurística deve ignorar pastas sem mídia.
- Varredura completa com inspeção de codecs: 17 min (única vez); sem inspeção, segundos.

### Streaming (`stage0 bench`, vídeo de 376 MB, 29 min, 1,8 Mbps)

| Teste | Meta | Medido |
|---|---|---|
| Início (cache frio) | < 2 s | 1,1–1,2 s |
| Reabertura (cache) | < 200 ms | 4 ms, 0 bytes do Drive |
| Seek (mediana) | < 1,5 s | 0,89–0,99 s (máx 1,12 s) |
| Parar ao abandonar | 0 bytes | 0 bytes; ~1 MB de sobra por seek |
| Consumo | ≤ assistido + 8 MB | 128,9 MB assistidos → 130,1 MB baixados (vazão ~46x tempo real) |
| Limite de cache | ≤ 32 MB | 32,0 MB; limpar = 0 |
| Token expirado | renova e continua | 401 → renovação → 206 em 1,9 s |
| Segurança do proxy | 404 | 404 / 404 |

### Player WebView2 com Drive real (harness)
- Tocando em **811 ms**; 8 seeks prontos em 13–1.023 ms; 0 travadas em 4x.
- 120 s assistidos → 35,1 MB baixados (esperado ~40,8 MB); após pausar: +0 MB.
- Áudio e vídeo decodificados.

### Decisões confirmadas para a Etapa 1
- Proxy local 127.0.0.1 + cache LRU em blocos de 2 MB (padrão 2 GB) — aprovado na prática.
- ffmpeg **desnecessário** para esta biblioteca; o inspetor de formatos continua no sync
  para detectar casos futuros.
- A Drive API já fornece `durationMillis` de todos os vídeos → percentual de progresso
  disponível sem abrir o vídeo.
