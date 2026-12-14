import type { ReactNode } from "react";
import { IconAlertCircle, IconInfoCircle } from "@tabler/icons-react";
import { FOCO } from "./ui";

export default function Aviso({ tono, titulo, children, accion }: { tono: "info" | "error"; titulo: string; children: ReactNode; accion?: { texto: string; onClick: () => void } }) {
  const Icono = tono === "info" ? IconInfoCircle : IconAlertCircle;
  const color = tono === "info" ? "text-alta-blue-text" : "text-alta-pink-text";
  return (
    <div role={tono === "info" ? "status" : "alert"} className={`flex gap-3 rounded-[20px] p-4 ${tono === "info" ? "bg-alta-blue-tint" : "bg-alta-pink-tint"}`}>
      <Icono size={20} className={`shrink-0 ${color}`} aria-hidden="true" />
      <div className="flex flex-col items-start gap-1">
        <p className={`text-[15px] font-bold ${color}`}>{titulo}</p>
        <p className="text-sm text-alta-ink-body">{children}</p>
        {accion && (
          <button type="button" onClick={accion.onClick} className={`mt-2 min-h-10 rounded-full border border-alta-ink px-4 text-sm font-bold ${FOCO}`}>
            {accion.texto}
          </button>
        )}
      </div>
    </div>
  );
}
