// /dev/ui — catálogo vivo dos componentes base e dos tokens (Etapa 5.2). Só em desenvolvimento.
// Valores numéricos aqui são ILUSTRATIVOS (amostras de componente), nunca dados do usuário.
import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { Button, IconButton } from "../components/ui/Button";
import { SearchInput, SegmentedControl, Select } from "../components/ui/form";
import * as Icons from "../components/ui/icons";
import { Spinner } from "../components/ui/Spinner";
import { EmptyState, ErrorState, Skeleton } from "../components/ui/states";
import { Eyebrow, Notice, PageHeader, Stat, Surface, Tag } from "../components/ui/Surface";
import { Wordmark } from "../components/ui/Wordmark";

const SECTIONS = [
  ["marca", "Marca"],
  ["cores", "Cores"],
  ["tipografia", "Tipografia"],
  ["botoes", "Botões"],
  ["formulario", "Formulário"],
  ["rotulos", "Rótulos e selos"],
  ["cabecalho", "Cabeçalho e métricas"],
  ["avisos", "Avisos"],
  ["estados", "Estados"],
  ["superficies", "Superfícies e ícones"],
] as const;

export function UiPage() {
  // ?secao=<id> abre a página já na seção (útil para capturas de tela).
  const [params] = useSearchParams();
  const secao = params.get("secao");
  useEffect(() => {
    if (secao) document.getElementById(secao)?.scrollIntoView();
  }, [secao]);
  return (
    <div className="h-full overflow-y-auto bg-canvas text-fg">
      <header className="sticky top-0 z-10 flex h-16 items-center gap-6 border-b border-border bg-canvas px-8">
        <Wordmark className="text-[20px]" />
        <span className="font-data text-micro uppercase text-fg-subtle">Sistema visual · Etapa 5 · desenvolvimento</span>
        <Link to="/" className="ml-auto text-sm font-bold text-fg-muted underline-offset-4 hover:text-fg hover:underline">
          Voltar ao app
        </Link>
      </header>
      <div className="mx-auto grid max-w-7xl grid-cols-[180px_1fr] gap-12 px-8 pb-24">
        <nav aria-label="Seções" className="sticky top-16 self-start pt-10">
          <ol className="space-y-1.5">
            {SECTIONS.map(([id, label], i) => (
              <li key={id}>
                <a href={`#/dev/ui`} onClick={(e) => (e.preventDefault(), document.getElementById(id)?.scrollIntoView())} className="font-data flex gap-2 text-meta text-fg-subtle hover:text-fg">
                  <span className="text-accent">{String(i + 1).padStart(2, "0")}</span>
                  {label}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <main className="min-w-0 space-y-20 pt-10">
          <Brand />
          <Colors />
          <Type />
          <Buttons />
          <Forms />
          <Labels />
          <Headers />
          <Notices />
          <States />
          <Surfaces />
        </main>
      </div>
    </div>
  );
}

function Section({ id, title, note, children }: { id: (typeof SECTIONS)[number][0]; title: string; note?: ReactNode; children: ReactNode }) {
  const i = SECTIONS.findIndex(([s]) => s === id) + 1;
  return (
    <section id={id} aria-labelledby={`${id}-t`} className="scroll-mt-20">
      <Eyebrow index={String(i).padStart(2, "0")}>Componentes</Eyebrow>
      <h2 id={`${id}-t`} className="font-display mt-3 text-display-lg">
        {title}
      </h2>
      {note && <p className="mt-3 max-w-2xl text-body text-fg-muted">{note}</p>}
      <div className="mt-8">{children}</div>
    </section>
  );
}

function Spec({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <p className="font-data mb-3 text-micro uppercase text-fg-subtle">{label}</p>
      {children}
    </div>
  );
}

function Brand() {
  return (
    <Section id="marca" title="Marca" note="Logo tipográfico provisório. “FLIX” vive no bloco amarelo — a mesma linguagem do item ativo e da barra de assinatura.">
      <div className="grid grid-cols-[2fr_1fr] gap-px bg-border">
        <div className="grid min-h-56 place-items-center bg-canvas p-10">
          <Wordmark className="text-[56px]" />
        </div>
        <div className="grid min-h-56 place-items-center bg-brand p-10">
          <Wordmark className="text-[96px]" compact />
        </div>
        <div className="flex items-center gap-8 bg-surface p-6">
          <Wordmark className="text-[22px]" />
          <Wordmark className="text-[16px]" />
          <Wordmark className="text-[22px]" compact />
        </div>
        <div className="grid place-items-center bg-accent p-6">
          <span className="font-display text-section text-accent-fg">Amarelo é ação</span>
        </div>
      </div>
    </Section>
  );
}

const OFFICIAL = [
  { token: "canvas", name: "Azul-marinho", cls: "bg-canvas border border-border", fg: "text-fg" },
  { token: "fg", name: "Creme", cls: "bg-fg", fg: "text-canvas" },
  { token: "brand", name: "Azul elétrico", cls: "bg-brand", fg: "text-brand-fg" },
  { token: "accent", name: "Amarelo ácido", cls: "bg-accent", fg: "text-accent-fg" },
];
const DERIVED = [
  ["surface", "bg-surface"],
  ["surface-raised", "bg-surface-raised"],
  ["surface-hover", "bg-surface-hover"],
  ["border", "bg-border"],
  ["border-strong", "bg-border-strong"],
  ["fg-muted", "bg-fg-muted"],
  ["fg-subtle", "bg-fg-subtle"],
  ["brand-hover", "bg-brand-hover"],
  ["success", "bg-success"],
  ["warning", "bg-warning"],
  ["danger", "bg-danger"],
] as const;

function useTokenValue(token: string) {
  const [v, setV] = useState("");
  useEffect(() => setV(getComputedStyle(document.documentElement).getPropertyValue(`--xf-color-${token}`).trim().toUpperCase()), [token]);
  return v;
}

function Colors() {
  return (
    <Section id="cores" title="Cores" note="Quatro cores oficiais; os demais tons são derivados. O azul é campo de cor em blocos grandes — nunca texto.">
      <div className="grid grid-cols-4 gap-px bg-border">
        {OFFICIAL.map((c) => (
          <OfficialSwatch key={c.token} {...c} />
        ))}
      </div>
      <div className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
        {DERIVED.map(([token, cls]) => (
          <DerivedSwatch key={token} token={token} cls={cls} />
        ))}
      </div>
    </Section>
  );
}

function OfficialSwatch({ token, name, cls, fg }: { token: string; name: string; cls: string; fg: string }) {
  const v = useTokenValue(token);
  return (
    <div className={`flex h-48 flex-col justify-between p-5 ${cls} ${fg}`}>
      <span className="font-data text-micro uppercase">{token}</span>
      <span>
        <span className="font-display block text-section">{name}</span>
        <span className="font-data text-meta">{v}</span>
      </span>
    </div>
  );
}

function DerivedSwatch({ token, cls }: { token: string; cls: string }) {
  const v = useTokenValue(token);
  return (
    <div>
      <div className={`h-14 border border-border ${cls}`} />
      <p className="font-data mt-2 text-meta text-fg">{token}</p>
      <p className="font-data text-meta text-fg-subtle">{v}</p>
    </div>
  );
}

const TYPE = [
  ["display-xl · 56", "font-display text-display-xl", "Seus cursos, sem pausa"],
  ["display-lg · 48", "font-display text-display-lg", "Biblioteca"],
  ["title · 40", "font-display text-title", "Curso fictício: um título de exemplo em duas linhas"],
  ["section · 20", "font-display text-section", "Módulos do curso"],
  ["body · 15", "text-body", "Selecione a pasta do Google Drive que contém seus cursos. O app lê a estrutura e os nomes dos arquivos — nada é baixado nem alterado."],
  ["body-sm · 14", "text-body-sm text-fg-muted", "Pastas e arquivos com os nomes originais, como estavam na última sincronização."],
  ["meta · 12 · mono", "font-data text-meta text-fg-muted", "12 módulos · 64 aulas · 4 h 22 min · 3,1 GB"],
  ["micro · 11 · mono", "font-data text-micro uppercase text-fg-subtle", "Curso 24 · Front-end"],
] as const;

function Type() {
  return (
    <Section id="tipografia" title="Tipografia" note="Archivo (peso e largura): títulos expandidos, texto normal. JetBrains Mono: números, durações, rótulos.">
      <div className="divide-y divide-border border-y border-border">
        {TYPE.map(([label, cls, text]) => (
          <div key={label} className="grid grid-cols-[170px_1fr] items-baseline gap-6 py-5">
            <span className="font-data text-micro uppercase text-fg-subtle">{label}</span>
            <span className={`${cls} [overflow-wrap:anywhere]`}>{text}</span>
          </div>
        ))}
      </div>
    </Section>
  );
}

function Buttons() {
  const [loading, setLoading] = useState(false);
  const variants = ["primary", "accent", "secondary", "ghost", "danger"] as const;
  return (
    <Section id="botoes" title="Botões" note="Azul para ações de marca, amarelo para a ação principal da tela. No hover, o azul ganha a barra amarela na base.">
      <div className="space-y-6">
        {variants.map((v) => (
          <div key={v} className="grid grid-cols-[110px_1fr] items-center gap-6">
            <span className="font-data text-micro uppercase text-fg-subtle">{v}</span>
            <div className="flex flex-wrap items-center gap-3">
              <Button variant={v} size="lg" icon={v === "accent" ? <Icons.PlayIcon /> : undefined}>
                {v === "accent" ? "Começar curso" : "Ação grande"}
              </Button>
              <Button variant={v}>Ação média</Button>
              <Button variant={v} size="sm">
                Pequena
              </Button>
              <Button variant={v} disabled>
                Desativado
              </Button>
              <Button variant={v} loading>
                Carregando
              </Button>
            </div>
          </div>
        ))}
        <div className="grid grid-cols-[110px_1fr] items-center gap-6">
          <span className="font-data text-micro uppercase text-fg-subtle">ícone</span>
          <div className="flex items-center gap-3">
            <IconButton label="Fechar" icon={<Icons.CloseIcon width={18} height={18} />} />
            <IconButton label="Atualizar" variant="secondary" icon={<Icons.RefreshIcon width={18} height={18} />} />
            <IconButton label="Configurações" size="sm" icon={<Icons.SettingsIcon width={16} height={16} />} />
            <Button variant="primary" icon={<Icons.RefreshIcon />} loading={loading} onClick={() => (setLoading(true), setTimeout(() => setLoading(false), 1500))}>
              Sincronizar agora
            </Button>
          </div>
        </div>
      </div>
    </Section>
  );
}

function Forms() {
  const [q, setQ] = useState("");
  const [dur, setDur] = useState<"todos" | "curtos" | "medios" | "longos">("todos");
  return (
    <Section id="formulario" title="Formulário" note="Borda forte (≥ 3:1), cantos retos, foco pelo anel amarelo. Opção ativa do grupo = bloco amarelo.">
      <div className="flex flex-wrap items-end gap-6">
        <Spec label="Busca">
          <SearchInput aria-label="Buscar (exemplo)" placeholder="Buscar curso…" value={q} onChange={(e) => setQ(e.target.value)} className="w-72" />
        </Spec>
        <Spec label="Grupo de opções">
          <SegmentedControl
            label="Duração (exemplo)"
            value={dur}
            onChange={setDur}
            options={[
              { value: "todos", label: "Todos" },
              { value: "curtos", label: "Até 3 h" },
              { value: "medios", label: "3 a 10 h" },
              { value: "longos", label: "Mais de 10 h" },
            ]}
          />
        </Spec>
        <Spec label="Seleção">
          <Select aria-label="Ordenar (exemplo)" defaultValue="numero">
            <option value="numero">Número</option>
            <option value="nome">Nome</option>
            <option value="duracao">Duração</option>
          </Select>
        </Spec>
        <Spec label="Desativado">
          <Select aria-label="Desativado (exemplo)" disabled>
            <option>2 GB</option>
          </Select>
        </Spec>
      </div>
    </Section>
  );
}

function Labels() {
  return (
    <Section id="rotulos" title="Rótulos e selos">
      <div className="grid grid-cols-2 gap-10">
        <Spec label="Eyebrow">
          <div className="space-y-4">
            <Eyebrow>Biblioteca</Eyebrow>
            <Eyebrow index="03">Módulo</Eyebrow>
          </div>
        </Spec>
        <Spec label="Tag">
          <div className="flex flex-wrap gap-2">
            <Tag>Desafio</Tag>
            <Tag>PDF</Tag>
            <Tag tone="accent">Aula atual</Tag>
            <Tag tone="brand">Novo</Tag>
            <Tag tone="warning">2 pendentes</Tag>
          </div>
        </Spec>
      </div>
    </Section>
  );
}

function Headers() {
  return (
    <Section id="cabecalho" title="Cabeçalho e métricas" note="Valores ilustrativos. Na biblioteca (5.5) as métricas virão do catálogo real.">
      <Surface className="p-8">
        <PageHeader
          eyebrow="Biblioteca"
          title="Nome da pasta da biblioteca"
          description="Descrição curta da página, em creme suavizado, com no máximo duas linhas."
          actions={
            <>
              <Button variant="ghost">Trocar pasta</Button>
              <Button variant="primary" icon={<Icons.RefreshIcon />}>
                Sincronizar agora
              </Button>
            </>
          }
        />
        <dl className="mt-8 grid grid-cols-4 gap-6">
          <Stat size="lg" label="Cursos" value="00" />
          <Stat size="lg" label="Aulas" value="0.000" />
          <Stat size="lg" label="Horas" value="000 h" />
          <Stat size="lg" label="Tamanho" value="00 GB" />
        </dl>
        <dl className="mt-8 grid grid-cols-4 gap-6 border-t border-border pt-6">
          <Stat label="Pastas lidas" value="000" />
          <Stat label="Itens" value="0.000" />
          <Stat label="Vídeos" value="0.000" />
          <Stat label="Tamanho" value="00 GB" />
        </dl>
      </Surface>
      <Spec label="Título longo (quebra sem estourar)" className="mt-8">
        <div className="max-w-md border border-dashed border-border p-4">
          <PageHeader title="Título fictício bem longo: arquiteturas, integrações, exemplos práticos e um projeto completo do zero" />
        </div>
      </Spec>
    </Section>
  );
}

function Notices() {
  return (
    <Section id="avisos" title="Avisos">
      <div className="max-w-2xl space-y-3">
        <Notice tone="info">Este curso não tem aulas disponíveis para assistir.</Notice>
        <Notice tone="success">Sincronização concluída. Nenhuma alteração desde a última vez.</Notice>
        <Notice tone="warning">Sem conexão. Apenas trechos já carregados nesta máquina podem ser reproduzidos.</Notice>
        <Notice tone="danger">A pasta não está acessível no Drive (excluída, na lixeira ou sem permissão).</Notice>
      </div>
    </Section>
  );
}

function States() {
  const [retrying, setRetrying] = useState(false);
  return (
    <Section id="estados" title="Estados" note="Vazio, erro e carregamento com a mesma estrutura em todas as telas.">
      <div className="grid grid-cols-2 gap-10">
        <Spec label="Vazio">
          <EmptyState
            label="Nenhum resultado"
            title="Nenhum curso corresponde à busca."
            action={
              <Button size="sm" variant="ghost" className="-ml-3">
                Limpar filtros
              </Button>
            }
          >
            Tente outro termo ou remova o filtro de duração.
          </EmptyState>
        </Spec>
        <Spec label="Tudo certo">
          <EmptyState label="Revisão" title="Tudo classificado.">
            Nenhum item está pendente de revisão.
          </EmptyState>
        </Spec>
        <Spec label="Erro">
          <ErrorState message="O Google Drive não respondeu a tempo." onRetry={() => (setRetrying(true), setTimeout(() => setRetrying(false), 1500))} retrying={retrying} />
        </Spec>
        <Spec label="Carregando">
          <div className="flex items-start gap-6">
            <div className="flex-1 space-y-2">
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="mt-4 h-24 w-full" />
            </div>
            <div className="flex flex-col items-center gap-4 text-accent">
              <Spinner className="size-6" />
              <span className="text-fg-subtle">
                <Spinner className="size-4" />
              </span>
            </div>
          </div>
        </Spec>
      </div>
    </Section>
  );
}

function Surfaces() {
  const icons = Object.entries(Icons).filter(([n]) => n.endsWith("Icon"));
  return (
    <Section id="superficies" title="Superfícies e ícones" note="Painéis com borda fina e sem sombra. Ícones: traço 2, pontas retas, cor herdada do texto.">
      <div className="grid grid-cols-3 gap-4">
        <div className="border border-border bg-canvas p-5 text-sm text-fg-muted">canvas</div>
        <Surface className="p-5 text-sm text-fg-muted">surface</Surface>
        <div className="rounded-md border border-border bg-surface-raised p-5 text-sm text-fg-muted shadow-pop">surface-raised + shadow-pop (flutuantes)</div>
      </div>
      <ul className="mt-8 grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] border-l border-t border-border">
        {icons.map(([name, Icon]) => (
          <li key={name} className="flex flex-col items-center gap-2 border-b border-r border-border px-2 py-5 text-fg-muted">
            <Icon width={22} height={22} />
            <span className="font-data text-micro text-fg-subtle">{name.replace("Icon", "")}</span>
          </li>
        ))}
      </ul>
      <Spec label="Foco" className="mt-8">
        <p className="text-sm text-fg-muted">Use Tab nesta página: todo controle mostra o anel amarelo de 2 px.</p>
      </Spec>
    </Section>
  );
}
