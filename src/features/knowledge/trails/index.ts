// As nove trilhas aprovadas, na ordem de exibição. Curso novo NÃO entra automaticamente numa
// trilha: revisão de conteúdo e aprovação da curadoria antes.
import type { Trail } from "../model";
import { backEndJava } from "./back-end-java-e-apis";
import { bancoDeDados } from "./banco-de-dados";
import { frontEnd } from "./desenvolvimento-front-end";
import { fundamentos } from "./fundamentos-de-programacao";
import { pentest } from "./pentest-e-seguranca-ofensiva";
import { appSec } from "./seguranca-de-aplicacoes";
import { nuvem } from "./seguranca-em-nuvem";
import { ui } from "./ui-design-e-figma";
import { ux } from "./ux-design";

export const TRAILS: Trail[] = [fundamentos, frontEnd, backEndJava, bancoDeDados, appSec, pentest, nuvem, ux, ui];

export const trailBySlug = (slug: string | null | undefined) => TRAILS.find((t) => t.slug === slug) ?? null;

/** Índice de exibição da trilha ("01"…"09"). */
export const trailIndex = (t: Trail) => String(TRAILS.indexOf(t) + 1).padStart(2, "0");
