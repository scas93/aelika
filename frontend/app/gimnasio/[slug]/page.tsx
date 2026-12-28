"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import LogoNegocio from "@/components/marca/logo-negocio";
import { colorDeMarca, iniciales } from "@/lib/marca";
import { lineasDeHorario } from "./recepcion";
import {
  api,
  dinero,
  TiendaGimnasioError,
  fechaConAnio,
  type ClaseTienda,
  type HorarioTienda,
  type InfoGimnasio,
  type PaqueteTienda,
  type Socio,
} from "@/lib/gimnasio-tienda-api";
import Acceso from "./acceso";
import { Atras, Aviso, BOTON, BOTON_CHICO, BOTON_SECUNDARIO, FilaMenu, Menu, Pie, SUAVE, TARJETA, TITULO } from "./ui";
import { Horario, textosDeCompra, vigenciaComun } from "./comunes";
import { ClaseReservada, DetalleClase, DetalleClaseVisitante, InicioSocio, MiPaquete, Reservaciones } from "./socio";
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
  const parametros = useSearchParams();
  const vista = parametros.get("v") ?? "inicio";
  /** El paquete que se está comprando (o que un visitante eligió antes de entrar). */
  const paqueteElegido = parametros.get("p");
  const [datos, setDatos] = useState<Datos | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<{ texto: string; tipo: "alerta" | "error" | "exito" } | null>(null);
  const [claseId, setClaseId] = useState<string | null>(null);
  /** El paquete que llega marcado a «Comprar paquete» («Pedir de nuevo»). */
  const [paqueteInicial, setPaqueteInicial] = useState<string | null>(null);
  /** El pago con tarjeta que se está verificando. */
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
        setMensaje({ texto: e.message, tipo: "alerta" });
      } else void recargar();
    },
    [ir, recargar],
  );

  if (!datos)
    return (
      <main className="gym items-center justify-center p-6 text-center" data-marca="TINTA" data-claro>
        <p className="text-sm">{fallo ?? "Cargando…"}</p>
      </main>
    );

  const { info, socio, horario, paquetes } = datos;
  const inicio = () => ir("inicio");
  const clase: ClaseTienda | undefined = horario.clases.find((c) => c.id === claseId);
  // Solo si de verdad la tiene reservada: la dirección por sí sola no basta.
  const reservada = horario.clases.find((c) => c.id === parametros.get("c") && c.reservacionId);

  async function salir() {
    try {
      await api.cerrar(slug);
      ir("inicio");
    } catch (e) {
      setMensaje({ texto: e instanceof Error ? e.message : "No se pudo cerrar la sesión.", tipo: "error" });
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
    setMensaje({ texto: "Cancelaste tu solicitud. No se hizo ningún cobro.", tipo: "exito" });
  };

  const avisoTarjeta = !info.tarjetaDisponible && info.hayPaquetesSoloTarjeta;
  const textos = textosDeCompra(paquetes);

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
  else if (socio && vista === "compra" && paqueteElegido && !pendiente)
    contenido = (
      <Compra
        key={paqueteElegido}
        slug={slug}
        paqueteId={paqueteElegido}
        onAtras={() => ir("paquetes")}
        onPedirEfectivo={async (llave, precio) => {
          await api.pedirPaquete(slug, { paqueteId: paqueteElegido, precio, llave });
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
    contenido = (
      <PagarEnRecepcion
        negocio={info.nombre}
        solicitud={pendiente}
        puedeReservar={socio.puedeReservar}
        onAtras={() => ir("paquetes")}
        onListo={inicio}
      />
    );
  else if (socio && (vista === "paquetes" || vista === "compra") && pendiente)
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
        onElegir={(p) => ir(`compra&p=${p.id}`)}
        onError={alFallar}
      />
    );
  else if (vista === "paquetes")
    contenido = (
      <ElegirPaquete
        slug={slug}
        socio={null}
        paquetes={paquetes}
        inicial={paqueteElegido}
        avisoTarjeta={avisoTarjeta}
        sinAcceso={!info.accesoDisponible}
        onAtras={inicio}
        onElegir={(p) => ir(`entrar&p=${p.id}`)}
      />
    );
  else if (!socio && vista === "entrar" && info.accesoDisponible)
    contenido = (
      <Acceso
        slug={slug}
        gimnasio={info.nombre}
        recepcion={info}
        ligaAviso={`${ruta}/aviso-de-privacidad`}
        onEntrar={async () => {
          // Primero se lee al socio y luego se cambia de pantalla: así no se asoma la del visitante.
          await recargar();
          // Quien venía de elegir un paquete sigue en su compra.
          ir(paqueteElegido ? `compra&p=${paqueteElegido}` : "inicio");
        }}
        onSalir={inicio}
      />
    );
  else if (socio && vista === "clase" && clase)
    contenido = (
      <DetalleClase
        key={clase.id}
        textos={textos}
        slug={slug}
        clase={clase}
        socio={socio}
        onAtras={() => ir("reservar")}
        ir={ir}
        onReservada={async () => {
          // El saldo y la reservación nuevos ya puestos al llegar a «Clase reservada».
          await recargar();
          ir(`reservada&c=${clase.id}`);
        }}
        onError={alFallar}
      />
    );
  else if (!socio && vista === "clase" && clase)
    contenido = (
      <DetalleClaseVisitante
        clase={clase}
        horasCancelacion={info.horasCancelacion}
        hayPrueba={paquetes.some((p) => p.esPrueba)}
        onPaquetes={() => ir("paquetes")}
        onAtras={() => ir("horario")}
        onEntrar={info.accesoDisponible ? () => ir("entrar") : undefined}
      />
    );
  else if (socio && vista === "reservada" && reservada)
    contenido = <ClaseReservada clase={reservada} socio={socio} onInicio={inicio} />;
  else if (socio && vista === "reservaciones")
    contenido = (
      <Reservaciones
        slug={slug}
        socio={socio}
        onAtras={inicio}
        ir={ir}
        onCambio={async (texto) => {
          await recargar();
          setMensaje({ texto, tipo: "exito" });
        }}
        onError={alFallar}
      />
    );
  else if (socio && vista === "paquete") contenido = <MiPaquete socio={socio} onAtras={inicio} ir={ir} textos={textos} />;
  else if (socio && vista === "cuenta")
    contenido = (
      <div className="flex flex-col gap-4">
        <Atras onClick={inicio} />
        <h1 className={TITULO}>Mi cuenta</h1>
        <div className={`${TARJETA} flex items-center gap-3`}>
          <span aria-hidden="true" className="gym-avatar">
            {iniciales(socio.nombre)}
          </span>
          <span className="text-lg font-bold">{socio.nombre}</span>
        </div>
        <button type="button" className={BOTON_SECUNDARIO} onClick={() => void salir()}>
          Cerrar sesión
        </button>
        <p className={`${SUAVE} text-center`}>Para volver a entrar te mandamos un código por WhatsApp.</p>
      </div>
    );
  else if (vista === "horario" || (socio && vista === "reservar"))
    contenido = (
      <div className="flex flex-col gap-3">
        <Atras onClick={inicio} />
        <h1 className={TITULO}>{socio ? "Reservar clase" : "Clases y horarios"}</h1>
        {!socio && (
          <>
            <p className={SUAVE}>Toca una clase para ver el detalle.</p>
            <Aviso tipo="info" titulo="Para reservar necesitas un paquete">
              Elige una clase para ver el detalle. Para reservar, elige un paquete.
            </Aviso>
          </>
        )}
        {socio?.paquete && socio.reservaHasta && (
          <Aviso
            tipo="info"
            titulo={
              socio.paquete.clasesRestantes === null
                ? "Tienes clases ilimitadas"
                : `Tienes ${socio.paquete.clasesRestantes} ${socio.paquete.clasesRestantes === 1 ? "clase" : "clases"}`
            }
          >
            Puedes reservar clases hasta el {fechaConAnio(socio.reservaHasta)}.
          </Aviso>
        )}
        {socio && !socio.puedeReservar && <Aviso tipo="alerta">{textos.sinPaquete}</Aviso>}
        <Horario
          horario={horario}
          onElegir={(c) => {
            setClaseId(c.id);
            ir("clase");
          }}
        />
        {!socio && (
          <button type="button" className={BOTON} onClick={() => ir("paquetes")}>
            Elegir paquete
          </button>
        )}
      </div>
    );
  else if (socio)
    contenido = (
      <InicioSocio
        socio={socio}
        textos={textos}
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
  else {
    const prueba = paquetes.find((p) => p.esPrueba);
    const deSiempre = paquetes.filter((p) => !p.esPrueba);
    const desde = deSiempre.length ? Math.min(...deSiempre.map((p) => Number(p.precio))) : null;
    const vigencia = vigenciaComun(deSiempre);
    const horarioRecepcion = lineasDeHorario(info.horario);
    const disciplinas = [...new Set(horario.clases.filter((c) => c.estado !== "CANCELADA").map((c) => c.disciplina))];
    const frase = [
      disciplinas.length ? `${disciplinas.slice(0, 3).join(", ")}${disciplinas.length > 3 ? " y más" : ""}.` : null,
      prueba ? "Empieza con una clase de prueba." : null,
    ]
      .filter(Boolean)
      .join(" ");
    contenido = (
      <div className="flex flex-col gap-4">
        <div className="gym-bloque">
          <h1 className="text-2xl font-extrabold">Entrena con nosotros</h1>
          {frase && <p className="text-sm font-bold">{frase}</p>}
        </div>
        {info.ubicacion && <p className={SUAVE}>{info.ubicacion}</p>}
        {horarioRecepcion.length > 0 && (
          <p className={SUAVE}>
            Horario de recepción
            {horarioRecepcion.map((l) => (
              <span key={l} className="block">
                {l}
              </span>
            ))}
          </p>
        )}
        {prueba && (
          <button type="button" className={BOTON} onClick={() => ir("paquetes")}>
            Probar una clase · {dinero(prueba.precio)}
          </button>
        )}
        <Menu>
          <FilaMenu icono="calendario" titulo="Clases y horarios" detalle="Mira los lugares disponibles de la semana" onClick={() => ir("horario")} />
          <FilaMenu
            icono="estrella"
            titulo="Comprar un paquete"
            detalle={
              desde === null
                ? "Precios y vigencia"
                : `Desde ${dinero(String(desde))}.${vigencia ? ` Cada paquete dura ${vigencia} días` : ""}`
            }
            onClick={() => ir("paquetes")}
          />
          {info.accesoDisponible && (
            <FilaMenu icono="llave" titulo="Ya soy socio o quiero registrarme" detalle="Entra con un código por WhatsApp" onClick={() => ir("entrar")} />
          )}
        </Menu>
        {!info.accesoDisponible && <p className={SUAVE}>Para reservar, pregunta en recepción.</p>}
      </div>
    );
  }

  return (
    <div data-marca={colorDeMarca(info.colorMarca)} data-claro className="gym">
      <header className="border-b border-(--linea) bg-(--superficie)">
        <div className="mx-auto flex max-w-md items-center gap-3 px-4 py-3">
          <button type="button" onClick={inicio} className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <LogoNegocio nombre={info.nombre} logoUrl={info.logoUrl} mostrarIniciales className="size-9 text-[13px]" />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-bold">{info.nombre}</span>
              <span className="text-xs font-semibold text-(--apagado)">Clases y paquetes</span>
            </span>
          </button>
          {socio ? (
            <button type="button" aria-label="Mi cuenta" onClick={() => ir("cuenta")} className="gym-avatar cursor-pointer">
              {iniciales(socio.nombre)}
            </button>
          ) : (
            info.accesoDisponible &&
            vista !== "entrar" && (
              <button type="button" onClick={() => ir("entrar")} className={`${BOTON_CHICO} shrink-0`}>
                Entrar
              </button>
            )
          )}
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-4 py-4">
        {mensaje && (
          <Aviso tipo={mensaje.tipo} role="status">
            {mensaje.texto}
          </Aviso>
        )}
        {fallo && (
          <Aviso tipo="error" role="alert">
            {fallo}
          </Aviso>
        )}
        {contenido}
      </main>
      <Pie />
    </div>
  );
}
