# Tok (Sizigia Lab) — instrucciones para Claude Code

Producto: Tok, la plataforma de Sizigia Lab. Hoja de vida de salud y rendimiento de cada persona, compartida con su equipo (coach, kine, nutricionista, psicólogo, médico) con permisos por tipo de dato. La persona usa Tok gratis y es dueña de su historial; pagan profesionales y organizaciones. Sizigia Lab es el responsable legal de los datos (Ley 21.719). Foco actual de volumen: la persona no deportista que llega sola (ver docs/PRODUCTO.md, dirección tomada de Gymly).

Dueño: Diego Díaz (ddiegodiaz@gmail.com). No mezclar con su trabajo en Lemu. Estilo: directo, sin relleno; marcar lo débil; traducir a impacto económico; decir el riesgo estructural.

## Dónde está cada cosa (leer solo lo que toque la tarea)
- `docs/ESTADO.md`: qué hace cada módulo, sus tablas, RPC, decisiones y lo que falta. Buscar la sección del módulo; no leerlo entero.
- `docs/PRODUCTO.md`: dirección de producto (4 puertas, onboarding, orden de construcción, qué no construir), bloqueantes antes de vender y deuda.
- `docs/OPERACION.md`: cómo probar en este PC, cómo aplicar migraciones en Supabase y cómo hacer git/PR.
- `ARQUITECTURA.md`: estructura de carpetas y cuándo pasar a build.
- Pantallas: `rueda_final.html` (persona, legado), `equipo.html` (profesional), `admin.html` (organización), `tok.html` (landing y puertas), `bienvenida.html` (onboarding). Módulos en `assets/`, servidor de Cloudflare (`/api/chat`) en `worker/`, pruebas en `tests/`, SQL en `supabase/migrations/`. Supabase: proyecto `emrlmvaelixpxrinzzzw` ("rueda-sobi"). Demos sin red: `rueda_final.html?demo=1`, `equipo.html?demo=1`.

## Reglas de código
1. Este repo vive en `C:\Dev`, nunca en OneDrive (OneDrive truncó archivos).
2. No agregar código nuevo a `rueda_final.html` ni `admin.html`. Módulos nuevos en `assets/`, con prueba en `tests/` (`node --test tests/`). Excepciones solo con aprobación explícita de Diego, anotadas en docs/ESTADO.md.
3. Toda tabla nueva: migración idempotente en `supabase/migrations/` con RLS y prueba en transacción que se deshace.
4. Datos de salud: ciclo y salud mental nunca los lee un admin por RLS directo; solo la persona o un profesional con permiso por función que registre el acceso en `access_log`.
5. Semáforo: informativo, reglas visibles (`assets/semaforo.js`), umbrales validados por Manuel. Nunca un veredicto clínico. Planes, pautas y respuestas del chat son educación y hábitos, nunca indicación médica.
6. Copy público: no usar la palabra "SOBI". Dentro de la plataforma el producto se llama Tok; Sizigia Lab es la empresa y responsable legal; Medicina Humana solo cuando se hable de esa organización o de la consulta de Manuel (decisión de Diego 01-12). El espacio de la persona se llama "Mi perfil"; "Mi bitácora" no aparece en nada visible (decisión 29-11). Nombres internos (`create_my_bitacora`, scope `bitacora`, `journal_entries`) quedan igual. No usar la negación tipo "no es X, es Y" para afirmar.
7. Rama por tema (`feat/...`) y PR a `main`. Cloudflare despliega al hacer push a `main`. No pushear a `main` directo; el merge lo aprueba Diego.

## Cómo mantener esta memoria
- Al terminar o cambiar un módulo: actualizar su sección en `docs/ESTADO.md`, en el mismo PR.
- Decisión de producto nueva: `docs/PRODUCTO.md`. Truco operativo nuevo: `docs/OPERACION.md`.
- Este archivo solo cambia si cambia una regla o el mapa. Mantenerlo bajo ~5 KB.
