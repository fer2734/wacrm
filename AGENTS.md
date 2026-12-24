<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->


# Guía de trabajo eficiente para wacrm

## Objetivo
Resolver la solicitud concreta con el menor consumo de contexto, herramientas y tiempo posible, sin sacrificar seguridad, corrección ni rendimiento. Responder en español, de forma directa.

## Mapa del repositorio
- `src/app/`: rutas Next.js y API.
- `src/components/`, `src/hooks/`: interfaz y lógica de cliente.
- `src/lib/`, `src/types/`: servicios, lógica compartida y tipos.
- `messages/`, `src/i18n/`: traducciones.
- `supabase/migrations/`, `supabase/functions/`, `supabase/tests/`: datos y funciones.
- `services/private-wa/`: integración de WhatsApp privado.
- `services/transcriber/`: transcripción; `android-app/`: cliente Android.
- `docs/`, `README.md`: documentación; `package.json`: scripts y dependencias.
- `Dockerfile`, `docker-compose.yml`, `.github/workflows/`: construcción, ejecución y CI.

## Ahorro de tokens y contexto
- Empezar por el objetivo, `git status --short` cuando haya copia local, y los archivos relevantes. Buscar símbolos y rutas concretas (p. ej., `rg -n`); ajustar los límites de salida.
- No leer el repositorio completo, historial extenso, dependencias, lockfiles, archivos generados ni registros completos salvo necesidad justificada. Consultar la guía Next.js pertinente, no toda la documentación.
- Reutilizar hallazgos de la sesión. No repetir búsquedas, pruebas, compilaciones ni llamadas de herramientas sin una razón.
- Agrupar cambios relacionados, usar el menor diff útil y evitar refactors, dependencias o cambios de formato ajenos al pedido.
- Trabajar con razonamiento y herramientas proporcionales a la complejidad; no delegar a subagentes por defecto.
- Para tareas largas, conservar un resumen breve de objetivo, decisiones, rutas modificadas, pruebas y pendientes. No retranscribir todo el historial.
- No confundir brevedad con omisión de verificaciones críticas.

## Reglas funcionales y de seguridad
- Respetar permisos, aislamiento por cuenta y por bandeja, asignaciones, historial de etapas, notas, agenda y estado de conversaciones. No cambiar el bot, las reglas de derivación, estados o automatizaciones si el pedido no los afecta.
- Preservar sesiones y datos de WhatsApp privado, adjuntos y mensajes; no borrar contactos, conversaciones ni sesiones al cerrar sesión o reconectar.
- Comprobar que las actualizaciones guardadas se persisten y que los estados mostrados reflejan el estado real del servicio.
- En cambios que afecten al envío automático, verificar idempotencia, duplicados, cancelación tras respuesta, alcance del destinatario y restricciones de la ventana de WhatsApp. Probar sin enviar mensajes reales no autorizados.
- Mantener interfaz compacta y consistente; verificar escritorio y móvil en cambios visuales. Priorizar consultas acotadas, paginación e índices justificados; evitar N+1, sondeos excesivos y bloqueos.
- No exponer credenciales, tokens, datos de clientes, mensajes privados ni información sensible en diffs, logs o respuestas. No desactivar RLS, autenticación ni validaciones para resolver errores.
- No modificar infraestructura, esquemas productivos, integraciones ni datos reales fuera del alcance. Confirmar entorno y destino antes de cualquier operación; nunca confundir producción, clones o pruebas. Evitar acciones destructivas; prever respaldo y reversión cuando sean necesarias.

## Verificación y entrega
- Revisar el diff final y ejecutar pruebas focalizadas (`npm run test -- <archivo>`), lint acotado o `npm run typecheck` según corresponda. Usar `npm run build` si el cambio afecta compilación, rutas o dependencias.
- Para migraciones, revisar compatibilidad y probar fuera de producción. Para documentación sola, verificar contenido y diff; no hace falta ejecutar compilaciones locales.
- No afirmar que se probó o desplegó algo sin evidencia. No reiniciar servicios ni iniciar despliegues manuales por cambios exclusivamente documentales. Si se solicita desplegar código, revisar primero los cambios, el entorno y las comprobaciones necesarias.
- Entregar un resumen corto: cambio realizado, archivos afectados, verificaciones, estado de despliegue y pendientes reales. Indicar si una prueba no pudo ejecutarse.
