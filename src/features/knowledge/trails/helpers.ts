// Atalhos para escrever as trilhas (só códigos XF e textos aprovados).
import type { CourseEntry, KnowledgeReq, Step } from "../model";

/** Requisito atendido por qualquer um dos cursos. */
export const any = (...codes: string[]) => ({ anyOf: codes });
/** Requisito em texto livre (lacuna externa ou observação). */
export const text = (t: string) => ({ text: t });
/** Conhecimento exigido (não bloqueia) e os cursos que o atendem. */
export const knows = (knowledge: string, ...satisfiedBy: string[]): KnowledgeReq => ({ knowledge, satisfiedBy });
/** Etapa com um único curso. */
export const one = (code: string, c: Omit<CourseEntry, "code">): Pick<Step, "paths"> => ({ paths: [{ courses: [{ code, ...c }] }] });
