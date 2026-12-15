# Plataforma: planes, estado de cuenta y prueba gratis

Qué le debe cada negocio a Aelika. **Fase 1: solo se guarda.** Aelika no cobra automáticamente (la facturación es manual, fuera del
sistema), y este módulo no pausa, no avisa ni cobra: ni al terminar la prueba ni con la cuenta `PAUSADA`. Eso se hace en cambios
posteriores. Código: `backend/src/plataforma/`.

## Modelo (ver `schema.prisma` y modelo-datos.md)

| Pieza | Detalle |
|---|---|
| `PlanAelika` (`planes_aelika`) | Catálogo: `nombre`, `precioMensual` (`Decimal`), `activo`, `porDefecto`. Sin cupones ni descuentos. Los planes **no se borran**. La migración siembra «Plan Aelika» a `0.00` como placeholder: nombre y precio se cambian por `/platform/planes`, sin desplegar. |
| Plan por defecto | Siempre exactamente uno, y activo: índice único parcial en la migración (`planes_aelika_un_solo_por_defecto`) + reglas de `PlataformaService` (no se puede quitar ni desactivar el vigente; se cambia marcando otro, que desmarca el anterior en la misma transacción). Ese índice no está en `schema.prisma` (Prisma no expresa índices parciales): `migrate dev` puede proponer borrarlo; `migrate deploy` no. |
| `PlataformaConfig` (`plataforma_config`) | Una fila (`id = 'global'`): `pruebaActiva` (interruptor global, default `true`) y `pruebaDias` (default 15). La migración la crea; si falta (base truncada), `leerConfigPlataforma` la crea. |
| `Tenant.planId` | Plan asignado (nullable: sin plan es un estado válido). |
| `Tenant.estadoCuenta` | `EstadoCuenta`: `EN_PRUEBA`, `ACTIVA`, `PAUSADA`. Default de columna `ACTIVA`. |
| `Tenant.pruebaTerminaAt` | Fin de la prueba; `null` = sin prueba en curso. Solo se guarda. |
| `CuentaCambio` (`cuenta_cambios`) | Bitácora: una fila por campo cambiado (`entidad` `NEGOCIO`/`PLAN`/`CONFIG`, `campo`, `anterior`, `nuevo`, `actor`, `createdAt`). `actor`: `PLATAFORMA` (el operador), `SISTEMA` (inicio de la prueba al publicar) o `NEGOCIO` (plan elegido en el paso 8 del alta). Sin FK: sobrevive a lo que registra. |

Ninguna de estas tablas lleva `tenantId` de operación: se tocan solo con `PrismaService` crudo (no con `TenantPrismaService`).

## Reglas

- **Negocios existentes** (migración `20261211180000_planes_y_estado_de_cuenta`): plan por defecto, `ACTIVA`, sin fecha. Nada cambia en su operación.
- **Altas nuevas** (registro verificado o `POST /platform/tenants`): menudeo B2C nace `EN_PRUEBA` **sin fecha** (la prueba arranca al publicar, no al registrarse); mayoreo y hotel nacen `ACTIVA` sin prueba. Todos con el plan por defecto (si no hay uno activo, sin plan: el alta no falla).
- **Prueba al publicar** (`iniciarCuentaAlPublicar`, dentro de la transacción de `TenantService.publicar`, solo en la petición que de verdad publica): si el negocio es B2C, está `EN_PRUEBA` y no tiene fecha → con `pruebaActiva`, `pruebaTerminaAt = publicadaAt + pruebaDias` días de 24 h (México no tiene horario de verano); con la prueba apagada → `ACTIVA` sin fecha. Publicar de nuevo no hace nada (ni reinicia ni extiende). Un negocio que el operador ya movió (p. ej. `PAUSADA`) o con fecha puesta no se toca.
- **Sin plan por defecto al publicar:** la prueba arranca igual y el negocio queda sin plan (nunca un estado inválido); se avisa a Sentry (`reportarAviso`).
- `PAUSADA` solo guarda el dato: la tienda y el panel siguen funcionando.

## Lo que ve el negocio (solo lectura, 3 roles)

`tenant.cuenta` en `GET /auth/me`, `cuenta` en `GET /tenant/me` y `GET`/`PATCH /tenant/negocio`:
`{ plan: { nombre, precioMensual } | null, estado, pruebaTerminaAt, pruebaActiva, pruebaDias }`. En borrador `pruebaTerminaAt` es `null`; el panel calcula «si publicas hoy, tu prueba termina el …» con `pruebaDias` (si `pruebaActiva`). `POST /tenant/me/publicar` devuelve además `estadoCuenta` y `pruebaTerminaAt`. El Admin solo elige el plan, y solo en el paso 8 del alta (`PUT /tenant/alta/plan`); ningún otro campo es editable por los roles del negocio (`UpdateTenantDto`/`UpdateNegocioDto` no los incluyen: el `ValidationPipe` los descarta). El panel todavía no los pinta (tipos en `frontend/lib/api.ts`: `CuentaNegocio`).

## Operador de la plataforma (Santiago): `/platform/*`

**Autenticación:** llave de plataforma `PLATFORM_ADMIN_KEY` (variable de entorno del backend, mínimo 24 caracteres; `openssl rand -hex 32`) enviada en el header `X-Platform-Key`. `PlatformAdminGuard` (`plataforma/platform-admin.guard.ts`) la compara en tiempo constante. Sin la variable (o con una llave corta) todas las rutas responden **404**; con llave ausente o incorrecta, **401**. Se eligió así y no un rol/correo de usuario porque todos los roles pertenecen a un negocio y el registro es abierto (un correo «de admin» podría registrarlo un tercero); es el mismo patrón de `BotAuthGuard` y del secreto del webhook de Telegram, pero global. La llave no se guarda en la base ni en el frontend. Rotarla = cambiar la variable y reiniciar.

| Ruta | Para qué |
|---|---|
| `POST /platform/tenants` | Dar de alta un negocio de cualquier tipo (B2B y hotel solo así); ver [cuentas-acceso.md](cuentas-acceso.md) |
| `GET /platform/tenants?q=` · `GET /platform/tenants/:idOSlug` | Ver plan, estado de cuenta y tienda de cualquier negocio |
| `PATCH /platform/tenants/:idOSlug/cuenta` | `{ planId?, estadoCuenta?, pruebaTerminaAt? }` (ISO; `null` quita la fecha). El plan debe estar activo |
| `GET`/`POST /platform/planes` · `PATCH /platform/planes/:id` | Catálogo: nombre, `precioMensual`, `activo`, `porDefecto` |
| `GET`/`PATCH /platform/config` | Interruptor global de la prueba (`pruebaActiva`) y `pruebaDias` (1–365) |
| `GET /platform/auditoria?negocio=&limite=` | Bitácora (más reciente primero) |

Ejemplo:

```bash
curl -X PATCH "$API/platform/config" -H "X-Platform-Key: $PLATFORM_ADMIN_KEY" -H "Content-Type: application/json" -d '{"pruebaActiva": false}'
```

Cada cambio queda en `cuenta_cambios` en la misma transacción que el cambio.

## Pruebas

Unitarias (`backend/src/plataforma/*.spec.ts`, `tenant/tenant.service.publicar.spec.ts`, `auth/auth.service.estado-tienda.spec.ts`) y de caracterización (`backend/test/characterization/cuenta-plataforma.char-spec.ts`, con `PLATFORM_ADMIN_KEY` fijada en `setup-env.ts`; la suite vacía todas las tablas, así que esa prueba siembra su propio plan por defecto).
