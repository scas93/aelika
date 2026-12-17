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
import {
  DatosSocioDto,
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
  obtener(@Param('id') id: string) {
    return this.socios.obtener(id);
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
