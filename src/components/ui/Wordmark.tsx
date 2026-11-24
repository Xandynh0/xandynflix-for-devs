/** Marca textual provisória — será substituída pelo logotipo definitivo do XandynFlix. */
export function Wordmark({ className = "text-xl" }: { className?: string }) {
  return (
    <span className={`font-extrabold tracking-[-0.04em] leading-none select-none ${className}`} aria-label="XandynFlix">
      <span className="text-fg">Xandyn</span>
      <span className="text-accent">Flix</span>
    </span>
  );
}
