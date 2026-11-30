import { Link } from "react-router";
import { CheckIcon } from "../../components/ui/icons";
import { Notice, Tag } from "../../components/ui/Surface";
import { formatDuration } from "../../lib/format";
import { CourseCover } from "../catalog/CourseCover";
import { courseMeta } from "../knowledge/courses";
import { LEVEL_LABEL, sharedWith, WARNING_LABEL, type CourseEntry, type KnowledgeReq, type Req, type Trail, type TrailWarning } from "../knowledge/model";
import { TRAILS } from "../knowledge/trails";
import type { TrailCatalog } from "../knowledge/useKnowledge";

export { trailIndex } from "../knowledge/trails";

/** Rótulo de um curso que não está no catálogo: indisponível (pasta sem vídeos) ou ausente. */
export const UNAVAILABLE_TEXT = "Indisponível — conteúdo incompleto no Drive";

/** Link para a página de curso existente, levando a trilha de origem (botão "Voltar à trilha"). */
export const coursePath = (driveId: string) => `/curso/${encodeURIComponent(driveId)}`;

/** Aviso da curadoria: lacuna/parcial em âmbar; não confirmado/informativo em neutro. */
export function TrailNotice({ w, className = "" }: { w: TrailWarning; className?: string }) {
  const tone = w.kind === "ausente" || w.kind === "parcial" ? "warning" : "info";
  return (
    <Notice tone={tone} className={className} data-warning-kind={w.kind}>
      <span className="font-data mr-2 text-micro uppercase">{WARNING_LABEL[w.kind]}</span>
      <span className={tone === "warning" ? "text-fg" : ""}>{w.text}</span>
    </Notice>
  );
}

/** Referência a um curso pelo código: código + título real (link), ou "fora do catálogo". */
export function CourseRef({ code, catalog, trail }: { code: string; catalog: TrailCatalog; trail: Trail }) {
  const c = catalog.course(code);
  if (!c) {
    return (
      <span className="text-fg-muted">
        <span className="font-data text-fg">{code}</span>{" "}
        <span className="text-fg-subtle">({catalog.state(code) === "indisponivel" ? "indisponível: conteúdo incompleto no Drive" : "não encontrado no catálogo atual"})</span>
      </span>
    );
  }
  return (
    <Link
      to={coursePath(c.driveId)}
      state={{ fromTrail: { slug: trail.slug, name: trail.name } }}
      className="text-fg underline decoration-border-strong underline-offset-4 transition-fast hover:decoration-accent"
    >
      <span className="font-data">{code}</span> · {c.title}
    </Link>
  );
}

function ReqItem({ r, catalog, trail }: { r: Req; catalog: TrailCatalog; trail: Trail }) {
  if ("text" in r) return <span className="text-fg-muted">{r.text}</span>;
  return (
    <span>
      {r.anyOf.map((code, i) => (
        <span key={code}>
          {i > 0 && <span className="font-data px-1.5 text-micro uppercase text-fg-subtle">ou</span>}
          <CourseRef code={code} catalog={catalog} trail={trail} />
        </span>
      ))}
      {r.note && <span className="text-fg-subtle"> ({r.note})</span>}
    </span>
  );
}

function KnowledgeItem({ k, catalog, trail }: { k: KnowledgeReq; catalog: TrailCatalog; trail: Trail }) {
  return (
    <span>
      <span className="text-fg">{k.knowledge}</span>
      <span className="text-fg-subtle"> (atendido por </span>
      {k.satisfiedBy.map((code, i) => (
        <span key={code}>
          {i > 0 && <span className="text-fg-subtle"> ou </span>}
          <CourseRef code={code} catalog={catalog} trail={trail} />
        </span>
      ))}
      <span className="text-fg-subtle">)</span>
    </span>
  );
}

const REQ_LABEL = { technical: "Pré-requisito técnico", precedence: "Precedência de curadoria", recommended: "Recomendado" } as const;

/** Pré-requisitos técnicos, conhecimento exigido, precedência e recomendações — categorias distintas, sempre rotuladas. Nada bloqueia o acesso. */
export function Requirements({ entry, catalog, trail }: { entry: CourseEntry; catalog: TrailCatalog; trail: Trail }) {
  const rows = (["technical", "precedence", "recommended"] as const).filter((k) => entry[k]?.length);
  if (!rows.length && !entry.knowledge?.length) return null;
  return (
    <dl className="mt-3 space-y-1.5 text-sm">
      {!!entry.knowledge?.length && (
        <div className="flex flex-wrap gap-x-2" data-req="knowledge">
          <dt className="font-data shrink-0 text-micro uppercase leading-5 text-fg-subtle">Conhecimento exigido</dt>
          <dd className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
            {entry.knowledge.map((k) => (
              <KnowledgeItem key={k.knowledge} k={k} catalog={catalog} trail={trail} />
            ))}
          </dd>
        </div>
      )}
      {rows.map((k) => (
        <div key={k} className="flex flex-wrap gap-x-2" data-req={k}>
          <dt className="font-data shrink-0 text-micro uppercase leading-5 text-fg-subtle">{REQ_LABEL[k]}</dt>
          <dd className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
            {entry[k]!.map((r, i) => (
              <ReqItem key={i} r={r} catalog={catalog} trail={trail} />
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const STATE_LABEL = { concluido: "Concluído", em_andamento: "Em andamento", nao_iniciado: null, indisponivel: "Indisponível", ausente: "Fora do catálogo atual" } as const;

/** Curso dentro da trilha: capa, código, título real, nível, papel, situação, requisitos e porquê. */
export function TrailCourse({
  entry,
  role,
  catalog,
  trail,
  when,
  compact = false,
}: {
  entry: CourseEntry;
  role: "Obrigatório" | "Complementar";
  catalog: TrailCatalog;
  trail: Trail;
  when?: string;
  compact?: boolean;
}) {
  const c = catalog.course(entry.code);
  const state = catalog.state(entry.code);
  const shared = sharedWith(TRAILS, trail, entry.code);
  const label = STATE_LABEL[state];
  const level = courseMeta(entry.code)?.level ?? null;
  const head = (
    <>
      <span className="font-data text-micro uppercase tracking-[0.12em] text-accent">{entry.code}</span>
      <span className={`mt-1 block font-bold leading-snug text-fg ${compact ? "text-[15px]" : "text-[17px]"} ${c ? "group-hover:underline group-hover:underline-offset-4" : ""}`}>
        {c ? c.title : state === "indisponivel" ? UNAVAILABLE_TEXT : "Curso não encontrado no catálogo atual"}
      </span>
    </>
  );
  return (
    <article className="flex gap-4 border border-border bg-surface p-4 sm:gap-5" data-trail-course={entry.code} aria-label={`${entry.code}${c ? `: ${c.title}` : ""}`}>
      <div className={`relative hidden shrink-0 overflow-hidden sm:block ${compact ? "w-28" : "w-40"}`}>
        {c ? <CourseCover course={c} /> : <span aria-hidden="true" data-cover-fallback="" className="block aspect-video bg-surface-raised" />}
        {state === "concluido" && (
          <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center bg-accent text-accent-fg" aria-hidden="true">
            <CheckIcon width={14} height={14} />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        {c ? (
          <Link to={coursePath(c.driveId)} state={{ fromTrail: { slug: trail.slug, name: trail.name } }} className="group block" aria-label={`Abrir curso ${entry.code}: ${c.title}`}>
            {head}
          </Link>
        ) : (
          <div>{head}</div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Tag tone={role === "Obrigatório" ? "brand" : "neutral"}>{role}</Tag>
          {level && <Tag>{LEVEL_LABEL[level]}</Tag>}
          {entry.skippable && <Tag tone="accent">Dispensável com conhecimento prévio</Tag>}
          {label && <Tag tone={state === "concluido" ? "success" : state === "indisponivel" || state === "ausente" ? "warning" : "neutral"}>{label}</Tag>}
          {c && c.durationMs > 0 && <span className="font-data ml-1 text-meta tabular-nums text-fg-subtle">{formatDuration(c.durationMs)}</span>}
        </div>
        {when && (
          <p className="mt-2 text-sm text-fg-muted">
            <span className="font-data mr-2 text-micro uppercase text-fg-subtle">Quando</span>
            {when}
          </p>
        )}
        {entry.why && !compact && <p className="mt-2 text-sm text-fg-muted">{entry.why}</p>}
        <Requirements entry={entry} catalog={catalog} trail={trail} />
        {shared.length > 0 && (
          <p className="mt-3 text-xs text-fg-subtle" data-shared="">
            <span className="font-data mr-2 text-micro uppercase">Também em</span>
            {shared.map((s, i) => (
              <span key={`${s.trail.slug}-${s.role}-${s.step ?? "c"}`}>
                {i > 0 && " · "}
                <Link to={`/trilhas/${s.trail.slug}`} className="text-fg-muted underline-offset-4 hover:underline">
                  {s.trail.name}
                </Link>{" "}
                ({s.role === "complementar" ? "complementar" : `${s.role === "alternativa" ? "caminho alternativo" : "obrigatório"}, etapa ${s.step! + 1}`})
              </span>
            ))}
          </p>
        )}
      </div>
    </article>
  );
}
