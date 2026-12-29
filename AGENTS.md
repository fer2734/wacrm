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

## Desarrollo eficiente (elegir modo según el riesgo, no según la cantidad de texto)
- **Rápido:** cambio puntual de texto, color, etiqueta, botón o filtro. Buscar símbolo y rango concreto, modificar lo mínimo, comprobar el resultado.
- **Estándar:** función nueva o regla comercial; identificar rutas/datos afectados, probar regresiones y aplicar un flujo único de revisión y publicación.
- **Profundo:** seguridad, despliegues fallidos, rendimiento crítico, esquema y datos. Ampliar diagnóstico, preservar respaldos, validar permisos y compatibilidad. No omitir pruebas necesarias por ahorrar contexto.
- SentinelX: solicitar `capabilities` con detalle `summary` y consultar estado una vez; pedir detalles específicos solo si hay un bloqueo. Descubrir las herramientas por nombre exacto; no listar ni imprimir sus descripciones completas, credenciales o configuración.
- Buscar con git grep/rg y leer rangos concretos. Usar git status --short, diff --stat y diff --check; mostrar únicamente hunks pertinentes. Evitar lockfiles, archivos generados, repositorio entero, historial y logs completos. Reutilizar resultados ya obtenidos; consultar únicamente la guía Next.js relevante.
- Agrupar pasos compatibles, sin repetir pruebas, instalaciones, builds o búsquedas exitosas. No delegar tareas pequeñas ni refactorizar fuera de alcance. Mantener un resumen breve del objetivo, archivos y verificaciones.
- GitHub main es la fuente canónica del CRM: comprobar HEAD y árbol antes de trabajar y no sobrescribir cambios ajenos. Si el servidor no puede hacer fetch, validar el árbol local contra GitHub con el conector. No confiar en copias temporales antiguas.
- Para producción usar la guía privada del VPS `/srv/valle-devops/README.md` y `python3 /srv/valle-devops/deploy.py`: status → plan → prepare (pruebas focalizadas y build único) → GitHub (commit y árbol verificados) → release (salud y reversión). Emplear una sola vía de despliegue; si EasyPanel autodespliega, comprobar primero y no duplicar un despliegue. No cambiar webhooks sin autorización.
- Para tareas de código, una compilación de producción tras las pruebas focalizadas; no compilar ni reiniciar por documentación solamente. Ejecutar trabajos largos en segundo plano, guardar logs privados y leer el resultado acotado o el error relevante; no sondear repetidamente.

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