import type { ReactNode } from "react";
import type { AreaId } from "../knowledge/areas";

/**
 * Identidade gráfica de cada área: um desenho de traço (currentColor) sobre o campo de cor da
 * marca. Só tokens: o traço herda a cor do texto do pai; os destaques usam `text-accent`.
 * Decorativo (aria-hidden). Sem animação.
 *   Tecnologia — linhas de código e chaves · IA — rede de nós · Design — curva de Bézier com
 *   alças · Negócios — barras ascendentes · áreas vazias — grade pontilhada.
 */
export function AreaArt({ area, className = "", fit = "xMidYMid slice" }: { area: AreaId; className?: string; fit?: string }) {
  return (
    <svg viewBox="0 0 320 180" preserveAspectRatio={fit} fill="none" stroke="currentColor" aria-hidden="true" className={className} data-area-art={area}>
      {ART[area] ?? <Dots />}
    </svg>
  );
}

const Dots = () => (
  <g strokeWidth="2" strokeLinecap="square" opacity="0.5">
    {Array.from({ length: 9 }, (_, r) => Array.from({ length: 16 }, (_, c) => <path key={`${r}-${c}`} d={`M${12 + c * 20} ${10 + r * 20}h0`} />))}
  </g>
);

const CODE_LINES = [
  [0, 120],
  [24, 150],
  [24, 92],
  [48, 132],
  [48, 70],
  [24, 108],
  [0, 64],
  [24, 140],
  [48, 96],
  [24, 76],
];

const ART: Partial<Record<AreaId, ReactNode>> = {
  "tecnologia-e-programacao": (
    <g strokeWidth="6" strokeLinecap="square">
      <g opacity="0.55">
        {CODE_LINES.map(([x, w], i) => (
          <path key={i} d={`M${150 + x} ${22 + i * 15}h${w * 0.8}`} />
        ))}
      </g>
      <path className="text-accent" d="M62 30c-22 0-22 10-22 30s-4 30-20 30c16 0 20 10 20 30s0 30 22 30" strokeWidth="8" />
      <path d="M118 30c22 0 22 10 22 30s4 30 20 30c-16 0-20 10-20 30s0 30-22 30" strokeWidth="8" opacity="0.8" />
      <path className="text-accent" d="M150 157h40" strokeWidth="8" />
    </g>
  ),
  "inteligencia-artificial": (
    <g strokeWidth="2.5">
      {[
        [40, 40, 120, 30],
        [40, 40, 110, 95],
        [40, 140, 110, 95],
        [40, 140, 130, 150],
        [120, 30, 200, 60],
        [110, 95, 200, 60],
        [110, 95, 200, 125],
        [130, 150, 200, 125],
        [200, 60, 280, 90],
        [200, 125, 280, 90],
        [120, 30, 200, 125],
        [130, 150, 200, 60],
      ].map(([a, b, c, d], i) => (
        <path key={i} d={`M${a} ${b}L${c} ${d}`} opacity="0.55" />
      ))}
      {[
        [40, 40],
        [40, 140],
        [120, 30],
        [110, 95],
        [130, 150],
        [200, 60],
        [200, 125],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="9" strokeWidth="4" />
      ))}
      <circle className="text-accent" cx="280" cy="90" r="16" strokeWidth="8" />
    </g>
  ),
  "design-e-criatividade": (
    <g strokeWidth="5">
      <circle cx="96" cy="92" r="58" opacity="0.5" />
      <path d="M150 34h96v96h-96z" opacity="0.5" />
      <path className="text-accent" d="M30 150C90 150 100 40 170 40s90 110 130 110" strokeWidth="7" />
      <g strokeWidth="3">
        <path d="M170 40h-56M170 40h56" />
        <path d="M108 34h12v12h-12zM220 34h12v12h-12z" />
        <path className="text-accent" d="M163 33h14v14h-14z" strokeWidth="4" />
      </g>
    </g>
  ),
  "negocios-e-financas": (
    <g strokeLinecap="square">
      {[
        [40, 60],
        [90, 84],
        [140, 72],
        [190, 112],
        [240, 140],
      ].map(([x, h], i) => (
        <path key={i} d={`M${x} 166v-${h}`} strokeWidth="26" opacity={0.35 + i * 0.1} />
      ))}
      <path className="text-accent" d="M28 96l62-28 50 14 50-42 72-26" strokeWidth="7" />
      <path className="text-accent" d="M246 14h28v28" strokeWidth="7" />
    </g>
  ),
};
