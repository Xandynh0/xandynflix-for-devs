import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../../components/ui/Button";
import {
  AlertIcon,
  Back10Icon,
  ExitFullscreenIcon,
  Forward10Icon,
  FullscreenIcon,
  NextLessonIcon,
  PauseIcon,
  PlayIcon,
  PrevLessonIcon,
  VolumeIcon,
  VolumeLowIcon,
  VolumeMuteIcon,
} from "../../components/ui/icons";
import { Spinner } from "../../components/ui/Spinner";
import { formatClock } from "../../lib/format";
import { api, PLAYBACK_RATES, toAppError, type LessonContext, type PlayerPrefs, type PlayerSource, type RetryHint } from "../../lib/ipc";
import { useAuthStatus, useReconnect } from "../auth/useAuth";
import { emitPlaybackEvent, pos, toErrorCode } from "./playbackEvents";
import { usePulseReporter } from "./progressReporter";
import { resumePosition } from "../progress/progress";
import { useLessonProgress } from "../progress/useProgress";
import { Slider } from "./Slider";
import { usePlayerPrefs } from "./usePlayerPrefs";

/** Atraso antes de mostrar "carregando" (evita piscar em buscas rápidas). */
export const LOADING_DELAY_MS = 300;
/** Depois disso esperando dados, avisa que a conexão está lenta. */
export const SLOW_AFTER_MS = 15_000;
/** Sem mexer o mouse por este tempo, durante a reprodução, os controles somem. */
export const CONTROLS_HIDE_MS = 3_000;

/**
 * Recuperação automática (plano, seção 6): até 3 tentativas para falhas recuperáveis (rede,
 * Drive ocupado), com espera crescente; 1 reabertura quando o arquivo mudou; nenhuma para falhas
 * definitivas; sem tentativas cegas quando o trecho não está no cache e não há conexão.
 * O orçamento volta a 3 depois de 30 s de reprodução estável. Ajustável só nos testes.
 */
export const recoveryConfig = { maxAttempts: 3, delaysMs: [1_000, 3_000, 8_000], stableMs: 30_000, stallCheckMs: 4_000 };
/** Quanto tempo fica visível o aviso de trecho indisponível sem conexão. */
export const UNCACHED_NOTICE_MS = 4_000;

type PlayerError = { code: string; message: string; retry: RetryHint };

/** Códigos em que tentar de novo não resolve (decisão do usuário/biblioteca). */
const DEFINITIVE = new Set(["not_found", "auth", "signed_out", "forbidden", "unsupported", "no_root"]);

/** Fora do player, o teclado é do usuário: não interferir ao digitar em campos. */
export function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  if (t instanceof HTMLInputElement) return !["range", "checkbox", "radio", "button", "submit", "reset"].includes(t.type);
  return false;
}

function mediaErrorFallback(code: number | undefined): PlayerError {
  // 3 = decodificação, 4 = formato/fonte não suportados
  if (code === 3 || code === 4) return { code: "unsupported", message: "Este arquivo não pode ser reproduzido.", retry: "never" };
  return { code: "network", message: "Falha ao carregar o vídeo. Verifique a conexão.", retry: "auto" };
}

type Props = {
  lessonId: string;
  ctx: LessonContext;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
  onExitFullscreen: () => void;
  onBack: () => void;
  onNavigate: (lessonId: string) => void;
  onOpenSettings: () => void;
  /** Informações da abertura (só cache / versão diferente) para avisos fora do vídeo. */
  onSource?: (s: PlayerSource | null) => void;
};

export function VideoPlayer({ lessonId, ctx, fullscreen, onToggleFullscreen, onExitFullscreen, onBack, onNavigate, onOpenSettings, onSource }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const { prefs, persist } = usePlayerPrefs();
  const [attempt, setAttempt] = useState(0);
  const resumeAt = useRef(0);
  const source = useQuery({
    queryKey: ["player", "source", lessonId, attempt],
    queryFn: () => api.playerSource(lessonId),
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
  });

  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState<[number, number][]>([]);
  const [preview, setPreview] = useState<number | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [showLoading, setShowLoading] = useState(false);
  const [slow, setSlow] = useState(false);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<PlayerError | null>(null);
  const [needsGesture, setNeedsGesture] = useState(false);
  const [rateMenu, setRateMenu] = useState(false);
  const [idle, setIdle] = useState(false);
  const [controlsFocus, setControlsFocus] = useState(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---- recuperação ----
  const attempts = useRef(0); // tentativas automáticas usadas (orçamento)
  const reopenUsed = useRef(false); // reabertura por arquivo alterado já usada
  const scheduled = useRef<ReturnType<typeof setTimeout> | null>(null); // tentativa agendada
  const recoveringRef = useRef(false); // uma recuperação em curso (até voltar a tocar)
  const diagnosing = useRef(false);
  const [recovering, setRecovering] = useState<{ attempt: number; of: number; code: string } | null>(null);
  const lastTime = useRef(0); // última posição boa (retomada no mesmo ponto)
  const stableSince = useRef<number | null>(null);
  const [uncachedNotice, setUncachedNotice] = useState(false);
  const probing = useRef(false); // verificação de conexão em curso (no máximo uma)
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const auth = useAuthStatus();
  const authOffline = auth.data?.state === "signed_in" && auth.data.offline;
  const reconnect = useReconnect();

  // ---- eventos (memória, sem persistência) ----
  const courseId = ctx.course.driveId;
  const started = useRef(false);
  const userPaused = useRef(false);
  const closing = useRef(false);
  const base = useCallback(() => ({ at: Date.now(), courseId, lessonId, positionS: pos(video.current?.currentTime ?? lastTime.current) }), [courseId, lessonId]);

  const p: PlayerPrefs = prefs ?? { volume: 1, muted: false, rate: 1 };

  // ---- progresso (Etapa 6): só o estado real da reprodução vai para o backend ----
  usePulseReporter(video, courseId, lessonId, error !== null || recovering !== null);

  // Retomada: abre na última posição salva (perto do início ou do fim, começa do zero).
  const saved = useLessonProgress(lessonId);
  const resumeChecked = useRef(false);
  const [resumedFrom, setResumedFrom] = useState<number | null>(null);
  useEffect(() => {
    if (resumeChecked.current || !saved.isSuccess) return;
    resumeChecked.current = true;
    const target = resumePosition(saved.data, ctx.lesson.durationMs ? ctx.lesson.durationMs / 1000 : null);
    const v = video.current;
    if (target == null || !v) return;
    if (Number.isFinite(v.duration) && v.duration > 0) {
      if (v.currentTime >= 3) return; // o usuário já moveu: não puxa de volta
      v.currentTime = target;
    } else resumeAt.current = Math.max(resumeAt.current, target);
    setResumedFrom(target);
  }, [saved.isSuccess, saved.data, ctx.lesson.durationMs]);
  useEffect(() => {
    if (resumedFrom == null) return;
    const id = setTimeout(() => setResumedFrom(null), 4000);
    return () => clearTimeout(id);
  }, [resumedFrom]);

  /**
   * Toda falha passa por aqui. Decide: nova tentativa agendada (recuperável e com orçamento),
   * reabertura única (arquivo mudou) ou erro na tela (definitivo, orçamento esgotado ou trecho
   * fora do cache sem conexão). Uma tentativa agendada ignora falhas novas até começar.
   */
  const handleFailure = useCallback(
    (f: PlayerError) => {
      if (scheduled.current || closing.current) return;
      stableSince.current = null;
      setWaiting(false);
      setPlaying(false);
      resumeAt.current = lastTime.current;
      let retryNow = false;
      if (f.retry === "auto" && attempts.current < recoveryConfig.maxAttempts) {
        attempts.current += 1;
        retryNow = true;
      } else if (f.retry === "reopen" && !reopenUsed.current) {
        reopenUsed.current = true;
        retryNow = true;
      }
      emitPlaybackEvent({ ...base(), positionS: pos(lastTime.current), type: "error", code: toErrorCode(f.code), recoverable: f.retry !== "never", attempt: f.retry === "reopen" ? 1 : attempts.current });
      if (!retryNow) {
        recoveringRef.current = false;
        setRecovering(null);
        setError(f);
        return;
      }
      recoveringRef.current = true;
      setError(null);
      const reopen = f.retry === "reopen";
      setRecovering({ attempt: reopen ? 1 : attempts.current, of: reopen ? 1 : recoveryConfig.maxAttempts, code: f.code });
      const d = recoveryConfig.delaysMs;
      const delay = reopen ? 0 : d[Math.min(attempts.current - 1, d.length - 1)];
      scheduled.current = setTimeout(() => {
        scheduled.current = null;
        setAttempt((a) => a + 1); // nova abertura (nova fixação de versão / nova URL)
      }, delay);
    },
    [base],
  );

  /** Tentativa pedida pelo usuário (ou pela volta da conexão): orçamento renovado. */
  const manualRetry = useCallback(
    (at?: number) => {
      if (scheduled.current) clearTimeout(scheduled.current);
      scheduled.current = null;
      attempts.current = 0;
      reopenUsed.current = false;
      resumeAt.current = at ?? lastTime.current;
      recoveringRef.current = true;
      setError(null);
      setRecovering(null);
      setAttempt((a) => a + 1);
    },
    [],
  );

  // ---- origem do vídeo: só a URL local do proxy (validada no backend) ----
  useEffect(() => {
    if (!source.error) return;
    const e = toAppError(source.error);
    const retry: RetryHint = DEFINITIVE.has(e.code) ? "never" : e.code === "offline_uncached" ? "when_online" : e.code === "changed" ? "reopen" : "auto";
    handleFailure({ code: e.code, message: e.message, retry });
  }, [source.error]); // só quando chega um novo erro de abertura

  useEffect(() => {
    const v = video.current;
    onSource?.(source.data ?? null);
    if (!v || !source.data) return;
    setError(null);
    setEnded(false);
    v.src = source.data.url;
    v.load();
    const pr = v.play();
    if (pr && typeof pr.catch === "function") pr.catch(() => setNeedsGesture(true));
  }, [source.data]); // só quando chega uma nova abertura

  // Conexão de volta (sistema operacional): retoma do mesmo ponto, uma vez por evento.
  useEffect(() => {
    const onOnline = () => {
      if (!error || (error.retry !== "when_online" && error.retry !== "auto")) return;
      void (async () => {
        if (authOffline) await reconnect.mutateAsync().catch(() => null);
        manualRetry();
      })();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [error, authOffline, reconnect, manualRetry]);

  /**
   * Travamento: no WebView2, uma queda de rede no meio do vídeo muitas vezes NÃO gera "error" (o
   * Chromium refaz os pedidos em silêncio e fica esperando). Enquanto o vídeo espera dados,
   * consulta o diagnóstico local do proxy a cada `stallCheckMs`: falha registrada → recuperação;
   * nenhuma falha (só lentidão) → continua esperando, sem tentar nada.
   */
  const stalled = waiting || (recovering !== null && !playing);
  useEffect(() => {
    if (!stalled || error) return;
    const id = setInterval(() => {
      if (scheduled.current || diagnosing.current || closing.current) return;
      diagnosing.current = true;
      void api
        .playerDiagnose(lessonId)
        .catch(() => null)
        .then((d) => {
          diagnosing.current = false;
          if (d && !closing.current) handleFailure({ code: d.code, message: d.message, retry: d.retry });
        });
    }, recoveryConfig.stallCheckMs);
    return () => clearInterval(id);
  }, [stalled, error, lessonId, handleFailure]);

  // Sem tentativas agendadas nem avisos depois de sair.
  useEffect(
    () => () => {
      if (scheduled.current) clearTimeout(scheduled.current);
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  // Saída limpa: ao trocar de aula ou sair, o elemento solta o vídeo e as conexões fecham.
  useEffect(() => {
    const v = video.current;
    // StrictMode (desenvolvimento) monta, desmonta e monta de novo: a saída simulada não pode
    // deixar o player marcado como "fechando".
    closing.current = false;
    return () => {
      if (!v) return;
      if (started.current) emitPlaybackEvent({ at: Date.now(), courseId, lessonId, positionS: pos(lastTime.current), type: "closed" });
      closing.current = true;
      v.pause();
      v.removeAttribute("src");
      v.load();
    };
  }, []);

  // ---- preferências aplicadas ao elemento (já validadas) ----
  const applyPrefs = useCallback(() => {
    const v = video.current;
    if (!v || !prefs) return;
    v.volume = prefs.volume;
    v.muted = prefs.muted;
    v.defaultPlaybackRate = prefs.rate;
    v.playbackRate = prefs.rate;
  }, [prefs]);
  useEffect(applyPrefs, [applyPrefs]);

  // ---- carregando / conexão lenta ----
  useEffect(() => {
    if (!waiting && !source.isPending) {
      setShowLoading(false);
      setSlow(false);
      return;
    }
    const a = setTimeout(() => setShowLoading(true), LOADING_DELAY_MS);
    const b = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [waiting, source.isPending]);

  // ---- sem conexão: trechos REAIS do cache (backend), nunca o vídeo inteiro por suposição ----
  const cacheMode = !!source.data?.cacheOnly || !!authOffline || error?.code === "offline_uncached" || error?.code === "network";
  const cached = useQuery({
    queryKey: ["player", "cached", lessonId],
    queryFn: () => api.playerCachedRanges(lessonId),
    enabled: cacheMode,
    refetchInterval: cacheMode ? 5_000 : false,
    retry: false,
    gcTime: 0,
  });
  const cachedSec: [number, number][] = (() => {
    const c = cached.data;
    if (!cacheMode || !c || c.sizeBytes <= 0) return [];
    const dur = c.durationMs != null ? c.durationMs / 1000 : duration;
    if (!dur) return [];
    return c.ranges.map((r) => [(r.startByte / c.sizeBytes) * dur, ((r.endByte + 1) / c.sizeBytes) * dur]);
  })();
  const cachedShare = cached.data && cached.data.sizeBytes > 0 ? cached.data.ranges.reduce((a, r) => a + r.endByte - r.startByte + 1, 0) / cached.data.sizeBytes : 0;
  const isCached = (t: number) => cachedSec.some(([a, b]) => t >= a && t < b);
  const showUncachedNotice = useCallback(() => {
    setUncachedNotice(true);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setUncachedNotice(false), UNCACHED_NOTICE_MS);
  }, []);

  /**
   * Um pedido do usuário por um trecho fora do cache é também a hora de conferir, UMA vez, se a
   * conexão voltou (o sistema nem sempre avisa: a rede pode cair só para o Google). Se voltou,
   * retoma exatamente no ponto pedido; se não, nada mais acontece (sem repetição).
   */
  const probeConnection = (target: number) => {
    if (probing.current) return;
    probing.current = true;
    void (async () => {
      try {
        if (authOffline) {
          const st = await reconnect.mutateAsync();
          if (st.state === "signed_in" && !st.offline) {
            setUncachedNotice(false);
            manualRetry(target);
          }
        } else {
          const s2 = await api.playerSource(lessonId);
          if (!s2.cacheOnly) {
            setUncachedNotice(false); // a conexão voltou: o aviso deixou de ser verdade
            manualRetry(target);
          }
        }
      } catch {
        // continua sem conexão
      } finally {
        probing.current = false;
      }
    })();
  };

  // ---- ações ----
  const play = useCallback(() => {
    const v = video.current;
    if (!v) return;
    setNeedsGesture(false);
    if (ended) setEnded(false);
    const pr = v.play();
    if (pr && typeof pr.catch === "function") pr.catch(() => setNeedsGesture(true));
  }, [ended]);
  const toggle = useCallback(() => {
    const v = video.current;
    if (!v || error) return;
    if (v.paused || v.ended) play();
    else v.pause();
  }, [error, play]);
  const seek = (t: number) => {
    const v = video.current;
    const dur = Number.isFinite(v?.duration) && v!.duration > 0 ? v!.duration : duration;
    if (!v || !dur) return;
    const target = Math.max(0, Math.min(dur, t));
    // Sem conexão: só trechos que estão de fato no cache. Fora deles, aviso imediato (sem tentar).
    if (cacheMode && cached.data && !isCached(target)) {
      showUncachedNotice();
      probeConnection(target);
      return;
    }
    const from = lastTime.current;
    emitPlaybackEvent({ ...base(), positionS: pos(target), type: "seeked", fromS: pos(from), direction: target >= from ? "forward" : "backward" });
    if (error) {
      // parado por falta de conexão: volta a tocar a partir do trecho em cache escolhido
      manualRetry(target);
      return;
    }
    v.currentTime = target;
    lastTime.current = target;
    setCurrent(v.currentTime);
    if (v.currentTime < dur) setEnded(false);
  };
  const skip = useCallback((d: number) => seek((video.current?.currentTime ?? 0) + d), [seek]);
  const setVolume = useCallback(
    (vol: number) => {
      const v = video.current;
      const volume = Math.round(Math.max(0, Math.min(1, vol)) * 100) / 100;
      if (v) {
        v.volume = volume;
        v.muted = volume === 0;
      }
      persist({ ...p, volume, muted: volume === 0 });
    },
    [p, persist],
  );
  const toggleMute = useCallback(() => {
    const v = video.current;
    const muted = !p.muted;
    // desmutar com volume 0 volta a um volume audível
    const volume = !muted && p.volume === 0 ? 0.5 : p.volume;
    if (v) {
      v.muted = muted;
      v.volume = volume;
    }
    persist({ ...p, muted, volume });
  }, [p, persist]);
  const setRate = useCallback(
    (rate: number) => {
      const v = video.current;
      if (v) {
        v.defaultPlaybackRate = rate;
        v.playbackRate = rate;
      }
      persist({ ...p, rate });
      setRateMenu(false);
    },
    [p, persist],
  );
  /** Botão "Tentar novamente": se a sessão estiver sem conexão, reconecta antes. */
  const retry = useCallback(async () => {
    if (authOffline) await reconnect.mutateAsync().catch(() => null);
    manualRetry();
  }, [authOffline, reconnect, manualRetry]);

  // ---- controles visíveis ----
  const wake = useCallback(() => {
    setIdle(false);
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setIdle(true), CONTROLS_HIDE_MS);
  }, []);
  useEffect(() => () => void (idleTimer.current && clearTimeout(idleTimer.current)), []);
  const controlsVisible = !playing || !idle || rateMenu || controlsFocus || !!error || ended;

  // ---- teclado (sem interferir em campos de texto) ----
  const go = useCallback((id: string | undefined) => id && onNavigate(id), [onNavigate]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || isTypingTarget(e.target)) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      const onButton = !!t?.closest("button, [role=menuitemradio]");
      const onSlider = t?.getAttribute("role") === "slider";
      let handled = true;
      switch (e.key) {
        case " ":
        case "k":
          if (e.key === " " && onButton) return; // o botão em foco já responde ao espaço
          toggle();
          break;
        case "ArrowLeft":
          if (onSlider) return;
          skip(-5);
          break;
        case "ArrowRight":
          if (onSlider) return;
          skip(5);
          break;
        case "j":
          skip(-10);
          break;
        case "l":
          skip(10);
          break;
        case "ArrowUp":
          if (onSlider) return;
          setVolume((p.muted ? 0 : p.volume) + 0.05);
          break;
        case "ArrowDown":
          if (onSlider) return;
          setVolume((p.muted ? 0 : p.volume) - 0.05);
          break;
        case "m":
          toggleMute();
          break;
        case "f":
          onToggleFullscreen();
          break;
        case "N":
          if (!e.shiftKey || !ctx.next) return;
          go(ctx.next.driveId);
          break;
        case "P":
          if (!e.shiftKey || !ctx.previous) return;
          go(ctx.previous.driveId);
          break;
        case "Escape":
          if (rateMenu) setRateMenu(false);
          else if (fullscreen) onExitFullscreen();
          else onBack();
          break;
        default:
          handled = false;
      }
      if (handled) {
        e.preventDefault();
        wake();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, skip, setVolume, toggleMute, onToggleFullscreen, onExitFullscreen, onBack, go, ctx, fullscreen, rateMenu, p, wake]);

  // ---- eventos do elemento ----
  const syncBuffered = () => {
    const v = video.current;
    if (!v?.buffered) return;
    const out: [number, number][] = [];
    for (let i = 0; i < v.buffered.length; i++) out.push([v.buffered.start(i), v.buffered.end(i)]);
    setBuffered(out);
  };
  const onError = async () => {
    const v = video.current;
    if (!v || !v.getAttribute("src") || closing.current) return; // saída limpa também dispara "error"
    if (scheduled.current || diagnosing.current) return; // uma recuperação por vez
    diagnosing.current = true;
    const code = v.error?.code;
    setWaiting(false);
    setPlaying(false);
    const d = await api.playerDiagnose(lessonId).catch(() => null);
    diagnosing.current = false;
    handleFailure(d ? { code: d.code, message: d.message, retry: d.retry } : mediaErrorFallback(code));
  };

  const volumeIcon = p.muted || p.volume === 0 ? <VolumeMuteIcon /> : p.volume < 0.5 ? <VolumeLowIcon /> : <VolumeIcon />;
  const shownTime = preview ?? current;
  const canRetry = error && error.retry !== "never";

  return (
    <div
      className={`relative h-full w-full select-none overflow-hidden bg-video ${controlsVisible ? "" : "cursor-none"}`}
      onPointerMove={wake}
      onPointerDown={wake}
      data-testid="player-stage"
    >
      <video
        ref={video}
        className="absolute inset-0 h-full w-full object-contain"
        playsInline
        preload="auto"
        disablePictureInPicture
        controlsList="nodownload noplaybackrate noremoteplayback"
        aria-label={`Vídeo: ${ctx.lesson.title}`}
        onClick={toggle}
        onDoubleClick={onToggleFullscreen}
        onLoadedMetadata={() => {
          const v = video.current!;
          setDuration(Number.isFinite(v.duration) ? v.duration : 0);
          applyPrefs();
          if (resumeAt.current > 0) {
            v.currentTime = resumeAt.current;
            resumeAt.current = 0;
          }
        }}
        onDurationChange={() => {
          const v = video.current!;
          if (Number.isFinite(v.duration)) setDuration(v.duration);
        }}
        onTimeUpdate={() => {
          const v = video.current!;
          setCurrent(v.currentTime);
          if (!recoveringRef.current && v.getAttribute("src")) lastTime.current = v.currentTime;
          // 30 s tocando sem falha: o orçamento de tentativas volta ao início
          if (!v.paused && stableSince.current !== null && Date.now() - stableSince.current >= recoveryConfig.stableMs) {
            attempts.current = 0;
            reopenUsed.current = false;
            stableSince.current = Date.now();
          }
          syncBuffered();
        }}
        onProgress={syncBuffered}
        onPlay={() => {
          setPlaying(true);
          setEnded(false);
          wake();
          if (started.current && userPaused.current && !recoveringRef.current) emitPlaybackEvent({ ...base(), type: "resumed" });
          userPaused.current = false;
        }}
        onPause={() => {
          setPlaying(false);
          stableSince.current = null;
          const v = video.current;
          if (closing.current || recoveringRef.current || !v || v.ended || !started.current) return;
          userPaused.current = true;
          emitPlaybackEvent({ ...base(), type: "paused" });
        }}
        onWaiting={() => {
          setWaiting(true);
          stableSince.current = null;
        }}
        onPlaying={() => {
          setWaiting(false);
          setPlaying(true);
          stableSince.current = Date.now();
          const v = video.current!;
          if (!started.current) {
            started.current = true;
            emitPlaybackEvent({ ...base(), type: "started", durationS: Number.isFinite(v.duration) ? pos(v.duration) : null });
          }
          if (recoveringRef.current) {
            recoveringRef.current = false;
            setRecovering(null);
            emitPlaybackEvent({ ...base(), type: "recovered", attempts: Math.max(attempts.current, reopenUsed.current ? 1 : 0) });
          }
        }}
        onCanPlay={() => setWaiting(false)}
        onSeeked={() => setWaiting(false)}
        onEnded={() => {
          setPlaying(false);
          setWaiting(false);
          setEnded(true);
          const v = video.current!;
          emitPlaybackEvent({ ...base(), type: "ended", durationS: Number.isFinite(v.duration) ? pos(v.duration) : null });
        }}
        onError={() => void onError()}
      />

      {/* contexto no topo, só em tela cheia (fora dela, o cabeçalho da página mostra) */}
      {fullscreen && controlsVisible && (
        <div className="absolute inset-x-0 top-0 bg-scrim px-6 py-3">
          <p className="font-display truncate text-[15px] text-fg">{ctx.lesson.title}</p>
          <p className="font-data mt-0.5 truncate text-meta text-fg-muted">{[ctx.modules.at(-1)?.title, ctx.course.title].filter(Boolean).join(" · ")}</p>
        </div>
      )}

      {/* estados centrais */}
      {recovering && !error && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center" role="status" aria-live="polite">
          <div className="flex flex-col items-center gap-3 border border-border bg-surface px-6 py-5 text-center shadow-pop">
            <Spinner className="size-7 text-accent" />
            <span className="text-sm text-fg">
              {recovering.code === "changed"
                ? "O vídeo mudou no Google Drive. Reabrindo…"
                : recovering.code === "upstream_busy"
                  ? "O Google Drive está ocupado. Tentando de novo…"
                  : "Conexão interrompida. Reconectando…"}
            </span>
            {recovering.of > 1 && (
              <span className="font-data text-meta tabular-nums text-fg-muted">
                Tentativa {recovering.attempt} de {recovering.of}
              </span>
            )}
          </div>
        </div>
      )}
      {resumedFrom != null && !error && !recovering && (
        <div className="pointer-events-none absolute left-4 top-4" role="status" aria-live="polite">
          <p className="font-data border-l-[3px] border-accent bg-surface px-3 py-2 text-meta tabular-nums text-fg shadow-pop">Continuando de {formatClock(resumedFrom)}</p>
        </div>
      )}
      {uncachedNotice && !recovering && (
        <div className="pointer-events-none absolute inset-x-0 top-4 flex justify-center px-4" role="status" aria-live="assertive">
          <p className="border-l-[3px] border-warning bg-surface px-4 py-2.5 text-sm text-fg shadow-pop">Este trecho ainda não foi carregado e não está disponível sem conexão.</p>
        </div>
      )}
      {!error && !ended && !recovering && showLoading && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center" role="status" aria-live="polite">
          <div className="flex flex-col items-center gap-3 border border-border bg-surface px-6 py-5 shadow-pop">
            <Spinner className="size-7 text-accent" />
            <span className="text-sm text-fg-muted">{slow ? "A conexão está lenta. Continuando a carregar…" : "Carregando…"}</span>
          </div>
        </div>
      )}
      {!error && !ended && needsGesture && !playing && !showLoading && (
        <button onClick={play} aria-label="Reproduzir" className="absolute inset-0 m-auto grid size-20 place-items-center bg-accent text-accent-fg shadow-pop transition-fast hover:bg-accent-hover">
          <PlayIcon width={36} height={36} />
        </button>
      )}
      {error && (
        <div className="absolute inset-0 grid place-items-center bg-scrim p-6" role="alert">
          <div className="flex max-w-md flex-col items-center gap-4 border border-border border-t-[3px] border-t-danger bg-surface px-8 py-7 text-center shadow-pop">
            <AlertIcon width={28} height={28} className="text-danger" />
            <p className="font-display text-[18px] leading-snug text-fg">{error.message}</p>
            {error.retry === "when_online" && (
              <p className="text-sm text-fg-muted">
                {cachedSec.length > 0 ? "Escolha na barra um trecho marcado como disponível, ou tente de novo quando a conexão voltar." : "A reprodução continua do mesmo ponto quando a conexão voltar."}
              </p>
            )}
            <div className="flex flex-wrap justify-center gap-2">
              {canRetry && (
                <Button variant="primary" onClick={() => void retry()} loading={reconnect.isPending}>
                  Tentar novamente
                </Button>
              )}
              {(error.code === "auth" || error.code === "signed_out") && <Button onClick={onOpenSettings}>Abrir configurações</Button>}
              <Button variant="ghost" onClick={onBack}>
                Voltar ao curso
              </Button>
            </div>
          </div>
        </div>
      )}
      {ended && !error && (
        <div className="absolute inset-0 grid place-items-center bg-scrim p-6" role="dialog" aria-label={ctx.next ? "Fim da aula" : "Fim do curso"}>
          <div className="flex max-w-lg flex-col items-center gap-5 border border-border border-b-[3px] border-b-accent bg-surface px-10 py-8 text-center shadow-pop">
            {ctx.next ? (
              <>
                <p className="font-data text-micro uppercase text-fg-subtle">Fim da aula</p>
                <div>
                  <p className="font-data text-micro uppercase text-fg-subtle">A seguir</p>
                  <p className="font-display mt-2 text-section text-fg">
                    {ctx.next.number ? `${ctx.next.number} · ` : ""}
                    {ctx.next.title}
                  </p>
                  {ctx.next.moduleTitle && <p className="mt-1 text-sm text-fg-subtle">{ctx.next.moduleTitle}</p>}
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="primary" size="lg" icon={<NextLessonIcon width={18} height={18} />} onClick={() => go(ctx.next?.driveId)} autoFocus>
                    Próxima aula
                  </Button>
                  <Button size="lg" variant="ghost" onClick={onBack}>
                    Voltar ao curso
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="font-display text-title text-fg">Fim do curso</p>
                <p className="text-sm text-fg-muted">Esta é a última aula de {ctx.course.title}.</p>
                <Button variant="primary" size="lg" onClick={onBack} autoFocus>
                  Voltar ao curso
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {/* barra de controles */}
      <div
        className={`absolute inset-x-0 bottom-0 bg-scrim px-4 pb-3 pt-2 transition-base ${controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"}`}
        onFocus={() => setControlsFocus(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setControlsFocus(false);
        }}
        role="group"
        aria-label="Controles do player"
      >
        <Slider
          label="Posição do vídeo"
          value={current}
          max={duration}
          step={5}
          valueText={`${formatClock(shownTime)} de ${formatClock(duration)}`}
          buffered={buffered}
          marks={cachedSec}
          onPreview={setPreview}
          onCommit={seek}
          disabled={!duration || (!!error && !(cacheMode && cachedSec.length > 0))}
          hoverText={formatClock}
        />
        <div className="mt-1 flex items-center gap-1">
          <CtrlButton label={playing ? "Pausar" : "Reproduzir"} onClick={toggle} disabled={!!error}>
            {playing ? <PauseIcon /> : <PlayIcon />}
          </CtrlButton>
          <CtrlButton label="Voltar 10 segundos" onClick={() => skip(-10)} disabled={!duration || !!error}>
            <Back10Icon />
          </CtrlButton>
          <CtrlButton label="Avançar 10 segundos" onClick={() => skip(10)} disabled={!duration || !!error}>
            <Forward10Icon />
          </CtrlButton>
          <CtrlButton label="Aula anterior" onClick={() => go(ctx.previous?.driveId)} disabled={!ctx.previous}>
            <PrevLessonIcon />
          </CtrlButton>
          <CtrlButton label="Próxima aula" onClick={() => go(ctx.next?.driveId)} disabled={!ctx.next}>
            <NextLessonIcon />
          </CtrlButton>
          <div className="ml-1 flex items-center gap-2">
            <CtrlButton label={p.muted ? "Ativar som" : "Desativar som"} onClick={toggleMute} pressed={p.muted}>
              {volumeIcon}
            </CtrlButton>
            <Slider
              label="Volume"
              value={p.muted ? 0 : p.volume}
              max={1}
              step={0.05}
              valueText={`${Math.round((p.muted ? 0 : p.volume) * 100)}%`}
              onCommit={setVolume}
              className="w-24"
            />
          </div>
          <span className="font-data ml-3 text-meta tabular-nums text-fg-muted" aria-label="Tempo">
            {formatClock(shownTime)} / {formatClock(duration)}
          </span>
          {cacheMode && cached.data !== undefined && (
            <span className="font-data ml-3 flex min-w-0 items-center gap-1.5 truncate text-meta text-fg-muted" aria-label="Disponível sem conexão">
              <span aria-hidden="true" className="inline-block h-1 w-3 shrink-0 bg-success" />
              {cachedSec.length === 0
                ? "Nada desta aula disponível sem conexão"
                : cachedShare >= 0.999
                  ? "Aula inteira disponível sem conexão"
                  : `Sem conexão: ${Math.max(1, Math.floor(cachedShare * 100))}% disponível`}
            </span>
          )}
          <div className="ml-auto flex items-center gap-1">
            <div className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={rateMenu}
                aria-label={`Velocidade: ${formatRate(p.rate)}`}
                onClick={() => setRateMenu((o) => !o)}
                className="font-data h-9 rounded-md px-2.5 text-meta font-bold tabular-nums text-fg transition-fast hover:bg-fg/10 aria-expanded:text-accent"
              >
                {formatRate(p.rate)}
              </button>
              {rateMenu && (
                <div role="menu" aria-label="Velocidade de reprodução" className="absolute bottom-11 right-0 z-10 min-w-36 rounded-md border border-border bg-surface-raised p-1 shadow-pop">
                  {PLAYBACK_RATES.map((r) => (
                    <button
                      key={r}
                      type="button"
                      role="menuitemradio"
                      aria-checked={r === p.rate}
                      onClick={() => setRate(r)}
                      className={`font-data block w-full whitespace-nowrap px-3 py-1.5 text-left text-meta tabular-nums transition-fast hover:bg-surface-hover ${r === p.rate ? "font-bold text-accent" : "text-fg"}`}
                    >
                      {formatRate(r)}
                      {r === 1 ? " (normal)" : ""}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <CtrlButton label={fullscreen ? "Sair da tela cheia" : "Tela cheia"} onClick={onToggleFullscreen} pressed={fullscreen}>
              {fullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}
            </CtrlButton>
          </div>
        </div>
      </div>
    </div>
  );
}

export const formatRate = (r: number) => `${r.toLocaleString("pt-BR")}×`;

function CtrlButton({ label, onClick, disabled, pressed, children }: { label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      disabled={disabled}
      className="grid size-9 place-items-center rounded-md text-fg transition-fast hover:bg-fg/10 aria-pressed:text-accent disabled:pointer-events-none disabled:opacity-35"
    >
      {children}
    </button>
  );
}
