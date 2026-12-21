import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Role } from '../../generated/prisma/enums';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { RutaDeGimnasio } from './solo-gimnasio.guard';
import { SociosService } from './socios.service';
import { ComprasService } from './compras.service';
import { ReservacionesService } from './reservaciones.service';
import { ListaService } from './lista.service';
import { SolicitudesService } from './solicitudes.service';
import {
  AgregarALista,
  CancelarReservacionDto,
  MarcarAsistenciaDto,
  ReservarDto,
} from './dto/reservacion.dto';
import { fechaEnMexico } from '../common/horario';
import {
  DatosSocioDto,
  DescartarSolicitudDto,
  MotivoDto,
  RegistrarCompraDto,
} from './dto/recepcion.dto';

/** Socios: el Operador los ve y los agrega; corregirlos es de Gerente y Dueño. */
@RutaDeGimnasio()
@Roles(Role.DUENO, Role.GERENTE, Role.OPERADOR)
@Controller('gimnasio/socios')
export class SociosController {
  constructor(private readonly socios: SociosService) {}

  @Get()
  listar(@Query('q') q?: string, @Query('pagina') pagina?: string) {
    return this.socios.listar(q, Number.parseInt(pagina ?? '1', 10) || 1);
  }

  @Post()
  crear(@CurrentUser() user: JwtPayload, @Body() dto: DatosSocioDto) {
    return this.socios.crear(user, dto);
  }

  @Get(':id')
  obtener(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.socios.obtener(user.tenantId, id);
  }

  @Roles(Role.DUENO, Role.GERENTE)
  @Patch(':id')
  corregir(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: DatosSocioDto,
  ) {
    return this.socios.corregir(user, id, dto);
  }
}

/** Registrar compra en recepción (los 3 roles). Deshacer y anular, solo Gerente y Dueño. */
@RutaDeGimnasio()
@Roles(Role.DUENO, Role.GERENTE, Role.OPERADOR)
@Controller('gimnasio/compras')
export class ComprasController {
  constructor(private readonly compras: ComprasService) {}

  @Post()
  registrar(@CurrentUser() user: JwtPayload, @Body() dto: RegistrarCompraDto) {
    return this.compras.registrar(user, dto);
  }

  @Roles(Role.DUENO, Role.GERENTE)
  @Post(':id/deshacer')
  deshacer(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: MotivoDto,
  ) {
    return this.compras.deshacer(user, id, dto.motivo);
  }

  @Roles(Role.DUENO, Role.GERENTE)
  @Post(':id/anular')
  anular(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: MotivoDto,
  ) {
    return this.compras.anular(user, id, dto.motivo);
  }
}

/** Solicitudes de paquete hechas desde la tienda: los tres roles las ven, las confirman y las descartan. */
@RutaDeGimnasio()
@Roles(Role.DUENO, Role.GERENTE, Role.OPERADOR)
@Controller('gimnasio/solicitudes')
export class SolicitudesController {
  constructor(private readonly solicitudes: SolicitudesService) {}

  @Get()
  listar(@Query('socioId') socioId?: string) {
    return this.solicitudes.listar(socioId || undefined);
  }

  /** Solo el número, para el menú y Hoy. */
  @Get('resumen')
  resumen() {
    return this.solicitudes.resumen();
  }

  @Post(':id/confirmar')
  confirmar(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.solicitudes.confirmar(user, id);
  }

  @Post(':id/descartar')
  descartar(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: DescartarSolicitudDto,
  ) {
    return this.solicitudes.descartar(user, id, dto.motivo);
  }
}

/** Los paquetes que el Operador puede vender, sin abrirle la administración de Paquetes. */
@RutaDeGimnasio()
@Roles(Role.DUENO, Role.GERENTE, Role.OPERADOR)
@Controller('gimnasio/paquetes-vendibles')
export class PaquetesVendiblesController {
  constructor(private readonly compras: ComprasService) {}

  @Get()
  listar() {
    return this.compras.vendibles();
  }
}

/**
 * Reservaciones (los 3 roles): reservar por un socio y cancelar. La agenda es de solo lectura para el Operador: ve las clases
 * que puede reservar, pero no las edita ni las cancela. Devolver una clase tardía es solo de Gerente y Dueño (lo valida el servicio).
 */
@RutaDeGimnasio()
@Roles(Role.DUENO, Role.GERENTE, Role.OPERADOR)
@Controller('gimnasio')
export class ReservacionesController {
  constructor(private readonly reservaciones: ReservacionesService) {}

  /** Hoy y 7 días más. `desde` y `dias` solo acortan esa ventana. */
  @Get('agenda')
  agenda(
    @Query('desde') desde?: string,
    @Query('dias') dias?: string,
    @Query('socioId') socioId?: string,
  ) {
    const valida =
      desde &&
      /^\d{4}-\d{2}-\d{2}$/.test(desde) &&
      !Number.isNaN(Date.parse(`${desde}T00:00:00Z`));
    return this.reservaciones.agenda(
      valida ? desde : fechaEnMexico(),
      Number.parseInt(dias ?? '8', 10) || 8,
      socioId,
    );
  }

  @Post('reservaciones')
  reservar(@CurrentUser() user: JwtPayload, @Body() dto: ReservarDto) {
    return this.reservaciones.reservar(user, dto);
  }

  @Post('reservaciones/:id/cancelar')
  cancelar(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: CancelarReservacionDto,
  ) {
    return this.reservaciones.cancelar(user, id, dto);
  }
}

/** Pase de lista (los 3 roles; el Operador solo de hoy y de ayer, lo valida el servicio). */
@RutaDeGimnasio()
@Roles(Role.DUENO, Role.GERENTE, Role.OPERADOR)
@Controller('gimnasio')
export class ListaController {
  constructor(private readonly lista: ListaService) {}

  @Get('clases/:id/lista')
  ver(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.lista.ver(user, id);
  }

  @Post('clases/:id/lista/cerrar')
  cerrar(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.lista.cerrar(user, id);
  }

  @Post('clases/:id/lista/reabrir')
  reabrir(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.lista.reabrir(user, id);
  }

  @Post('clases/:id/lista/agregar')
  agregar(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: AgregarALista,
  ) {
    return this.lista.agregar(user, id, dto.socioId);
  }

  @Patch('reservaciones/:id/asistencia')
  marcar(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: MarcarAsistenciaDto,
  ) {
    return this.lista.marcar(user, id, dto.asistencia ?? null);
  }

  @Post('reservaciones/:id/quitar')
  quitar(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.lista.quitar(user, id);
  }
}
