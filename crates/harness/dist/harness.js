// Teste automatizado do <video> do WebView2 contra o proxy local.
(async () => {
  const { invoke } = window.__TAURI__.core;
  const out = document.getElementById("log");
  const v = document.getElementById("v");
  const now = () => performance.now();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = (m) => { out.textContent += m + "\n"; invoke("harness_log", { msg: m }); };
  const res = { userAgent: navigator.userAgent, origin: location.origin, events: {} };

  const mediaError = () => v.error ? { code: v.error.code, message: v.error.message } : null;
  // Espera um evento do <video> (ou condição já satisfeita) com timeout.
  const waitFor = (ev, ms = 15000, already = () => false) => new Promise((resolve, reject) => {
    if (already()) return resolve("já");
    const t = setTimeout(() => { cleanup(); reject(new Error(`timeout aguardando ${ev}`)); }, ms);
    const ok = () => { cleanup(); resolve(ev); };
    const bad = () => { cleanup(); reject(new Error(`erro de mídia: ${JSON.stringify(mediaError())}`)); };
    const cleanup = () => { clearTimeout(t); v.removeEventListener(ev, ok); v.removeEventListener("error", bad); };
    v.addEventListener(ev, ok); v.addEventListener("error", bad);
  });
  let waiting = 0;
  v.addEventListener("waiting", () => waiting++);
  const stats = async () => (await (await fetch(cfg.statsUrl)).json()).stats;
  const aheadSec = () => {
    for (let i = 0; i < v.buffered.length; i++)
      if (v.buffered.start(i) <= v.currentTime + 0.1 && v.buffered.end(i) >= v.currentTime)
        return v.buffered.end(i) - v.currentTime;
    return 0;
  };

  const cfg = await invoke("harness_config");
  res.config = cfg;
  try {
    // Tamanho do arquivo (HEAD pelo proxy) — CSP connect-src + CORS
    const head = await fetch(cfg.videoUrl, { method: "HEAD" });
    res.size = Number(head.headers.get("content-length"));
    res.contentType = head.headers.get("content-type");
    log(`HEAD ${head.status} ${res.contentType} ${(res.size / 1048576).toFixed(1)} MB`);

    // 1) Início
    let t0 = now();
    v.src = cfg.videoUrl;
    await waitFor("loadedmetadata");
    res.metadata_ms = Math.round(now() - t0);
    await waitFor("canplay", 15000, () => v.readyState >= 3);
    res.canplay_ms = Math.round(now() - t0);
    await v.play();
    await waitFor("playing", 15000, () => !v.paused && v.readyState >= 3);
    res.playing_ms = Math.round(now() - t0);
    res.duration_s = v.duration;
    res.resolution = `${v.videoWidth}x${v.videoHeight}`;
    res.bitrate_mbps = res.size * 8 / v.duration / 1e6;
    log(`início: metadata ${res.metadata_ms} ms, canplay ${res.canplay_ms} ms, tocando ${res.playing_ms} ms — ${res.resolution}, ${v.duration.toFixed(0)} s`);
    await sleep(1500);
    res.decoded_frames_start = v.getVideoPlaybackQuality?.().totalVideoFrames ?? null;

    // 2) Seeks aleatórios (tocando)
    res.seeks = [];
    for (let i = 0; i < cfg.seeks; i++) {
      const target = v.duration * (0.05 + 0.9 * Math.random());
      const t = now();
      v.currentTime = target;
      await waitFor("seeked", 20000);
      const seeked = now() - t;
      await waitFor("canplay", 20000, () => v.readyState >= 3);
      const ready = now() - t;
      res.seeks.push({ target_s: Math.round(target), seeked_ms: Math.round(seeked), ready_ms: Math.round(ready) });
      log(`seek ${i + 1}: ${Math.round(target)} s → seeked ${Math.round(seeked)} ms, pronto ${Math.round(ready)} ms`);
      await sleep(700);
    }
    const readys = res.seeks.map((s) => s.ready_ms).sort((a, b) => a - b);
    res.seek_ready_median_ms = readys[Math.floor(readys.length / 2)];
    res.seek_ready_max_ms = readys[readys.length - 1];

    // 3) Consumo: tocar acelerado e comparar bytes baixados com o conteúdo assistido
    v.pause();
    v.currentTime = v.duration * 0.1;
    await waitFor("seeked", 20000);
    await sleep(3000); // deixa o buffer inicial estabilizar
    const s0 = await stats();
    const ct0 = v.currentTime;
    const ahead0 = aheadSec();
    waiting = 0;
    v.playbackRate = cfg.rate;
    await v.play();
    await sleep(cfg.playSeconds * 1000);
    v.pause();
    const ct1 = v.currentTime;
    const ahead1 = aheadSec();
    await sleep(3000);
    const s1 = await stats();
    const bps = res.size / v.duration;
    const watched = ct1 - ct0;
    const up = s1.upstream_bytes - s0.upstream_bytes;
    // Esperado: o que foi assistido + o crescimento do buffer à frente.
    const expected = (watched + Math.max(0, ahead1 - ahead0)) * bps;
    res.consumption = {
      rate: cfg.rate, watched_s: +watched.toFixed(1), stalls: waiting,
      buffer_ahead_s_before: +ahead0.toFixed(1), buffer_ahead_s_after: +ahead1.toFixed(1),
      downloaded_mb: +(up / 1048576).toFixed(1), expected_mb: +(expected / 1048576).toFixed(1),
      file_mb: +(res.size / 1048576).toFixed(1),
      ratio: +(up / Math.max(expected, 1)).toFixed(2),
      upstream_after_pause_check: null,
    };
    // Depois de pausar, o player não deve continuar baixando indefinidamente.
    await sleep(4000);
    const s2 = await stats();
    res.consumption.upstream_after_pause_mb = +((s2.upstream_bytes - s1.upstream_bytes) / 1048576).toFixed(1);
    res.consumption.buffer_ahead_after_pause_s = +aheadSec().toFixed(1);
    log(`consumo: assistido ${watched.toFixed(0)} s (${cfg.rate}x), baixado ${res.consumption.downloaded_mb} MB, esperado ~${res.consumption.expected_mb} MB, travadas ${waiting}`);
    log(`após pausar: +${res.consumption.upstream_after_pause_mb} MB, buffer à frente ${res.consumption.buffer_ahead_after_pause_s} s`);

    res.audio_decoded_bytes = v.webkitAudioDecodedByteCount ?? null;
    res.video_decoded_bytes = v.webkitVideoDecodedByteCount ?? null;
    res.audio_tracks = v.audioTracks ? v.audioTracks.length : null;
    log(`decodificado: áudio ${res.audio_decoded_bytes} bytes, vídeo ${res.video_decoded_bytes} bytes`);
    const q = v.getVideoPlaybackQuality?.();
    res.playback_quality = q ? { total: q.totalVideoFrames, dropped: q.droppedVideoFrames } : null;
    res.final_stats = s2;
    res.ok = true;
  } catch (e) {
    res.ok = false;
    res.error = String(e);
    res.media_error = mediaError();
    log("FALHA: " + e);
  }
  await invoke("harness_done", { results: res });
})();
