import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { ArrowLeftIcon, CheckIcon, CloseIcon, NextLessonIcon, PlayIcon, PrevLessonIcon } from "../../components/ui/icons";
import { Notice, Tag } from "../../components/ui/Surface";
import { formatDuration } from "../../lib/format";
import { api, isTauri, setWindowFullscreen, toAppError, type LessonContext, type MaterialGroupView, type MaterialView, type PlayerSource } from "../../lib/ipc";
import { useAuthStatus } from "../auth/useAuth";
import { watchPath } from "../catalog/CoursePage";
import type { FromPlayer } from "../catalog/courseViewState";
import { TAG_LABEL } from "../catalog/labels";
import { emitPlaybackEvent } from "./playbackEvents";
import { PlayerMaterialRow } from "./PlayerMaterialRow";
import { VideoPlayer } from "./VideoPlayer";
import { lessonStatus, toMap, type LessonStatus } from "../progress/progress";
import { useCourseProgress } from "../progress/useProgress";
import { GameToasts } from "../progress/GameToasts";

/** Altura do palco: cabe na janela (menos cabeçalho e título) e respeita 16:9 da largura útil. */
const STAGE_H = "h-[max(320px,min(calc(100vh-10.5rem),56.25vw))]";
const STAGE_H_WITH_LIST = "xl:h-[max(320px,min(calc(100vh-10.5rem),calc((100vw-20rem)*0.5625)))]";

/** Lista de aulas aberta ou fechada: só durante a sessão (padrão: aberta em janelas largas). */
let lessonListPref: boolean | null = null;
export const resetLessonListPref = () => void (lessonListPref = null);
const initialListOpen = () => lessonListPref ?? (typeof window !== "undefined" && window.innerWidth >= 1280);

/** Tela própria de reprodução (fora do AppShell: sem barra lateral). */
export function PlayerPage() {
  const { courseId = "", lessonId = "" } = useParams();
  const nav = useNavigate();
  const ctx = useQuery({
    queryKey: ["player", "lesson", courseId, lessonId],
    queryFn: () => api.playerLesson(courseId, lessonId),
    retry: false,
    // Ao trocar de aula, a tela continua montada (lista, tela cheia) até a nova chegar.
    placeholderData: keepPreviousData,
  });
  const [listOpen, setListOpen] = useState(initialListOpen);
  const toggleList = useCallback(() => {
    setListOpen((o) => {
      lessonListPref = !o;
      return !o;
    });
  }, []);
  const auth = useAuthStatus();
  const offline = auth.data?.state === "signed_in" && auth.data.offline;
  const [fullscreen, setFullscreen] = useState(false);
  const [source, setSource] = useState<PlayerSource | null>(null);

  const toggleFullscreen = useCallback(() => {
    setFullscreen((on) => {
      void setWindowFullscreen(!on).catch(() => {});
      return !on;
    });
  }, []);
  const exitFullscreen = useCallback(() => {
    setFullscreen(false);
    void setWindowFullscreen(false).catch(() => {});
  }, []);
  // Ao sair do player, a janela nunca fica presa em tela cheia.
  useEffect(() => () => void setWindowFullscreen(false).catch(() => {}), []);
  // No navegador, sair da tela cheia pelo próprio navegador também atualiza o estado.
  useEffect(() => {
    const onChange = () => {
      if (!isTauri() && !document.fullscreenElement) setFullscreen(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Voltar ao curso leva a aula atual e o caminho de módulos: a página do curso reabre o módulo
  // e volta para o mesmo lugar.
  const modulePath = ctx.data?.lesson.driveId === lessonId ? ctx.data.modules.map((m) => m.driveId) : [];
  const back = useCallback(() => {
    const fromPlayer: FromPlayer = { lessonId, modulePath };
    nav(`/curso/${encodeURIComponent(courseId)}`, { state: { fromPlayer } });
  }, [nav, courseId, lessonId, modulePath.join("/")]); // o caminho muda só quando muda a aula
  // Evento de troca de aula (memória, sem persistência): quando a aula exibida muda.
  const shownLesson = ctx.data?.lesson.driveId;
  const prevLesson = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!shownLesson) return;
    if (prevLesson.current && prevLesson.current !== shownLesson) {
      emitPlaybackEvent({ type: "lesson_changed", at: Date.now(), courseId, fromLessonId: prevLesson.current, toLessonId: shownLesson });
    }
    prevLesson.current = shownLesson;
  }, [shownLesson, courseId]);

  // Entre aulas, substitui a entrada do histórico: "voltar" leva ao curso, não à aula anterior.
  const goLesson = useCallback((id: string) => nav(watchPath(courseId, id), { replace: true }), [nav, courseId]);

  if (ctx.isPending) {
    return (
      <div className="flex h-full flex-col bg-canvas">
        <TopBar onBack={back} />
        <div className="skeleton m-0 h-[max(320px,min(calc(100vh-10.5rem),56.25vw))]" aria-hidden="true" />
      </div>
    );
  }
  if (ctx.error) {
    const e = toAppError(ctx.error);
    return (
      <div className="flex h-full flex-col bg-canvas">
        <TopBar onBack={back} />
        <div className="grid flex-1 place-items-center p-8">
          <div className="flex max-w-md flex-col items-center gap-4 text-center">
            <h1 className="font-display text-[28px] leading-tight tracking-[-0.02em]">{e.code === "not_found" ? "Aula não encontrada" : "Não foi possível abrir a aula"}</h1>
            <p className="text-sm text-fg-muted">{e.message}</p>
            <div className="flex gap-2">
              {e.code !== "not_found" && <Button onClick={() => ctx.refetch()}>Tentar novamente</Button>}
              <Button variant="ghost" onClick={() => nav("/")}>
                Ir para a biblioteca
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const c = ctx.data;
  const showList = listOpen && !fullscreen;
  return (
    <div className="flex h-full flex-col bg-canvas">
      <GameToasts />
      {!fullscreen && <TopBar onBack={back} ctx={c} listOpen={listOpen} onToggleList={toggleList} />}
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="relative flex">
        <section
          aria-label="Player"
          className={fullscreen ? "fixed inset-0 z-50 bg-video" : `relative min-w-0 flex-1 bg-video ${STAGE_H} ${showList ? STAGE_H_WITH_LIST : ""}`}
        >
          <VideoPlayer
            key={c.lesson.driveId}
            lessonId={c.lesson.driveId}
            ctx={c}
            fullscreen={fullscreen}
            onToggleFullscreen={toggleFullscreen}
            onExitFullscreen={exitFullscreen}
            onBack={back}
            onNavigate={goLesson}
            onOpenSettings={() => nav("/configuracoes")}
            onSource={setSource}
          />
        </section>
        {showList && <LessonList ctx={c} onClose={toggleList} />}
        </div>
        {!fullscreen && <LessonInfo ctx={c} offline={!!offline || !!source?.cacheOnly} changed={!!source?.changedSinceSync} onNavigate={goLesson} />}
      </main>
    </div>
  );
}

function TopBar({ onBack, ctx, listOpen, onToggleList }: { onBack: () => void; ctx?: LessonContext; listOpen?: boolean; onToggleList?: () => void }) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-4 border-b border-border px-4">
      <Button variant="ghost" size="sm" icon={<ArrowLeftIcon width={16} height={16} />} onClick={onBack}>
        Voltar ao curso
      </Button>
      {ctx && (
        <>
          <nav aria-label="Localização da aula" className="min-w-0 flex-1">
            <ol className="font-data flex min-w-0 items-center gap-1.5 text-meta text-fg-subtle">
              <li className="min-w-0 shrink truncate">{ctx.course.title}</li>
              {ctx.modules.map((m) => (
                <li key={m.driveId} className="flex min-w-0 shrink items-center gap-1.5">
                  <span aria-hidden="true">›</span>
                  <span className="truncate">{m.title}</span>
                </li>
              ))}
              <li className="flex min-w-0 shrink-[0.5] items-center gap-1.5">
                <span aria-hidden="true">›</span>
                <span className="truncate font-bold text-fg" aria-current="page">
                  {ctx.lesson.title}
                </span>
              </li>
            </ol>
          </nav>
          <span className="font-data shrink-0 text-micro uppercase tabular-nums text-fg-subtle">
            Aula {ctx.index} de {ctx.total}
          </span>
          {onToggleList && (
            <Button size="sm" variant={listOpen ? "secondary" : "ghost"} aria-expanded={listOpen} aria-controls="player-lessons" onClick={onToggleList}>
              {ctx.modules.length ? "Aulas do módulo" : "Aulas do curso"}
            </Button>
          )}
        </>
      )}
    </header>
  );
}

function LessonInfo({ ctx, offline, changed, onNavigate }: { ctx: LessonContext; offline: boolean; changed: boolean; onNavigate: (id: string) => void }) {
  const l = ctx.lesson;
  const mod = ctx.modules.at(-1);
  const groups: { title: string; items: MaterialView[]; groups: MaterialGroupView[] }[] = [
    { title: "Materiais da aula", items: l.attachments, groups: [] },
    { title: "Materiais do módulo", items: ctx.moduleMaterials, groups: ctx.moduleGroups },
    { title: "Materiais do curso", items: ctx.courseMaterials, groups: ctx.courseGroups },
  ].filter((g) => g.items.length > 0 || g.groups.some((x) => x.materials.length > 0));

  return (
    <div className="mx-auto w-full max-w-6xl px-8 pb-12 pt-5">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <div className="min-w-0 flex-1">
          <p className="font-data text-micro uppercase text-fg-subtle">
            {[mod ? `Módulo ${mod.number ?? ""}`.trim() : null, l.number ? `Aula ${l.number}` : null].filter(Boolean).join(" · ") || "Aula"}
          </p>
          <h1 className="font-display mt-2 text-[clamp(1.5rem,2.2vw,2rem)] leading-[1.1] tracking-[-0.02em] [overflow-wrap:anywhere]">
            {l.title}
            {l.tags.map((t) => (
              <Tag key={t} className="ml-2 align-middle">
                {TAG_LABEL[t] ?? t}
              </Tag>
            ))}
          </h1>
          <p className="font-data mt-2 text-meta text-fg-muted">
            {[mod?.title, ctx.course.title, l.durationMs != null ? formatDuration(l.durationMs) : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <nav aria-label="Navegação entre aulas" className="flex shrink-0 gap-2">
          <Button size="sm" icon={<PrevLessonIcon width={16} height={16} />} disabled={!ctx.previous} onClick={() => ctx.previous && onNavigate(ctx.previous.driveId)}>
            Aula anterior
          </Button>
          <Button size="sm" icon={<NextLessonIcon width={16} height={16} />} disabled={!ctx.next} onClick={() => ctx.next && onNavigate(ctx.next.driveId)}>
            Próxima aula
          </Button>
        </nav>
      </div>

      {offline && (
        <Notice className="mt-4">Sem conexão. Apenas trechos já carregados nesta máquina podem ser reproduzidos.</Notice>
      )}
      {changed && <Notice className="mt-4">Este vídeo mudou no Google Drive desde a última sincronização. Sincronize a biblioteca para atualizar o catálogo.</Notice>}

      {groups.length > 0 && (
        <section aria-label="Materiais" className="mt-8 grid gap-8 border-t border-border pt-6 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((g) => (
            <div key={g.title}>
              <h2 className="font-data text-micro uppercase text-fg-subtle">{g.title}</h2>
              <ul className="mt-3 space-y-1.5">
                {g.items.map((a) => (
                  <PlayerMaterialRow key={a.driveId} a={a} />
                ))}
                {g.groups.map((gr) => (
                  <li key={gr.driveId}>
                    <p className="mt-3 text-xs font-bold text-fg-muted">{gr.title}</p>
                    <ul className="mt-1.5 space-y-1.5">
                      {gr.materials.map((a) => (
                        <PlayerMaterialRow key={a.driveId} a={a} />
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

/** Aulas do mesmo módulo (ou do curso, se a aula estiver fora de módulo), com a atual destacada. */
function LessonList({ ctx, onClose }: { ctx: LessonContext; onClose: () => void }) {
  const mod = ctx.modules.at(-1);
  const progress = toMap(useCourseProgress(ctx.course.driveId).data);
  const current = useRef<HTMLLIElement>(null);
  useEffect(() => {
    void current.current?.scrollIntoView?.({ block: "nearest" });
  }, [ctx.lesson.driveId]);
  const title = mod ? mod.title : "Aulas do curso";
  return (
    <aside
      id="player-lessons"
      aria-label={mod ? `Aulas do módulo ${mod.title}` : "Aulas do curso"}
      // Janela estreita: painel sobre o vídeo, terminando acima da barra de controles (que fica livre).
      className="absolute right-0 top-0 bottom-20 z-20 flex w-80 flex-col border-b border-l border-border bg-surface shadow-pop xl:static xl:bottom-auto xl:z-auto xl:border-b-0 xl:shadow-none"
    >
      <div className="flex items-start gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="font-data text-micro uppercase text-fg-subtle">{mod ? `Módulo ${mod.number ?? ""}`.trim() : ctx.course.title}</p>
          <h2 className="mt-1 truncate text-sm font-bold">{title}</h2>
          <p className="font-data mt-1 text-meta text-fg-subtle tabular-nums">
            {ctx.siblings.length === 1 ? "1 aula" : `${ctx.siblings.length} aulas`}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar lista de aulas"
          className="grid size-8 shrink-0 place-items-center rounded-md text-fg-subtle transition-fast hover:bg-surface-raised hover:text-fg"
        >
          <CloseIcon width={16} height={16} />
        </button>
      </div>
      <ol className="min-h-0 flex-1 overflow-y-auto p-2">
        {ctx.siblings.map((l) => {
          const isCurrent = l.driveId === ctx.lesson.driveId;
          return (
            <li key={l.driveId} ref={isCurrent ? current : undefined}>
              <Link
                to={watchPath(ctx.course.driveId, l.driveId)}
                replace
                aria-current={isCurrent ? "page" : undefined}
                // Aula atual: aba na cor do fundo + barra amarela de 3 px (mesma linguagem do item ativo da barra lateral).
                className={`flex items-baseline gap-3 px-3 py-2.5 text-sm transition-fast ${
                  isCurrent ? "bg-canvas text-fg shadow-bar-start" : "text-fg-muted hover:bg-surface-raised hover:text-fg"
                }`}
              >
                <span className="font-data w-10 shrink-0 text-meta tabular-nums text-fg-subtle">{l.number ?? ""}</span>
                <span className="min-w-0 flex-1">
                  <span className={`line-clamp-2 ${isCurrent ? "font-semibold" : ""}`}>{l.title}</span>
                  {isCurrent && (
                    <span className="font-data mt-1 flex items-center gap-1.5 text-micro uppercase text-accent">
                      <PlayIcon width={10} height={10} />
                      Aula atual
                    </span>
                  )}
                </span>
                <span className="font-data shrink-0 text-meta tabular-nums text-fg-subtle">{l.durationMs != null ? formatDuration(l.durationMs) : "—"}</span>
                <LessonMark status={lessonStatus(progress.get(l.driveId))} />
              </Link>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}

/** Marca de aula concluída (verde) — sem marca para as não concluídas. */
export function LessonMark({ status }: { status: LessonStatus }) {
  if (status !== "completed") return <span aria-hidden="true" className="w-3.5 shrink-0" />;
  return (
    <span className="shrink-0 self-center text-success" title="Concluída">
      <CheckIcon width={14} height={14} aria-hidden="true" />
      <span className="sr-only">Concluída</span>
    </span>
  );
}
