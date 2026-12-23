# Cuentas: alta autoservicio, verificación de correo y límites de intentos

Código: `backend/src/auth/`, `backend/src/correos/`, `frontend/app/registrar-negocio`, `frontend/components/alta/`, `frontend/app/login`.

## Alta autoservicio por pasos (solo menudeo B2C)

Recorrido de 9 pasos en `/registrar-negocio` (ruta no enlazada salvo `NEXT_PUBLIC_REGISTRO_ABIERTO=true`; **la API está cerrada salvo `REGISTRO_ABIERTO=true` en el servidor**, ver «Interruptor del registro»). **Construidos: los 9**, más la pantalla final «Tu tienda está lista».

| Paso | Pide | Qué queda guardado |
|---|---|---|
| 1. Crear cuenta | nombre, correo, contraseña (`POST /auth/register`) | Registro pendiente en Redis (24 h). Nada en la base |
| 2. Verificar correo | código (`POST /auth/verificar-correo`; `POST /auth/reenviar-codigo`) | `CuentaSinNegocio` y token del alta |
| 3. Tu negocio | nombre, liga, giro (`POST /auth/alta/negocio`) | Tenant B2C en borrador (plan por defecto, `EN_PRUEBA` sin fecha, color Tinta, `pasoAlta = 4`) + su Admin; la cuenta sin negocio se borra |
| 4. Tu marca | logo (opcional) y color (`/tenant/marca`, ya con sesión de panel) | El logo, al elegirlo; el color y `pasoAlta = 5`, al continuar |
| 5. Cómo vendes | horario, anticipación y horizonte para recoger en tienda (`PUT /tenant/alta/venta`) | `horarioAtencion`, `anticipacionPickupMinutos`, `diasMaxAgendarPickup` y `pasoAlta = 6`, todo al continuar |
| 6. Cómo cobras | efectivo y tarjeta; conectar Stripe es opcional (`PUT /tenant/alta/cobro`) | `aceptaEfectivo`, `aceptaTarjeta` y `pasoAlta = 7`, al continuar |
| 7. Cómo te enteras | correo y Telegram para los avisos de pedidos (`PUT /tenant/alta/avisos`) | canales, «Pedido recibido» activado en los elegidos y `pasoAlta = 8`, al continuar (Telegram queda conectado desde antes, al tocar Iniciar) |
| 8. Tu plan | plan mensual del catálogo; sin tarjeta ni cobro (`PUT /tenant/alta/plan`) | `planId` (con bitácora, actor `NEGOCIO`) y `pasoAlta = 9` |
| 9. Revisar y publicar | resumen de lo elegido (`GET /tenant/alta/revision`) y `POST /tenant/me/publicar` | tienda publicada, prueba iniciada y `pasoAlta = null` |

- **Cuenta sin negocio** (`CuentaSinNegocio`, tabla `cuentas_sin_negocio`): no es `User` ni `Tenant`. Así no existe nada que aparezca en listados, aparte un slug o pase por los filtros de multi-tenancy; `User.tenantId` sigue obligatorio. Al crear el negocio, el `User` hereda su id.
- **Token del alta:** JWT firmado con un secreto distinto (`JWT_SECRET` + `:alta`): no sirve como sesión de panel ni al revés. Solo abre `GET /auth/alta` y `POST /auth/alta/negocio` (`AltaGuard`).
- **Regresar:** `POST /auth/login` de una cuenta sin negocio devuelve `{ accessToken, alta: { paso: 3 } }`; de un registro sin verificar, 403 `CORREO_NO_VERIFICADO` + `registroId`. Las cuentas con negocio reciben su sesión de siempre.
- **Idempotencia y carrera:** repetir el paso 3 tras un éxito devuelve la sesión del negocio ya creado. Si dos toman la misma liga, la transacción del segundo se revierte (409 `SLUG_OCUPADO`) y conserva su cuenta.
- **Liga:** se revisa en vivo (`GET /auth/slug-availability` → `{ available, motivo: INVALIDO | RESERVADO | EN_USO | null }`), se crea en el paso 3 y no hay forma de cambiarla. El dominio que se muestra sale de `frontend/lib/liga.ts` (`STOREFRONT_HOST`, o `pide.aelika.com`); las ligas que arma la API usan `STOREFRONT_BASE_URL` (deben apuntar al mismo sitio).
- **Giro:** el alta solo acepta `RETAIL` (`auth/dto/alta-negocio.dto.ts`). Gimnasios, salones y B2B/mayoreo se muestran como «Próximamente». Ajustes muestra «Retail» solo a quien ya lo tiene.
- **Paso 4:** «Continuar» funciona sin subir ni elegir nada (queda Tinta y sin logo). No hay «Atrás» (volver al paso 3 no tiene sentido: el negocio ya existe): hay **«Salir»**, que cierra la sesión. Mientras `Tenant.pasoAlta` sea de 4 a 9, la sesión del Admin trae ese `pasoAlta` y `/login` lo regresa a ese paso. El logo y el color se comportan como en Ajustes (ver [pedidos-b2c.md](pedidos-b2c.md), «Marca del negocio»). **Del paso 5 en adelante, «Atrás» regresa al paso anterior** (desde el 5 se ve el 4, y al volver se conserva lo elegido sin guardar).
- **Paso 5:** recoger en tienda va incluido (sin interruptor); **no ofrece entrega a domicilio** ni toca sus reglas (se enciende en Ajustes → Envíos al crear zonas). Valores iniciales: lunes a sábado 09:00–18:00, domingo cerrado, anticipación 1 día, horizonte 7 días. Horas en punto de 05:00 a 23:00; anticipación 2 h, 4 h, 1 día, 2 días o apagada (0; sigue el margen de 15 min del servidor); horizonte 7, 15 o 30. Reglas (servidor y pantalla): cierre posterior a la apertura y al menos un día abierto. Botón siempre encendido; los errores salen al presionarlo. Antes de terminar el paso el negocio conserva su horario vacío (cerrado).
- **`/tenant/alta/venta`** (solo Admin): `GET` devuelve lo guardado y `configurado` (lo usará la revisión del paso 9); `PUT` exige `pasoAlta >= 5` (409 en un negocio que no viene del alta o que sigue en el paso 4).
- **Paso 6:** «Pago al recoger» encendido y «Pago en línea con Stripe» apagado. Debe quedar un método activo (la tarjeta cuenta solo con Stripe conectado); se puede seguir sin conectar. «Conectar Stripe» sale en la misma pestaña y regresa a este paso; lo marcado sin guardar se conserva en el navegador (`aelika_alta_cobro:<correo>`). Estados y criterio en [stripe-pagos.md](stripe-pagos.md). `GET`/`PUT /tenant/alta/cobro` (solo Admin; `PUT` exige `pasoAlta >= 6`).
- **Paso 7:** «Avisarme por correo» encendido, con el correo de la cuenta (editable); Telegram apagado y opcional. No se continúa sin un canal que de verdad pueda avisar: Telegram marcado sin conectar no cuenta. Lo marcado sin guardar se conserva en el navegador (`aelika_alta_avisos:<correo>`). `GET`/`PUT /tenant/alta/avisos` (solo Admin; `PUT` exige `pasoAlta >= 7`). Reglas, conexión con Telegram y la alerta del panel en [notificaciones.md](notificaciones.md), «Avisos de pedido nuevo». Un negocio del alta que terminó el paso 6 antes de existir el 7 (`pasoAlta = 7`) lo ve en su siguiente inicio de sesión.
- El alta no pide ubicación; el horario se llena en el paso 5.
- **Paso 8:** lista los planes activos con su nombre y precio del catálogo (preselecciona el asignado). Con prueba, muestra duración y la fecha en que terminaría si publica hoy; con la prueba apagada (o un negocio que ya no está `EN_PRUEBA`) se titula «Elige tu plan» y no menciona ninguna prueba. Sin planes activos se continúa sin elegir.
- **Paso 9:** cada bloque tiene «Cambiar» (negocio: solo el nombre, `PATCH /tenant/alta/negocio`; la liga y la cuenta no cambian) y tanto «Continuar» como «Atrás» regresan al 9. «Publicar tienda» confirma y publica; si falta algo, nombra los pasos con enlace. «Publicar después e ir a mi panel» (`POST /tenant/alta/publicar-despues`) termina el alta y deja el borrador: se publica desde «Mi liga y QR».
- **Paso 10:** liga, «Copiar liga», QR y «Descargar QR» (PNG de 2048 × 2048, `components/qr-tienda.tsx`), «Agregar producto» e «Ir a mi panel»; el aviso de productos solo si no hay ninguno. No es un paso guardado: al volver a entrar se llega al panel.
- **Aspecto:** sigue el diseño «Alta Retail», con paleta propia `alta-*` (`app/globals.css`, solo modo claro) y Figtree (`app/registrar-negocio/layout.tsx`); no usa los colores del panel. La cabecera usa el logo oficial (`frontend/public/marca/aelika-logo-color-claro.svg`, versión a color para fondo claro; lugar para los recursos de marca). No se muestra la línea de aceptación de términos: **no existen aún las páginas de Términos ni de Aviso de privacidad**; hay que publicarlas y enlazarlas antes de abrir el registro en producción.
- **Errores:** el botón principal siempre está encendido; al presionarlo, lo inválido se marca bajo su campo (`components/alta/ui.tsx`). Sin red o con 5xx sale un aviso arriba del panel con «Reintentar» y lo escrito se conserva; los demás rechazos (p. ej. límite de intentos) muestran el mensaje del servidor sin reintento.
- **Agregar un paso:** pantalla nueva en `app/registrar-negocio/page.tsx` (los títulos y el total viven en `components/alta/pasos.ts`). Desde el paso 4 el avance vive en `Tenant.pasoAlta` (paso pendiente; `null` = negocio sin alta por pasos; los números están en `backend/src/common/alta-pasos.ts`). Se retoman del 4 al 9 (con la tienda ya publicada, 8 y 9 no quedan pendientes).

Errores del código: `CODIGO_INCORRECTO`, `CODIGO_VENCIDO`, `CODIGO_AGOTADO` (400) y `REGISTRO_VENCIDO` (410).

- **Código:** 6 dígitos, 10 minutos, 5 intentos, un solo uso; se guarda solo su HMAC. Ligado al `registroId` (no al correo): el registro de un tercero con el mismo correo no sirve para verificar el tuyo.
- **B2B y hotel** (y cualquier alta hecha por Aelika): `POST /platform/tenants` con `X-Platform-Key` (ver [plataforma-cuentas.md](plataforma-cuentas.md)): datos del dueño y del negocio, cualquier tipo, sin verificación. Los usuarios creados en Ajustes → Equipo, seeds y scripts tampoco verifican nada.

## Tipo de negocio sin soporte

El alta autoservicio sigue siendo solo menudeo (`alta.service.ts` fija `RETAIL_B2C`). `POST /platform/tenants` admite además `GIMNASIO` fuera del proyecto de producción (ver gimnasio.md). `estadoInicialTienda` y `estadoCuentaInicial` (`common/tienda-estado.ts`, `plataforma/cuenta.ts`) ya no tienen un valor por default para un tipo desconocido: lo rechazan con 400 `TIPO_NEGOCIO_NO_SOPORTADO`, igual que `POST /platform/tenants` (`crearNegocioDirecto`) y `crearCuenta`. Tampoco se le aplica la marca ni el plan de menudeo.

## Correo de bienvenida

Se manda al Admin que publica, solo desde la petición que de verdad publicó (`updateMany` condicionado a `BORRADOR`), así que sale una vez y nunca a negocios ya publicados. Lleva su nombre, la liga, el fin de la prueba (si la hay) y «Entrar a mi panel» (el origen de la petición, si está en `CORS_ORIGINS`). No se espera: un fallo no detiene la publicación y queda en Sentry; no se reintenta. Diseño propio en `correos/correo-bienvenida.ts`.

## Sin enumeración de correos

Registrar un correo que **ya tiene cuenta** (con o sin negocio) responde igual que uno nuevo: se guarda un pendiente marcado `existente`, con un código que nunca se envía, y al dueño del correo le llega «Ya tienes una cuenta». No se crea ni se cambia nada. Verificar, reenviar, los límites y el login con la contraseña usada en ese intento se comportan igual en ambos casos. El envío del correo no se espera, para no delatar por tiempo. La disponibilidad del slug sí es visible. Fuera de alcance: `POST /users` (Admin/Gerente con sesión) sigue respondiendo «Ese correo ya está registrado».

Los correos se comparan sin distinguir mayúsculas (`auth/correo-usuario.ts`); las altas públicas se guardan en minúsculas. No hay recuperación de contraseña.

## Slugs y correos desechables

- Regla única (`auth/slugs.ts`): 3–60, minúsculas/números/guiones, y fuera de `SLUGS_RESERVADOS`. La usan la disponibilidad, el paso 3 y el alta del operador. Los negocios existentes no se tocan. **Al agregar una ruta de primer nivel, súmala a la lista.**
- Dominios desechables: `auth/dominios-desechables.ts` (solo datos; incluye subdominios). Error `CORREO_DESECHABLE`.

## Interruptor del registro (`auth/registro-abierto.ts`)

El alta autoservicio está **cerrada por omisión**. Solo se abre con la variable del servidor `REGISTRO_ABIERTO` exactamente en `true`. Cerrada, `POST /auth/register`, `/auth/verificar-correo`, `/auth/reenviar-codigo`, `/auth/alta/negocio`, `GET /auth/alta` y `/auth/slug-availability` responden 403 `REGISTRO_CERRADO` sin leer el cuerpo, crear nada ni mandar correos; y el login no entra a un alta a medias (401, como cualquier credencial mala). Los negocios existentes y el alta del operador (`POST /platform/tenants`) no cambian.

| Variable | Dónde | Qué hace |
|---|---|---|
| `REGISTRO_ABIERTO` | Railway (backend) | Abre de verdad la API |
| `NEXT_PUBLIC_REGISTRO_ABIERTO` | Vercel (frontend, al compilar) | Enseña la liga y quita las redirecciones |

Para abrir el registro hacen falta las dos. En staging `REGISTRO_ABIERTO=true`.

## Límites de intentos (`auth/limites.service.ts`)

Ventanas fijas en Redis (valen entre instancias). Respuesta 429: `{ message, code: 'DEMASIADOS_INTENTOS', reintentarEnSegundos }`.

**Ninguno cuenta por IP ni es global.** En Railway la IP que llega es la de un nodo de borde que comparten muchos usuarios (medido en staging): un tope por IP los bloqueaba entre sí. Todo se cuenta por cuenta (correo), por código o por cuenta + dispositivo, así que quien pruebe muchas cuentas no le gasta nada a otra.

| Qué | Límite |
|---|---|
| Login, dispositivo que nunca entró a esa cuenta | Solo **fallos**, por correo: 10 cada 15 min y 50 por hora |
| Login, dispositivo que ya entró | Solo **fallos**, por correo + dispositivo: 10 cada 15 min (no le afectan los fallos de otros) |
| Verificar | 5 intentos por código |
| Correos con código (registro + reenvío), por dirección | 1 cada 60 s, 5 por hora, 10 por día |

- **Dispositivo reconocido** (`auth/dispositivo.ts`): el login correcto devuelve `dispositivo`, una credencial firmada con `JWT_SECRET`, atada al correo y válida un año. El panel la guarda (`localStorage`, `frontend/lib/dispositivo.ts`) y la manda en el siguiente login. No sirve para entrar; solo da contador propio. Cambiar la contraseña no la revoca.
- El mensaje y el momento del bloqueo son iguales exista o no el correo.
- **Lo que esto no frena:** probar una contraseña contra muchas cuentas distintas, ni pedir códigos de registro para muchas direcciones distintas. Para eso hace falta una IP real confiable o un captcha. Un atacante que conozca un correo sí puede bloquear durante un rato los dispositivos **nuevos** de esa cuenta.
- **Redis caído:** registro, verificación y reenvío fallan cerrados (503); el login deja pasar.

## Correos de cuenta

`correos/plantilla-correo.ts` (`armarCorreoCuenta`: asunto, HTML y texto con la marca de Aelika) + `CorreoCuentaService.enviar`, sobre `CorreoProvider` (Resend) con remitente «Aelika». Los correos con diseño propio (bienvenida) usan `CorreoCuentaService.enviarArmado`. Variables: `RESEND_API_KEY`, `RESEND_FROM_ADDRESS`, `REDIS_URL`; en local sin Resend, `CORREO_LOG_LOCAL=true` escribe el correo (con el código) en el log.

## Pruebas

`auth/registro.service.spec.ts` y `frontend/app/registrar-negocio/page.test.tsx` (unitarias), y `test/characterization/verificacion-correo.char-spec.ts`; las suites que dan de alta negocios usan `test/characterization/registro-helpers.ts`.
