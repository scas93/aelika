"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import LogoNegocio from "@/components/marca/logo-negocio";
import { colorDeMarca } from "@/lib/marca";
import {
  api,
  TiendaGimnasioError,
  fechaConAnio,
  type ClaseTienda,
  type HorarioTienda,
  type InfoGimnasio,
  type PaqueteTienda,
  type Socio,
} from "@/lib/gimnasio-tienda-api";
import Acceso from "./acceso";
import { Atras, BOTON, ERROR, EXITO, AVISO, Horario, ListaPaquetes, OpcionMenu, SUAVE, TARJETA } from "./comunes";
import { DetalleClase, DetalleClaseVisitante, InicioSocio, MiPaquete, Reservaciones } from "./socio";
import { ElegirPaquete, PagarEnRecepcion, SolicitudExistente, TarjetaSolicitud } from "./pedir";
import { Compra, ResultadoDePagoPantalla } from "./pagar";

interface Datos {
  info: InfoGimnasio;
  /** null = visitante. */
  socio: Socio | null;
  horario: HorarioTienda;
  paquetes: PaqueteTienda[];
}

async function cargarSocio(slug: string): Promise<Socio | null> {
  try {
    return await api.yo(slug);
  } catch (e) {
    if (e instanceof TiendaGimnasioError && e.status === 401) return null;
    throw e;
  }
}

async function cargar(slug: string): Promise<Datos> {
  const info = await api.info(slug);
  const socio = await cargarSocio(slug);
  const [horario, paquetes] = await Promise.all([socio ? api.agenda(slug) : api.horario(slug), socio ? api.paquetesSocio(slug) : api.paquetes(slug)]);
  return { info, socio, horario, paquetes };
}

export default function TiendaGimnasio() {
  const { slug } = useParams<{ slug: string }>();
  const ruta = usePathname();
  const vista = useSearchParams().get("v") ?? "inicio";
  const [datos, setDatos] = useState<Datos | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<{ texto: string; clase: string } | null>(null);
  const [claseId, setClaseId] = useState<string | null>(null);
  /** El paquete que llega marcado a «Comprar paquete» («Pedir de nuevo»). */
  const [paqueteInicial, setPaqueteInicial] = useState<string | null>(null);
  /** El paquete de «Tu compra» y el pago con tarjeta que se está verificando. */
  const [paqueteCompra, setPaqueteCompra] = useState<PaqueteTienda | null>(null);
  const [intentoId, setIntentoId] = useState<string | null>(null);

  const recargar = useCallback(async () => {
    try {
      setDatos(await cargar(slug));
      setFallo(null);
    } catch (e) {
      setFallo(e instanceof Error ? e.message : "Algo salió mal.");
    }
  }, [slug]);

  useEffect(() => {
    let activo = true;
    cargar(slug).then(
      (d) => activo && setDatos(d),
      (e: unknown) => activo && setFallo(e instanceof Error ? e.message : "Algo salió mal."),
    );
    return () => {
      activo = false;
    };
  }, [slug]);

  // Las pantallas viven en `?v=`, así el botón «atrás» del celular funciona.
  const ir = useCallback(
    (destino: string) => {
      setMensaje(null);
      window.history.pushState(null, "", destino === "inicio" ? ruta : `${ruta}?v=${destino}`);
      window.scrollTo(0, 0);
      // Lugares y saldo cambian mientras se navega.
      void recargar();
    },
    [ruta, recargar],
  );

  /** La sesión pudo terminar (cambio de teléfono, caducidad): se vuelve a leer todo y, sin sesión, al inicio. */
  const alFallar = useCallback(
    (e: unknown) => {
      if (e instanceof TiendaGimnasioError && e.status === 401) {
        ir("inicio");
        setMensaje({ texto: e.message, clase: AVISO });
      } else void recargar();
    },
    [ir, recargar],
  );

  if (!datos)
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center p-6 text-center">
        <p className="text-sm">{fallo ?? "Cargando…"}</p>
      </main>
    );

  const { info, socio, horario, paquetes } = datos;
  const inicio = () => ir("inicio");
  const clase: ClaseTienda | undefined = horario.clases.find((c) => c.id === claseId);

  async function salir() {
    try {
      await api.cerrar(slug);
      ir("inicio");
    } catch (e) {
      setMensaje({ texto: e instanceof Error ? e.message : "No se pudo cerrar la sesión.", clase: ERROR });
    }
  }

  const pendiente = socio?.solicitud?.estado === "PENDIENTE" ? socio.solicitud : null;
  /** Tras pedir o cambiar: primero se lee la solicitud y luego se enseña cómo pagarla. */
  const alPedir = async () => {
    await recargar();
    setPaqueteInicial(null);
    ir("recepcion");
  };
  const alCancelar = async () => {
    await recargar();
    ir("inicio");
    setMensaje({ texto: "Cancelaste tu solicitud. No se hizo ningún cobro.", clase: EXITO });
  };

  const avisoTarjeta = !info.tarjetaDisponible && info.hayPaquetesSoloTarjeta;

  let contenido: React.ReactNode;
  if (socio && vista === "pago" && intentoId)
    contenido = (
      <ResultadoDePagoPantalla
        slug={slug}
        intentoId={intentoId}
        onInicio={inicio}
        onReservar={() => ir("reservar")}
        onPaquetes={() => ir("paquetes")}
      />
    );
  else if (socio && vista === "compra" && paqueteCompra)
    contenido = (
      <Compra
        key={paqueteCompra.id}
        slug={slug}
        paquete={paqueteCompra}
        onAtras={() => ir("paquetes")}
        onPedirEfectivo={async (llave) => {
          await api.pedirPaquete(slug, { paqueteId: paqueteCompra.id, precio: paqueteCompra.precio, llave });
          await alPedir();
        }}
        onPagoEnviado={(id) => {
          setIntentoId(id);
          ir("pago");
        }}
        onError={alFallar}
      />
    );
  else if (socio && vista === "recepcion" && pendiente)
    contenido = <PagarEnRecepcion negocio={info.nombre} solicitud={pendiente} onListo={inicio} />;
  else if (socio && vista === "paquetes" && pendiente)
    contenido = (
      <SolicitudExistente
        slug={slug}
        solicitud={pendiente}
        onAtras={inicio}
        onCambiar={() => ir("cambiar")}
        onCancelada={alCancelar}
        onError={alFallar}
      />
    );
  else if (socio && (vista === "paquetes" || (vista === "cambiar" && pendiente)))
    contenido = (
      <ElegirPaquete
        key={vista}
        slug={slug}
        socio={socio}
        paquetes={paquetes}
        inicial={paqueteInicial}
        reemplaza={vista === "cambiar" ? (pendiente ?? undefined) : undefined}
        avisoTarjeta={avisoTarjeta}
        onAtras={inicio}
        onPedida={alPedir}
        onElegir={(p) => {
          setPaqueteCompra(p);
          ir("compra");
        }}
        onError={alFallar}
      />
    );
  else if (vista === "paquetes")
    contenido = (
      <div className="flex flex-col gap-3">
        <Atras onClick={inicio} />
        <h1 className="text-2xl font-extrabold">Paquetes</h1>
        <ListaPaquetes paquetes={paquetes} />
        {avisoTarjeta && <p className={AVISO}>Pago con tarjeta no disponible por ahora.</p>}
        {info.accesoDisponible && (
          <button type="button" className={BOTON} onClick={() => ir("entrar")}>
            Entra para pedir un paquete
          </button>
        )}
      </div>
    );
  else if (!socio && vista === "entrar" && info.accesoDisponible)
    contenido = (
      <Acceso
        slug={slug}
        ligaAviso={`${ruta}/aviso-de-privacidad`}
        onEntrar={async () => {
          // Primero se lee al socio y luego se cambia de pantalla: así no se asoma la del visitante.
          await recargar();
          ir("inicio");
        }}
        onSalir={inicio}
      />
    );
  else if (socio && vista === "clase" && clase)
    contenido = (
      <DetalleClase
        key={clase.id}
        slug={slug}
        clase={clase}
        socio={socio}
        onAtras={() => ir("reservar")}
        onReservada={async () => {
          // El saldo y la reservación nuevos ya puestos al llegar al inicio.
          await recargar();
          ir("inicio");
          setMensaje({ texto: `Reservaste ${clase.disciplina} a las ${clase.hora}.`, clase: EXITO });
        }}
        onError={alFallar}
      />
    );
  else if (!socio && vista === "clase" && clase)
    contenido = (
      <DetalleClaseVisitante
        clase={clase}
        onAtras={() => ir("horario")}
        onEntrar={info.accesoDisponible ? () => ir("entrar") : undefined}
      />
    );
  else if (socio && vista === "reservaciones")
    contenido = (
      <Reservaciones
        slug={slug}
        socio={socio}
        onAtras={inicio}
        ir={ir}
        onCambio={async (texto) => {
          await recargar();
          setMensaje({ texto, clase: EXITO });
        }}
        onError={alFallar}
      />
    );
  else if (socio && vista === "paquete") contenido = <MiPaquete socio={socio} onAtras={inicio} ir={ir} />;
  else if (vista === "horario" || (socio && vista === "reservar"))
    contenido = (
      <div className="flex flex-col gap-3">
        <Atras onClick={inicio} />
        <h1 className="text-2xl font-extrabold">{socio ? "Reservar clase" : "Clases y horarios"}</h1>
        {!socio && <p className={SUAVE}>Toca una clase para ver el detalle.</p>}
        {socio?.paquete && socio.reservaHasta && (
          <div className={TARJETA}>
            <p className="font-semibold">
              {socio.paquete.clasesRestantes === null
                ? "Tienes clases ilimitadas"
                : `Tienes ${socio.paquete.clasesRestantes} ${socio.paquete.clasesRestantes === 1 ? "clase" : "clases"}`}
            </p>
            <p className={SUAVE}>Puedes reservar clases hasta el {fechaConAnio(socio.reservaHasta)}.</p>
          </div>
        )}
        {socio && !socio.puedeReservar && <p className={AVISO}>Para reservar necesitas un paquete vigente. Elígelo y págalo aquí o en recepción.</p>}
        <Horario
          horario={horario}
          onElegir={(c) => {
            setClaseId(c.id);
            ir("clase");
          }}
        />
      </div>
    );
  else if (socio)
    contenido = (
      <InicioSocio
        socio={socio}
        ir={ir}
        solicitud={
          socio.solicitud && (
            <TarjetaSolicitud
              slug={slug}
              socio={socio}
              onCambiar={() => ir("cambiar")}
              onPedirDeNuevo={(id) => {
                setPaqueteInicial(id);
                ir("paquetes");
              }}
              onCancelada={alCancelar}
              onError={alFallar}
            />
          )
        }
      />
    );
  else
    contenido = (
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-extrabold">Entrena con nosotros</h1>
        {info.ubicacion && <p className={SUAVE}>{info.ubicacion}</p>}
        <OpcionMenu titulo="Clases y horarios" detalle="Mira los lugares disponibles de la semana" onClick={() => ir("horario")} />
        <OpcionMenu titulo="Paquetes" detalle="Precios y vigencia" onClick={() => ir("paquetes")} />
        {info.accesoDisponible ? (
          <OpcionMenu titulo="Ya soy socio o quiero registrarme" detalle="Entra con un código por WhatsApp" onClick={() => ir("entrar")} />
        ) : (
          <p className={SUAVE}>Para reservar, pregunta en recepción.</p>
        )}
      </div>
    );

  return (
    <div data-marca={colorDeMarca(info.colorMarca)} data-claro className="min-h-screen bg-neutral-100 text-neutral-950">
      <header className="border-b border-black/10 bg-white">
        <div className="mx-auto flex max-w-md items-center gap-3 px-4 py-3">
          <button type="button" onClick={inicio} className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <LogoNegocio nombre={info.nombre} logoUrl={info.logoUrl} mostrarIniciales className="size-10 text-sm" />
            <span className="truncate font-bold">{info.nombre}</span>
          </button>
          {socio ? (
            <button type="button" onClick={() => void salir()} className="shrink-0 text-sm font-semibold underline">
              Cerrar sesión
            </button>
          ) : (
            info.accesoDisponible && (
              <button type="button" onClick={() => ir("entrar")} className="shrink-0 text-sm font-semibold underline">
                Entrar
              </button>
            )
          )}
        </div>
      </header>
      <main className="mx-auto flex max-w-md flex-col gap-3 px-4 py-5">
        {mensaje && (
          <p role="status" className={mensaje.clase}>
            {mensaje.texto}
          </p>
        )}
        {fallo && (
          <p role="alert" className={ERROR}>
            {fallo}
          </p>
        )}
        {contenido}
      </main>
    </div>
  );
}
