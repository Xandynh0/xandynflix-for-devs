// Ponto focal por capa definitiva (opcional). Só quando o enquadramento padrão
// (`DEFAULT_FOCUS` em covers.ts: rosto no terço superior) cortar o rosto em alguma capa.
// Chave: código da capa ("xf-007", "xf-031b"). Valores: CSS `object-position`.
export const COVER_FOCUS: Record<string, { position: string; heroPosition: string }> = {};
