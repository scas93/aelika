"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchSocios } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { ESTADO_SOCIO, clasesTexto, fechaConAnio, telefonoBonito } from "../modelo";
import { ErrorBanner, TEXTO_SUAVE, useCarga } from "../ui";
import Badge from "../../_components/Badge";
import BarraBusqueda from "../../_components/BarraFiltros";
import Card from "../../_components/Card";
import Table from "../../_components/Table";
import FormaSocio from "./forma-socio";
import RegistrarCompra from "./registrar-compra";

/** Socios del gimnasio: lista con búsqueda por nombre o teléfono y paginación. Los 3 roles la ven. */
export default function SociosPage() {
  const { token } = useSession();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [pagina, setPagina] = useState(1);
  const [panel, setPanel] = useState<"socio" | "compra" | null>(null);
  const { datos, error, cargar } = useCarga(useCallback(() => fetchSocios(token, { q, pagina }), [token, q, pagina]));

  return (
    <div className="flex flex-col gap-4">
      <BarraBusqueda
        placeholder="Buscar por nombre o teléfono"
        onBuscar={(t) => {
          setQ(t);
          setPagina(1);
        }}
        acciones={[{ key: "nuevo", label: "Nuevo socio", onClick: () => setPanel("socio") }]}
        crear={{ label: "Registrar compra", onClick: () => setPanel("compra") }}
      />
      <ErrorBanner texto={error} />
      {!datos ? (
        !error && <p className={TEXTO_SUAVE}>Cargando...</p>
      ) : datos.total === 0 ? (
        <Card className="flex flex-col items-center gap-2 text-center">
          <h2 className="text-base font-bold text-admin-ink">{q ? "Sin resultados" : "Todavía no tienes socios"}</h2>
          <p className={TEXTO_SUAVE}>{q ? "No hay socios con ese nombre o teléfono." : "Agrega un socio o registra una compra para empezar."}</p>
        </Card>
      ) : (
        <Table
          data={datos.socios}
          rowKey={(s) => s.id}
          onRowClick={(s) => router.push(`/dashboard/gimnasio/socios/${s.id}`)}
          pagination={{
            page: datos.pagina,
            totalPages: datos.paginas,
            total: datos.total,
            limit: datos.porPagina,
            onPrevious: () => setPagina((p) => Math.max(1, p - 1)),
            onNext: () => setPagina((p) => p + 1),
          }}
          columns={[
            {
              key: "nombre",
              header: "Socio",
              movil: true,
              truncate: true,
              render: (s) => (
                <span className="block min-w-0 truncate">
                  <span className="font-semibold">{s.nombre}</span>
                  <span className={`block truncate ${TEXTO_SUAVE}`}>{telefonoBonito(s.telefono)}</span>
                </span>
              ),
            },
            {
              key: "paquete",
              header: "Paquete",
              render: (s) =>
                s.paquete ? (
                  <span className="block">
                    {s.paquete.nombre}
                    <span className={`block ${TEXTO_SUAVE}`}>{s.paquete.ilimitado ? "Ilimitadas" : `${clasesTexto(s.paquete.clasesRestantes)} restantes`}</span>
                  </span>
                ) : (
                  "—"
                ),
            },
            { key: "vence", header: "Vence", compact: true, render: (s) => (s.paquete ? fechaConAnio(s.paquete.venceEl) : "—") },
            {
              key: "estado",
              header: "Estado",
              compact: true,
              movil: true,
              render: (s) => <Badge variant={ESTADO_SOCIO[s.estado].variante}>{ESTADO_SOCIO[s.estado].texto}</Badge>,
            },
          ]}
        />
      )}

      {panel === "socio" && (
        <FormaSocio
          socio={null}
          token={token}
          onClose={() => setPanel(null)}
          onGuardado={(s) => {
            setPanel(null);
            router.push(`/dashboard/gimnasio/socios/${s.id}`);
          }}
        />
      )}
      {panel === "compra" && <RegistrarCompra onClose={() => setPanel(null)} onRegistrada={() => void cargar()} />}
    </div>
  );
}
