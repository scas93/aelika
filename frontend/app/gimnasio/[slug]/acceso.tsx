"use client";

import { useEffect, useState } from "react";
import { api, telefonoConPrefijo, TiendaGimnasioError } from "@/lib/gimnasio-tienda-api";
import { Atras, Aviso, BOTON, BOTON_SECUNDARIO, Campo, SUAVE, TARJETA, TITULO } from "./ui";

type Paso = { tipo: "telefono" } | { tipo: "codigo" } | { tipo: "confirmar"; nombre: string; pideAviso: boolean } | { tipo: "registro" } | { tipo: "recepcion" };

/** La casilla obligatoria del aviso: al crear la cuenta y la primera vez que entra un socio dado de alta en recepción. */
function CasillaAviso({ ligaAviso, acepta, onCambio }: { ligaAviso: string; acepta: boolean; onCambio: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-3 text-sm">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0" checked={acepta} onChange={(e) => onCambio(e.target.checked)} />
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

/** Teléfono → código por WhatsApp → (la primera vez) «¿Eres…?» o registro. */
export default function Acceso({
  slug,
  ligaAviso,
  onEntrar,
  onSalir,
}: {
  slug: string;
  ligaAviso: string;
  onEntrar: () => void;
  onSalir: () => void;
}) {
  const [paso, setPaso] = useState<Paso>({ tipo: "telefono" });
  const [telefono, setTelefono] = useState("");
  const [codigo, setCodigo] = useState("");
  const [nombre, setNombre] = useState("");
  const [correo, setCorreo] = useState("");
  const [acepta, setAcepta] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [espera, setEspera] = useState(0);

  useEffect(() => {
    if (espera <= 0) return;
    const t = setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  async function intentar(accion: () => Promise<void>) {
    setEnviando(true);
    setError(null);
    try {
      await accion();
    } catch (e) {
      setError(e instanceof TiendaGimnasioError ? e.message : "Algo salió mal. Intenta de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  const pedir = () =>
    intentar(async () => {
      const r = await api.pedirCodigo(slug, telefono);
      setEspera(r.reenviarEnSegundos);
      setCodigo("");
      setPaso({ tipo: "codigo" });
    });

  // Con campo en pantalla, el error va debajo del campo; sin campo (¿Eres…?), como aviso.
  const alerta = error && (
    <Aviso tipo="error" role="alert">
      {error}
    </Aviso>
  );

  if (paso.tipo === "telefono")
    return (
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void pedir();
        }}
      >
        <Atras onClick={onSalir} />
        <h1 className={TITULO}>Entrar</h1>
        <p className={SUAVE}>Te mandamos un código por WhatsApp. No necesitas contraseña.</p>
        <Campo etiqueta="Tu teléfono (10 dígitos)" error={error} type="tel" inputMode="tel" autoComplete="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
        <button type="submit" className={BOTON} disabled={enviando || !telefono.trim()}>
          Enviar código
        </button>
      </form>
    );

  if (paso.tipo === "codigo")
    return (
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void intentar(async () => {
            const r = await api.verificar(slug, telefono, codigo);
            if (r.paso === "LISTO") onEntrar();
            else if (r.paso === "CONFIRMAR") setPaso({ tipo: "confirmar", nombre: r.nombre, pideAviso: r.pideAviso });
            else setPaso({ tipo: "registro" });
          });
        }}
      >
        <Atras
          onClick={() => {
            setError(null);
            setPaso({ tipo: "telefono" });
          }}
        />
        <h1 className={TITULO}>Escribe tu código</h1>
        <p className={SUAVE}>Lo enviamos por WhatsApp al {telefonoConPrefijo(telefono)}. Vale 30 minutos.</p>
        <Campo
          etiqueta="Código de 6 dígitos"
          error={error}
          className="text-center !text-2xl tracking-[0.4em]"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={codigo}
          onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))}
        />
        <button type="submit" className={BOTON} disabled={enviando || codigo.length !== 6}>
          Entrar
        </button>
        <button type="button" className={BOTON_SECUNDARIO} disabled={enviando || espera > 0} onClick={() => void pedir()}>
          {espera > 0 ? `Reenviar código en ${espera} s` : "Reenviar código"}
        </button>
      </form>
    );

  if (paso.tipo === "confirmar") {
    const responder = (soyYo: boolean) =>
      intentar(async () => {
        const r = await api.confirmar(slug, soyYo, paso.pideAviso ? acepta : undefined);
        if (r.entro) onEntrar();
        else setPaso({ tipo: "recepcion" });
      });
    return (
      <div className="flex flex-col gap-3">
        <h1 className={TITULO}>¿Eres {paso.nombre}?</h1>
        <p className={SUAVE}>Tu teléfono ya está registrado en recepción.</p>
        {paso.pideAviso && <CasillaAviso ligaAviso={ligaAviso} acepta={acepta} onCambio={setAcepta} />}
        {alerta}
        <button type="button" className={BOTON} disabled={enviando || (paso.pideAviso && !acepta)} onClick={() => void responder(true)}>
          Sí, soy yo
        </button>
        <button type="button" className={BOTON_SECUNDARIO} disabled={enviando} onClick={() => void responder(false)}>
          No soy yo
        </button>
        {/* Debajo de los botones: al desaparecer no los mueve bajo el dedo. */}
        {paso.pideAviso && !acepta && <Aviso tipo="alerta">Si eres tú, marca la casilla para continuar.</Aviso>}
      </div>
    );
  }

  if (paso.tipo === "recepcion")
    return (
      <div className="flex flex-col gap-3">
        <h1 className={TITULO}>Pasa a recepción</h1>
        <p className={`${TARJETA} ${SUAVE}`}>Ese teléfono está registrado con otra persona. En recepción lo pueden revisar y corregir.</p>
        <button type="button" className={BOTON_SECUNDARIO} onClick={onSalir}>
          Volver al inicio
        </button>
      </div>
    );

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void intentar(async () => {
          await api.registrar(slug, { nombre, correo: correo.trim() || undefined, acepta });
          onEntrar();
        });
      }}
    >
      <Atras onClick={onSalir} />
      <h1 className={TITULO}>Crea tu cuenta</h1>
      <Campo etiqueta="Nombre y apellido" error={error} autoComplete="name" maxLength={100} value={nombre} onChange={(e) => setNombre(e.target.value)} />
      <Campo etiqueta="Correo (opcional)" type="email" autoComplete="email" maxLength={200} value={correo} onChange={(e) => setCorreo(e.target.value)} />
      <CasillaAviso ligaAviso={ligaAviso} acepta={acepta} onCambio={setAcepta} />
      {!acepta && <Aviso tipo="alerta">Marca la casilla para crear tu cuenta.</Aviso>}
      <button type="submit" className={BOTON} disabled={enviando || !acepta || nombre.trim().length < 2}>
        Crear cuenta
      </button>
    </form>
  );
}
