import type { InputHTMLAttributes, SelectHTMLAttributes } from "react";
import { ChevronDownIcon, SearchIcon } from "./icons";

// Controles de formulário: borda forte (≥ 3:1 sobre o fundo — WCAG 1.4.11), cantos retos,
// foco pelo anel amarelo global. Papéis nativos preservados (searchbox, combobox, group/button).

const field =
  "h-10 w-full rounded-md border border-border-strong bg-canvas font-sans text-sm normal-case tracking-normal text-fg transition-fast hover:border-fg-subtle disabled:opacity-45";

/** Campo de busca (`type="search"`, papel `searchbox`). Passe `aria-label` ou um `<label>`. */
export function SearchInput({ className = "", ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  return (
    <span className={`relative block ${className}`}>
      <SearchIcon width={16} height={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle" />
      <input type="search" {...rest} className={`${field} pl-9 pr-3 placeholder:text-fg-subtle`} />
    </span>
  );
}

/** Lista de seleção nativa (papel `combobox`), com seta própria. */
export function Select({ className = "", children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={`relative inline-block ${className}`}>
      <select {...rest} className={`${field} cursor-pointer appearance-none pl-3 pr-9`}>
        {children}
      </select>
      <ChevronDownIcon width={16} height={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-fg-subtle" />
    </span>
  );
}

/**
 * Grupo de opções exclusivas (papel `group` + botões com `aria-pressed`).
 * A opção ativa é um bloco amarelo com texto marinho.
 */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  className = "",
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={`inline-flex border border-border-strong ${className}`}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={`h-[38px] px-3.5 text-xs font-bold transition-fast ${i > 0 ? "border-l border-border-strong" : ""} ${
              on ? "bg-accent text-accent-fg" : "text-fg-muted hover:bg-surface-hover hover:text-fg"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
