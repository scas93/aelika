"use client";

import { useCallback, useState } from "react";
import { IconArrowDown, IconArrowUp } from "@tabler/icons-react";
import { crearPaquete, editarPaquete, fetchPaquetes, ordenarPaquetes, type PaqueteGimnasio } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { useEsMovil } from "@/lib/use-es-movil";
import { dinero, limiteTexto, metodosDePago } from "../modelo";
import { ErrorBanner, Pill, SoloRoles, mensajeDe, useCarga } from "../ui";
import FormaPaquete from "./forma-paquete";

export default function PaquetesPage() {
  return (
    <SoloRoles roles={["GERENTE", "DUENO"]}>
      <Paquetes />
    </SoloRoles>
  );
}

function Paquetes() {
  const { token } = useSession();
  const esMovil = useEsMovil();
  const { datos, error, cargar } = useCarga(useCallback(() => fetchPaquetes(token), [token]));
  // null = cerrado; "nuevo" o el paquete que se edita.
  const [forma, setForma] = useState<PaqueteGimnasio | "nuevo" | null>(null);
  const [errorOrden, setErrorOrden] = useState<string | null>(null);

  async function mover(i: number, paso: -1 | 1) {
    const ids = datos!.map((p) => p.id);
    [ids[i], ids[i + paso]] = [ids[i + paso], ids[i]];
    try {
      await ordenarPaquetes(token, ids);
      setErrorOrden(null);
    } catch (err) {
      setErrorOrden(mensajeDe(err, "No se pudo cambiar el orden"));
    }
    await cargar();
  }

  const nombre = (p: PaqueteGimnasio) => (
    <>
      <b>{p.nombre}</b> {p.masElegido && <Pill color="violet">Más elegido</Pill>} {p.esPrueba && <Pill color="blue">Prueba</Pill>}
    </>
  );
  const flechas = (p: PaqueteGimnasio, i: number) => (
    <span style={{ display: "inline-flex", gap: 4 }}>
      <button type="button" className="gym-icono" aria-label={`Subir ${p.nombre}`} disabled={i === 0} onClick={() => mover(i, -1)}>
        <IconArrowUp size={16} />
      </button>
      <button type="button" className="gym-icono" aria-label={`Bajar ${p.nombre}`} disabled={i === datos!.length - 1} onClick={() => mover(i, 1)}>
        <IconArrowDown size={16} />
      </button>
    </span>
  );
  const clases = (p: PaqueteGimnasio) => p.clases ?? "Ilimitadas";
  const visible = (p: PaqueteGimnasio) => <Pill color={p.visible ? "success" : "neutral"}>{p.visible ? "En la tienda" : "Oculto"}</Pill>;
  const editar = (p: PaqueteGimnasio) => (
    <button type="button" className="gym-btn gym-btn--sec gym-btn--sm" aria-label={`Editar ${p.nombre}`} onClick={() => setForma(p)}>
      Editar
    </button>
  );

  return (
    <>
      <div className="gym-fila">
        <p className="gym-sub">Todos duran 30 días desde que se activan. Sin cobros recurrentes.</p>
        <button type="button" className="gym-btn" onClick={() => setForma("nuevo")}>
          Nuevo paquete
        </button>
      </div>
      <ErrorBanner texto={error ?? errorOrden} />

      {!datos ? (
        !error && <p className="gym-sub">Cargando...</p>
      ) : datos.length === 0 ? (
        <div className="gym-vacio">
          <h2>Todavía no tienes paquetes</h2>
          <p>Crea el primero para definir qué vas a vender y cómo se puede pagar.</p>
        </div>
      ) : esMovil ? (
        <ul className="gym-cards">
          {datos.map((p, i) => (
            <li key={p.id} className="gym-card">
              <div className="gym-fila">
                <span>{nombre(p)}</span>
                {flechas(p, i)}
              </div>
              <dl>
                <div><dt>Clases</dt><dd>{clases(p)}</dd></div>
                <div><dt>Precio</dt><dd>{dinero(p.precio)}</dd></div>
                <div><dt>Métodos de pago</dt><dd>{metodosDePago(p)}</dd></div>
                <div><dt>Límite</dt><dd>{limiteTexto(p.limitePorPersona)}</dd></div>
              </dl>
              <div className="gym-fila">
                {visible(p)}
                {editar(p)}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="gym-tablewrap">
          <table className="gym-table">
            <thead>
              <tr>
                <th>Orden</th><th>Paquete</th><th>Clases</th><th>Precio</th><th>Métodos de pago</th><th>Límite por persona</th><th>Visible</th><th />
              </tr>
            </thead>
            <tbody>
              {datos.map((p, i) => (
                <tr key={p.id}>
                  <td>{flechas(p, i)}</td>
                  <td>{nombre(p)}</td>
                  <td className="num">{clases(p)}</td>
                  <td className="num">{dinero(p.precio)}</td>
                  <td>{metodosDePago(p)}</td>
                  <td>{limiteTexto(p.limitePorPersona)}</td>
                  <td>{visible(p)}</td>
                  <td>{editar(p)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {forma && (
        <FormaPaquete
          paquete={forma === "nuevo" ? null : forma}
          hayPrueba={!!datos?.some((p) => p.esPrueba)}
          onClose={() => setForma(null)}
          onGuardar={async (payload) => {
            if (forma === "nuevo") await crearPaquete(token, payload);
            else await editarPaquete(token, forma.id, payload);
            setForma(null);
            await cargar();
          }}
        />
      )}
    </>
  );
}
