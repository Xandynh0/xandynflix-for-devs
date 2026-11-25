import { Tag } from "../../components/ui/Surface";
import { formatBytes } from "../../lib/format";
import type { MaterialView } from "../../lib/ipc";
import { MATERIAL_LABEL } from "../catalog/labels";

/** Material na tela do player (Etapa 5.7): tipo em selo, nome e tamanho em mono — mesma linguagem da página do curso. */
export function PlayerMaterialRow({ a }: { a: MaterialView }) {
  return (
    <li className="flex min-w-0 items-center gap-3 text-sm">
      <Tag className="shrink-0">{MATERIAL_LABEL[a.kind ?? "other"] ?? "Arquivo"}</Tag>
      <span className="min-w-0 truncate text-fg-muted">{a.title}</span>
      {a.size ? <span className="font-data shrink-0 text-meta tabular-nums text-fg-subtle">{formatBytes(a.size)}</span> : null}
    </li>
  );
}
