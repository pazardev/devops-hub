interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  size?: "sm" | "md";
}

export function Switch({
  checked,
  onChange,
  disabled = false,
  label,
  size = "md",
}: SwitchProps) {
  const trackCls = size === "sm" ? "h-5 w-9" : "h-6 w-11";
  const thumbCls = size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4";
  const translateCls =
    size === "sm"
      ? checked
        ? "translate-x-4"
        : "translate-x-1"
      : checked
        ? "translate-x-6"
        : "translate-x-1";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      className={`relative inline-flex shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 disabled:cursor-not-allowed disabled:opacity-50 ${trackCls} ${
        checked
          ? "border-indigo-500 bg-indigo-600"
          : "border-slate-700 bg-slate-800"
      }`}
    >
      <span
        className={`pointer-events-none inline-block transform rounded-full bg-white shadow-sm transition-transform duration-200 ${thumbCls} ${translateCls}`}
      />
    </button>
  );
}
