import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Role } from '../../generated/prisma/enums';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { fechaEnMexico } from '../common/horario';
import { diaPermitido } from './lista';
import { MSG_DIA_NO_PERMITIDO } from './lista.service';
import { PrismaService } from '../prisma/prisma.service';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { TenantMarcaService } from '../tenant/tenant-marca.service';
import { MAX_LOGO_BYTES } from '../common/logo-image';
import { LogoGimnasioDto } from './dto/logo.dto';
import { RutaDeGimnasio } from './solo-gimnasio.guard';
import { PaquetesService } from './paquetes.service';
import { DisciplinasService } from './disciplinas.service';
import { ClasesService } from './clases.service';
import { OrdenPaquetesDto, PaqueteDto } from './dto/paquete.dto';
import { DisciplinaDto } from './dto/disciplina.dto';
import { cambiosDeRecepcion, horarioGuardado } from './recepcion-datos';
import { AjustesGimnasioDto } from './dto/ajustes.dto';
import {
  CancelarClaseDto,
  CrearClaseDto,
  EditarClaseDto,
} from './dto/clase.dto';

/** «Hoy»: lo único del catálogo que ve el Operador. */
@RutaDeGimnasio()
@Roles(Role.DUENO, Role.GERENTE, Role.OPERADOR)
@Controller('gimnasio/hoy')
export class HoyController {
  constructor(private readonly clases: ClasesService) {}

  /** `dia` (YYYY-MM-DD): el Operador solo puede pedir hoy o ayer (para tomar la lista de la madrugada); Gerente y Dueño, cualquiera. */
  @Get()
  obtener(@CurrentUser() user: JwtPayload, @Query('dia') dia?: string) {
    const hoy = fechaEnMexico();
    const valida =
      dia &&
      /^\d{4}-\d{2}-\d{2}$/.test(dia) &&
      !Number.isNaN(Date.parse(`${dia}T00:00:00Z`));
    const quiere = valida ? dia : hoy;
    if (!diaPermitido(user.rol, quiere, hoy))
      throw new ForbiddenException(MSG_DIA_NO_PERMITIDO);
    return this.clases.listar(quiere, 1, true);
  }
}

@RutaDeGimnasio()
@Roles(Role.DUENO, Role.GERENTE)
@Controller('gimnasio/paquetes')
export class PaquetesController {
  constructor(private readonly paquetes: PaquetesService) {}

  @Get()
  listar() {
    return this.paquetes.listar();
  }

  @Post()
  crear(@Body() dto: PaqueteDto) {
    return this.paquetes.crear(dto);
  }

  @Put('orden')
  ordenar(@Body() dto: OrdenPaquetesDto) {
    return this.paquetes.ordenar(dto);
  }

  @Patch(':id')
  editar(@Param('id') id: string, @Body() dto: PaqueteDto) {
    return this.paquetes.editar(id, dto);
  }
}

@RutaDeGimnasio()
@Roles(Role.DUENO, Role.GERENTE)
@Controller('gimnasio/disciplinas')
export class DisciplinasController {
  constructor(private readonly disciplinas: DisciplinasService) {}

  @Get()
  listar() {
    return this.disciplinas.listar();
  }

  @Post()
  crear(@Body() dto: DisciplinaDto) {
    return this.disciplinas.crear(dto.nombre);
  }

  @Patch(':id')
  renombrar(@Param('id') id: string, @Body() dto: DisciplinaDto) {
    return this.disciplinas.renombrar(id, dto.nombre);
  }

  @Delete(':id')
  quitar(@Param('id') id: string) {
    return this.disciplinas.quitar(id);
  }
}

@RutaDeGimnasio()
@Roles(Role.DUENO, Role.GERENTE)
@Controller('gimnasio/clases')
export class ClasesController {
  constructor(private readonly clases: ClasesService) {}

  /** Una semana a partir de `desde` (por omisión, hoy). */
  @Get()
  listar(@Query('desde') desde?: string) {
    const valida =
      desde &&
      /^\d{4}-\d{2}-\d{2}$/.test(desde) &&
      !Number.isNaN(Date.parse(`${desde}T00:00:00Z`));
    return this.clases.listar(valida ? desde : fechaEnMexico(), 7);
  }

  @Post()
  crear(@CurrentUser() user: JwtPayload, @Body() dto: CrearClaseDto) {
    return this.clases.crear(user.tenantId, dto);
  }

  @Patch(':id')
  editar(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: EditarClaseDto,
  ) {
    return this.clases.editar(user.tenantId, id, dto);
  }

  @Post(':id/cancelar')
  cancelar(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: CancelarClaseDto,
  ) {
    return this.clases.cancelar(user.tenantId, id, dto.alcance);
  }
}

/** Ajustes del gimnasio: nombre, color, logo, datos de recepción y horas de cancelación. Solo Dueño. */
@RutaDeGimnasio()
@Roles(Role.DUENO)
@Controller('gimnasio/ajustes')
export class AjustesGimnasioController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly marca: TenantMarcaService,
  ) {}

  @Get()
  async obtener(@CurrentUser() user: JwtPayload) {
    const t = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: user.tenantId },
      select: {
        nombre: true,
        colorMarca: true,
        logoUrl: true,
        logoFondo: true,
        horasCancelacionGimnasio: true,
        ubicacion: true,
        numeroAtencion: true,
        horarioAtencion: true,
      },
    });
    return {
      nombre: t.nombre,
      colorMarca: t.colorMarca,
      logoUrl: t.logoUrl,
      logoFondo: t.logoFondo,
      horasCancelacion: t.horasCancelacionGimnasio,
      direccion: t.ubicacion,
      telefono: t.numeroAtencion,
      horario: horarioGuardado(t.horarioAtencion),
    };
  }

  @Patch()
  async actualizar(
    @CurrentUser() user: JwtPayload,
    @Body() dto: AjustesGimnasioDto,
  ) {
    await this.prisma.tenant.update({
      where: { id: user.tenantId },
      data: {
        nombre: dto.nombre,
        colorMarca: dto.colorMarca,
        horasCancelacionGimnasio: dto.horasCancelacion,
        ...cambiosDeRecepcion(dto),
      },
    });
    return this.obtener(user);
  }

  /**
   * Sube o reemplaza el logo y/o cambia su fondo. El archivo pasa por las mismas reglas que en los demás negocios
   * (`TenantMarcaService`: PNG o JPG por contenido, 5 MB; el anterior se borra). Sin archivo solo cambia el fondo.
   */
  @Post('logo')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_LOGO_BYTES, files: 1 },
    }),
  )
  async guardarLogo(
    @CurrentUser() user: JwtPayload,
    @Body() dto: LogoGimnasioDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    // Sin archivo y sin logo guardado no hay nada que ajustar: `subirLogo` responde «no es una imagen válida».
    if (file || !(await this.obtener(user)).logoUrl)
      await this.marca.subirLogo(user.tenantId, file);
    if (dto.fondo)
      await this.prisma.tenant.update({
        where: { id: user.tenantId },
        data: { logoFondo: dto.fondo === 'NINGUNO' ? null : dto.fondo },
      });
    return this.obtener(user);
  }

  @Delete('logo')
  async quitarLogo(@CurrentUser() user: JwtPayload) {
    await this.marca.quitarLogo(user.tenantId);
    await this.prisma.tenant.update({
      where: { id: user.tenantId },
      data: { logoFondo: null },
    });
    return this.obtener(user);
  }
}
