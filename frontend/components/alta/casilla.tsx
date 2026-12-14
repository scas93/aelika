import { IconCheck } from "@tabler/icons-react";
import { FOCO } from "./ui";

/** Casilla con nombre y explicación debajo. */
export default function Casilla({ nombre, ayuda, marcada, onChange }: { nombre: string; ayuda: string; marcada: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" checked={marcada} onChange={(e) => onChange(e.target.checked)} aria-label={nombre} className="peer sr-only" />
      <span
        aria-hidden="true"
        className={`flex size-6 shrink-0 items-center justify-center rounded-lg border ${marcada ? "border-alta-ink bg-alta-ink text-white" : "border-alta-line-strong bg-white text-transparent"} peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-alta-focus ${FOCO}`}
      >
        <IconCheck size={16} stroke={3} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-base leading-6">{nombre}</span>
        <span className="text-[13px] leading-normal text-alta-ink-muted">{ayuda}</span>
      </span>
    </label>
  );
}
