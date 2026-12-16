import type { ReactNode } from "react";

interface Props {
  text: string;
  children: ReactNode;
  position?: "top" | "bottom" | "right";
}

export function Tooltip({ text, children, position = "top" }: Props) {
  const posClasses =
    position === "bottom"
      ? "top-full mt-2 left-1/2 -translate-x-1/2"
      : position === "right"
        ? "left-full ml-2 top-1/2 -translate-y-1/2"
        : "bottom-full mb-2 left-1/2 -translate-x-1/2";

  return (
    <span className="group relative inline-flex">
      {children}
      <span
        role="tooltip"
        className={`pointer-events-none absolute z-50 w-max max-w-64 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-center text-[11px] leading-snug font-normal text-slate-200 opacity-0 shadow-xl transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 ${posClasses}`}
      >
        {text}
      </span>
    </span>
  );
}
