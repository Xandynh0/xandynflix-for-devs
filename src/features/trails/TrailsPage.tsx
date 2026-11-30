import { PageHeader } from "../../components/ui/Surface";
import { plural } from "../catalog/labels";
import { AREAS } from "../knowledge/areas";
import { TRAILS } from "../knowledge/trails";
import { useFollowedTrail, useKnowledge } from "../knowledge/useKnowledge";
import { TrailCard } from "./TrailCard";

/**
 * Trilhas de aprendizagem (curadoria aprovada): "por onde começo e o que estudo depois?".
 * Agrupadas por área; cada trilha é um cartão-pôster com o progresso REAL (etapas concluídas).
 */
export function TrailsPage() {
  const catalog = useKnowledge();
  const followed = useFollowedTrail().trail;
  const groups = AREAS.map((a) => ({ area: a, trails: TRAILS.filter((t) => t.area === a.id) })).filter((g) => g.trails.length);
  return (
    <div className="px-10 pb-16 pt-10 animate-fade-up">
      <div className="mx-auto max-w-6xl">
        <PageHeader
          eyebrow="Trilhas de aprendizagem"
          title="Por onde começar e o que estudar depois"
          description="Sequências organizadas a partir dos cursos da sua biblioteca. Cada trilha mostra a ordem recomendada, o que é obrigatório e o que aprofunda, e avisa com clareza o que ainda falta no catálogo."
        />
        {groups.map(({ area, trails }) => (
          <section key={area.id} aria-labelledby={`trilhas-${area.id}`} className="mt-10">
            <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3">
              <h2 id={`trilhas-${area.id}`} className="font-display text-section text-fg">
                {area.name}
              </h2>
              <p className="font-data text-meta text-fg-subtle">{plural(trails.length, "trilha", "trilhas")}</p>
            </div>
            <ol className="mt-5 grid gap-5 lg:grid-cols-2" aria-label={`Trilhas de ${area.name}`}>
              {trails.map((t) => (
                <TrailCard key={t.slug} t={t} catalog={catalog} following={followed?.slug === t.slug} />
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}
