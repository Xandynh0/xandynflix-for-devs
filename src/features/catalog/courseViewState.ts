// Estado de navegação da página do curso, SÓ em memória (some ao fechar o app): quais módulos
// estavam abertos e onde a página estava rolada quando o usuário foi assistir a uma aula.
// Não é histórico nem progresso (Etapa 5) — serve apenas para "voltar ao curso" sem perder o lugar.

export type CourseView = { open: string[]; scrollTop: number; lessonId: string | null };

/** Estado que o player envia ao voltar para o curso. */
export type FromPlayer = { lessonId: string; modulePath: string[] };

const views = new Map<string, CourseView>();

export const courseViewState = {
  get: (courseId: string): CourseView | undefined => views.get(courseId),
  set: (courseId: string, v: CourseView) => void views.set(courseId, v),
  /** Testes. */
  clear: () => views.clear(),
};
