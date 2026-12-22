"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { fetchPagosGimnasio, type CanalDePago, type EstadoPagoPanel, type FilaDePago } from "@/lib/api";
import { useSession } from "@/lib/session-context";
import { hoyYYYYMMDD } from "@/lib/fecha";
import { dinero, fechaConAnio, telefonoBonito } from "../modelo";
import { Campo, ENLACE, ErrorBanner, SoloRoles, TEXTO_SUAVE, useCarga } from "../ui";
import Aviso from "../../_components/Aviso";
import Badge from "../../_components/Badge";
import Button from "../../_components/Button";
import Card from "../../_components/Card";
import SummaryCard, { SUMMARY_GRID } from "../../_components/SummaryCard";
import Table from "../../_components/Table";
import Tabs from "../../_components/Tabs";
import RegistrarCompra from "../socios/registrar-compra";
import { ESTADO_PAGO } from "./estados";
import { BOTON_DE_ACCION, ModalAnularEfectivo, ModalDeReembolso } from "./modales";

const ESTADOS_POR_CANAL: Record<CanalDePago, EstadoPagoPanel[]> = {
  EN_LINEA: ["PAGADO", "EN_REEMBOLSO", "REEMBOLSADO", "REEMBOLSADO_FUERA", "EN_DISPUTA", "DISPUTA_PERDIDA"],
  RECEPCION: ["PAGADO", "ANULADO", "DESHECHO"],
};

export default function PagosPage() {
  return (
    <SoloRoles roles={["GERENTE", "DUENO"]}>
      <Pagos />
    </SoloRoles>
  );
}

function Pagos() {
  const { token } = useSession();
  const [canal, setCanal] = useState<CanalDePago>("EN_LINEA");
  // El periodo empieza en el mes en curso.
  const [desde, setDesde] = useState(() => `${hoyYYYYMMDD().slice(0, 7)}-01`);
  const [hasta, setHasta] = useState(hoyYYYYMMDD);
  const [estado, setEstado] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [q, setQ] = useState("");
  const [pagina, setPagina] = useState(1);
  const [elegido, setElegido] = useState<FilaDePago | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const [hecho, setHecho] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(busqueda.trim());
      setPagina(1);
    }, 300);
    return () => clearTimeout(t);
  }, [busqueda]);

  const rangoValido = desde !== "" && hasta !== "" && desde <= hasta;
  const { datos, error, cargar } = useCarga(
    useCallback(
      () => fetchPagosGimnasio(token, { canal, ...(rangoValido ? { desde, hasta } : {}), estado: estado || undefined, q: q || undefined, pagina }),
      [token, canal, desde, hasta, rangoValido, estado, q, pagina],
    ),
  );

  const cambiar = (fijar: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    fijar(e.target.value);
    setPagina(1);
  };

  function terminado(mensaje: string) {
    setElegido(null);
    setHecho(mensaje);
    void cargar();
  }

  const boton = (f: FilaDePago) =>
    f.accion && (
      <Button size="tabla" variant={f.accion === "REVISAR" ? "secondary" : "danger"} className="whitespace-nowrap" onClick={() => setElegido(f)}>
        {f.metodo === "EFECTIVO" ? "Marcar anulado" : BOTON_DE_ACCION[f.accion]}
      </Button>
    );

  const t = datos?.totales;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={TEXTO_SUAVE}>{datos ? `Del ${fechaConAnio(datos.desde)} al ${fechaConAnio(datos.hasta)}` : " "}</p>
        <Button size="barra" onClick={() => setRegistrando(true)}>
          Registrar compra
        </Button>
      </div>
      <Tabs
        items={[
          { key: "EN_LINEA", label: "En línea" },
          { key: "RECEPCION", label: "En recepción" },
        ]}
        active={canal}
        onChange={(k) => {
          setCanal(k as CanalDePago);
          setEstado("");
          setPagina(1);
          setHecho(null);
        }}
      />
      <Card padding={16} className="grid grid-cols-4 gap-3 max-md:grid-cols-2">
        <Campo etiqueta="Desde">
          <input type="date" className="admin-input" value={desde} max={hasta || undefined} onChange={cambiar(setDesde)} />
        </Campo>
        <Campo etiqueta="Hasta">
          <input type="date" className="admin-input" value={hasta} min={desde || undefined} onChange={cambiar(setHasta)} />
        </Campo>
        <Campo etiqueta="Estado">
          <select className="admin-input" value={estado} onChange={cambiar(setEstado)}>
            <option value="">Todos</option>
            {ESTADOS_POR_CANAL[canal].map((e) => (
              <option key={e} value={e}>
                {ESTADO_PAGO[e].texto}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Socio">
          <input className="admin-input" placeholder="Nombre o teléfono" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        </Campo>
      </Card>
      {!rangoValido && <Aviso>Elige una fecha inicial y una final, en orden.</Aviso>}
      <ErrorBanner texto={error} />
      {hecho && (
        <p role="status" className="text-sm font-semibold text-admin-ink">
          {hecho}
        </p>
      )}
      <div className={SUMMARY_GRID}>
        <SummaryCard label="Cobrado" value={t && dinero(t.cobrado)} error={null} />
        <SummaryCard label="Reembolsado" value={t && dinero(t.reembolsado)} error={null} />
        {t && Number(t.perdidoEnDisputas) > 0 && <SummaryCard label="Disputas perdidas: por recuperar" value={dinero(t.perdidoEnDisputas)} error={null} />}
        <SummaryCard label="Neto" value={t && dinero(t.neto)} error={null} />
      </div>
      {t && Number(t.perdidoEnDisputas) > 0 && (
        <p className={TEXTO_SUAVE}>Las disputas perdidas no restan de tu neto: Aelika recupera ese monto según los términos del servicio.</p>
      )}
      {!datos ? (
        !error && <p className={TEXTO_SUAVE}>Cargando...</p>
      ) : datos.filas.length === 0 ? (
        <Card className="text-center">
          <p className={TEXTO_SUAVE}>No hay pagos con estos filtros.</p>
        </Card>
      ) : (
        <Table<FilaDePago>
          data={datos.filas}
          rowKey={(f) => f.id}
          columns={[
            {
              key: "socio",
              header: "Socio",
              movil: true,
              render: (f) => (
                <span className="block min-w-0">
                  <Link href={`/dashboard/gimnasio/socios/${f.socio.id}`} className={ENLACE}>
                    {f.socio.nombre}
                  </Link>
                  <span className={`block whitespace-nowrap ${TEXTO_SUAVE}`}>{telefonoBonito(f.socio.telefono)}</span>
                  {/* En el teléfono la columna del paquete no cabe. */}
                  <span className={`block md:hidden ${TEXTO_SUAVE}`}>
                    {f.paquete} · {fechaConAnio(f.fecha)}
                  </span>
                </span>
              ),
            },
            {
              key: "paquete",
              header: "Paquete y fecha",
              render: (f) => (
                <span className="block">
                  {f.paquete}
                  <span className={`block ${TEXTO_SUAVE}`}>
                    {fechaConAnio(f.fecha)}, {f.hora}
                  </span>
                  <span className={`block ${TEXTO_SUAVE}`}>
                    {f.metodo === "TARJETA" ? "Tarjeta" : "Efectivo"}
                    {f.confirmadaPor ? ` · Confirmó ${f.confirmadaPor}` : ""}
                  </span>
                </span>
              ),
            },
            { key: "monto", header: "Monto", align: "right", compact: true, movil: true, render: (f) => dinero(f.monto) },
            {
              key: "estado",
              header: "Estado",
              compact: true,
              movil: true,
              render: (f) => (
                <span className="flex flex-col items-start gap-1.5 max-md:[&>span]:h-auto max-md:[&>span]:whitespace-normal max-md:[&>span]:py-0.5">
                  <Badge variant={ESTADO_PAGO[f.estado].variante}>{ESTADO_PAGO[f.estado].texto}</Badge>
                  {boton(f)}
                </span>
              ),
            },
          ]}
          // Bajo la fila, a lo ancho: avisos y quién hizo qué.
          expandedRow={(f) =>
            f.aviso || f.notas.length ? (
              <span className="flex flex-col gap-1">
                {f.aviso && <span className="text-sm font-semibold text-admin-ink">{f.aviso}</span>}
                {f.notas.map((n) => (
                  <span key={n} className={TEXTO_SUAVE}>
                    {n}
                  </span>
                ))}
              </span>
            ) : null
          }
          pagination={{
            page: datos.pagina,
            limit: datos.porPagina,
            total: datos.total,
            totalPages: Math.max(1, Math.ceil(datos.total / datos.porPagina)),
            onPrevious: () => setPagina((p) => p - 1),
            onNext: () => setPagina((p) => p + 1),
          }}
        />
      )}
      {elegido?.accion && elegido.metodo === "TARJETA" && (
        <ModalDeReembolso
          token={token}
          pago={{ id: elegido.id, accion: elegido.accion, paquete: elegido.paquete, socio: elegido.socio.nombre, monto: elegido.monto }}
          onClose={() => {
            setElegido(null);
            void cargar();
          }}
          onHecho={terminado}
        />
      )}
      {elegido?.metodo === "EFECTIVO" && (
        <ModalAnularEfectivo token={token} compraId={elegido.id} paquete={elegido.paquete} socio={elegido.socio.nombre} onClose={() => setElegido(null)} onHecho={terminado} />
      )}
      {registrando && (
        <RegistrarCompra onClose={() => setRegistrando(false)} onRegistrada={() => void cargar()} />
      )}
    </div>
  );
}
