"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchAlta, ApiError, type ReglasVenta, type Session } from "@/lib/api";
import { clearAlta, clearSession, loadAlta, loadPendiente, loadSession, saveAlta, savePendiente, saveSession, type RegistroPorVerificar } from "@/lib/session";
import PasoCuenta, { type DatosCuenta } from "@/components/alta/paso-cuenta";
import PasoCorreo from "@/components/alta/paso-correo";
import PasoNegocio from "@/components/alta/paso-negocio";
import PasoMarca from "@/components/alta/paso-marca";
import PasoVenta from "@/components/alta/paso-venta";
import PasoCobro from "@/components/alta/paso-cobro";
import PasoAvisos from "@/components/alta/paso-avisos";
import PasoPlan from "@/components/alta/paso-plan";
import PasoRevisar, { type PasoEditable } from "@/components/alta/paso-revisar";
import PasoLista from "@/components/alta/paso-lista";
import PasoNombre from "@/components/alta/paso-nombre";
import MarcoAlta from "@/components/alta/marco";
import { errorDeAlta, type ErrorAlta } from "@/components/alta/errores";

/** 4 a 9 son los pasos; "nombre" es cambiar el negocio desde el 9 y 10 es «Tu tienda está lista». */
type PasoConSesion = 4 | 5 | 6 | 7 | 8 | 9 | 10 | "nombre";
type Vista =
  | { paso: 1 }
  | { paso: 2; registroId: string; email: string }
  | { paso: 3; token: string; email?: string }
  | { paso: PasoConSesion; token: string; email: string }
  | { paso: "cargando"; error?: ErrorAlta };

/**
 * Recorrido del alta. En qué paso continúa quien regresa: con token de alta, el que diga el servidor; con sesión de panel y
 * uno de los pasos 4 a 9 sin terminar, ese; con un registro sin verificar en esta pestaña (o traído del login), el 2; si no, el 1.
 */
const vistaDePaso = (paso: PasoConSesion, session: Session): Vista => ({ paso, token: session.accessToken, email: session.user.email });

export default function RegisterPage() {
  const router = useRouter();
  const [vista, setVista] = useState<Vista>({ paso: "cargando" });
  const [cuenta, setCuenta] = useState<DatosCuenta>({ nombreDueno: "", email: "", password: "" });
  const [enviado, setEnviado] = useState<(RegistroPorVerificar & { huella: string }) | null>(null);
  const [intento, setIntento] = useState(0);
  const [borradorVenta, setBorradorVenta] = useState<ReglasVenta | null>(null);
  // Se está cambiando un dato desde el paso 9: al guardar (o con «Atrás») se regresa ahí.
  const volverA9 = useRef(false);
  // Lo mismo, para pintar el botón «Atrás» del paso 4.
  const [cambiando, setCambiando] = useState(false);

  useEffect(() => {
    let cancelado = false;
    async function reanudar() {
      const token = loadAlta();
      if (token) {
        try {
          const { email } = await fetchAlta(token);
          if (!cancelado) setVista({ paso: 3, token, email });
          return;
        } catch (err) {
          if (cancelado) return;
          // Sin red no se descarta el alta: se ofrece reintentar.
          if (!(err instanceof ApiError) || err.status !== 401) return setVista({ paso: "cargando", error: errorDeAlta(err) });
          clearAlta();
        }
      }
      const session = loadSession();
      const params = new URLSearchParams(window.location.search);
      // Recargar la pantalla 10 no regresa a «Crear cuenta».
      if (session && !session.pasoAlta && params.has("lista")) {
        if (!cancelado) setVista(vistaDePaso(10, session));
        return;
      }
      if (session?.pasoAlta) {
        // De vuelta de Stripe después de «Cambiar cómo cobras»: se muestra el paso 6, no el paso donde va el avance.
        const deStripe = params.has("stripe") && session.pasoAlta > 6;
        if (deStripe) volverA9.current = session.pasoAlta === 9;
        if (!cancelado) setVista(vistaDePaso(deStripe ? 6 : (session.pasoAlta as PasoConSesion), session));
        return;
      }
      const pendiente = loadPendiente();
      if (!cancelado) setVista(pendiente ? { paso: 2, ...pendiente } : { paso: 1 });
    }
    void reanudar();
    return () => {
      cancelado = true;
    };
  }, [intento]);

  function terminar(session: Session) {
    clearAlta();
    saveSession(session);
    if (session.pasoAlta) return setVista(vistaDePaso(4, session));
    router.push("/dashboard");
  }

  const irAPaso = useCallback((paso: PasoConSesion) => {
    const session = loadSession();
    if (!session) return;
    if (paso === 9 || paso === 10) volverA9.current = false;
    setCambiando(volverA9.current);
    setVista(vistaDePaso(paso, session));
  }, []);

  // El avance de la sesión nunca retrocede: volver a un paso anterior no lo baja.
  const avanzarA = useCallback(
    (paso: 5 | 6 | 7 | 8 | 9) => {
      const session = loadSession();
      if (session) saveSession({ ...session, pasoAlta: Math.max(paso, session.pasoAlta ?? 0) });
      irAPaso(volverA9.current ? 9 : paso);
    },
    [irAPaso],
  );
  const marcaLista = useCallback(() => avanzarA(5), [avanzarA]);
  const ventaLista = useCallback(() => avanzarA(6), [avanzarA]);
  const cobroListo = useCallback(() => avanzarA(7), [avanzarA]);
  const avisosListo = useCallback(() => avanzarA(8), [avanzarA]);
  const planListo = useCallback(() => avanzarA(9), [avanzarA]);
  const atras = useCallback((paso: PasoConSesion) => irAPaso(volverA9.current ? 9 : paso), [irAPaso]);

  /** El alta terminó (publicada o dejada en borrador): la sesión ya no tiene pasos pendientes. */
  const cerrarAlta = useCallback(() => {
    const session = loadSession();
    if (session) saveSession({ ...session, pasoAlta: undefined });
  }, []);
  const irAlPanel = useCallback(() => {
    cerrarAlta();
    router.push("/dashboard");
  }, [cerrarAlta, router]);
  const publicada = useCallback(() => {
    cerrarAlta();
    window.history.replaceState(null, "", `${window.location.pathname}?lista=1`);
    irAPaso(10);
  }, [cerrarAlta, irAPaso]);
  const cambiar = useCallback(
    (paso: PasoEditable) => {
      volverA9.current = true;
      irAPaso(paso === 3 ? "nombre" : paso);
    },
    [irAPaso],
  );
  const regresarA9 = useCallback(() => irAPaso(9), [irAPaso]);

  function salir() {
    clearAlta();
    savePendiente(null);
    router.push("/login");
  }

  if (vista.paso === 1) {
    return (
      <PasoCuenta
        datos={cuenta}
        onCambio={setCuenta}
        enviado={enviado}
        onRegistrado={(r) => {
          setEnviado(r);
          savePendiente(r);
          setVista({ paso: 2, registroId: r.registroId, email: r.email });
        }}
      />
    );
  }
  if (vista.paso === 2) {
    return (
      <PasoCorreo
        key={vista.registroId}
        registroId={vista.registroId}
        email={vista.email}
        onCorregir={() => {
          savePendiente(null);
          setCuenta((c) => ({ ...c, email: c.email || vista.email }));
          setVista({ paso: 1 });
        }}
        onVerificado={(sesion) => {
          savePendiente(null);
          saveAlta(sesion.accessToken);
          setVista({ paso: 3, token: sesion.accessToken, email: vista.email });
        }}
      />
    );
  }
  if (vista.paso === 3) {
    return <PasoNegocio token={vista.token} correo={vista.email} onCreado={terminar} onSalir={salir} onAltaTerminada={salir} />;
  }
  if (vista.paso === 4) {
    return (
      <PasoMarca
        token={vista.token}
        correo={vista.email}
        onListo={marcaLista}
        onAtras={cambiando ? regresarA9 : undefined}
        onSalir={() => {
          clearSession();
          salir();
        }}
      />
    );
  }
  if (vista.paso === 5) {
    return (
      <PasoVenta
        token={vista.token}
        correo={vista.email}
        borrador={borradorVenta}
        onCambio={setBorradorVenta}
        onListo={ventaLista}
        onAtras={() => atras(4)}
      />
    );
  }
  if (vista.paso === 6) {
    return <PasoCobro token={vista.token} correo={vista.email} onListo={cobroListo} onAtras={() => atras(5)} />;
  }
  if (vista.paso === 7) {
    return <PasoAvisos token={vista.token} correo={vista.email} onListo={avisosListo} onAtras={() => atras(6)} />;
  }
  if (vista.paso === 8) {
    return <PasoPlan token={vista.token} correo={vista.email} onListo={planListo} onAtras={() => atras(7)} onTerminado={irAlPanel} />;
  }
  if (vista.paso === 9) {
    return (
      <PasoRevisar
        token={vista.token}
        correo={vista.email}
        onAtras={() => irAPaso(8)}
        onCambiar={cambiar}
        onPublicada={publicada}
        onDespues={irAlPanel}
        onTerminado={irAlPanel}
      />
    );
  }
  if (vista.paso === "nombre") {
    return <PasoNombre token={vista.token} correo={vista.email} onListo={regresarA9} />;
  }
  if (vista.paso === 10) {
    return <PasoLista token={vista.token} correo={vista.email} onProducto={() => router.push("/dashboard/catalogo")} onPanel={irAlPanel} />;
  }
  if (vista.paso !== "cargando" || !vista.error) return null;
  return (
    <MarcoAlta
      paso={3}
      titulo="Estamos recuperando tu registro"
      descripcion="Tu cuenta ya está creada. Falta cargar el paso donde te quedaste."
      tituloError="No pudimos recuperar tu registro"
      error={{ mensaje: "Revisa tu conexión e inténtalo de nuevo.", reintentable: true }}
      onReintentar={() => setIntento((i) => i + 1)}
      continuar={null}
      onSubmit={() => undefined}
    />
  );
}
