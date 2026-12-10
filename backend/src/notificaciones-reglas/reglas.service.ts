import { ESTADOS_B2C } from '../orders/estados-b2c';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { TenantPrismaService } from '../prisma/tenant-prisma.service';
import { PrismaService } from '../prisma/prisma.service';
import { validarFiltroReserva, validarTriggerConfigReserva } from './reserva-trigger';
import { validarTriggerConfigRecordatorio } from './recordatorio-semanal';
import { BOTON_URL_FOLIO_RESERVA } from './boton-url';
import {
  EstadoPedido,
  PedidoB2bEstado,
  ReglaFiltroCampo,
  ReglaFiltroOperador,
  ReglaMensajeCategoria,
  ReglaPlantillaVariableFuente,
  ReglaTriggerOrigenPedido,
  ReglaTriggerTipo,
} from '../../generated/prisma/enums';
import { CreateReglaDto } from './dto/create-regla.dto';
import { UpdateReglaDto } from './dto/update-regla.dto';
import { FiltroCondicionDto } from './dto/filtro-condicion.dto';
import { PlantillaVariableDto } from './dto/plantilla-variable.dto';
import { EventoPedidoTriggerConfigDto } from './dto/evento-pedido-trigger-config.dto';
import { FechaProgramadaTriggerConfigDto } from './dto/fecha-programada-trigger-config.dto';
import { CATALOGO_VARIABLES, buscarEnCatalogo, disponibleParaTrigger } from './plantilla-variable-catalogo';
import { ReglasFiltroService } from './reglas-filtro.service';
import { ReglaCandadoService } from './regla-candado.service';
import { ReglaEnvioService } from './regla-envio.service';
import { FiltroCondicion } from './filtro-condicion.type';
import { reportarAviso } from '../monitoreo/monitoreo';
import { mensajeSeguro } from '../monitoreo/limpiar';

const PRISMA_NOT_FOUND = 'P2025';

// Campos de Regla que son estado interno del barrido y no forman parte del contrato de la API.
const SIN_CAMPOS_INTERNOS = { estadoBasePendiente: true } as const;

interface PayloadValidado {
  triggerConfig: Record<string, unknown> | null;
  filtro: unknown[];
  plantillaVariables: unknown[];
}

export interface ResumenDisparoManual {
  clientesMatcheados: number;
  enviosDisparados: number;
  bloqueadosPorCandado: number;
  conError: number;
}

/**
 * Valor del botón de URL dinámica: solo la parte dinámica (el dominio va fijo en la plantilla de Meta), sin esquema, sin «/»
 * inicial ni espacios. null / vacío = sin botón.
 */
export function validarBotonUrlValor(valor: string | null | undefined, trigger?: ReglaTriggerTipo): string | null {
  const limpio = (valor ?? '').trim();
  if (limpio === '') return null;
  // Marcador del número de reserva: solo en reglas de reservas; el resto de valores sigue la validación del texto fijo.
  if (limpio === BOTON_URL_FOLIO_RESERVA) {
    if (trigger !== ReglaTriggerTipo.RESERVA_AUTOMATICA) {
      throw new BadRequestException('El valor «{numeroReserva}» del botón solo se puede usar en reglas de reservas (RESERVA_AUTOMATICA).');
    }
    return limpio;
  }
  if (limpio.length > 200 || /\s/.test(limpio) || limpio.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(limpio)) {
    throw new BadRequestException(
      'El valor del botón debe ser solo la parte dinámica de la URL (por ejemplo el slug del negocio): sin dominio, sin «/» inicial y sin espacios.',
    );
  }
  return limpio;
}

/**
 * CRUD de Regla (Etapa 3) — primer camino de escritura no confiable de este
 * modelo (hasta ahora `filtro`/`triggerConfig`/`plantillaVariables` siempre
 * se insertaron a mano en base de datos por alguien que ya conocía el shape
 * exacto). `validarPayload` es la validación de shape/contenido específica
 * por `trigger` — ReglasFiltroService/ReglaEnvioService siguen siendo la
 * única fuente de verdad de qué es evaluable/enviable; esto solo evita que
 * algo inválido llegue a guardarse y falle en silencio semanas después,
 * visible nada más en logs del job/evento.
 */
@Injectable()
export class ReglasService {
  private readonly logger = new Logger(ReglasService.name);

  constructor(
    private readonly tenantPrisma: TenantPrismaService,
    private readonly prisma: PrismaService,
    private readonly filtroService: ReglasFiltroService,
    private readonly candadoService: ReglaCandadoService,
    private readonly envioService: ReglaEnvioService,
  ) {}

  findAll() {
    return this.tenantPrisma.client.regla.findMany({ orderBy: { createdAt: 'desc' }, omit: SIN_CAMPOS_INTERNOS });
  }

  /**
   * Catálogo completo de variables disponibles para el dropdown del panel
   * (ver CATALOGO_VARIABLES — fuente única, compartida con la validación al
   * guardar y la resolución al enviar). Sin filtro por trigger/origen aquí
   * a propósito: el frontend recibe la lista completa una sola vez y decide
   * qué deshabilitar según el trigger/origen que el usuario tenga elegido
   * en el formulario en ese momento (que cambia sin volver a pedir nada al
   * backend) — ver `restriccion` de cada entrada.
   */
  catalogoVariables() {
    return CATALOGO_VARIABLES.map(({ resolver: _resolver, ...definicionPublica }) => definicionPublica);
  }

  async findOne(id: string) {
    const regla = await this.tenantPrisma.client.regla.findUnique({ where: { id }, omit: SIN_CAMPOS_INTERNOS });
    if (!regla) {
      throw new NotFoundException('Regla no encontrada');
    }
    return regla;
  }

  async create(dto: CreateReglaDto, tenantId: string) {
    const { triggerConfig, filtro, plantillaVariables } = await this.validarPayload({
      tenantId,
      trigger: dto.trigger,
      triggerConfigRaw: dto.triggerConfig,
      filtroRaw: dto.filtro ?? [],
      plantillaVariablesRaw: dto.plantillaVariables ?? [],
      plantillaCategoria: dto.plantillaCategoria,
    });
    const botonUrlValor = validarBotonUrlValor(dto.botonUrlValor, dto.trigger);

    return this.tenantPrisma.client.regla.create({
      data: {
        nombre: dto.nombre,
        trigger: dto.trigger,
        triggerConfig: triggerConfig ?? undefined,
        filtro,
        canal: dto.canal ?? 'WHATSAPP',
        plantillaNombre: dto.plantillaNombre,
        plantillaIdioma: dto.plantillaIdioma,
        plantillaCategoria: dto.plantillaCategoria,
        plantillaTexto: dto.plantillaTexto,
        plantillaVariables,
        botonUrlValor,
        activa: dto.activa ?? true,
      } as any,
      omit: SIN_CAMPOS_INTERNOS,
    });
  }

  async update(id: string, dto: UpdateReglaDto, tenantId: string) {
    const existente = await this.tenantPrisma.client.regla.findUnique({ where: { id } });
    if (!existente) {
      throw new NotFoundException('Regla no encontrada');
    }

    const trigger = dto.trigger ?? (existente.trigger as ReglaTriggerTipo);
    const cambioDeTrigger = dto.trigger !== undefined && dto.trigger !== existente.trigger;

    // Cambiar de tipo de Trigger limpia lo que ya no aplica (ver casos
    // borde del prompt de esta etapa) en vez de arrastrar un triggerConfig/
    // filtro del tipo anterior que ya no tiene sentido.
    const triggerConfigRaw = dto.triggerConfig ?? (cambioDeTrigger ? undefined : ((existente.triggerConfig as Record<string, unknown> | null) ?? undefined));
    const filtroRaw = dto.filtro ?? (cambioDeTrigger ? [] : ((existente.filtro as unknown[] | null) ?? []));
    const plantillaVariablesRaw = dto.plantillaVariables ?? ((existente.plantillaVariables as unknown[] | null) ?? []);

    // Una regla ya existente sobre Despachado de un pedido B2B (estado que ya no existe) solo se puede desactivar; cualquier
    // otro cambio que la guarde con ese estado se rechaza.
    const soloDesactiva = dto.activa === false && Object.entries(dto).every(([clave, valor]) => clave === 'activa' || valor === undefined);

    const { triggerConfig, filtro, plantillaVariables } = await this.validarPayload({
      tenantId,
      trigger,
      triggerConfigRaw,
      filtroRaw,
      plantillaVariablesRaw,
      permitirDespachadoB2bObsoleto: soloDesactiva,
      plantillaCategoria: dto.plantillaCategoria ?? existente.plantillaCategoria,
    });
    // undefined = no tocar el botón; null o cadena vacía = quitarlo.
    // Si el trigger cambia a uno que no es de reservas, un botón con el marcador del folio ya no tiene sentido: se quita.
    const botonUrlValor =
      dto.botonUrlValor !== undefined
        ? validarBotonUrlValor(dto.botonUrlValor, trigger)
        : cambioDeTrigger && trigger !== ReglaTriggerTipo.RESERVA_AUTOMATICA && existente.botonUrlValor === BOTON_URL_FOLIO_RESERVA
          ? null
          : undefined;

    // Caso borde declarado explícitamente en el prompt: una FECHA_PROGRAMADA
    // que ya se disparó (`disparadaEn` no nulo) se vuelve a armar (se
    // resetea a null) si `fechaHora` cambió respecto al valor guardado, o
    // si el Trigger dejó de ser FECHA_PROGRAMADA (el campo ya no aplica).
    // Si no se tocó fechaHora, `disparadaEn` se deja tal cual — no
    // queremos reactivar un disparo que ya ocurrió solo porque se editó,
    // por ejemplo, el nombre de la Regla.
    let disparadaEn: Date | null | undefined;
    if (existente.disparadaEn) {
      if (trigger !== 'FECHA_PROGRAMADA') {
        disparadaEn = null;
      } else {
        const fechaHoraNueva = (triggerConfig as { fechaHora: string }).fechaHora;
        const fechaHoraVieja = (existente.triggerConfig as { fechaHora?: string } | null)?.fechaHora;
        if (fechaHoraNueva !== fechaHoraVieja) {
          disparadaEn = null;
        }
      }
    }

    try {
      const actualizada = await this.tenantPrisma.client.regla.update({
        where: { id },
        data: {
          nombre: dto.nombre,
          trigger: dto.trigger,
          triggerConfig,
          filtro,
          canal: dto.canal,
          plantillaNombre: dto.plantillaNombre,
          plantillaIdioma: dto.plantillaIdioma,
          plantillaCategoria: dto.plantillaCategoria,
          plantillaTexto: dto.plantillaTexto,
          plantillaVariables,
          botonUrlValor,
          activa: dto.activa,
          disparadaEn,
        } as any,
        omit: SIN_CAMPOS_INTERNOS,
      });
      // Una regla que deja de ser ESTADO_CLIENTE pierde su registro de quién cumple (si luego vuelve a serlo, empieza de cero).
      if (existente.trigger === 'ESTADO_CLIENTE' && trigger !== 'ESTADO_CLIENTE') {
        await this.tenantPrisma.client.reglaClienteEstado.deleteMany({ where: { reglaId: id } });
        await this.tenantPrisma.client.regla.update({ where: { id }, data: { estadoBasePendiente: false } as any });
      }
      return actualizada;
    } catch (error: any) {
      if (error?.code === PRISMA_NOT_FOUND) {
        throw new NotFoundException('Regla no encontrada');
      }
      throw error;
    }
  }

  /**
   * Disparo a demanda de una Regla MANUAL (el hallazgo de esta etapa —
   * ninguna anterior lo conectó). Mismo patrón que
   * ReglaBarridoService.procesarEstadoCliente (Filtro -> por cada Cliente,
   * candado -> envío), pero a demanda y `await`-eado — quien hace clic en
   * "disparar ahora" espera ver el resultado, no un 200 vacío.
   */
  async dispararManual(id: string, tenantId: string): Promise<ResumenDisparoManual> {
    const regla = await this.tenantPrisma.client.regla.findUnique({ where: { id }, include: { tenant: true } });
    if (!regla) {
      throw new NotFoundException('Regla no encontrada');
    }
    if (regla.trigger !== ReglaTriggerTipo.MANUAL) {
      throw new BadRequestException('Solo se puede disparar a demanda una Regla de tipo MANUAL.');
    }
    if (!regla.activa) {
      throw new BadRequestException('Esta Regla está inactiva.');
    }

    const condiciones = regla.filtro as unknown as FiltroCondicion[];
    const clientes = await this.filtroService.evaluar(tenantId, condiciones);

    const resumen: ResumenDisparoManual = {
      clientesMatcheados: clientes.length,
      enviosDisparados: 0,
      bloqueadosPorCandado: 0,
      conError: 0,
    };

    // Secuencial, mismo criterio que ReglaBarridoService/ReglaEventoPedidoService
    // — evita condición de carrera del candado si el Filtro matchea a
    // varios clientes con la misma categoría Marketing.
    for (const cliente of clientes) {
      try {
        const bloqueado = await this.candadoService.estaBloqueado(regla.tenant, cliente.id, regla.plantillaCategoria);
        if (bloqueado) {
          resumen.bloqueadosPorCandado++;
          continue;
        }
        await this.envioService.enviar(regla.tenant, cliente, regla);
        resumen.enviosDisparados++;
      } catch (error: any) {
        resumen.conError++;
        this.logger.error(
          `Disparo manual de Regla ${regla.id} a Cliente ${cliente.id} (tenant=${tenantId}) falló: ${mensajeSeguro(error)}`,
        );
        reportarAviso('disparo manual de una regla', { negocio: tenantId, detalle: error });
      }
    }

    return resumen;
  }

  private async validarPayload(input: {
    tenantId: string;
    trigger: ReglaTriggerTipo;
    triggerConfigRaw: Record<string, unknown> | undefined;
    filtroRaw: unknown[];
    plantillaVariablesRaw: unknown[];
    permitirDespachadoB2bObsoleto?: boolean;
    plantillaCategoria: ReglaMensajeCategoria;
  }): Promise<PayloadValidado> {
    const { trigger } = input;

    // RECORDATORIO_SEMANAL_PEDIDO solo existe para negocios de mayoreo y siempre es Utility (sin candado de frecuencia).
    if (trigger === ReglaTriggerTipo.RECORDATORIO_SEMANAL_PEDIDO) {
      const tenant = await this.prisma.tenant.findUnique({ where: { id: input.tenantId }, select: { tipoStorefront: true } });
      if (tenant?.tipoStorefront !== 'RETAIL_B2B') {
        throw new BadRequestException('El recordatorio semanal de pedido solo está disponible para negocios de mayoreo.');
      }
      if (input.plantillaCategoria !== ReglaMensajeCategoria.UTILITY) {
        throw new BadRequestException('El recordatorio semanal de pedido es siempre de categoría Utility (créalo desde Seguimiento).');
      }
    }

    // RESERVA_AUTOMATICA solo existe para negocios Hotel.
    if (trigger === ReglaTriggerTipo.RESERVA_AUTOMATICA) {
      const tenant = await this.prisma.tenant.findUnique({ where: { id: input.tenantId }, select: { tipoStorefront: true } });
      if (tenant?.tipoStorefront !== 'HOTEL') {
        throw new BadRequestException('El trigger de reservas solo está disponible para negocios de tipo Hotel.');
      }
    }

    const triggerConfig = await this.validarTriggerConfig(trigger, input.triggerConfigRaw, input.permitirDespachadoB2bObsoleto);

    // El Filtro no aplica a EVENTO_PEDIDO (decisión de producto ya tomada) —
    // se limpia en vez de rechazar, mismo criterio que triggerConfig al
    // cambiar de tipo (ver casos borde del prompt de esta etapa).
    const filtro =
      trigger === ReglaTriggerTipo.EVENTO_PEDIDO || trigger === ReglaTriggerTipo.RECORDATORIO_SEMANAL_PEDIDO
        ? []
        : trigger === ReglaTriggerTipo.RESERVA_AUTOMATICA
          ? validarFiltroReserva(input.filtroRaw)
          : await this.validarFiltro(input.filtroRaw);

    // Origen (ORDER/PEDIDO_B2B) solo existe dentro de triggerConfig cuando
    // trigger = EVENTO_PEDIDO — es lo que decide si las variables "solo
    // menudeo" del catálogo (tipoEntrega/direccionEntrega/metodoPago) son
    // guardables (ver validarPlantillaVariables/disponibleParaTrigger).
    const origen =
      trigger === ReglaTriggerTipo.EVENTO_PEDIDO ? (triggerConfig as { origen: ReglaTriggerOrigenPedido }).origen : undefined;

    const plantillaVariables = await this.validarPlantillaVariables(trigger, origen, input.plantillaVariablesRaw);

    return { triggerConfig, filtro, plantillaVariables };
  }

  private async validarTriggerConfig(
    trigger: ReglaTriggerTipo,
    raw: Record<string, unknown> | undefined,
    permitirDespachadoB2bObsoleto = false,
  ): Promise<Record<string, unknown> | null> {
    if (trigger === ReglaTriggerTipo.EVENTO_PEDIDO) {
      const instancia = plainToInstance(EventoPedidoTriggerConfigDto, raw ?? {});
      const errores = await validate(instancia, { whitelist: true, forbidNonWhitelisted: true });
      if (errores.length > 0) {
        throw new BadRequestException(this.primerError(errores, 'triggerConfig inválido para EVENTO_PEDIDO'));
      }
      // Despachado ya no existe para pedidos B2B (despachar se reemplazó por cerrar entregas): no se guarda.
      if (instancia.origen === 'PEDIDO_B2B' && instancia.estatus === 'DESPACHADO' && !permitirDespachadoB2bObsoleto) {
        throw new BadRequestException(
          'El estado Despachado ya no existe para pedidos B2B (se reemplazó por el cierre de entregas). Elige otro estado; una regla que ya lo usa solo se puede desactivar.',
        );
      }
      this.assertEstatusValido(instancia.origen, instancia.estatus);
      return { origen: instancia.origen, estatus: instancia.estatus };
    }

    if (trigger === ReglaTriggerTipo.RESERVA_AUTOMATICA) {
      return { ...validarTriggerConfigReserva(raw) };
    }

    if (trigger === ReglaTriggerTipo.RECORDATORIO_SEMANAL_PEDIDO) {
      return { ...validarTriggerConfigRecordatorio(raw) };
    }

    if (trigger === ReglaTriggerTipo.FECHA_PROGRAMADA) {
      const instancia = plainToInstance(FechaProgramadaTriggerConfigDto, raw ?? {});
      const errores = await validate(instancia, { whitelist: true, forbidNonWhitelisted: true });
      if (errores.length > 0) {
        throw new BadRequestException(this.primerError(errores, 'triggerConfig inválido para FECHA_PROGRAMADA'));
      }
      const fecha = new Date(instancia.fechaHora);
      if (fecha.getUTCMinutes() !== 0 || fecha.getUTCSeconds() !== 0 || fecha.getUTCMilliseconds() !== 0) {
        throw new BadRequestException(
          'fechaHora debe ser una hora en punto (minutos y segundos en cero) — el job periódico corre cada hora.',
        );
      }
      return { fechaHora: instancia.fechaHora };
    }

    // ESTADO_CLIENTE / MANUAL: sin triggerConfig.
    return null;
  }

  private assertEstatusValido(origen: ReglaTriggerOrigenPedido, estatus: string) {
    const valores: string[] =
      origen === ReglaTriggerOrigenPedido.ORDER ? ESTADOS_B2C : Object.values(PedidoB2bEstado);
    if (!valores.includes(estatus)) {
      throw new BadRequestException(
        `estatus "${estatus}" no es válido para origen ${origen} (valores válidos: ${valores.join(', ')}).`,
      );
    }
  }

  private async validarFiltro(raw: unknown[]): Promise<unknown[]> {
    return Promise.all(
      raw.map(async (elemento) => {
        const instancia = plainToInstance(FiltroCondicionDto, elemento);
        const errores = await validate(instancia, { whitelist: true, forbidNonWhitelisted: true });
        if (errores.length > 0) {
          throw new BadRequestException(this.primerError(errores, 'Condición de Filtro inválida'));
        }
        // Mismo criterio que ReglasFiltroService.filtroAntiguedad: IGUAL no
        // tiene una interpretación razonable sobre antigüedad en días —
        // rechazado aquí al guardar, no solo al evaluar.
        if (instancia.campo !== ReglaFiltroCampo.TOTAL_PEDIDOS && instancia.operador === ReglaFiltroOperador.IGUAL) {
          throw new BadRequestException(
            `El operador IGUAL no aplica al campo ${instancia.campo} — usa MAYOR_IGUAL o MENOR_IGUAL.`,
          );
        }
        return { campo: instancia.campo, operador: instancia.operador, valor: instancia.valor };
      }),
    );
  }

  /**
   * Valida cada variable contra CATALOGO_VARIABLES (fuente única, ver ese
   * archivo) — shape con PlantillaVariableDto (sin cambios), contenido
   * (fuente+valor reconocidos y permitidos para este trigger/origen) contra
   * el catálogo. VALOR_FIJO es la única fuente sin entrada en el catálogo:
   * cualquier texto no vacío es válido (ya lo valida PlantillaVariableDto).
   */
  private async validarPlantillaVariables(
    trigger: ReglaTriggerTipo,
    origen: ReglaTriggerOrigenPedido | undefined,
    raw: unknown[],
  ): Promise<unknown[]> {
    return Promise.all(
      raw.map(async (elemento) => {
        const instancia = plainToInstance(PlantillaVariableDto, elemento);
        const errores = await validate(instancia, { whitelist: true, forbidNonWhitelisted: true });
        if (errores.length > 0) {
          throw new BadRequestException(this.primerError(errores, 'Variable de plantilla inválida'));
        }

        if (instancia.fuente !== ReglaPlantillaVariableFuente.VALOR_FIJO) {
          const definicion = buscarEnCatalogo(instancia.fuente, instancia.valor);
          if (!definicion) {
            throw new BadRequestException(
              `Variable de plantilla no reconocida: fuente=${instancia.fuente}, valor="${instancia.valor}".`,
            );
          }
          if (!disponibleParaTrigger(definicion.restriccion, trigger, origen)) {
            const motivo = definicion.restriccion.tipo === 'ninguna' ? 'no disponible' : definicion.restriccion.motivo;
            throw new BadRequestException(`La variable "${definicion.label}" no aplica a esta Regla (${motivo}).`);
          }
        }

        return { posicion: instancia.posicion, fuente: instancia.fuente, valor: instancia.valor };
      }),
    );
  }

  private primerError(errores: ValidationError[], fallback: string): string {
    return Object.values(errores[0]?.constraints ?? {})[0] ?? fallback;
  }
}
