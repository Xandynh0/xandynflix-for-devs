import { Link } from "react-router";
import { Tag } from "../../components/ui/Surface";
import type { CourseCard } from "../../lib/ipc";
import { areaById, subareaById } from "../knowledge/areas";
import { courseMeta } from "../knowledge/courses";
import { LEVEL_LABEL, partOf, type RoleInTrail } from "../knowledge/model";
import { TRAILS, trailIndex } from "../knowledge/trails";
import { codeOf } from "../knowledge/useKnowledge";

/**
 * Onde o curso fica no mapa do conhecimento: "Curso XF-053 · Área › Subárea" (com links) e o nível
 * quando avaliado. Curso sem classificação mostra "Não classificado".
 */
export function CourseLocation({ course }: { course: CourseCard }) {
  const code = codeOf(course);
  const meta = courseMeta(code);
  const area = meta ? areaById(meta.area) : null;
  const sub = meta ? subareaById(meta.subarea)?.subarea : null;
  return (
    <nav aria-label="Localização do curso" className="font-data flex flex-wrap items-center gap-x-2 gap-y-1 text-micro uppercase text-fg-subtle">
      <span>
        Curso {code ? <span className="text-accent">{code}</span> : course.number && <span className="text-accent">{course.number}</span>}
      </span>
      {area && sub ? (
        <>
          <span aria-hidden="true">·</span>
          <Link to={`/areas/${area.id}`} className="underline-offset-4 transition-fast hover:text-fg hover:underline">
            {area.name}
          </Link>
          <span aria-hidden="true">›</span>
          <Link to={`/areas/${area.id}#sub-${sub.id}`} className="underline-offset-4 transition-fast hover:text-fg hover:underline">
            {sub.name}
          </Link>
        </>
      ) : (
        <Tag className="ml-1">Não classificado</Tag>
      )}
    </nav>
  );
}

/** Etiqueta de nível (só quando a curadoria avaliou). */
export function CourseLevel({ course }: { course: CourseCard }) {
  const level = courseMeta(codeOf(course))?.level;
  return level ? <Tag data-level={level}>{LEVEL_LABEL[level]}</Tag> : null;
}

const roleText = (r: RoleInTrail) =>
  r.role === "complementar" ? "Complementar" : r.role === "alternativa" ? `Caminho alternativo · etapa ${r.step! + 1}` : `Obrigatório · etapa ${r.step! + 1}`;

/** "Faz parte de": as trilhas em que o curso aparece e o papel em cada uma. */
export function PartOf({ course }: { course: CourseCard }) {
  const code = codeOf(course);
  const roles = code ? partOf(TRAILS, code) : [];
  if (!roles.length) return null;
  return (
    <section aria-labelledby="faz-parte-de" className="mt-6 max-w-6xl">
      <h2 id="faz-parte-de" className="font-data text-micro uppercase text-fg-subtle">
        Faz parte de
      </h2>
      <ul className="mt-2 grid gap-px border border-border bg-border sm:grid-cols-2 xl:grid-cols-3">
        {roles.map((r) => (
          <li key={`${r.trail.slug}-${r.role}-${r.step ?? "c"}`} className="bg-surface">
            <Link to={`/trilhas/${r.trail.slug}`} className="group flex items-center gap-4 px-4 py-3 transition-fast hover:bg-surface-raised">
              <span aria-hidden="true" className="font-display text-[22px] tabular-nums text-accent">
                {trailIndex(r.trail)}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold text-fg group-hover:underline group-hover:underline-offset-4">{r.trail.name}</span>
                <span className="font-data mt-0.5 block text-micro uppercase text-fg-subtle">{roleText(r)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
