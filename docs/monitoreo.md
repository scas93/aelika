# Monitoreo de errores (Sentry)

Avisa por correo cuando un cliente no puede comprar. Sin las variables de Sentry, todo funciona igual y no se envía nada.

## Qué se envía

| Fuente | Qué reporta | Código |
|---|---|---|
| API | Errores no controlados y respuestas 5xx de toda la API | `backend/src/monitoreo/monitoreo.filter.ts` |
| API | Cobro que no se pudo iniciar; webhook de Stripe con firma inválida o que falla al procesarse | `public/public.service.ts`, `webhooks/stripe-webhook.controller.ts` |
| API | Avisos al negocio o al cliente que no salieron (`reportarAviso`) | notificaciones, reglas, portal, entrega confirmada, resumen semanal |
| API | Cobros sin pedido confirmado (revisión cada 10 min) | `monitoreo/revision-cobros.service.ts` |
| Tienda (`/tienda`) | Errores de JavaScript, fallos al cargar, crear el pedido o pagar, carga de más de 15 s | `frontend/lib/monitoreo.ts` |

Los **rechazos esperados** (4xx, negocio cerrado, agotado, tarjeta rechazada, validaciones) no son errores: quedan en el log de Railway (`[Rechazo]`, `Pago rechazado`), en PostHog (`pago_rechazado`) y como contexto si después ocurre un error en la tienda.

Cada evento lleva ambiente, versión (commit) y las etiquetas `paso`, `negocio` (slug o id), `pedido_id` si existe y `tipo` (`error` o `red`).

## Privacidad

No se envían petición, cuerpo, cabeceras, usuario, IP, grabación de pantalla ni rastros automáticos. Los mensajes pasan por `limpiar` (correos, teléfonos y otras tiras de dígitos, RFC, secretos, parámetros de URL); de un error de Prisma solo va el nombre y el código. La limpieza es por patrones: **no detecta nombres ni direcciones en texto libre**, así que nunca los pongas en el mensaje de un error.

## Tipo de negocio no soportado

Cada vez que algo se rechaza u omite por un negocio de tipo desconocido (ver «Tipo de negocio desconocido» en architecture.md) se reporta con `paso: tipo_no_soportado`: **una vez por negocio y por motivo cada 6 horas** (`REPORTE_TIPO_CADA_MS`), así un negocio que insiste cada minuto no inunda Sentry. El reporte lleva solo el slug o id del negocio, el motivo (p. ej. «panel GET /orders», «barrido de reglas», «webhook de Stripe») y el tipo; nunca datos de clientes.

## Revisión de cobros

Cada 10 minutos lista los PaymentIntents de las últimas 72 h y reporta los exitosos (con 5 min de margen) cuyo pedido no está `PAGADO` ni `REEMBOLSADO`. Solo lee: **no corrige datos**. Reporta cada caso una vez por hora mientras siga igual. Recorre cobros, no negocios: para cada cobro intenta resolver su negocio con la metadata (`tenantId`, o `slug` si no hay) y, si es de un tipo desconocido, lo **omite** (no cuenta como revisado ni como discrepancia; queda el reporte de tipo no soportado). Si el negocio no se resuelve (sin metadata o la base falla), el cobro se revisa y se reporta. El negocio se consulta una vez por corrida. Avisa a Sentry que corrió (monitor `revision-cobros-stripe`); si deja de hacerlo, Sentry abre una incidencia.

## Cobros ajenos

Local y staging pueden compartir la cuenta de prueba de Stripe, así que un ambiente ve cobros creados por otro. Un cobro sin resolver **no se reporta a Sentry** (queda en el log como «Cobro de prueba ajeno») solo si se cumplen las dos cosas: es de modo prueba (`livemode` del PaymentIntent) y la base respondió que su negocio no existe. El negocio se busca por `tenantId`, y por `slug` únicamente si el cobro no lo trae. En modo real no se descarta nada, y tampoco un cobro sin esos metadatos o cuyo negocio no se pudo consultar. Vale para tienda y gimnasio, en la revisión y en los avisos «sin pedido» / «sin intento» del webhook (`monitoreo/cobro-ajeno.ts`); no cambia la respuesta a Stripe ni lo que se hace con pedidos, cobros o reembolsos.

En modo prueba: si se resiembra un ambiente (el negocio cambia de id), sus cobros pendientes anteriores quedan sin reportar; y si dos ambientes comparten ids (una base copiada de otra), se siguen reportando.

## Webhook de Stripe

Firma inválida responde 400. Un evento auténtico que falla al procesarse responde 500 con su causa real en el log (Stripe lo reintenta). El webhook solo actúa sobre pedidos de un tipo de orden (`B2C`, `B2B`, `RESERVA`) y de un negocio soportados (filtro `SOLO_SOPORTADOS` en sus `updateMany`); si llega un cobro de un pedido que no cumple, no crea `Payment`, no recalcula al cliente ni encola avisos: lo registra en el log, reporta `tipo_no_soportado` y responde 200.

## Configuración

| Dónde | Variable | Valor |
|---|---|---|
| Railway (API) | `SENTRY_DSN` | DSN del proyecto de la API |
| Railway (API) | `SENTRY_ENVIRONMENT` | `staging` o `production` |
| Vercel (frontend) | `NEXT_PUBLIC_SENTRY_DSN` | DSN del proyecto de la tienda |
| Vercel (frontend) | `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | `staging` o `production` |

La versión sale sola de `RAILWAY_GIT_COMMIT_SHA` y `VERCEL_GIT_COMMIT_SHA`. En Vercel las variables se aplican al compilar: hay que volver a desplegar.

### En Sentry (organización `aelika`, plan Developer: un usuario, 5,000 errores al mes)

Configurado para staging y producción. Para rehacerlo:

1. Dos proyectos: `aelika-api` (Node.js, la API) y `aelika` (creado como Next.js, recibe la tienda). Copia el DSN de cada uno.
2. En cada proyecto, Security & Privacy: Data Scrubber y **Prevent Storing of IP Addresses** activos.
3. Borra las alertas «high priority issues» que Sentry crea por proyecto (duplicarían correos).
4. Crea tres alertas (Monitors → Alerts), todas con disparador «An event or issue activity is captured», correo al usuario, frecuencia **60 minutos** y ambiente `production`:

| Alerta | Fuente | Filtro |
|---|---|---|
| Errores | ambos proyectos | etiqueta `tipo` igual a `error` |
| Fallos de red | ambos proyectos | etiqueta `tipo` igual a `red` **y** más de 2 eventos en 15 minutos |
| Revisión de cobros detenida | monitor `revision-cobros-stripe` | ninguno |

El ambiente `production` solo aparece en el filtro de un proyecto que ya recibió algo de producción; por eso «Fallos de red» incluye también `aelika-api`.

El monitor `revision-cobros-stripe` se crea solo con el primer reporte, y uno solo cubre staging y producción.

Para probar una alerta en staging, quítale temporalmente el filtro de ambiente.

## Probar

Ningún endpoint dispara errores de prueba.

API y aviso fallido, dentro del contenedor de staging (no envía mensajes ni toca la base):

```bash
railway ssh -p e2686010-d4f1-4431-91c2-89c880dbd243 -e b073bd1a-4f41-4707-a64c-68c1f93f0469 -s aelika -- node dist/src/scripts/probar-monitoreo.js api
```

```bash
railway ssh -p e2686010-d4f1-4431-91c2-89c880dbd243 -e b073bd1a-4f41-4707-a64c-68c1f93f0469 -s aelika -- node dist/src/scripts/probar-monitoreo.js aviso
```

Navegador: abre una tienda de staging y en la consola de las herramientas de desarrollo ejecuta (solo afecta a tu navegador):

```js
window.onerror("Prueba", "", 0, 0, new Error("Prueba de monitoreo del navegador"))
```

## Límites

- No hay monitor de disponibilidad: si la tienda no abre, no se reporta desde dentro.
- Un bloqueador de anuncios puede impedir los reportes del navegador.
- No se suben source maps: el stack de un error del navegador llega minificado.
- La API manda como máximo un evento igual cada 5 minutos.
