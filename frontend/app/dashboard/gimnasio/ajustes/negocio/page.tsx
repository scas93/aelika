"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { fetchAjustesGimnasio, guardarAjustesGimnasio, horarioSemanaVacio, type AjustesGimnasio } from "@/lib/api";
import HorarioEditor from "@/components/horario-editor";
import { horarioValido } from "@/lib/reglas-venta";
import { useSession } from "@/lib/session-context";
import { Campo, ENLACE, ErrorBanner, Nota, SoloRoles, TEXTO_SUAVE, mensajeDe, useCarga } from "../../ui";
import VolverAjustesLink from "../../../ajustes/volver-link";
import { AJUSTES_GIMNASIO } from "../secciones";
import Aviso from "../../../_components/Aviso";
import Button from "../../../_components/Button";
import Card from "../../../_components/Card";
import SelectorColor from "@/components/marca/selector-color";
import { colorDeMarca } from "@/lib/marca";
import LogoCard from "./logo-card";

const HORAS = [1, 2, 4, 6, 12, 24, 48];

export default function NegocioGimnasioPage() {
  return (
    <div className="flex flex-col gap-4">
      <VolverAjustesLink href={AJUSTES_GIMNASIO} />
      <SoloRoles roles={["DUENO"]}>
        <Ajustes />
      </SoloRoles>
    </div>
  );
}

function Ajustes() {
  const { token } = useSession();
  const { datos, error } = useCarga(useCallback(() => fetchAjustesGimnasio(token), [token]));
  if (!datos) return error ? <ErrorBanner texto={error} /> : <p className={TEXTO_SUAVE}>Cargando...</p>;
  return <Forma inicial={datos} token={token} />;
}

function Forma({ inicial, token }: { inicial: AjustesGimnasio; token: string }) {
  const [v, setV] = useState(inicial);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const cambiar = (parte: Partial<AjustesGimnasio>) => {
    setV((x) => ({ ...x, ...parte }));
    setAviso(null);
  };
  const horario = v.horario ?? horarioSemanaVacio();
  const horas = `${v.horasCancelacion} ${v.horasCancelacion === 1 ? "hora" : "horas"}`;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!horarioValido(horario)) return setAviso({ ok: false, texto: "Revisa el horario marcado antes de guardar." });
    setGuardando(true);
    try {
      // Vacío borra el dato: se manda "" y no null.
      setV(await guardarAjustesGimnasio(token, { ...v, nombre: v.nombre.trim(), direccion: v.direccion ?? "", telefono: v.telefono ?? "", horario }));
      setAviso({ ok: true, texto: "Cambios guardados." });
    } catch (err) {
      setAviso({ ok: false, texto: mensajeDe(err, "No se pudieron guardar los cambios") });
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form onSubmit={guardar} className="flex flex-col gap-4" noValidate>
      <Card className="flex flex-col gap-3">
        <h2 className="text-base font-bold text-admin-ink">Gimnasio</h2>
        <Campo etiqueta="Nombre">
          <input className="admin-input" value={v.nombre} onChange={(e) => cambiar({ nombre: e.target.value })} maxLength={120} />
        </Campo>
      </Card>
      <Card className="flex flex-col gap-3 text-admin-ink">
        <h2 className="text-base font-bold">Recepción</h2>
        <p className={TEXTO_SUAVE}>Lo ven tus socios en la tienda. Lo que dejes vacío no se muestra.</p>
        <Campo etiqueta="Dirección">
          <input className="admin-input" value={v.direccion ?? ""} onChange={(e) => cambiar({ direccion: e.target.value })} maxLength={500} autoComplete="street-address" />
        </Campo>
        <Campo etiqueta="Teléfono de recepción">
          <input className="admin-input" type="tel" inputMode="tel" value={v.telefono ?? ""} onChange={(e) => cambiar({ telefono: e.target.value })} placeholder="55 1234 5678" maxLength={30} />
        </Campo>
        <HorarioEditor diaArriba titulo="Horario de recepción" horario={horario} onChange={(h) => cambiar({ horario: h })} />
      </Card>
      <Card className="flex flex-col items-start gap-3 text-admin-ink">
        <h2 className="text-base font-bold">Marca</h2>
        <p className={TEXTO_SUAVE}>Es el color que ven tus socios en la tienda.</p>
        <SelectorColor valor={colorDeMarca(v.colorMarca)} onChange={(c) => cambiar({ colorMarca: c })} />
      </Card>
      <LogoCard ajustes={v} token={token} onGuardado={cambiar} />
      <Card className="flex flex-col gap-3">
        <h2 className="text-base font-bold text-admin-ink">Cancelaciones</h2>
        <p className={TEXTO_SUAVE}>Horas de anticipación para cancelar</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Horas de anticipación para cancelar">
          {HORAS.map((h) => (
            <Button key={h} type="button" variant={v.horasCancelacion === h ? "primary" : "secondary"} size="tabla" aria-pressed={v.horasCancelacion === h} onClick={() => cambiar({ horasCancelacion: h })}>
              {h}
            </Button>
          ))}
        </div>
        <Nota titulo={`Con ${horas} o más se devuelve la clase`}>
          Quien cancele con {horas} o más antes de su clase recupera la clase en su paquete. Con menos tiempo, la pierde. Un Gerente
          o el Dueño pueden devolverla de todos modos, con un motivo.
        </Nota>
      </Card>
      {aviso && (aviso.ok ? <Aviso>{aviso.texto}</Aviso> : <ErrorBanner texto={aviso.texto} />)}
      <div>
        <Button type="submit" disabled={guardando || v.nombre.trim().length < 2}>
          Guardar cambios
        </Button>
      </div>
      <Card className="flex flex-col items-start gap-2">
        <h2 className="text-base font-bold text-admin-ink">Disciplinas</h2>
        <p className={TEXTO_SUAVE}>Las que eliges al crear una clase.</p>
        <Link className={ENLACE} href="/dashboard/gimnasio/disciplinas">
          Administrar disciplinas
        </Link>
      </Card>
    </form>
  );
}
