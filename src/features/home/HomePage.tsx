import { useMemo, useState } from "react";
import { Button } from "../../components/ui/Button";
import { AlertIcon, DriveIcon } from "../../components/ui/icons";
import { Skeleton } from "../../components/ui/states";
import { Notice } from "../../components/ui/Surface";
import { toAppError } from "../../lib/ipc";
import { useAuthStatus } from "../auth/useAuth";
import { LibraryCatalog } from "../catalog/LibraryCatalog";
import { SearchMatches } from "../explore/SearchMatches";
import { YourTrail } from "./YourTrail";
import { useCourses } from "../catalog/useCatalog";
import { useCatalogParams } from "../catalog/useCatalogParams";
import { FolderPicker } from "../library/FolderPicker";
import { SyncProgressView, SyncResultView } from "../library/SyncPanel";
import { useLastResult, useLibrary, useStartSync } from "../library/useLibrary";
import { useLastWatched } from "../progress/useProgress";
import { pickFeatured } from "./featured";
import { HERO_HEIGHT, HomeHero } from "./HomeHero";
import { HomeTopBar } from "./HomeTopBar";
import { LibraryPanel } from "./LibraryPanel";

export function HomePage() {
  const { data: auth } = useAuthStatus();
  const lib = useLibrary();
  const [picking, setPicking] = useState(false);
  const firstName = auth?.state === "signed_in" ? auth.account.name?.split(" ")[0] : null;
  const offline = auth?.state === "signed_in" && auth.offline;

  if (lib.isPending) return <Skeleton className={`m-10 ${HERO_HEIGHT}`} />;
  if (lib.error) return <Notice tone="danger" className="m-10">{toAppError(lib.error).message}</Notice>;
  const root = lib.data.root;

  return (
    <div className="animate-fade-up">
      {root ? (
        <LibraryHome onChangeFolder={() => setPicking(true)} offline={offline} />
      ) : (
        <WelcomeHero firstName={firstName} offline={offline} onPick={() => setPicking(true)} />
      )}
      {picking && <FolderPicker onClose={() => setPicking(false)} currentRootName={root?.name} />}
    </div>
  );
}

/** Primeira abertura (nenhuma pasta escolhida): bloco de marca azul com a única ação possível. */
function WelcomeHero({ firstName, offline, onPick }: { firstName: string | null | undefined; offline: boolean; onPick: () => void }) {
  return (
    <section className="m-10 bg-brand px-10 py-14 text-brand-fg shadow-bar">
      <p className="font-data text-micro uppercase">{firstName ? `Olá, ${firstName}` : "Bem-vindo"}</p>
      <h1 className="font-display mt-4 max-w-3xl text-display-lg">Escolha a pasta da sua biblioteca.</h1>
      <p className="mt-4 max-w-xl text-body">
        Selecione a pasta do Google Drive que contém seus cursos. O app lê a estrutura e os nomes dos arquivos — nada é baixado
        nem alterado.
      </p>
      <Button variant="accent" size="lg" className="mt-8" icon={<DriveIcon />} disabled={offline} onClick={onPick}>
        Escolher pasta no Drive
      </Button>
      {offline && <p className="mt-3 text-sm font-bold">Conecte-se à internet para escolher a pasta.</p>}
    </section>
  );
}

/**
 * Página inicial com biblioteca:
 *   barra superior (busca + sincronização) → avisos de sincronização →
 *   hero do curso em destaque + painel "Sua biblioteca" → "Meus cursos".
 * Com busca ativa o hero se recolhe; o painel continua (é onde está o h1 da página).
 */
function LibraryHome({ onChangeFolder, offline }: { onChangeFolder: () => void; offline: boolean }) {
  const lib = useLibrary();
  const view = lib.data!;
  const root = view.root!;
  const result = useLastResult().data;
  const synced = !!view.state.lastSuccessAt;
  const courses = useCourses(synced);
  const start = useStartSync();
  const { searching, q } = useCatalogParams();
  const running = view.running;
  const startErr = start.error ? toAppError(start.error) : null;
  const featured = useMemo(() => (courses.data ? pickFeatured(courses.data) : null), [courses.data]);
  // Com histórico, o hero continua de onde parou (curso ainda visível no catálogo); senão, destaque.
  const last = useLastWatched(synced);
  const resumeCourse = useMemo(
    () => (last.data && courses.data ? (courses.data.find((c) => c.driveId === last.data!.courseId && c.lessons > 0) ?? null) : null),
    [last.data, courses.data],
  );
  const heroCourse = resumeCourse ?? featured;
  const heroPending = courses.isPending || last.isPending;
  const showHero = synced && !searching && (!!heroCourse || heroPending);

  return (
    <>
      <HomeTopBar
        searchable={synced}
        lastSuccessAt={view.state.lastSuccessAt}
        syncing={start.isPending}
        syncDisabled={!!running || offline}
        onSync={() => start.mutate("incremental")}
      />

      <div className="space-y-4 px-10 pt-5 empty:hidden">
        {!root.available && (
          <Notice tone="danger" className="flex items-center gap-2">
            <AlertIcon width={18} height={18} />A pasta não está acessível no Drive (excluída, na lixeira ou sem permissão). O catálogo
            salvo continua disponível.
          </Notice>
        )}
        {running && <SyncProgressView p={running} />}
        {!running && result && <SyncResultView result={result} />}
        {startErr && <Notice tone="danger">{startErr.message}</Notice>}
      </div>

      <div className={`grid gap-4 px-10 pt-5 2xl:gap-6 2xl:pt-6 ${showHero ? "2xl:grid-cols-[minmax(0,1fr)_340px]" : ""}`}>
        {showHero &&
          (heroCourse && !heroPending ? (
            <HomeHero key={heroCourse.driveId} course={heroCourse} resumeLessonId={resumeCourse ? last.data!.lessonId : undefined} />
          ) : (
            <Skeleton className={HERO_HEIGHT} />
          ))}
        <LibraryPanel
          name={root.name}
          courses={courses.data?.length ?? null}
          totals={synced ? view.totals : null}
          onChangeFolder={onChangeFolder}
          changeDisabled={!!running || offline}
        />
      </div>

      {synced && !searching && <YourTrail />}
      {synced && searching && <SearchMatches q={q} />}

      {synced ? (
        <LibraryCatalog />
      ) : (
        !running && <p className="px-10 pt-8 text-sm text-fg-subtle">Sincronize para montar o catálogo de cursos.</p>
      )}
    </>
  );
}
