"use client";
import { brl } from "@/lib/format";
import type { Product } from "@pata-beer/shared-types";
import { useId, useMemo, useRef, useState } from "react";

const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const MAX = 60;

/**
 * Campo de busca de produto: digitando qualquer pedaço do nome abre a lista de
 * todos que combinam, para tocar no certo (o datalist do navegador quase não
 * funciona no celular). A lista empurra o conteúdo, não fica cortada em janela.
 */
export function ProductPicker({
  products,
  value,
  fallbackName,
  onPick,
  label = "Produto no sistema",
}: {
  products: Product[];
  value: string;
  /** Nome a mostrar se o produto não está mais na lista. */
  fallbackName?: string | null;
  onPick: (product: Product) => void;
  label?: string;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const selectedName = products.find((p) => p.id === value)?.name ?? (value ? (fallbackName ?? "") : "");

  const index = useMemo(() => products.map((p) => ({ p, key: normalize(p.name) })), [products]);
  // Abriu sem digitar e já tem produto: mostra os parecidos (mesma primeira palavra).
  const search = query.trim() || selectedName.split(/\s+/)[0] || "";
  const matches = useMemo(() => {
    const words = normalize(search).split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    return index
      .filter(({ key }) => words.every((w) => key.includes(w)))
      .sort((a, b) => Number(b.key.startsWith(words[0])) - Number(a.key.startsWith(words[0])) || a.key.localeCompare(b.key))
      .map(({ p }) => p);
  }, [index, search]);
  const shown = matches.slice(0, MAX);

  function pick(p: Product) {
    onPick(p);
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
  }

  return (
    <div className="block text-xs text-muted">
      <label>
        {label}
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          value={open ? query : selectedName}
          placeholder={open && selectedName ? selectedName : "Digite parte do nome, ex.: monster"}
          onFocus={() => {
            setQuery("");
            setActive(0);
            setOpen(true);
            // No celular o teclado cobre metade da tela: sobe o campo para a lista caber.
            if (window.innerWidth < 640) setTimeout(() => inputRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }), 250);
          }}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.min(Math.max(a + (e.key === "ArrowDown" ? 1 : -1), 0), Math.max(shown.length - 1, 0)));
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (query.trim() && shown[active]) pick(shown[active]);
            } else if (e.key === "Escape") inputRef.current?.blur();
          }}
          className="mt-1 w-full scroll-mt-24 rounded border px-2 py-2 text-sm text-zinc-900"
        />
      </label>
      {open && (
        <ul
          id={listId}
          role="listbox"
          // segura o foco no campo enquanto toca ou rola a lista
          onMouseDown={(e) => e.preventDefault()}
          className="mt-1 max-h-64 overflow-y-auto overscroll-contain rounded-lg border bg-white shadow-sm"
        >
          {shown.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={p.id === value}
              onClick={() => pick(p)}
              className={`flex cursor-pointer items-center justify-between gap-3 border-b px-3 py-2.5 text-sm text-zinc-900 last:border-0 hover:bg-zinc-100 ${i === active && query ? "bg-zinc-100" : ""}`}
            >
              <span className={p.id === value ? "font-semibold" : ""}>{p.name}</span>
              <span className="shrink-0 text-xs text-muted">{brl(p.priceSale)}</span>
            </li>
          ))}
          {matches.length > MAX && <li className="px-3 py-2 text-xs">Mais {matches.length - MAX}: digite mais uma palavra para diminuir a lista.</li>}
          {matches.length === 0 && <li className="px-3 py-2.5 text-sm">{search ? "Nenhum produto com esse nome." : "Digite parte do nome para ver a lista."}</li>}
        </ul>
      )}
    </div>
  );
}
