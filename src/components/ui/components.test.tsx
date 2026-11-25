// Componentes base (Etapa 5.2): papéis e nomes acessíveis, estados e comportamento mínimo.
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button, IconButton } from "./Button";
import { SearchInput, SegmentedControl, Select } from "./form";
import { CloseIcon } from "./icons";
import { EmptyState, ErrorState } from "./states";
import { Eyebrow, Notice, PageHeader, Stat, Tag } from "./Surface";
import { Wordmark } from "./Wordmark";

describe("componentes base", () => {
  it("logo tem nome acessível único, nas duas formas", () => {
    render(
      <>
        <Wordmark />
        <Wordmark compact />
      </>,
    );
    expect(screen.getAllByRole("img", { name: "XandynFlix" })).toHaveLength(2);
  });

  it("botão: carregando fica ocupado e não clica; desativado não clica", () => {
    const onClick = vi.fn();
    render(
      <>
        <Button loading onClick={onClick}>
          Sincronizar
        </Button>
        <Button disabled onClick={onClick}>
          Trocar
        </Button>
      </>,
    );
    const busy = screen.getByRole("button", { name: "Sincronizar" });
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).toBeDisabled();
    fireEvent.click(busy);
    fireEvent.click(screen.getByRole("button", { name: "Trocar" }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("botão de ícone exige nome acessível", () => {
    render(<IconButton label="Fechar" icon={<CloseIcon />} />);
    expect(screen.getByRole("button", { name: "Fechar" })).toHaveAttribute("type", "button");
  });

  it("grupo de opções: papel group, aria-pressed e troca de valor", () => {
    function Demo() {
      const [v, setV] = useState<"a" | "b">("a");
      return <SegmentedControl label="Duração" value={v} onChange={setV} options={[{ value: "a", label: "Todos" }, { value: "b", label: "Até 5 h" }]} />;
    }
    render(<Demo />);
    expect(screen.getByRole("group", { name: "Duração" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Todos" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Até 5 h" }));
    expect(screen.getByRole("button", { name: "Até 5 h" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Todos" })).toHaveAttribute("aria-pressed", "false");
  });

  it("busca e seleção mantêm os papéis nativos", () => {
    render(
      <>
        <SearchInput aria-label="Buscar cursos" />
        <Select aria-label="Ordenar por" defaultValue="b">
          <option value="a">A</option>
          <option value="b">B</option>
        </Select>
      </>,
    );
    expect(screen.getByRole("searchbox", { name: "Buscar cursos" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Ordenar por" })).toHaveValue("b");
  });

  it("estados: vazio é status, erro é alerta e oferece nova tentativa", () => {
    const retry = vi.fn();
    render(
      <>
        <EmptyState title="Nada aqui." />
        <ErrorState message="Falhou." onRetry={retry} />
      </>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Nada aqui.");
    expect(screen.getByRole("alert")).toHaveTextContent("Falhou.");
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("aviso, cabeçalho, métrica, rótulo e selo renderizam o conteúdo", () => {
    render(
      <>
        <Notice tone="info">Informação</Notice>
        <PageHeader eyebrow="Biblioteca" title="Título" description="Descrição" />
        <dl>
          <Stat label="Cursos" value="12" />
        </dl>
        <Eyebrow index="01">Seção</Eyebrow>
        <Tag tone="accent">Aula atual</Tag>
      </>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Informação");
    expect(screen.getByRole("heading", { level: 1, name: "Título" })).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("Aula atual")).toBeInTheDocument();
  });
});
