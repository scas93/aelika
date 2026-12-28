"use client";

import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import Image from "next/image";
// Importado (no desde /public): en el host de la tienda, proxy.ts reescribiría /marca/… como si fuera una liga.
import logoAelika from "@/public/marca/aelika-logo-color-claro.svg";

// Piezas visuales compartidas de la tienda del gimnasio. Los estilos están en tienda.css.
export const TARJETA = "gym-tarjeta";
export const BOTON = "gym-btn gym-btn--primario";
export const BOTON_SECUNDARIO = "gym-btn gym-btn--secundario";
/** El único azul fijo: solo para cobrar. */
export const BOTON_PAGAR = "gym-btn gym-btn--pagar";
export const BOTON_CHICO = "gym-btn gym-btn--secundario gym-btn--chico";
export const TITULO = "gym-titulo";
export const SUAVE = "gym-nota";

const TRAZOS = {
  calendario: <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  estrella: <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" />,
  llave: <><circle cx="8" cy="15" r="4" /><path d="M10.9 12.1 19.5 3.5M16 7l2.5 2.5" /></>,
  reloj: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  flecha: <path d="m9 6 6 6-6 6" />,
  pin: <><path d="M12 21s-6.5-5.7-6.5-11a6.5 6.5 0 0 1 13 0c0 5.3-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></>,
  telefono: <path d="M6.5 3.5h3l1.5 4.3-2 1.4a11 11 0 0 0 5.8 5.8l1.4-2 4.3 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2z" />,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.5h.01" /></>,
  exito: <><circle cx="12" cy="12" r="8.5" /><path d="m8.5 12.2 2.4 2.4 4.6-4.8" /></>,
  alerta: <><path d="M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" /><path d="M12 9.5v4M12 17h.01" /></>,
  error: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5v5.5M12 16.5h.01" /></>,
};
export type NombreIcono = keyof typeof TRAZOS;

export function Icono({ nombre }: { nombre: NombreIcono }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {TRAZOS[nombre]}
    </svg>
  );
}

const ICONO_DE_AVISO = { info: "info", alerta: "alerta", error: "error", exito: "exito" } as const;

/** Aviso con ícono. `role` es «alert» para errores de una acción y «status» para lo que hay que notar. */
export function Aviso({
  tipo,
  titulo,
  children,
  role,
}: {
  tipo: keyof typeof ICONO_DE_AVISO;
  titulo?: ReactNode;
  children?: ReactNode;
  role?: "alert" | "status";
}) {
  return (
    <div role={role} className={`gym-aviso gym-aviso--${tipo}`}>
      <Icono nombre={ICONO_DE_AVISO[tipo]} />
      <div className="min-w-0">
        {titulo && <p className="gym-aviso__titulo">{titulo}</p>}
        {children && <p className={titulo ? "gym-aviso__texto" : ""}>{children}</p>}
      </div>
    </div>
  );
}

export type TonoPildora = "exito" | "rosa" | "violeta" | "neutro" | "marca" | "ambar";

export function Pildora({ tono, children }: { tono: TonoPildora; children: ReactNode }) {
  return <span className={`gym-pildora gym-pildora--${tono}`}>{children}</span>;
}

/** Lista agrupada; sus hijos son `FilaMenu`. */
export function Menu({ children }: { children: ReactNode }) {
  return <div className="gym-menu">{children}</div>;
}

export function FilaMenu({
  icono,
  titulo,
  detalle,
  onClick,
}: {
  icono: NombreIcono;
  titulo: string;
  detalle: string;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="gym-menu__fila active:opacity-80">
      <span className="gym-menu__icono">
        <Icono nombre={icono} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-bold">{titulo}</span>
        <span className="text-[13px] text-(--apagado)">{detalle}</span>
      </span>
      <span className="size-5 shrink-0 text-(--apagado)">
        <Icono nombre="flecha" />
      </span>
    </button>
  );
}

/** «Atrás», o el nombre de la pantalla a la que regresa. */
export function Atras({ onClick, a = "Atrás" }: { onClick: () => void; a?: string }) {
  return (
    <button type="button" onClick={onClick} className="gym-enlace">
      {a}
    </button>
  );
}

/** Campo con su error debajo. `prefijo` va fijo dentro del campo; los demás atributos, al `input`. */
export function Campo({
  etiqueta,
  opcional,
  prefijo,
  error,
  ...input
}: { etiqueta: string; opcional?: boolean; prefijo?: string; error?: string | null } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const caja = <input id={id} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} {...input} />;
  return (
    <div className="gym-campo">
      <span>
        <label htmlFor={id}>{etiqueta}</label>
        {opcional && <small> Opcional</small>}
      </span>
      {prefijo ? (
        <div className="gym-campo__prefijo">
          <span aria-hidden="true">{prefijo}</span>
          {caja}
        </div>
      ) : (
        caja
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="gym-campo__error">
          <Icono nombre="error" />
          {error}
        </p>
      )}
    </div>
  );
}

export function Pie() {
  return (
    <footer className="flex items-center justify-center gap-2 p-4 text-xs font-semibold text-(--apagado)">
      Hecho con
      <Image src={logoAelika} alt="aelika" width={63} height={14} className="h-3.5 w-auto" />
    </footer>
  );
}

/** Renglones «dato · valor» de una compra o solicitud, con línea entre ellos. */
export function Filas({ filas }: { filas: [string, ReactNode][] }) {
  return (
    <dl className={`${TARJETA} gym-filas`}>
      {filas.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Una opción de un grupo de radio: círculo, título y detalle. */
export function Opcion({
  marcada,
  titulo,
  etiqueta,
  detalle,
  ...boton
}: { marcada: boolean; titulo: ReactNode; etiqueta?: ReactNode; detalle: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" role="radio" aria-checked={marcada} className="gym-opcion" {...boton}>
      <span aria-hidden="true" className="gym-radio" />
      <span className="flex min-w-0 flex-col">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold">{titulo}</span>
          {etiqueta}
        </span>
        <span className="text-[13px] text-(--apagado)">{detalle}</span>
      </span>
    </button>
  );
}

/** Encabezado centrado de una pantalla de resultado: ícono, título y una línea. */
export function Resultado({
  icono,
  tono,
  titulo,
  children,
}: {
  icono: NombreIcono;
  tono: "exito" | "info" | "alerta" | "neutro";
  titulo: string;
  children?: ReactNode;
}) {
  return (
    <div className="gym-resultado">
      <span className={`gym-resultado__icono gym-resultado__icono--${tono}`}>
        <Icono nombre={icono} />
      </span>
      <h1 className={TITULO}>{titulo}</h1>
      {children && <p className={SUAVE}>{children}</p>}
    </div>
  );
}
