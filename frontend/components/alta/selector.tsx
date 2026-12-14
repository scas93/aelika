import { useId, type ReactNode, type SelectHTMLAttributes } from "react";
import { IconChevronDown } from "@tabler/icons-react";
import { borde, ETIQUETA, FOCO } from "./ui";

export default function Selector({ etiqueta, error = false, children, ...select }: SelectHTMLAttributes<HTMLSelectElement> & { etiqueta: string; error?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className={ETIQUETA}>
        {etiqueta}
      </label>
      <div className="relative">
        <select
          id={id}
          aria-invalid={error || undefined}
          className={`h-[52px] w-full appearance-none rounded-xl border bg-white pl-4 pr-10 text-[17px] font-medium text-alta-ink ${borde(error ? "error" : "neutral")} ${FOCO}`}
          {...select}
        >
          {children}
        </select>
        <IconChevronDown size={20} aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2" />
      </div>
    </div>
  );
}
