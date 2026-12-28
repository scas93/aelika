import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  HttpCode,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Tenant } from '../../../generated/prisma/client';
import { Public } from '../../auth/decorators/public.decorator';
import { OPCIONES_COOKIE, leerCookie } from '../../portal/portal-sesion-http';
import {
  AccesoSocioService,
  MSG_SESION_TERMINADA,
  type ContextoSocio,
  type SesionDeSocio,
} from './acceso-socio.service';
import { TipoDeValidacionFilter } from './acceso-errores';
import {
  ConfirmarSocioDto,
  IniciarPagoDto,
  PedirCodigoSocioDto,
  PedirPaqueteDto,
  RegistrarSocioDto,
  ReservarSocioDto,
  VerificarCodigoSocioDto,
} from './dto/tienda.dto';
import { LIMITES_SOCIO, SESION_SOCIO_MS } from './tienda-config';
import { PagosGimnasioService } from '../pagos-gimnasio.service';
import { Gimnasio, TiendaGimnasioGuard } from './tienda.guard';
import { TiendaGimnasioService } from './tienda.service';

export const cookieSocio = (slug: string) => `__Host-gimnasio_${slug}`;
export const cookiePaso = (slug: string) => `__Host-gimnasio-paso_${slug}`;

/** Protección anti-CSRF junto con SameSite=Lax: un formulario de otro sitio no puede mandar esta cabecera. */
@Injectable()
export class CabeceraTiendaGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    if (req.method !== 'GET' && req.headers['x-gimnasio-request'] !== '1')
      throw new ForbiddenException('Petición no permitida');
    return true;
  }
}

const contexto = (req: Request): ContextoSocio => ({
  userAgent: req.headers['user-agent'],
});

/** Tienda pública del gimnasio: lo que ve cualquiera y el acceso por código. */
@Public()
@UseGuards(CabeceraTiendaGuard, TiendaGimnasioGuard)
@Controller('public/gimnasio/:slug')
export class TiendaGimnasioController {
  constructor(
    private readonly tienda: TiendaGimnasioService,
    private readonly acceso: AccesoSocioService,
  ) {}

  @Get()
  info(@Gimnasio() t: Tenant) {
    return this.tienda.info(t);
  }

  @Get('horario')
  horario(@Gimnasio() t: Tenant) {
    return this.tienda.horario(t.id);
  }

  @Get('paquetes')
  paquetes(@Gimnasio() t: Tenant) {
    return this.tienda.paquetes(t);
  }

  @HttpCode(200)
  @Post('acceso/pedir-codigo')
  @UseFilters(TipoDeValidacionFilter)
  pedirCodigo(@Gimnasio() t: Tenant, @Body() dto: PedirCodigoSocioDto) {
    return this.acceso.pedirCodigo(t, dto.telefono);
  }

  @HttpCode(200)
  @Post('acceso/verificar')
  @UseFilters(TipoDeValidacionFilter)
  async verificar(
    @Gimnasio() t: Tenant,
    @Body() dto: VerificarCodigoSocioDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const r = await this.acceso.verificar(
      t,
      dto.telefono,
      dto.codigo,
      contexto(req),
    );
    if (r.paso === 'LISTO') {
      this.entrar(res, t.slug, r.token);
      return { paso: r.paso };
    }
    res.cookie(cookiePaso(t.slug), r.pase, {
      ...OPCIONES_COOKIE,
      maxAge: LIMITES_SOCIO.vigenciaPasoSegundos * 1000,
    });
    return r.paso === 'CONFIRMAR'
      ? { paso: r.paso, nombre: r.nombre, pideAviso: r.pideAviso }
      : { paso: r.paso };
  }

  @HttpCode(200)
  @Post('acceso/confirmar')
  @UseFilters(TipoDeValidacionFilter)
  async confirmar(
    @Gimnasio() t: Tenant,
    @Body() dto: ConfirmarSocioDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token } = await this.acceso.confirmar(
      t,
      leerCookie(req, cookiePaso(t.slug)),
      dto.soyYo,
      dto.acepta === true,
      contexto(req),
    );
    res.clearCookie(cookiePaso(t.slug), OPCIONES_COOKIE);
    if (token) this.entrar(res, t.slug, token);
    return { entro: token !== null };
  }

  @HttpCode(200)
  @Post('acceso/registro')
  @UseFilters(TipoDeValidacionFilter)
  async registro(
    @Gimnasio() t: Tenant,
    @Body() dto: RegistrarSocioDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token } = await this.acceso.registrar(
      t,
      leerCookie(req, cookiePaso(t.slug)),
      dto,
      contexto(req),
    );
    res.clearCookie(cookiePaso(t.slug), OPCIONES_COOKIE);
    this.entrar(res, t.slug, token);
    return { entro: true };
  }

  @HttpCode(200)
  @Post('acceso/cerrar')
  async cerrar(
    @Gimnasio() t: Tenant,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.acceso.cerrar(t, leerCookie(req, cookieSocio(t.slug)));
    res.clearCookie(cookieSocio(t.slug), OPCIONES_COOKIE);
    return { ok: true };
  }

  private entrar(res: Response, slug: string, token: string) {
    res.cookie(cookieSocio(slug), token, {
      ...OPCIONES_COOKIE,
      maxAge: SESION_SOCIO_MS,
    });
  }
}

/** Lo del socio con sesión. El socio sale siempre de la sesión, nunca de la petición. */
@Public()
@UseGuards(CabeceraTiendaGuard, TiendaGimnasioGuard)
@Controller('public/gimnasio/:slug/yo')
export class SocioGimnasioController {
  constructor(
    private readonly tienda: TiendaGimnasioService,
    private readonly acceso: AccesoSocioService,
    private readonly pagos: PagosGimnasioService,
  ) {}

  /** Revalida contra la base y renueva la cookie; sin sesión válida → 401. */
  private async sesion(
    t: Tenant,
    req: Request,
    res: Response,
  ): Promise<SesionDeSocio> {
    const nombre = cookieSocio(t.slug);
    const token = leerCookie(req, nombre);
    const sesion = await this.acceso.validarSesion(t, token);
    if (!sesion) {
      if (token) res.clearCookie(nombre, OPCIONES_COOKIE);
      throw new UnauthorizedException(MSG_SESION_TERMINADA);
    }
    res.cookie(nombre, token as string, {
      ...OPCIONES_COOKIE,
      maxAge: SESION_SOCIO_MS,
    });
    return sesion;
  }

  @Get()
  async yo(
    @Gimnasio() t: Tenant,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.tienda.yo(await this.sesion(t, req, res));
  }

  @Get('horario')
  async horario(
    @Gimnasio() t: Tenant,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.tienda.agenda(await this.sesion(t, req, res));
  }

  /** Los paquetes que este socio puede comprar (incluida la clase de prueba si le toca). */
  @Get('paquetes')
  async paquetes(
    @Gimnasio() t: Tenant,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const sesion = await this.sesion(t, req, res);
    return this.tienda.paquetes(t, sesion.socio.id);
  }

  /** «Tu compra»: cuándo empezaría y con qué se puede pagar. No escribe. */
  @Get('paquetes/:id/compra')
  async vistaDeCompra(
    @Gimnasio() t: Tenant,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.pagos.vistaDeCompra(await this.sesion(t, req, res), id);
  }

  /** Empieza el pago con tarjeta: crea el intento y devuelve el secreto para el formulario de Stripe. */
  @HttpCode(200)
  @Post('pagos')
  async iniciarPago(
    @Gimnasio() t: Tenant,
    @Body() dto: IniciarPagoDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.pagos.iniciar(await this.sesion(t, req, res), dto);
  }

  /** El resultado del pago: verificando, pagado (activo o en cola), reembolsado o cancelado. */
  @Get('pagos/:id')
  async estadoDePago(
    @Gimnasio() t: Tenant,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.pagos.estado(await this.sesion(t, req, res), id);
  }

  @Post('solicitudes')
  async pedirPaquete(
    @Gimnasio() t: Tenant,
    @Body() dto: PedirPaqueteDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const sesion = await this.sesion(t, req, res);
    return this.tienda.pedirPaquete(sesion, dto);
  }

  @HttpCode(200)
  @Post('solicitudes/:id/cancelar')
  async cancelarSolicitud(
    @Gimnasio() t: Tenant,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.tienda.cancelarSolicitud(await this.sesion(t, req, res), id);
  }

  @Post('reservaciones')
  async reservar(
    @Gimnasio() t: Tenant,
    @Body() dto: ReservarSocioDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const sesion = await this.sesion(t, req, res);
    return this.tienda.reservar(sesion, dto.claseId, dto.llave);
  }

  @HttpCode(200)
  @Post('reservaciones/:id/cancelar')
  async cancelar(
    @Gimnasio() t: Tenant,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.tienda.cancelar(await this.sesion(t, req, res), id);
  }
}
