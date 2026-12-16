import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";

export interface SingleSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface Props {
  label?: string;
  placeholder?: string;
  options: SingleSelectOption[];
  value: string;
  onChange: (next: string) => void;
  searchPlaceholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  className?: string;
  dropdownWidthClass?: string;
}

export function SingleSelect({
  label,
  placeholder = "Seleccionar...",
  options,
  value,
  onChange,
  searchPlaceholder = "Buscar...",
  searchable = true,
  disabled = false,
  className = "",
  dropdownWidthClass = "w-72",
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
    if (open && searchable) {
      setTimeout(() => searchInputRef.current?.focus(), 0);
    } else {
      setQuery("");
    }
  }, [open, searchable]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel && o.sublabel.toLowerCase().includes(q)) ||
        o.value.toLowerCase().includes(q)
    );
  }, [options, query]);

  const selectedOpt = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const buttonText = selectedOpt
    ? label
      ? `${label}: ${selectedOpt.label}`
      : selectedOpt.label
    : label
      ? `${label}: ${placeholder}`
      : placeholder;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!disabled) setOpen((o) => !o);
        }}
        className={`inline-flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs transition disabled:cursor-not-allowed disabled:opacity-50 ${
          open
            ? "border-indigo-500 bg-indigo-500/10 text-indigo-200"
            : "border-slate-700 bg-slate-950 text-slate-200 hover:border-indigo-500/70"
        }`}
      >
        <span className="truncate font-medium">{buttonText}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          className={`absolute left-0 z-50 mt-1.5 max-w-[92vw] rounded-xl border border-slate-700 bg-slate-900 p-2 shadow-2xl ${dropdownWidthClass}`}
        >
          {searchable && (
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pr-2.5 pl-8 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          <div className="max-h-60 space-y-0.5 overflow-y-auto pr-1">
            {filteredOptions.length === 0 ? (
              <div className="py-4 text-center text-xs text-slate-500">Sin coincidencias</div>
            ) : (
              filteredOptions.map((opt) => {
                const active = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                      active
                        ? "bg-indigo-600/20 text-indigo-200"
                        : "text-slate-300 hover:bg-slate-800/70"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{opt.label}</div>
                      {opt.sublabel && (
                        <div className="truncate font-mono text-[10px] text-slate-400">
                          {opt.sublabel}
                        </div>
                      )}
                    </div>
                    {active && <Check className="h-3.5 w-3.5 shrink-0 text-indigo-400" />}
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
