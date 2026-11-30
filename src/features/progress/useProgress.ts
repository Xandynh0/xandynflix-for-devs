import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/ipc";

// Leituras do banco local. Tudo sob a chave ["progress"]: o player invalida ao fechar a aula
// e quando um pulso traz acontecimentos (aula/módulo/curso concluído, meta…).
export const progressKey = ["progress"] as const;

export const useOverview = (enabled = true) =>
  useQuery({ queryKey: [...progressKey, "overview"], queryFn: api.progressOverview, enabled, retry: false });

export const useCourseProgress = (courseId: string | undefined) =>
  useQuery({ queryKey: [...progressKey, "course", courseId], queryFn: () => api.progressCourse(courseId!), enabled: !!courseId, retry: false });

export const useLessonProgress = (lessonId: string) =>
  useQuery({ queryKey: [...progressKey, "lesson", lessonId], queryFn: () => api.progressLesson(lessonId), retry: false, gcTime: 0 });

export const useLastWatched = (enabled = true) =>
  useQuery({ queryKey: [...progressKey, "last"], queryFn: api.progressLast, enabled, retry: false });

/** Painel de estudo (meta, sequência, XP). Atualiza a cada minuto: o dia lógico vira às 04:00. */
export const useStudy = (enabled = true) =>
  useQuery({ queryKey: [...progressKey, "study"], queryFn: api.progressStudy, enabled, retry: false, refetchInterval: 60_000 });
