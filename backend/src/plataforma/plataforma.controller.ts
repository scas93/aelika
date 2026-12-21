import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { PlatformAdminGuard } from './platform-admin.guard';
import { PlataformaService } from './plataforma.service';
import { AuthService } from '../auth/auth.service';
import { CrearNegocioDto } from '../auth/dto/register.dto';
import { ActualizarConfigPlataformaDto, ActualizarCuentaNegocioDto, ActualizarPlanDto, CrearPlanDto } from './dto/plataforma.dto';

/**
 * Operador de la plataforma (Santiago): planes, estado de cuenta de cualquier negocio, prueba gratis y su interruptor. `@Public()`
 * solo salta el JWT de negocio (no hay sesión de negocio aquí); el acceso lo decide PlatformAdminGuard con la llave de plataforma.
 * Ningún rol de negocio (ni el Admin de su propio negocio) llega a estas rutas.
 */
@Public()
@UseGuards(PlatformAdminGuard)
@Controller('platform')
export class PlataformaController {
  constructor(
    private readonly plataforma: PlataformaService,
    private readonly auth: AuthService,
  ) {}

  /** Alta de negocios de cualquier tipo (B2B y hotel solo se crean aquí). La cuenta nace verificada. */
  @Post('tenants')
  crearNegocio(@Body() dto: CrearNegocioDto) {
    return this.auth.crearNegocioDirecto(dto);
  }

  @Get('tenants')
  negocios(@Query('q') q?: string) {
    return this.plataforma.listarNegocios(q);
  }

  @Get('tenants/:idOSlug')
  negocio(@Param('idOSlug') idOSlug: string) {
    return this.plataforma.obtenerNegocio(idOSlug);
  }

  @Patch('tenants/:idOSlug/cuenta')
  actualizarCuenta(@Param('idOSlug') idOSlug: string, @Body() dto: ActualizarCuentaNegocioDto) {
    return this.plataforma.actualizarCuentaNegocio(idOSlug, dto);
  }

  /** Publicar la tienda de un gimnasio. No arranca la prueba gratis ni toca el plan. */
  @Post('tenants/:idOSlug/publicar')
  publicar(@Param('idOSlug') idOSlug: string) {
    return this.plataforma.publicarGimnasio(idOSlug);
  }

  @Get('planes')
  planes() {
    return this.plataforma.listarPlanes();
  }

  @Post('planes')
  crearPlan(@Body() dto: CrearPlanDto) {
    return this.plataforma.crearPlan(dto);
  }

  @Patch('planes/:id')
  actualizarPlan(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ActualizarPlanDto) {
    return this.plataforma.actualizarPlan(id, dto);
  }

  @Get('config')
  config() {
    return this.plataforma.obtenerConfig();
  }

  @Patch('config')
  actualizarConfig(@Body() dto: ActualizarConfigPlataformaDto) {
    return this.plataforma.actualizarConfig(dto);
  }

  @Get('auditoria')
  auditoria(@Query('negocio') negocio?: string, @Query('limite') limite?: string) {
    return this.plataforma.bitacora({ negocio, limite: limite ? Number(limite) : undefined });
  }
}
