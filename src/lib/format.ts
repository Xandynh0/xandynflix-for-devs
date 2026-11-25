const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** Tamanho em unidades DECIMAIS (1 GB = 10⁹ bytes), pt-BR: 1500 → "1,5 KB"; 80,4e9 → "80,4 GB". */
export function formatBytes(bytes: number, fractionDigits = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const i = Math.min(Math.floor(Math.log10(bytes) / 3), UNITS.length - 1);
  const v = bytes / 1000 ** i;
  const digits = i === 0 || Number.isInteger(v) ? 0 : fractionDigits;
  return `${v.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${UNITS[i]}`;
}

/** Iniciais para o avatar: "Maria da Silva" → "MS"; e-mail como reserva. */
export function initials(name: string | null | undefined, email?: string | null): string {
  const src = (name ?? "").trim();
  if (src) {
    const parts = src.split(/\s+/).filter((p) => p.length > 2 || src.split(/\s+/).length === 1);
    const first = parts[0]?.[0] ?? "";
    const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
    return (first + last).toUpperCase();
  }
  return (email?.[0] ?? "?").toUpperCase();
}

export function percent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, (part / total) * 100));
}

/** 3_725_000 ms → "1 h 2 min"; < 1 min → "< 1 min". */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0 min";
  const totalMin = Math.floor(ms / 60_000);
  if (totalMin < 1) return "< 1 min";
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Segundos com uma casa: 3900 → "3,9 s". */
export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
}

export function formatNumber(n: number): string {
  return n.toLocaleString("pt-BR");
}

/** Data/hora local curta: "24/11/2026 21:30". */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** "agora mesmo", "há 5 min", "há 3 h", "há 2 dias". */
export function formatRelative(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "nunca";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "—";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return "agora mesmo";
  const min = Math.round(s / 60);
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "há 1 dia" : `há ${d} dias`;
}

/** Relógio do player: 5 → "0:05"; 754 → "12:34"; 3723 → "1:02:03". */
export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const t = Math.floor(seconds);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
