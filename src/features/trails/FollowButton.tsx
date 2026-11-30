import { Button } from "../../components/ui/Button";
import { CheckIcon } from "../../components/ui/icons";
import { toAppError } from "../../lib/ipc";
import type { Trail } from "../knowledge/model";
import { useFollowedTrail, useFollowTrail } from "../knowledge/useKnowledge";

/**
 * "Seguir trilha": uma única trilha atual, escolhida pelo usuário. Seguir outra substitui a atual
 * (sem confirmação); "Deixar de seguir" limpa a escolha. Só grava a configuração — progresso, XP,
 * conquistas e sessões não mudam.
 */
export function FollowButton({ trail }: { trail: Trail }) {
  const followed = useFollowedTrail();
  const follow = useFollowTrail();
  const isFollowing = followed.trail?.slug === trail.slug;
  const other = followed.trail && !isFollowing ? followed.trail : null;
  const err = follow.error ? toAppError(follow.error).message : null;

  return (
    <div className="flex flex-col items-start gap-2" data-follow={isFollowing ? "seguindo" : "nao"}>
      {isFollowing ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-data inline-flex h-10 items-center gap-2 bg-accent px-3.5 text-micro font-bold uppercase text-accent-fg" role="status">
            <CheckIcon width={16} height={16} aria-hidden="true" />
            Seguindo
          </span>
          <Button variant="ghost" size="sm" loading={follow.isPending} onClick={() => follow.mutate(null)}>
            Deixar de seguir
          </Button>
        </div>
      ) : (
        <Button variant="primary" loading={follow.isPending} disabled={followed.isPending} onClick={() => follow.mutate(trail.slug)}>
          Seguir trilha
        </Button>
      )}
      {other && <p className="text-xs text-fg-subtle">Você segue {other.name}. Seguir esta substitui a atual; o progresso não muda.</p>}
      {err && (
        <p role="alert" className="text-xs text-danger">
          {err}
        </p>
      )}
    </div>
  );
}
