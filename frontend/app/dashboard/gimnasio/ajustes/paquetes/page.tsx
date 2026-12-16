"use client";

import { useCallback, useState } from "react";
import { IconArrowDown, IconArrowUp } from "@tabler/icons-react";
import { crearPaquete, editarPaquete, fetchPaquetes, ordenarPaquetes, type PaqueteGimnasio } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { dinero, limiteTexto, metodosDePago } from "../../modelo";
import { ErrorBanner, SoloRoles, TEXTO_SUAVE, mensajeDe, useCarga } from "../../ui";
import VolverAjustesLink from "../../../ajustes/volver-link";
import { AJUSTES_GIMNASIO } from "../secciones";
import Badge from "../../../_components/Badge";
import Button from "../../../_components/Button";
import Card from "../../../_components/Card";
import Table from "../../../_components/Table";
import FormaPaquete from "./forma-paquete";

export default function PaquetesPage() {
  return (
    <div className="flex flex-col gap-4">
      <VolverAjustesLink href={AJUSTES_GIMNASIO} />
      <SoloRoles roles={["GERENTE", "DUENO"]}>
        <Paquetes />
      </SoloRoles>
    </div>
  );
}

function Paquetes() {
  const { token } = useSession();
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
    <span className="flex flex-wrap items-center gap-1.5">
      <span className="font-semibold">{p.nombre}</span>
      {p.masElegido && <Badge color="bg-violet-100 text-violet-800">Más elegido</Badge>}
      {p.esPrueba && <Badge color="bg-blue-100 text-blue-800">Prueba</Badge>}
    </span>
  );
  const flechas = (p: PaqueteGimnasio) => {
    const i = datos!.indexOf(p);
    return (
      <span className="inline-flex gap-1">
        <Button variant="secondary" size="tabla" className="!px-2" aria-label={`Subir ${p.nombre}`} disabled={i === 0} onClick={() => mover(i, -1)}>
          <IconArrowUp size={14} />
        </Button>
        <Button variant="secondary" size="tabla" className="!px-2" aria-label={`Bajar ${p.nombre}`} disabled={i === datos!.length - 1} onClick={() => mover(i, 1)}>
          <IconArrowDown size={14} />
        </Button>
      </span>
    );
  };
  const clases = (p: PaqueteGimnasio) => p.clases ?? "Ilimitadas";
  const visible = (p: PaqueteGimnasio) => <Badge variant={p.visible ? "exito" : "neutro"}>{p.visible ? "En la tienda" : "Oculto"}</Badge>;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className={TEXTO_SUAVE}>Todos duran 30 días desde que se activan. Sin cobros recurrentes.</p>
        <Button size="barra" className="shrink-0" onClick={() => setForma("nuevo")}>
          Nuevo paquete
        </Button>
      </div>
      <ErrorBanner texto={error ?? errorOrden} />

      {!datos ? (
        !error && <p className={TEXTO_SUAVE}>Cargando...</p>
      ) : datos.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 text-center">
          <h2 className="text-base font-bold text-admin-ink">Todavía no tienes paquetes</h2>
          <p className={TEXTO_SUAVE}>Crea el primero para definir qué vas a vender y cómo se puede pagar.</p>
        </Card>
      ) : (
        <Table
          data={datos}
          rowKey={(p) => p.id}
          columns={[
            { key: "orden", header: "Orden", compact: true, render: flechas },
            {
              key: "nombre",
              header: "Paquete",
              movil: true,
              render: (p) => (
                <>
                  {nombre(p)}
                  <span className={`mt-1 flex flex-col items-start gap-1 ${TEXTO_SUAVE} md:hidden`}>
                    <span>Clases: {clases(p)}</span>
                    <span>{metodosDePago(p)}</span>
                    <span>{limiteTexto(p.limitePorPersona)}</span>
                    {visible(p)}
                    {flechas(p)}
                  </span>
                </>
              ),
            },
            { key: "clases", header: "Clases", render: clases },
            { key: "precio", header: "Precio", compact: true, movil: true, render: (p) => dinero(p.precio) },
            { key: "metodos", header: "Métodos de pago", render: metodosDePago },
            { key: "limite", header: "Límite por persona", render: (p) => limiteTexto(p.limitePorPersona) },
            { key: "visible", header: "Visible", compact: true, render: visible },
            {
              key: "accion",
              header: "",
              compact: true,
              movil: true,
              align: "right",
              render: (p) => (
                <Button variant="secondary" size="tabla" aria-label={`Editar ${p.nombre}`} onClick={() => setForma(p)}>
                  Editar
                </Button>
              ),
            },
          ]}
        />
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
    </div>
  );
}
