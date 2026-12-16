import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";

export interface MultiSelectOption {
  value: string;
  label: string;
}

interface Props {
  label: string;
  options: MultiSelectOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  searchPlaceholder?: string;
}

export function MultiSelect({
  label,
  options,
  selected,
  onChange,
  searchPlaceholder = "Buscar...",
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => searchInputRef.current?.focus(), 0);
    } else {
      setQuery("");
    }
  }, [open]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query]);

  const toggleValue = (val: string) => {
    if (selected.includes(val)) {
      onChange(selected.filter((v) => v !== val));
    } else {
      onChange([...selected, val]);
    }
  };

  const selectAllFiltered = () => {
    const next = new Set(selected);
    for (const o of filteredOptions) next.add(o.value);
    onChange(Array.from(next));
  };

  const summaryText = useMemo(() => {
    if (selected.length === 0) return `${label}: Todos`;
    if (selected.length === 1) {
      const found = options.find((o) => o.value === selected[0]);
      return `${label}: ${found ? found.label : selected[0]}`;
    }
    return `${label}: ${selected.length} sel.`;
  }, [label, options, selected]);

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition ${
            selected.length > 0
              ? "border-indigo-500/60 bg-indigo-500/15 text-indigo-200"
              : "border-slate-700 bg-slate-950 text-slate-200 hover:border-slate-600"
          }`}
        >
          <span className="max-w-44 truncate">{summaryText}</span>
          {selected.length > 0 && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onChange([]);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  onChange([]);
                }
              }}
              title="Limpiar filtro"
              className="rounded p-0.5 text-indigo-300 hover:bg-indigo-500/30"
            >
              <X className="h-3 w-3" />
            </span>
          )}
          <ChevronDown className={`h-3.5 w-3.5 text-slate-400 transition ${open ? "rotate-180" : ""}`} />
        </button>
      </div>

      {open && (
        <div className="absolute left-0 z-40 mt-1.5 w-64 rounded-xl border border-slate-700 bg-slate-900 p-2 shadow-2xl">
          {/* Search Input */}
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1 pr-2.5 pl-8 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {/* Quick Actions */}
          <div className="mb-1.5 flex items-center justify-between border-b border-slate-800 pb-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => onChange([])}
              className={`rounded px-1.5 py-0.5 transition ${
                selected.length === 0
                  ? "bg-indigo-500/20 font-medium text-indigo-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Todos
            </button>
            <div className="flex items-center gap-2">
              {filteredOptions.length > 0 && (
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="text-slate-400 hover:text-indigo-300"
                >
                  Marcar visibles
                </button>
              )}
              {selected.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="text-slate-400 hover:text-rose-300"
                >
                  Limpiar
                </button>
              )}
            </div>
          </div>

          {/* Options List */}
          <div className="max-h-56 space-y-0.5 overflow-y-auto pr-0.5">
            {filteredOptions.length === 0 ? (
              <div className="py-3 text-center text-xs text-slate-500">Sin coincidencias</div>
            ) : (
              filteredOptions.map((opt) => {
                const isChecked = selected.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleValue(opt.value)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                      isChecked
                        ? "bg-indigo-500/15 text-indigo-200"
                        : "text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        isChecked
                          ? "border-indigo-500 bg-indigo-600 text-white"
                          : "border-slate-600 bg-slate-950"
                      }`}
                    >
                      {isChecked && <Check className="h-3 w-3" />}
                    </span>
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
