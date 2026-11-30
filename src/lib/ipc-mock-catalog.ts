// Catálogo FICTÍCIO do backend simulado (navegador e testes). Nenhum nome real.
import type { CourseCard, CourseDetail, DriveEntry, DriveListing, LessonContext, LessonRef, LessonView, MaterialView, ModuleView, PendingItem } from "./ipc";

const MIN = 60_000;

type L = { id: string; n: string | null; t: string; min: number | null; tags?: string[]; att?: MaterialView[] };
type M = { id: string; n: string; t: string; orig: string; lessons: L[]; materials?: MaterialView[] };
type C = {
  id: string;
  n: string | null;
  t: string;
  orig: string;
  hours?: number;
  modules: M[];
  lessons?: L[];
  groups?: { id: string; t: string; materials: MaterialView[] }[];
};

const pdf = (id: string, t: string): MaterialView => ({ driveId: id, title: t, kind: "pdf", size: 1_200_000 });

export const MOCK_COURSES: C[] = [
  {
    id: "c-aurora",
    n: "1",
    t: "Curso Aurora",
    orig: "01 - Curso Aurora (8h)",
    hours: 8,
    modules: [
      {
        id: "m-aurora-1",
        n: "1",
        t: "Primeiros raios",
        orig: "Mod 01 - Primeiros raios",
        lessons: [
          { id: "v-a12", n: "1.2", t: "Boas-vindas à aurora", min: 8 },
          { id: "v-a13", n: "1.3", t: "Desafio do horizonte", min: 12, tags: ["challenge"], att: [pdf("p-a13", "Desafio do horizonte")] },
          { id: "v-a110", n: "1.10", t: "Fim do módulo fictício", min: 5 },
        ],
        materials: [pdf("p-res", "Resumo do módulo")],
      },
      {
        id: "m-aurora-2",
        n: "2",
        t: "Céu noturno",
        orig: "Mod 02 - Céu noturno",
        lessons: [
          { id: "v-a21", n: "2.1", t: "Projeto prático da constelação", min: 20, tags: ["project"] },
          { id: "v-a22", n: "2.2", t: "Observação guiada", min: null },
        ],
      },
    ],
    groups: [{ id: "g-aurora", t: "Materiais", materials: [pdf("p-apo", "Apostila da aurora")] }],
  },
  {
    id: "c-orbita",
    n: "2",
    t: "Curso Órbita Baixa",
    orig: "02 - Curso Órbita Baixa",
    modules: [
      {
        id: "m-orbita-1",
        n: "1",
        t: "Lançamento",
        orig: "Mod 01 - Lançamento",
        lessons: [
          { id: "v-o11", n: "1.1", t: "Contagem regressiva", min: 6 },
          { id: "v-o12", n: "1.2", t: "Ignição", min: 9 },
        ],
      },
    ],
  },
  {
    id: "c-zenite",
    n: "10",
    t: "Curso Zênite",
    orig: "10 - Curso Zênite (2h)",
    hours: 2,
    modules: [{ id: "m-zenite-1", n: "1", t: "Ponto mais alto", orig: "Mod 01 - Ponto mais alto", lessons: [{ id: "v-z11", n: "1.1", t: "Ponto mais alto", min: 15 }] }],
  },
  {
    id: "c-sem",
    n: null,
    t: "Curso sem numeração",
    orig: "Curso sem numeração",
    modules: [],
    lessons: [{ id: "v-s1", n: null, t: "Visão panorâmica", min: 7 }],
  },
];

const lesson = (l: L, i: number): LessonView => ({
  driveId: l.id,
  title: l.t,
  number: l.n,
  position: i + 1,
  durationMs: l.min == null ? null : l.min * MIN,
  tags: l.tags ?? [],
  attachments: l.att ?? [],
});

const sum = (ls: L[]) => ls.reduce((a, l) => a + (l.min ?? 0) * MIN, 0);

function card(c: C, i: number): CourseCard {
  const all = [...(c.lessons ?? []), ...c.modules.flatMap((m) => m.lessons)];
  const materials =
    all.reduce((a, l) => a + (l.att?.length ?? 0), 0) +
    c.modules.reduce((a, m) => a + (m.materials?.length ?? 0), 0) +
    (c.groups ?? []).reduce((a, g) => a + g.materials.length, 0);
  return {
    driveId: c.id,
    title: c.t,
    number: c.n,
    position: i + 1,
    collection: null,
    declaredHours: c.hours ?? null,
    modules: c.modules.length,
    lessons: all.length,
    materials,
    durationMs: sum(all),
    lessonsWithoutDuration: all.filter((l) => l.min == null).length,
    ordinal: 1,
  };
}

export const mockCourses = (): CourseCard[] => MOCK_COURSES.map(card);

export function mockCourse(id: string): CourseDetail | null {
  const i = MOCK_COURSES.findIndex((c) => c.id === id);
  if (i < 0) return null;
  const c = MOCK_COURSES[i];
  const modules: ModuleView[] = c.modules.map((m, k) => ({
    driveId: m.id,
    title: m.t,
    number: m.n,
    position: k + 1,
    lessons: m.lessons.map(lesson),
    materials: m.materials ?? [],
    groups: [],
    modules: [],
    lessonCount: m.lessons.length,
    durationMs: sum(m.lessons),
  }));
  return {
    course: card(c, i),
    lessons: (c.lessons ?? []).map(lesson),
    modules,
    materials: [],
    groups: (c.groups ?? []).map((g) => ({ driveId: g.id, title: g.t, materials: g.materials })),
  };
}

/** Contexto da aula para o player: mesma ordem da página do curso (aulas soltas, depois módulos). */
export function mockLessonContext(courseId: string, lessonId: string): LessonContext | null {
  const d = mockCourse(courseId);
  if (!d) return null;
  type F = { lesson: LessonView; path: ModuleView[]; siblings: LessonView[] };
  const flat: F[] = d.lessons.map((l) => ({ lesson: l, path: [], siblings: d.lessons }));
  const walk = (m: ModuleView, path: ModuleView[]) => {
    const p = [...path, m];
    m.lessons.forEach((l) => flat.push({ lesson: l, path: p, siblings: m.lessons }));
    m.modules.forEach((s) => walk(s, p));
  };
  d.modules.forEach((m) => walk(m, []));
  const i = flat.findIndex((f) => f.lesson.driveId === lessonId);
  if (i < 0) return null;
  const ref = (f: F): LessonRef => ({ driveId: f.lesson.driveId, title: f.lesson.title, number: f.lesson.number, moduleTitle: f.path.at(-1)?.title ?? null });
  const f = flat[i];
  const imm = f.path.at(-1);
  return {
    course: d.course,
    lesson: f.lesson,
    modules: f.path.map((m) => ({ driveId: m.driveId, title: m.title, number: m.number })),
    siblings: f.siblings,
    index: i + 1,
    total: flat.length,
    previous: i > 0 ? ref(flat[i - 1]) : null,
    next: i + 1 < flat.length ? ref(flat[i + 1]) : null,
    moduleMaterials: imm?.materials ?? [],
    moduleGroups: imm?.groups ?? [],
    courseMaterials: d.materials,
    courseGroups: d.groups,
  };
}

// ---- estrutura original (nomes "originais" fictícios) ----
type Raw = { e: DriveEntry; parent: string | null };
function buildRaw(rootId: string, rootName: string): Map<string, Raw> {
  const m = new Map<string, Raw>();
  const add = (id: string, name: string, kind: string, parent: string | null, extra: Partial<DriveEntry> = {}) =>
    m.set(id, { e: { driveId: id, name, kind, size: null, durationMs: null, children: 0, ...extra }, parent });
  add(rootId, rootName, "folder", null);
  for (const c of MOCK_COURSES) {
    add(c.id, c.orig, "folder", rootId);
    for (const l of c.lessons ?? []) add(l.id, `${l.t}.mp4`, "video", c.id, { size: 9e7, durationMs: (l.min ?? 0) * MIN });
    for (const md of c.modules) {
      add(md.id, md.orig, "folder", c.id);
      for (const l of md.lessons) {
        add(l.id, `${l.n} - ${l.t}.mp4`, "video", md.id, { size: 9e7, durationMs: l.min == null ? null : l.min * MIN });
        for (const a of l.att ?? []) add(a.driveId, `${l.n} - ${a.title}.pdf`, "pdf", md.id, { size: a.size });
      }
      for (const a of md.materials ?? []) add(a.driveId, `${a.title.toLowerCase()}.pdf`, "pdf", md.id, { size: a.size });
    }
    for (const g of c.groups ?? []) {
      add(g.id, g.t, "folder", c.id);
      for (const a of g.materials) add(a.driveId, `${a.title.toLowerCase()}.pdf`, "pdf", g.id, { size: a.size });
    }
  }
  add("aux", "50 lista auxiliar", "folder", rootId);
  add("aux-txt", "lista.txt", "text", "aux", { size: 380 });
  for (const r of m.values()) if (r.parent) m.get(r.parent)!.e.children += 1;
  return m;
}

export function mockDrive(rootId: string, rootName: string, folderId: string | null): DriveListing | null {
  const m = buildRaw(rootId, rootName);
  const f = m.get(folderId ?? rootId);
  if (!f || f.e.kind !== "folder") return null;
  const ancestors: DriveEntry[] = [];
  let p = f.parent;
  while (p) {
    const r = m.get(p)!;
    ancestors.unshift(r.e);
    p = r.parent;
  }
  const coll = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });
  const entries = [...m.values()]
    .filter((r) => r.parent === f.e.driveId)
    .map((r) => r.e)
    .sort((a, b) => Number(a.kind !== "folder") - Number(b.kind !== "folder") || coll.compare(a.name, b.name));
  return { folder: f.e, ancestors, entries };
}

// ---- pendências fictícias (correspondem a pastas existentes na estrutura simulada) ----

export function mockPending(rootName: string): PendingItem[] {
  const base = (p: Partial<PendingItem> & Pick<PendingItem, "driveId" | "category" | "title" | "originalName" | "reasons">): PendingItem => ({
    role: "material",
    kind: "pdf",
    band: "low",
    location: [rootName],
    openFolderId: "lib",
    ...p,
  });
  return [
    base({ driveId: "bin-1", category: "unknown", role: "unknown", kind: "other", title: "dados.bin", originalName: "dados.bin", reasons: ["UNKNOWN_EXTENSION"], location: [rootName, "01 - Curso Aurora (8h)", "Mod 01 - Primeiros raios"], openFolderId: "m-aurora-1" }),
    base({ driveId: "aux", category: "empty_or_aux", role: "ignored", kind: "folder", title: "50 lista auxiliar", originalName: "50 lista auxiliar", reasons: ["NO_MEDIA"], openFolderId: "aux" }),
    base({ driveId: "amb-1", category: "material", title: "notas", originalName: "1.4 - notas.pdf", reasons: ["AMBIGUOUS_ATTACHMENT"], location: [rootName, "02 - Curso Órbita Baixa", "Mod 01 - Lançamento"], openFolderId: "m-orbita-1" }),
    base({ driveId: "aux-txt", category: "material", kind: "text", title: "lista", originalName: "lista.txt", reasons: ["AMBIGUOUS_PARENT"], location: [rootName, "50 lista auxiliar"], openFolderId: "aux" }),
    base({ driveId: "solto", category: "structure", role: "unknown", kind: "video", title: "video-solto", originalName: "video-solto.mp4", reasons: ["UNEXPECTED_DEPTH"] }),
    base({ driveId: "v-fora", category: "numbering", role: "lesson", kind: "video", title: "Fora do lugar", originalName: "3.1 - Fora do lugar.mp4", reasons: ["STRUCTURE_MATCH", "PATTERN_PROVEN", "NUMBER_PREFIX_MISMATCH"], location: [rootName, "10 - Curso Zênite (2h)", "Mod 01 - Ponto mais alto"], openFolderId: "m-zenite-1" }),
  ];
}
