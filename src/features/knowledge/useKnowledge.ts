import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { api, type CourseCard, type CourseSummary, type UnavailableCourse } from "../../lib/ipc";
import { coverCode } from "../catalog/covers";
import { useCourses } from "../catalog/useCatalog";
import { useOverview } from "../progress/useProgress";
import { AREAS, type AreaId } from "./areas";
import { courseMeta, type CourseMeta } from "./courses";
import { codeKey, codeLabel, courseState, type CourseState } from "./model";
import { trailBySlug } from "./trails";

/**
 * Liga os códigos XF da curadoria aos cursos REAIS do catálogo (mesma regra das capas:
 * número + ordinal). Um curso compartilhado entre trilhas é sempre o mesmo registro.
 */
export function indexByCode(courses: CourseCard[]): Map<string, CourseCard> {
  const out = new Map<string, CourseCard>();
  for (const c of courses) {
    const code = coverCode(c);
    if (code && !out.has(code)) out.set(code, c);
  }
  return out;
}

/** Código XF de um curso do catálogo ("XF-031B"), ou null sem número válido. */
export const codeOf = (c: { number: string | null; ordinal?: number }) => {
  const k = coverCode(c);
  return k ? codeLabel(k) : null;
};

/**
 * Números de pastas sem vídeos → códigos XF. Um número que também pertence a um curso VISÍVEL é
 * ambíguo e fica "não identificado" (não é atribuído por palpite).
 */
export function unavailableCodes(un: UnavailableCourse[], visible: CourseCard[]): Set<string> {
  const visibleNumbers = new Set(visible.map((c) => (c.number ? String(Number(c.number)) : null)).filter(Boolean));
  const out = new Set<string>();
  for (const u of un) {
    const n = Number(u.number);
    if (!Number.isInteger(n) || n < 1 || n > 999 || visibleNumbers.has(String(n))) continue;
    out.add(`XF-${String(n).padStart(3, "0")}`);
  }
  return out;
}

export const unavailableKey = ["catalog", "unavailable"] as const;
export const useUnavailable = (enabled = true) => useQuery({ queryKey: unavailableKey, queryFn: api.catalogUnavailable, enabled, retry: false });

export type Knowledge = {
  pending: boolean;
  error: unknown;
  /** Cursos visíveis do catálogo, na ordem do catálogo. */
  courses: CourseCard[];
  course: (code: string) => CourseCard | null;
  state: (code: string) => CourseState;
  summary: (driveId: string) => CourseSummary | undefined;
  /** Classificação de um curso do catálogo (null = não classificado). */
  metaOf: (c: CourseCard) => CourseMeta | null;
  /** Códigos classificados que existem no Drive mas estão sem vídeos. */
  unavailable: Set<string>;
  /** Cursos disponíveis de uma área (principal) ou subárea. */
  inArea: (area: AreaId) => CourseCard[];
  inSubarea: (subarea: string) => CourseCard[];
  /** Cursos que têm a área como SECUNDÁRIA ("Também relacionados"). */
  related: (area: AreaId) => CourseCard[];
  /** Cursos visíveis sem classificação. */
  unclassified: CourseCard[];
};

/** Mantém o nome usado pelas telas de trilha. */
export type TrailCatalog = Knowledge;

export function useKnowledge(): Knowledge {
  const courses = useCourses();
  const overview = useOverview();
  const un = useUnavailable();
  return useMemo(() => {
    const list = courses.data ?? [];
    const byCode = indexByCode(list);
    const byId = new Map<string, CourseSummary>((overview.data ?? []).map((o) => [o.courseId, o]));
    const unavailable = unavailableCodes(un.data ?? [], list);
    const course = (code: string) => byCode.get(codeKey(code)) ?? null;
    const metaOf = (c: CourseCard) => courseMeta(codeOf(c));
    const metas = list.map((c) => [c, metaOf(c)] as const);
    return {
      pending: courses.isPending,
      error: courses.error,
      courses: list,
      course,
      summary: (id: string) => byId.get(id),
      state: (code: string) => {
        const c = course(code);
        return courseState(!!c, c ? byId.get(c.driveId) : undefined, !c && unavailable.has(code.toUpperCase()));
      },
      metaOf,
      unavailable,
      inArea: (area) => metas.filter(([, m]) => m?.area === area).map(([c]) => c),
      inSubarea: (subarea) => metas.filter(([, m]) => m?.subarea === subarea).map(([c]) => c),
      related: (area) => metas.filter(([, m]) => m?.secondaryAreas?.includes(area)).map(([c]) => c),
      unclassified: metas.filter(([, m]) => !m).map(([c]) => c),
    };
  }, [courses.data, courses.isPending, courses.error, overview.data, un.data]);
}

/** Áreas com pelo menos um curso disponível ("com conteúdo") e as vazias ("Em breve"). */
export function splitAreas(k: Knowledge) {
  const withContent = AREAS.filter((a) => k.inArea(a.id).length > 0);
  const empty = AREAS.filter((a) => !withContent.includes(a));
  return { withContent, empty };
}

/** Subáreas ATIVAS de uma área: só as que têm curso disponível. */
export const activeSubareas = (k: Knowledge, area: AreaId) =>
  (AREAS.find((a) => a.id === area)?.subareas ?? []).filter((s) => k.inSubarea(s.id).length > 0);

// ---------------------------------------------------------------- Seguir trilha

export const followKey = ["settings", "followed-trail"] as const;

/** Trilha seguida (só se existir entre as trilhas aprovadas; um slug antigo é ignorado). */
export function useFollowedTrail() {
  const q = useQuery({ queryKey: followKey, queryFn: api.followedTrail, retry: false });
  return { ...q, trail: trailBySlug(q.data ?? null) };
}

/** Seguir (substitui a atual) ou deixar de seguir (`null`). Só grava a configuração. */
export function useFollowTrail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (slug: string | null) => api.setFollowedTrail(slug),
    onSuccess: (slug) => qc.setQueryData(followKey, slug),
  });
}
