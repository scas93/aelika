import {
  DIAS_SEMANA,
  horarioSemanaVacio,
  normalizarHorarioSemana,
  type HorarioSemana,
} from '../common/horario';
import { exigirTelefonoGimnasio } from './telefono';
import type { AjustesGimnasioDto } from './dto/ajustes.dto';

/**
 * Dirección, teléfono y horario de recepción de un gimnasio. Viven en columnas que el negocio ya tenía: `ubicacion`,
 * `numeroAtencion` (10 dígitos) y `horarioAtencion`. En un gimnasio solo se escriben desde Ajustes › Negocio (Dueño).
 */
export function cambiosDeRecepcion(
  dto: Pick<AjustesGimnasioDto, 'direccion' | 'telefono' | 'horario'>,
) {
  return {
    ubicacion: dto.direccion === undefined ? undefined : dto.direccion || null,
    numeroAtencion:
      dto.telefono === undefined
        ? undefined
        : dto.telefono
          ? exigirTelefonoGimnasio(dto.telefono)
          : null,
    horarioAtencion: dto.horario
      ? (normalizarHorarioSemana(dto.horario) as object)
      : undefined,
  };
}

/** El horario guardado; sin guardar (null), todos los días cerrados. */
export const horarioGuardado = (valor: unknown): HorarioSemana =>
  (valor as HorarioSemana | null) ?? horarioSemanaVacio();

/** Lo que se le enseña al socio: un horario sin ningún día abierto es como no tener horario. */
export const horarioVisible = (valor: unknown): HorarioSemana | null => {
  const horario = horarioGuardado(valor);
  return DIAS_SEMANA.some((d) => horario[d]?.abierto) ? horario : null;
};
