// Curso em destaque do hero (Etapa 5.5). Decisão aprovada: por enquanto, SEMPRE o curso 01 —
// o primeiro na ordem numérica do catálogo que tenha aulas para assistir. Sem rotação nem sorteio.
// (Futuro: seleção manual de destaques; com histórico — Etapa 6 — o hero passa a "Continuar".)
import type { CourseCard, CourseDetail, LessonView, ModuleView } from "../../lib/ipc";
import { filterAndSort } from "../catalog/search";

export function pickFeatured(courses: CourseCard[]): CourseCard | null {
  return filterAndSort(courses, "", "numero", "todos").find((c) => c.lessons > 0) ?? null;
}

/** Primeira aula do curso na ordem de exibição (aulas soltas do curso, depois módulos em profundidade). */
export function firstLesson(d: CourseDetail): LessonView | null {
  if (d.lessons.length) return d.lessons[0];
  const walk = (mods: ModuleView[]): LessonView | null => {
    for (const m of mods) {
      const found = m.lessons[0] ?? walk(m.modules);
      if (found) return found;
    }
    return null;
  };
  return walk(d.modules);
}
