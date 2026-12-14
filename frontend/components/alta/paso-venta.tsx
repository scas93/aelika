"use client";

import { useCallback, useEffect, useState } from "react";
import { IconAlertCircle } from "@tabler/icons-react";
import { fetchVenta, guardarVenta, type ReglasVenta } from "@/lib/api";
import {
  ANTICIPACION_INICIAL,
  ANTICIPACIONES,
  DIAS,
  HORIZONTE_INICIAL,
  horarioInicial,
  horarioValido,
  horizontesPermitidos,
} from "@/lib/reglas-venta";
import { errorDeAlta, type ErrorAlta } from "./errores";
import HorarioSemanal from "./horario-semanal";
import Interruptor from "./interruptor";
import MarcoAlta from "./marco";
import Selector from "./selector";

/** Valores iniciales, o lo ya elegido si el dueño vuelve a este paso. */
function desdeServidor(v: Awaited<ReturnType<typeof fetchVenta>>): ReglasVenta {
  if (!v.configurado || !v.horarioAtencion) {
    return { horarioAtencion: horarioInicial(), anticipacionPickupMinutos: ANTICIPACION_INICIAL, diasMaxAgendarPickup: HORIZONTE_INICIAL };
  }
  const anticipacion = v.anticipacionPickupMinutos;
  return {
    horarioAtencion: v.horarioAtencion,
    // Un valor puesto en Ajustes que el alta no ofrece se cambia por el inicial.
    anticipacionPickupMinutos: anticipacion === 0 || ANTICIPACIONES.some((a) => a.minutos === anticipacion) ? anticipacion : ANTICIPACION_INICIAL,
    diasMaxAgendarPickup: horizontesPermitidos(0).includes(v.diasMaxAgendarPickup) ? v.diasMaxAgendarPickup : HORIZONTE_INICIAL,
  };
}

/** Paso 5: horario, anticipación y horizonte para recoger en tienda. Se guarda todo al continuar. */
export default function PasoVenta({
  token,
  correo,
  borrador,
  onCambio,
  onListo,
  onAtras,
}: {
  token: string;
  correo?: string;
  /** Lo elegido sin guardar, por si el dueño va al paso 4 y regresa. */
  borrador: ReglasVenta | null;
  onCambio: (b: ReglasVenta) => void;
  onListo: () => void;
  onAtras: () => void;
}) {
  const [datos, setDatos] = useState<ReglasVenta | null>(borrador);
  const [errorCarga, setErrorCarga] = useState<ErrorAlta | null>(null);
  const [error, setError] = useState<ErrorAlta | null>(null);
  const [intentado, setIntentado] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const v = await fetchVenta(token);
      // Ya se terminó el alta (en otra pestaña o equipo): no se repite.
      if (v.pasoAlta == null) return onListo();
      setErrorCarga(null);
      setDatos((actual) => actual ?? desdeServidor(v));
    } catch (err) {
      setErrorCarga(errorDeAlta(err));
    }
  }, [token, onListo]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial; el estado se fija al responder el servidor
    void cargar();
  }, [cargar]);

  const comun = { paso: 5 as const, correo, titulo: "Elige cómo vendes", secundario: { texto: "Atrás", onClick: onAtras } };

  if (!datos) {
    return (
      <MarcoAlta
        {...comun}
        descripcion={errorCarga ? "Tu negocio ya está creado. Falta cargar este paso." : "Cargando tu negocio..."}
        tituloError="No pudimos cargar tu negocio"
        error={errorCarga}
        onReintentar={() => void cargar()}
        continuar={null}
        onSubmit={() => undefined}
      />
    );
  }

  const cambiar = (parte: Partial<ReglasVenta>) => {
    const nuevo = { ...datos, ...parte };
    setDatos(nuevo);
    onCambio(nuevo);
  };
  const { horarioAtencion: horario, anticipacionPickupMinutos: anticipacion, diasMaxAgendarPickup: horizonte } = datos;
  const sinDias = !DIAS.some(({ key }) => horario[key].abierto);
  const horizontes = horizontesPermitidos(anticipacion);
  const nombreAnticipacion = ANTICIPACIONES.find((a) => a.minutos === anticipacion)?.nombre;

  async function continuar(reglas: ReglasVenta) {
    setIntentado(true);
    setError(null);
    if (sinDias || !horarioValido(reglas.horarioAtencion)) {
      // El botón está abajo y el error puede quedar fuera de la vista: se lleva la pantalla hasta él.
      requestAnimationFrame(() => document.querySelector("form [role=alert]")?.scrollIntoView?.({ block: "center", behavior: "smooth" }));
      return;
    }
    setEnviando(true);
    try {
      await guardarVenta(token, reglas);
      onListo();
    } catch (err) {
      setError(errorDeAlta(err));
      setEnviando(false);
    }
  }

  return (
    <MarcoAlta
      {...comun}
      descripcion="Dinos cuándo atiendes y cómo pedirán tus clientes. Lo puedes cambiar cuando quieras."
      error={error}
      enviando={enviando}
      onSubmit={() => void continuar(datos)}
    >
      <div className="flex flex-col gap-4 divide-y divide-alta-line [&>*+*]:pt-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="text-base font-bold">Recoger en tienda</span>
            <span className="rounded-full bg-alta-sunken px-2.5 py-0.5 text-xs font-extrabold text-alta-ink-body">Incluido</span>
          </div>
          <p className="text-[13px] leading-normal text-alta-ink-muted">Tu cliente pasa por su pedido. La entrega a domicilio se activa después en Ajustes.</p>
        </div>

        <section aria-label="Tu horario" className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-[15px] font-bold">Tu horario</h2>
            <p className="text-sm text-alta-ink-body">Puedes cambiarlo cuando quieras.</p>
          </div>
          {intentado && sinDias && (
            <div role="alert" className="flex gap-3 rounded-[20px] bg-alta-pink-tint p-4">
              <IconAlertCircle size={20} className="shrink-0 text-alta-pink-text" aria-hidden="true" />
              <div>
                <p className="text-[15px] font-bold text-alta-pink-text">Abre al menos un día</p>
                <p className="text-sm text-alta-ink-body">Activa al menos un día para poder recibir pedidos.</p>
              </div>
            </div>
          )}
          <HorarioSemanal horario={horario} onChange={(horarioAtencion) => cambiar({ horarioAtencion })} mostrarErrores={intentado} />
        </section>

        <div className="flex flex-col gap-3">
          <Interruptor
            nombre="Anticipación por pedido"
            estado={anticipacion > 0 ? "Encendido. Tus clientes piden con tiempo." : "Apagado. Pueden pedir para el mismo día."}
            activo={anticipacion > 0}
            onChange={(activa) => cambiar({ anticipacionPickupMinutos: activa ? ANTICIPACION_INICIAL : 0 })}
          />
          {anticipacion > 0 && (
            <Selector
              etiqueta="Anticipación mínima"
              value={anticipacion}
              onChange={(e) => {
                const minutos = Number(e.target.value);
                const permitidos = horizontesPermitidos(minutos);
                cambiar({ anticipacionPickupMinutos: minutos, diasMaxAgendarPickup: permitidos.includes(horizonte) ? horizonte : permitidos[0] });
              }}
            >
              {ANTICIPACIONES.map((a) => (
                <option key={a.minutos} value={a.minutos}>
                  {a.nombre}
                </option>
              ))}
            </Selector>
          )}
          <Selector etiqueta="Hasta cuánto en el futuro pueden pedir" value={horizonte} onChange={(e) => cambiar({ diasMaxAgendarPickup: Number(e.target.value) })}>
            {horizontes.map((d) => (
              <option key={d} value={d}>
                {d} días
              </option>
            ))}
          </Selector>
          {nombreAnticipacion && (
            <p className="text-[13px] text-alta-ink-muted">
              Desde {horizontes[0]} días, porque pides {nombreAnticipacion} de anticipación.
            </p>
          )}
        </div>
      </div>
      <p className="text-sm leading-normal text-alta-ink-body">Tus clientes dejan su nombre y teléfono al hacer el pedido.</p>
    </MarcoAlta>
  );
}
