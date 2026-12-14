"use client";

import { useCallback, useEffect, useState } from "react";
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
import MarcoAlta from "@/components/alta/marco";
import { errorDeAlta, type ErrorAlta } from "@/components/alta/errores";

type Vista = { paso: 1 } | { paso: 2; registroId: string; email: string } | { paso: 3; token: string; email?: string } | { paso: 4; token: string; email: string } | { paso: 5; token: string; email: string } | { paso: 6; token: string; email: string } | { paso: 7; token: string; email: string } | { paso: "cargando"; error?: ErrorAlta };

/**
 * Recorrido del alta. En qué paso continúa quien regresa: con token de alta, el que diga el servidor; con sesión de panel y
 * uno de los pasos 4 a 7 sin terminar, ese; con un registro sin verificar en esta pestaña (o traído del login), el 2; si no, el 1.
 */
function vistaDePaso(paso: number, session: Session) {
  const datos = { token: session.accessToken, email: session.user.email };
  return paso === 7 ? { paso: 7 as const, ...datos } : paso === 6 ? { paso: 6 as const, ...datos } : paso === 5 ? { paso: 5 as const, ...datos } : { paso: 4 as const, ...datos };
}

export default function RegisterPage() {
  const router = useRouter();
  const [vista, setVista] = useState<Vista>({ paso: "cargando" });
  const [cuenta, setCuenta] = useState<DatosCuenta>({ nombreDueno: "", email: "", password: "" });
  const [enviado, setEnviado] = useState<(RegistroPorVerificar & { huella: string }) | null>(null);
  const [intento, setIntento] = useState(0);
  const [borradorVenta, setBorradorVenta] = useState<ReglasVenta | null>(null);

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
      if (session?.pasoAlta) {
        if (!cancelado) setVista(vistaDePaso(session.pasoAlta, session));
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
    if (session.pasoAlta) return setVista({ paso: 4, token: session.accessToken, email: session.user.email });
    router.push("/dashboard");
  }

  const irAPaso = useCallback((paso: 4 | 5 | 6 | 7) => {
    const session = loadSession();
    if (session) setVista(vistaDePaso(paso, session));
  }, []);

  // El avance de la sesión nunca retrocede: volver a un paso anterior no lo baja.
  const avanzarA = useCallback(
    (paso: 5 | 6 | 7) => {
      const session = loadSession();
      if (session) saveSession({ ...session, pasoAlta: Math.max(paso, session.pasoAlta ?? 0) });
      irAPaso(paso);
    },
    [irAPaso],
  );
  const marcaLista = useCallback(() => avanzarA(5), [avanzarA]);
  const ventaLista = useCallback(() => avanzarA(6), [avanzarA]);

  const cobroListo = useCallback(() => avanzarA(7), [avanzarA]);

  // Los pasos 8 y 9 todavía no existen: al terminar el 7 se entra al panel.
  const avisosListo = useCallback(() => {
    const session = loadSession();
    if (session) saveSession({ ...session, pasoAlta: undefined });
    router.push("/dashboard");
  }, [router]);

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
        onAtras={() => irAPaso(4)}
      />
    );
  }
  if (vista.paso === 6) {
    return <PasoCobro token={vista.token} correo={vista.email} onListo={cobroListo} onAtras={() => irAPaso(5)} />;
  }
  if (vista.paso === 7) {
    return <PasoAvisos token={vista.token} correo={vista.email} onListo={avisosListo} onAtras={() => irAPaso(6)} />;
  }
  if (!vista.error) return null;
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
