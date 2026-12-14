import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { TenantMarcaService } from './tenant-marca.service';
import { ActualizarMarcaDto } from './dto/actualizar-marca.dto';
import { MAX_LOGO_BYTES } from '../common/logo-image';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Role } from '../../generated/prisma/enums';
import type { JwtPayload } from '../common/types/jwt-payload.type';

// Marca del negocio (logo y color). La cambia el Admin; el Gerente solo la consulta; el Operador no accede.
@Controller('tenant/marca')
export class TenantMarcaController {
  constructor(private readonly marca: TenantMarcaService) {}

  @Roles(Role.DUENO, Role.GERENTE)
  @Get()
  obtener(@CurrentUser() user: JwtPayload) {
    return this.marca.obtener(user.tenantId);
  }

  @Roles(Role.DUENO)
  @Patch()
  actualizar(@CurrentUser() user: JwtPayload, @Body() dto: ActualizarMarcaDto) {
    return this.marca.actualizar(user.tenantId, dto);
  }

  @Roles(Role.DUENO)
  @Post('logo')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_LOGO_BYTES, files: 1 },
    }),
  )
  subirLogo(
    @CurrentUser() user: JwtPayload,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.marca.subirLogo(user.tenantId, file);
  }

  @Roles(Role.DUENO)
  @Delete('logo')
  quitarLogo(@CurrentUser() user: JwtPayload) {
    return this.marca.quitarLogo(user.tenantId);
  }
}
