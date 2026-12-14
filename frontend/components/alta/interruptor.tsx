import { FOCO } from "./ui";

/** Fila con interruptor: nombre, estado debajo y el control a la derecha. */
export default function Interruptor({ nombre, estado, activo, onChange }: { nombre: string; estado: string; activo: boolean; onChange: (activo: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3">
      <span className="flex min-w-0 flex-col">
        <span className="text-base font-bold leading-tight">{nombre}</span>
        <span className="text-[13px] font-medium text-alta-ink-muted">{estado}</span>
      </span>
      <input type="checkbox" role="switch" aria-label={nombre} checked={activo} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        aria-hidden="true"
        className={`relative h-7 w-12 shrink-0 rounded-full bg-alta-line-strong transition-colors after:absolute after:left-[3px] after:top-[3px] after:size-[22px] after:rounded-full after:bg-white after:transition-transform peer-checked:bg-alta-ink peer-checked:after:translate-x-5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-alta-focus ${FOCO}`}
      />
    </label>
  );
}
