"use client";

import { useEffect, useState } from "react";
import { api, telefonoConPrefijo, TiendaGimnasioError } from "@/lib/gimnasio-tienda-api";
import { lineasDeHorario, TarjetaRecepcion, type DatosRecepcion } from "./recepcion";
import { CasillasCodigo, CASILLAS, codigoVacio } from "./codigo";
import { Atras, Aviso, BOTON, BOTON_SECUNDARIO, Campo, SUAVE, TARJETA, TITULO } from "./ui";

type Paso = { tipo: "telefono" } | { tipo: "codigo" } | { tipo: "confirmar"; nombre: string; pideAviso: boolean } | { tipo: "registro" } | { tipo: "recepcion" };

/** Lo que salió mal, según el `tipoError` de la API (docs/gimnasio.md). El texto del mensaje solo se muestra, nunca se interpreta. */
type Falla =
  | { tipo: "incorrecto" }
  | { tipo: "vencido" }
  | { tipo: "intentos" }
  | { tipo: "espera" | "limite"; mensaje: string; telefono: string }
  | { tipo: "campo"; campo: "telefono" | "nombre" | "correo"; mensaje: string }
  | { tipo: "paso" | "otra"; mensaje: string };

const MSG_GENERICO = "Algo salió mal. Intenta de nuevo en unos minutos.";

function fallaDe(e: unknown, telefono: string): Falla {
  if (!(e instanceof TiendaGimnasioError)) return { tipo: "otra", mensaje: MSG_GENERICO };
  const mensaje = e.message;
  // Sin conexión no hubo respuesta: el mensaje es el de la propia tienda.
  if (e.status === 0) return { tipo: "otra", mensaje };
  switch (e.tipoError) {
    case "CODIGO_INCORRECTO":
      return { tipo: "incorrecto" };
    case "CODIGO_VENCIDO":
      return { tipo: "vencido" };
    case "INTENTOS_AGOTADOS":
      return { tipo: "intentos" };
    case "ESPERA_REENVIO":
      return { tipo: "espera", mensaje, telefono };
    case "DEMASIADAS_SOLICITUDES":
      return { tipo: "limite", mensaje, telefono };
    case "PASO_VENCIDO":
      return { tipo: "paso", mensaje };
    case "TELEFONO_INVALIDO":
      return { tipo: "campo", campo: "telefono", mensaje };
    case "NOMBRE_INVALIDO":
      return { tipo: "campo", campo: "nombre", mensaje };
    case "CORREO_INVALIDO":
      return { tipo: "campo", campo: "correo", mensaje };
    case "CODIGO_INVALIDO":
    case "FALTA_AVISO":
    case "ACCESO_NO_DISPONIBLE":
    case "SERVICIO_NO_DISPONIBLE":
      return { tipo: "otra", mensaje };
    default:
      return { tipo: "otra", mensaje: MSG_GENERICO };
  }
}

const AVISOS_DE_CODIGO = {
  incorrecto: ["error", "Ese código no coincide", "Revisa el mensaje de WhatsApp y vuelve a escribirlo, o pide otro código."],
  vencido: ["alerta", "Tu código venció", "Los códigos duran poco tiempo. Pide uno nuevo y escríbelo enseguida."],
  intentos: ["error", "Agotaste tus intentos", "Por seguridad bloqueamos este código. Pide uno nuevo para seguir."],
} as const;

/** Los avisos de una falla que no pertenece a un campo. */
function AvisoDeFalla({ falla }: { falla: Falla | null }) {
  if (!falla || falla.tipo === "campo") return null;
  if (falla.tipo === "incorrecto" || falla.tipo === "vencido" || falla.tipo === "intentos") {
    const [tipo, titulo, texto] = AVISOS_DE_CODIGO[falla.tipo];
    return (
      <Aviso tipo={tipo} titulo={titulo} role="alert">
        {texto}
      </Aviso>
    );
  }
  if (falla.tipo === "espera")
    return (
      <Aviso tipo="alerta" titulo="Espera un momento" role="alert">
        Acabas de pedir un código para este número. Podrás pedir otro cuando termine la cuenta.
      </Aviso>
    );
  if (falla.tipo === "limite")
    return (
      <Aviso tipo="alerta" titulo="Demasiadas solicitudes" role="alert">
        {falla.mensaje}
      </Aviso>
    );
  return (
    <Aviso tipo="error" titulo="No pudimos continuar" role="alert">
      {falla.mensaje}
    </Aviso>
  );
}

/** La casilla obligatoria del aviso: al crear la cuenta y la primera vez que entra un socio dado de alta en recepción. */
function CasillaAviso({ ligaAviso, acepta, onCambio }: { ligaAviso: string; acepta: boolean; onCambio: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-3 text-sm">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-(--tinta)" checked={acepta} onChange={(e) => onCambio(e.target.checked)} />
      <span>
        Acepto el{" "}
        <a href={ligaAviso} target="_blank" rel="noreferrer" className="font-semibold underline">
          aviso de privacidad
        </a>{" "}
        y soy mayor de edad.
      </span>
    </label>
  );
}

const iniciales = (nombre: string) =>
  nombre
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("");

/** Teléfono → código por WhatsApp → (la primera vez) «¿Eres…?» o registro. */
export default function Acceso({
  slug,
  gimnasio,
  ligaAviso,
  onEntrar,
  onSalir,
  recepcion,
}: {
  slug: string;
  gimnasio: string;
  /** Dirección, horario y teléfono que capturó el gimnasio, para «Habla con recepción». */
  recepcion?: DatosRecepcion;
  ligaAviso: string;
  onEntrar: () => void;
  onSalir: () => void;
}) {
  const [paso, setPaso] = useState<Paso>({ tipo: "telefono" });
  const [telefono, setTelefono] = useState("");
  const [digitos, setDigitos] = useState(codigoVacio);
  // Cada código enviado monta casillas nuevas: así el foco vuelve a la primera.
  const [envios, setEnvios] = useState(0);
  const [nombre, setNombre] = useState("");
  const [correo, setCorreo] = useState("");
  const [acepta, setAcepta] = useState(false);
  const [falla, setFalla] = useState<Falla | null>(null);
  // En el paso del código: el que se escribió ya no sirve y las casillas se bloquean hasta pedir otro.
  const [sinCodigo, setSinCodigo] = useState<"vencido" | "intentos" | null>(null);
  const [errores, setErrores] = useState<{ nombre?: string; correo?: string }>({});
  const [enviando, setEnviando] = useState(false);
  const [espera, setEspera] = useState(0);

  useEffect(() => {
    if (espera <= 0) return;
    const t = setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  async function intentar(accion: () => Promise<void>, alFallar: (f: Falla, e: unknown) => void = setFalla) {
    setEnviando(true);
    setFalla(null);
    try {
      await accion();
    } catch (e) {
      alFallar(fallaDe(e, telefono), e);
    } finally {
      setEnviando(false);
    }
  }

  const pedir = () =>
    intentar(
      async () => {
        const r = await api.pedirCodigo(slug, telefono);
        setEspera(r.reenviarEnSegundos);
        setDigitos(codigoVacio());
        setEnvios((n) => n + 1);
        setSinCodigo(null);
        setPaso({ tipo: "codigo" });
      },
      (f, e) => {
        if (f.tipo === "espera" && e instanceof TiendaGimnasioError) setEspera(e.reintentarEnSegundos ?? 60);
        setFalla(f);
      },
    );

  const alTelefono = () => {
    setFalla(null);
    setSinCodigo(null);
    setPaso({ tipo: "telefono" });
  };

  // El pase de «¿Eres…?» y del registro dura poco: la salida es volver a empezar.
  const pasoVencido = falla?.tipo === "paso" && (
    <button type="button" className={BOTON_SECUNDARIO} onClick={alTelefono}>
      Escribir mi número de nuevo
    </button>
  );

  if (paso.tipo === "telefono") {
    // Los topes son por teléfono: al cambiar de número se puede intentar de nuevo.
    const frenado = (falla?.tipo === "limite" || falla?.tipo === "espera") && falla.telefono === telefono ? falla.tipo : null;
    const contando = frenado === "espera" && espera > 0;
    return (
      <form
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void pedir();
        }}
      >
        <Atras onClick={onSalir} />
        <h1 className={TITULO}>Entra a tu cuenta</h1>
        <p className={SUAVE}>Te mandamos un código por WhatsApp. Sin contraseñas.</p>
        {(falla?.tipo === "otra" || contando || frenado === "limite") && <AvisoDeFalla falla={falla} />}
        <Campo
          etiqueta="Tu número de WhatsApp"
          prefijo="+52"
          error={falla?.tipo === "campo" ? falla.mensaje : null}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder="55 1234 5678"
          value={telefono}
          onChange={(e) => {
            setTelefono(e.target.value);
            if (falla?.tipo === "campo") setFalla(null);
          }}
        />
        <button type="submit" className={BOTON} disabled={enviando || !telefono.trim() || frenado === "limite" || contando}>
          {contando ? `Enviar código en ${espera} s` : "Enviar código por WhatsApp"}
        </button>
      </form>
    );
  }

  if (paso.tipo === "codigo") {
    const codigo = digitos.join("");
    // Con el envío topado y sin un código que sirva, no queda nada que hacer en esta pantalla.
    const topado = falla?.tipo === "limite" || falla?.tipo === "espera";
    return (
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (sinCodigo || codigo.length !== CASILLAS) return;
          void intentar(
            async () => {
              const r = await api.verificar(slug, telefono, codigo);
              if (r.paso === "LISTO") onEntrar();
              else if (r.paso === "CONFIRMAR") setPaso({ tipo: "confirmar", nombre: r.nombre, pideAviso: r.pideAviso });
              else setPaso({ tipo: "registro" });
            },
            (f) => {
              if (f.tipo === "vencido" || f.tipo === "intentos") setSinCodigo(f.tipo);
              setFalla(f);
            },
          );
        }}
      >
        <Atras onClick={alTelefono} />
        <h1 className={TITULO}>Escribe tu código</h1>
        <p className={SUAVE}>Lo mandamos por WhatsApp al {telefonoConPrefijo(telefono)}.</p>
        <AvisoDeFalla falla={falla ?? (sinCodigo ? { tipo: sinCodigo } : null)} />
        <CasillasCodigo
          key={envios}
          digitos={digitos}
          onCambio={(d) => {
            setDigitos(d);
            if (falla?.tipo === "incorrecto") setFalla(null);
          }}
          error={!!sinCodigo || falla?.tipo === "incorrecto"}
          bloqueadas={!!sinCodigo}
        />
        {!sinCodigo ? (
          <>
            <button type="submit" className={BOTON} disabled={enviando || codigo.length !== CASILLAS}>
              Continuar
            </button>
            {!topado && (
              <button type="button" className="gym-enlace !self-center" disabled={enviando || espera > 0} onClick={() => void pedir()}>
                {espera > 0 ? `Reenviar código en ${espera} s` : "Reenviar código"}
              </button>
            )}
          </>
        ) : topado ? (
          <button type="button" className={BOTON} onClick={onSalir}>
            Volver al inicio
          </button>
        ) : (
          <button type="button" className={BOTON} disabled={enviando || espera > 0} onClick={() => void pedir()}>
            {espera > 0 ? `Pedir otro código en ${espera} s` : "Pedir otro código"}
          </button>
        )}
      </form>
    );
  }

  if (paso.tipo === "confirmar") {
    const responder = (soyYo: boolean) =>
      intentar(async () => {
        const r = await api.confirmar(slug, soyYo, paso.pideAviso ? acepta : undefined);
        if (r.entro) onEntrar();
        else setPaso({ tipo: "recepcion" });
      });
    return (
      <div className="flex flex-col gap-3">
        <Atras onClick={onSalir} />
        <h1 className={TITULO}>¿Eres {paso.nombre}?</h1>
        <p className={SUAVE}>Ese número ya tiene una cuenta en {gimnasio}. Confirma que eres tú para entrar.</p>
        <div className={`${TARJETA} flex items-center gap-3.5`}>
          <span className="gym-avatar" aria-hidden="true">
            {iniciales(paso.nombre)}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="text-lg font-bold">{paso.nombre}</span>
            <span className={SUAVE}>Número terminado en {telefono.replace(/\D/g, "").slice(-4)}</span>
          </span>
        </div>
        {paso.pideAviso && <CasillaAviso ligaAviso={ligaAviso} acepta={acepta} onCambio={setAcepta} />}
        <AvisoDeFalla falla={falla} />
        {pasoVencido || (
          <>
            <button type="button" className={BOTON} disabled={enviando || (paso.pideAviso && !acepta)} onClick={() => void responder(true)}>
              Sí, soy yo
            </button>
            <button type="button" className={BOTON_SECUNDARIO} disabled={enviando} onClick={() => void responder(false)}>
              No soy yo
            </button>
            {/* Debajo de los botones: al desaparecer no los mueve bajo el dedo. */}
            {paso.pideAviso && !acepta && <Aviso tipo="alerta">Si eres tú, marca la casilla para continuar.</Aviso>}
          </>
        )}
      </div>
    );
  }

  if (paso.tipo === "recepcion")
    return (
      <div className="flex flex-col gap-3">
        <Atras onClick={onSalir} />
        <h1 className={TITULO}>Habla con recepción</h1>
        <p className={SUAVE}>No pudimos confirmar tu cuenta.</p>
        <Aviso tipo="info" titulo="Ese número ya está registrado con otro nombre">
          Por seguridad, recepción te ayuda a corregirlo. Dile que tu número es el del código que pediste.
        </Aviso>
        {recepcion && (recepcion.ubicacion || recepcion.telefono || lineasDeHorario(recepcion.horario).length > 0) ? (
          <TarjetaRecepcion gimnasio={gimnasio} datos={recepcion} />
        ) : (
          <dl className={`${TARJETA} flex justify-between gap-4 text-sm`}>
            <dt className="text-(--apagado)">Dónde</dt>
            <dd className="text-right font-bold">Recepción de {gimnasio}</dd>
          </dl>
        )}
        {recepcion?.telefono && (
          <a className={BOTON} href={`tel:+52${recepcion.telefono}`}>
            Llamar a recepción
          </a>
        )}
        <button type="button" className={recepcion?.telefono ? BOTON_SECUNDARIO : BOTON} onClick={onSalir}>
          Volver al inicio
        </button>
      </div>
    );

  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const mal = {
          nombre: nombre.trim().length < 2 ? "Escribe tu nombre para crear tu cuenta." : undefined,
          correo: correo.trim() && !/^\S+@\S+\.\S+$/.test(correo.trim()) ? "Ese correo no se ve bien. Revísalo o déjalo vacío." : undefined,
        };
        setErrores(mal);
        if (mal.nombre || mal.correo) return;
        void intentar(
          async () => {
            await api.registrar(slug, { nombre, correo: correo.trim() || undefined, acepta });
            onEntrar();
          },
          (f) => {
            // Un 400 de un campo va bajo ese campo.
            if (f.tipo === "campo" && f.campo !== "telefono") setErrores({ [f.campo]: f.mensaje });
            else setFalla(f.tipo === "campo" ? { tipo: "otra", mensaje: f.mensaje } : f);
          },
        );
      }}
    >
      <Atras onClick={onSalir} />
      <h1 className={TITULO}>Crea tu cuenta</h1>
      <p className={SUAVE}>Tu número {telefonoConPrefijo(telefono)} quedó confirmado. Solo faltan tus datos.</p>
      <Campo
        etiqueta="Nombre y apellido"
        error={errores.nombre}
        autoComplete="name"
        maxLength={100}
        placeholder="Ej. Ricardo Flores"
        value={nombre}
        onChange={(e) => {
          setNombre(e.target.value);
          setErrores((x) => ({ ...x, nombre: undefined }));
        }}
      />
      <Campo
        etiqueta="Correo"
        opcional
        error={errores.correo}
        type="email"
        autoComplete="email"
        maxLength={200}
        placeholder="tu@correo.com"
        value={correo}
        onChange={(e) => {
          setCorreo(e.target.value);
          setErrores((x) => ({ ...x, correo: undefined }));
        }}
      />
      <CasillaAviso ligaAviso={ligaAviso} acepta={acepta} onCambio={setAcepta} />
      {!acepta && <Aviso tipo="alerta">Marca la casilla para crear tu cuenta.</Aviso>}
      <AvisoDeFalla falla={falla} />
      {pasoVencido || (
        <button type="submit" className={BOTON} disabled={enviando || !acepta}>
          Crear cuenta
        </button>
      )}
    </form>
  );
}
