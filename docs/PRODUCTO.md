# Dirección de producto, bloqueantes y deuda

Movido desde CLAUDE.md el 01-12-2026, sin cambios de contenido.

## Contexto de origen (del CLAUDE.md anterior)
- Clientes con que partió: coaches con clientes comunes (volumen), Dr. Manuel Acuña con pacientes personales, alto rendimiento (credencial). Sin planes de 3/6 meses.
- Plan y diagnóstico completos: `ARQUITECTURA.md` y el doc "Sizigia Lab — Propuesta de mejora".
- "Mi bitácora" no se usa en nada que vea la persona o el público: menús, botones, títulos, pie de página (decisión de Diego 29-11; ver regla 6 de CLAUDE.md).

## Dirección de producto (2026-12-01): lo que se toma de Gymly
Referencia: app chilena Gymly (gymly.cl), probada por Diego el 01-12. Doc para el equipo: "Gymly: lo que aprendimos y lo que sumamos a Tok" (https://claude.ai/artifact/XXqFmE59yftJaBVBm8wsqW). Pendiente: Manuel y Juan Diego confirman las 3 decisiones del doc.
- Foco de volumen: la persona no deportista que llega sola, sin equipo. Tok hoy asume que la persona ya tiene profesionales; eso es el cuello de botella.
- 4 puertas en la pantalla inicial: (1) me invitó mi equipo (link o código), (2) empiezo por mi cuenta, (3) soy profesional (coach, kine, nutri, médico, psicólogo), (4) soy club, federación, gimnasio o clínica → link discreto al formulario de `tok.html`, sin autoservicio.
- Onboarding de la puerta 2: una pregunta por pantalla, todo lo sensible opcional, menos de 3 minutos. Objetivos (hasta 3), estado 1–5 en los 6 pilares (arma la primera rueda), tiempo disponible, qué tiene (gimnasio, wearable, exámenes, profesional), datos básicos, consentimiento antes de cualquier dato de salud, y "armando tu plan". Preguntas por validar con Manuel.
- Por construir, en este orden: (a) ~~4 puertas + onboarding sobre el registro abierto~~ (hecho y en producción el 01-12, PR #43 a #45; ver docs/ESTADO.md "Onboarding de la puerta 2"); (b) 3 programas base firmados por Manuel (desde los playbooks SOBI; construidos en borrador y apagados el 02-12, se encienden al firmar: docs/ESTADO.md "Programas base"); (c) chat con IA que responde, pregunta, arma el plan y acompaña (commodity, pero cubre el volumen al inicio; usa pilares, rueda, check-ins y exámenes; deriva al profesional; límite de mensajes al mes por costo; construido y apagado el 02-12, se enciende al cargar la clave en Cloudflare: docs/ESTADO.md "Chat con IA". Decisión de Diego 02-12: en pausa hasta que haya personas usando Tok, porque la API de la IA se paga por adelantado; primero armar la base sin costo); (d) directorio de profesionales (construido el 02-12, docs/ESTADO.md "Directorio de profesionales"): abierto a cualquiera que se inscriba, coaches incluidos, con foto, título, especialidad y descripción; Manuel o el equipo lo aprueban tras una entrevista o filtro, y los de salud muestran "Inscrito en el Registro de Prestadores" si lo verificamos; gratis al inicio; reseñas y valoraciones más adelante (decisiones de Diego del 02-12); (e) más adelante marketplace con cobro y compartir con amigos o familia.
- Puertas (rama `feat/puertas`, sin migración): `tok.html` #ingresar tiene 3 tarjetas, (1) Me invitó mi equipo → `rueda_final.html?via=equipo`, (2) Empiezo por mi cuenta → `bienvenida.html` (onboarding; antes `rueda_final.html?via=solo`, que sigue funcionando), (3) Soy profesional → `equipo.html`, más el link "¿Eres club, federación, gimnasio o clínica? Conversemos" → #acceso. `registro-abierto.js` guarda la puerta en `localStorage` `tok_via` (24 h; el link del correo vuelve sin parámetros) y la borra al crear el perfil. Puerta 1 sin código: `loadStateForUser` ya reclama la ficha creada con ese correo; si la persona llega al alta con `via=equipo`, ve "No encontramos tu inscripción" (otro correo o crear el perfil igual). La puerta 2 ya apunta al onboarding (01-12).
- No construir: cobros de cuotas, check-in QR, reservas (núcleo de Gymly).
- Regla de cobro a copiar: las personas que llegan por una organización no cuentan en el plan del profesional. Hecho (02-12, sin cobro): Gratis 2 personas para siempre, sin prueba por días; Pro 15, 30, 50, 100 y Pro + sin tope. Si el plan baja, el profesional deja de ver a todas y elige a quién mantener dentro del tope nuevo (docs/ESTADO.md "Límites por plan"). Precios: pendientes de una evaluación de mercado; la idea es partir más barato que la competencia.
- Límite clínico: planes, pautas y respuestas del chat son educación y hábitos, nunca indicación médica. Manuel define qué temas el chat no responde.

## Bloqueantes antes de vender a terceros
1. ~~Organizaciones + RLS multi-tenant~~ (hecho, ver "Organizaciones"). ~~Registro de accesos del admin~~ (02-12, rama `feat/admin-access-log`; ver docs/ESTADO.md "Registro de accesos del admin"). ~~`transcripts` por función~~ (02-12, migración `20261212_transcripts_permiso.sql`; ver docs/ESTADO.md "Registro de accesos del admin").
2. Revisión legal del texto de consentimiento (borrador).
3. Manuel debe validar los umbrales de `SEM_RULES`.
4. Apple Health requiere app nativa o agregador; WHOOP API exige aprobación sobre 10 usuarios.

## Deuda a retirar
- Código de la Rueda apagado dentro de `rueda_final.html` (`renderRueda`, `renderProgreso`, `renderHistorial`, `buildDayCard`, pilares) y los campos `programMonths` / `tier_plan` de `patients`: borrar cuando la carcasa nueva reemplace a `rueda_final.html`, si la Rueda no vuelve.
