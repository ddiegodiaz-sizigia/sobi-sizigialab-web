/* Onboarding de la puerta 2 ("Empiezo por mi cuenta"), en bienvenida.html.
   Preguntas primero, cuenta al final. Una pregunta por pantalla; lo sensible se puede saltar.
   Las respuestas quedan solo en este navegador (localStorage tok_onb, 7 días) hasta crear la cuenta.
   PUBLICO = true desde el 01-12 (Diego: lanzar a amigos y cercanos; Manuel dio el OK general, revisión fina y abogado en curso).
   Cuenta: código de 8 dígitos (signInWithOtp + verifyOtp), create_my_bitacora y save_onboarding (20261204_onboarding.sql).
   Si la persona abre el link del correo en esta misma pestaña o equipo, vuelve aquí con sesión y se termina sola.
   Depende de TokPlan (plan.js) y TokRueda (rueda-inicial.js); usa SizigiaPerfil.countries() si está cargado. */
(function (root) {
  var PUBLICO = true;
  var TERMS_VERSION = 'registro-v0-borrador'; // mismo texto y versión que registro-abierto.js
  var TERMS_TEXT = 'Acepto que Sizigia Lab guarde mis datos para usar Tok. Mis datos son míos: yo decido qué profesional ve qué, y puedo retirar el acceso o descargarlos cuando quiera.';
  var KEY = 'tok_onb';
  var STATE_V = 1;
  var TTL = 7 * 24 * 3600 * 1000;
  var MIN_AGE = 18;
  var MAX_GOALS = 3;
  var CONSENT_VERSION = 'salud-v0-borrador';

  var Plan = root.TokPlan || (typeof require === 'function' ? require('./plan.js') : null);
  var Rueda = root.TokRueda || (typeof require === 'function' ? require('./rueda-inicial.js') : null);
  // Programas base (opcionales): sin firma de Manuel solo aparecen en ?demo=1.
  var Programs = root.TokProgramas || (typeof require === 'function' ? require('./programas.js') : null);

  var MINUTES = [[10, '10 min'], [20, '20 min'], [30, '30 min'], [45, '45 min o más']];
  // Mismos valores y textos que perfil.js (TRAINING): definen el mundo del semáforo.
  var STYLES = [['competitivo', 'Compito o entreno con un plan y un entrenador'], ['salud', 'Entreno por mi cuenta, por salud'], ['poco', 'Entreno poco o nada']];
  // Mismos valores y textos que perfil.js (ACTIVITY): sexto dato del perfil.
  var ACTIVITY = [['nada', 'No hago actividad física'], ['1_2', '1 a 2 días por semana'], ['3_4', '3 a 4 días por semana'], ['5_mas', '5 o más días por semana']];
  var HAS = [['gimnasio', 'Acceso a un gimnasio'], ['wearable', 'Reloj o anillo (WHOOP, Garmin, Apple…)'], ['examenes', 'Exámenes de sangre del último año'], ['profesional', 'Un profesional que ya me atiende']];
  var SEXES = [['F', 'Mujer'], ['M', 'Hombre']];

  var STEPS = ['inicio', 'objetivos', 'tiempo', 'estilo', 'actividad', 'tiene', 'datos', 'consentimiento',
    'p:sueno', 'p:movimiento', 'p:nutricion', 'p:estres', 'p:relaciones', 'p:sustancias', 'rueda', 'armando', 'plan', 'cuenta'];

  var ERRORS = {
    objetivos: 'Elige al menos un objetivo.', tiempo: 'Elige cuánto tiempo tienes.', estilo: 'Elige una opción.', actividad: 'Elige cuántos días te mueves.',
    anio: 'Escribe tu año de nacimiento (por ejemplo, 1988).', pais: 'Elige tu país.', consent: 'Marca la casilla para seguir, o toca "Seguir sin esto".',
    nombre: 'Escribe tu nombre (2 a 80 caracteres).', correo: 'Revisa tu correo.', codigo: 'El código tiene 8 dígitos.',
    terms: 'Marca la casilla para crear tu cuenta.'
  };

  // Mensajes del servidor (Supabase Auth y las funciones) en palabras simples.
  function friendlyError(msg) {
    var m = String(msg || '').toLowerCase();
    if (/rate limit|too many|seconds/.test(m)) return 'Pediste muchos códigos seguidos. Espera un minuto y vuelve a intentar.';
    if (/expired|invalid|token/.test(m)) return 'El código no es válido o venció. Revisa el último correo o pide uno nuevo.';
    if (/menor de edad/.test(m)) return 'Por ahora Tok es para mayores de 18.';
    if (/correo en uso/.test(m)) return 'Ese correo ya tiene una cuenta. Entra desde Mi perfil.';
    if (/fetch|network|failed/.test(m)) return 'No hay conexión. Revisa tu internet y vuelve a intentar.';
    return 'No pudimos guardar tu cuenta. Vuelve a intentar en un momento.';
  }

  function fresh(now) {
    return { v: STATE_V, at: now, step: 'inicio', goals: [], minutes: null, style: null, activity: null, has: [], birthYear: null, country: 'CL', sex: null,
      consent: null, pillars: {}, name: '', email: '', terms: false, codeSent: false, done: false };
  }

  // Guardado local: vence a los 7 días o si cambia la versión del estado.
  function load(raw, now) {
    try { var s = JSON.parse(raw); if (!s || s.v !== STATE_V || !(now - s.at < TTL) || STEPS.indexOf(s.step) < 0 && s.step !== 'menor') return fresh(now); return s; }
    catch (e) { return fresh(now); }
  }

  function consentOk(s) { return !!(s.consent && s.consent.version === CONSENT_VERSION); }
  function age(birthYear, now) { return new Date(now).getFullYear() - birthYear; }

  // Pasos que ve esta persona: sin consentimiento no hay pilares ni rueda.
  function visible(s) { return STEPS.filter(function (st) { return consentOk(s) || !(st.indexOf('p:') === 0 || st === 'rueda'); }); }
  function progress(s) { var v = visible(s), i = v.indexOf(s.step); return i < 0 ? 0 : Math.round(100 * i / (v.length - 1)); }

  function validate(step, s, now) {
    if (step === 'objetivos') return s.goals.length ? '' : ERRORS.objetivos;
    if (step === 'tiempo') return s.minutes ? '' : ERRORS.tiempo;
    if (step === 'estilo') return s.style ? '' : ERRORS.estilo;
    if (step === 'actividad') return s.activity ? '' : ERRORS.actividad;
    if (step === 'datos') {
      var y = s.birthYear;
      if (!(y >= 1920 && y <= new Date(now).getFullYear())) return ERRORS.anio;
      if (!/^[A-Z]{2}$/.test(s.country || '')) return ERRORS.pais;
    }
    if (step === 'cuenta') {
      var n = String(s.name || '').trim();
      if (n.length < 2 || n.length > 80) return ERRORS.nombre;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s.email || '').trim())) return ERRORS.correo;
      if (!s.terms) return ERRORS.terms;
    }
    if (step === 'cuenta-sesion') { // ya entró con su correo; sin cuenta pide nombre y términos
      if (s.hasAccount) return '';
      var nm = String(s.name || '').trim();
      if (nm.length < 2 || nm.length > 80) return ERRORS.nombre;
      if (!s.terms) return ERRORS.terms;
    }
    return '';
  }

  // Siguiente paso. Desde "datos", menores de 18 van a "menor".
  function next(s, now) {
    if (s.step === 'datos' && age(s.birthYear, now) < MIN_AGE) return 'menor';
    var v = visible(s), i = v.indexOf(s.step);
    return i < 0 || i === v.length - 1 ? s.step : v[i + 1];
  }
  function prev(s) {
    var v = visible(s), i = v.indexOf(s.step);
    if (s.step === 'plan') return consentOk(s) ? 'rueda' : 'consentimiento'; // no volver a la animación
    return i <= 0 ? 'inicio' : v[i - 1];
  }

  // Objetivos en orden: tocar uno marcado lo quita y los demás suben.
  function toggleGoal(goals, id) {
    var g = goals.slice(), i = g.indexOf(id);
    if (i >= 0) g.splice(i, 1); else if (g.length < MAX_GOALS) g.push(id);
    return g;
  }
  function toggleHas(has, id) {
    if (id === 'nada') return [];
    var h = has.slice(), i = h.indexOf(id); if (i >= 0) h.splice(i, 1); else h.push(id); return h;
  }

  // Directorio: se ofrece a quien no marcó "Un profesional que ya me atiende" (Hoy le deja el acceso en "Lo que viene").
  function offerDirectory(s) { return !!(s && (s.has || []).indexOf('profesional') < 0); }

  function plan(s) { return Plan.buildStarterPlan({ goals: s.goals, pillars: consentOk(s) ? s.pillars : {} }); }

  // Lo que se manda al servidor al crear la cuenta (paquete 2). Sin consentimiento, pilares = null.
  function payload(s) {
    return { version: STATE_V, goals: s.goals.slice(0, MAX_GOALS), minutes: s.minutes, training_style: s.style, activity_level: s.activity || null, has: s.has.slice(),
      birth_year: s.birthYear, country: s.country, sex: s.sex || null,
      consent: consentOk(s) ? { version: s.consent.version, accepted_at: s.consent.at } : null,
      pillars: consentOk(s) ? s.pillars : null, plan: plan(s), program: s.program && s.program.id ? { id: s.program.id, ack: !!s.program.ack } : null };
  }

  // Programas que puede ver esta persona y el recomendado (objetivo 1, pilares más bajos, edad).
  function programs(s, ctx) {
    var list = Programs ? Programs.visible({ demo: !!(ctx && ctx.demo) }) : [];
    var rec = list.length ? Programs.recommend({ goals: s.goals, pillars: consentOk(s) ? s.pillars : {}, birthYear: s.birthYear, now: ctx && ctx.now }, list) : null;
    return { list: list, rec: rec };
  }
  // Elegir un programa: el que pide "Antes de partir" necesita la confirmación (ack).
  function pickProgram(s, id, ack) {
    var p = Programs && Programs.program(id);
    if (!p) return { program: null, needsAck: false };
    if (p.before && !ack) return { program: s.program || null, needsAck: true };
    return { program: { id: id, ack: !!ack }, needsAck: false };
  }

  function programHTML(s, ctx) {
    var pg = programs(s, ctx); if (!pg.list.length) return '';
    var chosen = s.program && s.program.id, shown = pg.list.filter(function (p) { return p.id === pg.rec || p.id === chosen || ctx.pgOthers; });
    if (!shown.length) shown = pg.list.slice(0, 1);
    shown.sort(function (x, y) { return (y.id === pg.rec) - (x.id === pg.rec); });
    var h = '<div class="ob-prog"><h2>¿Le sumas un programa?</h2><p>Opcional. Sube un paso por semana y lo marcas en tu registro diario.</p>';
    h += shown.map(function (p) {
      var on = chosen === p.id;
      var x = '<div class="ob-habit ob-pg' + (on ? ' on' : '') + '"><div class="ob-habit-top"><span class="ob-tag">' + (p.id === pg.rec ? 'Te recomendamos' : 'Programa') + '</span><span class="ob-meta">' + p.weeks + ' semanas</span></div>' +
        '<p>' + E(p.title) + '</p><small>' + E(p.forWho) + '</small><ol>' + p.steps.map(function (st) { return '<li>' + E(st.title) + '</li>'; }).join('') + '</ol>';
      if (on) x += '<small>Mientras dure, reemplaza tu hábito de ' + E(Plan.pillar(p.pillar).label.toLowerCase()) + ' en el registro.</small>';
      if (ctx.pgAck === p.id) x += '<div class="ob-before"><b>Antes de partir</b><ul>' + p.before.map(function (b) { return '<li>' + E(b) + '</li>'; }).join('') + '</ul>' + E(p.beforeText) +
        '<div class="ob-pbtns"><button type="button" class="ob-pbtn on" data-act="pg-ack" data-val="' + p.id + '">No tengo ninguna: sumar</button><button type="button" class="ob-pbtn" data-act="pg-decline" data-val="' + p.id + '">Tengo alguna</button></div></div>';
      else if (ctx.pgDeclined === p.id) x += '<div class="ob-before"><b>' + E(p.beforeText) + '</b> Tu plan de hábitos sigue igual.</div>';
      else x += '<div class="ob-pbtns"><button type="button" class="ob-pbtn' + (on ? '' : ' on') + '" data-act="' + (on ? 'pg-off' : 'pg-on') + '" data-val="' + p.id + '">' + (on ? 'Quitar' : 'Sumar este programa') + '</button></div>';
      return x + '<p class="' + (p.signed ? 'ob-psign' : 'ob-pdraft') + '">' + E(Programs.signature(p)) + '</p></div>';
    }).join('');
    if (!ctx.pgOthers && pg.list.length > shown.length) h += '<button type="button" class="ob-skip" data-act="pg-others">Ver otros programas</button>';
    return h + '</div>';
  }

  /* ---------- Pantallas ---------- */
  function E(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function head(eyebrow, h, sub) { return (eyebrow ? '<div class="ob-eyebrow">' + E(eyebrow) + '</div>' : '') + '<h1>' + E(h) + '</h1>' + (sub ? '<p class="ob-sub">' + E(sub) + '</p>' : ''); }
  function opt(act, val, label, on, extra) { return '<button type="button" class="ob-opt' + (on ? ' on' : '') + '" data-act="' + act + '" data-val="' + E(val) + '">' + (extra || '') + '<span>' + E(label) + '</span></button>'; }
  function cta(label, act, disabled) { return '<button type="button" class="tk-btn primary ob-cta" data-act="' + (act || 'next') + '"' + (disabled ? ' disabled' : '') + '>' + E(label) + '</button>'; }
  function skip(label) { return '<button type="button" class="ob-skip" data-act="skip">' + E(label || 'Saltar') + '</button>'; }
  function countries() { return root.SizigiaPerfil && root.SizigiaPerfil.countries ? root.SizigiaPerfil.countries() : [['CL', 'Chile'], ['AR', 'Argentina'], ['PE', 'Perú'], ['CO', 'Colombia'], ['MX', 'México'], ['UY', 'Uruguay'], ['ES', 'España']]; }

  function screen(s, ctx) {
    ctx = ctx || {};
    var st = s.step, P, i;
    if (st === 'inicio' && ctx.session) return head(ctx.session.name ? 'Hola, ' + ctx.session.name.split(' ')[0] : 'Te damos la bienvenida', 'Armemos tu punto de partida',
      'Antes de entrar, unas preguntas cortas, una por pantalla. Al final ves tu rueda y un plan de 4 semanas hecho para ti. Toma menos de 3 minutos.') +
      cta('Empezar') + (ctx.session.account ? '<p class="ob-alt"><a href="rueda_final.html">Ahora no, ir a Mi perfil</a></p>' : '');
    if (st === 'inicio') return head('Empiezo por mi cuenta', 'Armemos tu punto de partida',
      'Unas preguntas cortas, una por pantalla. Al final ves tu rueda y un plan de 4 semanas hecho para ti. Toma menos de 3 minutos.') +
      '<p class="ob-note">Tus respuestas quedan solo en este navegador hasta que crees tu cuenta.</p>' + cta('Empezar') +
      '<p class="ob-alt">¿Ya tienes cuenta? <a href="rueda_final.html">Entra aquí</a></p>';
    if (st === 'objetivos') return head('', '¿Qué quieres mejorar?', 'Elige hasta 3, en orden de importancia.') +
      '<div class="ob-opts">' + Plan.GOALS.map(function (g) { var n = s.goals.indexOf(g.id) + 1; return opt('goal', g.id, g.label, n > 0, '<i class="ob-n">' + (n || '') + '</i>'); }).join('') + '</div>' +
      cta('Continuar', 'next', !s.goals.length);
    if (st === 'tiempo') return head('', '¿Cuánto tiempo al día le puedes dedicar?', 'Sé realista: un plan chico que cumples vale más que uno grande que abandonas.') +
      '<div class="ob-opts">' + MINUTES.map(function (m) { return opt('minutes', m[0], m[1], s.minutes === m[0]); }).join('') + '</div>';
    if (st === 'estilo') return head('', '¿Cómo entrenas hoy?', '') +
      '<div class="ob-opts">' + STYLES.map(function (x) { return opt('style', x[0], x[1], s.style === x[0]); }).join('') + '</div>';
    if (st === 'actividad') return head('', '¿Cuántos días a la semana haces actividad física?', 'Cualquier movimiento con intención: caminar rápido, bicicleta, gimnasio, deporte.') +
      '<div class="ob-opts">' + ACTIVITY.map(function (x) { return opt('activity', x[0], x[1], s.activity === x[0]); }).join('') + '</div>';
    if (st === 'tiene') return head('', '¿Qué tienes hoy?', 'Marca todo lo que aplique.') +
      '<div class="ob-opts">' + HAS.map(function (h) { return opt('has', h[0], h[1], s.has.indexOf(h[0]) >= 0, '<i class="ob-check"></i>'); }).join('') +
      opt('has', 'nada', 'Nada de esto por ahora', false) + '</div>' + cta('Continuar') + skip();
    if (st === 'datos') {
      var years = []; for (var y = new Date(ctx.now || Date.now()).getFullYear(); y >= 1920; y--) years.push(y);
      return head('', 'Un par de datos tuyos', 'Para ajustar el plan a tu etapa. El sexo es opcional.') +
        '<label class="ob-field"><span>Año de nacimiento</span><select data-field="birthYear"><option value="">Elige…</option>' +
        years.map(function (y) { return '<option value="' + y + '"' + (s.birthYear === y ? ' selected' : '') + '>' + y + '</option>'; }).join('') + '</select></label>' +
        '<label class="ob-field"><span>País</span><select data-field="country">' +
        countries().map(function (c) { return '<option value="' + c[0] + '"' + (s.country === c[0] ? ' selected' : '') + '>' + E(c[1]) + '</option>'; }).join('') + '</select></label>' +
        '<div class="ob-field"><span>Sexo <small>(opcional)</small></span><div class="ob-row">' + SEXES.map(function (x) { return opt('sex', x[0], x[1], s.sex === x[0]); }).join('') + '</div></div>' +
        cta('Continuar');
    }
    if (st === 'menor') return head('', 'Por ahora Tok es para mayores de 18', 'Si tienes menos de 18, pídele a tu profesional, tu club o tu colegio que te invite: así te acompaña un adulto de tu equipo.') +
      cta('Volver al inicio', 'reset');
    if (st === 'consentimiento') return head('Antes de seguir', 'Ahora viene lo de tu salud',
      'Las próximas 6 preguntas son sobre tu sueño, movimiento, alimentación, estrés, relaciones y consumo de alcohol, tabaco y cafeína. Son datos de salud, así que te pedimos permiso aparte.') +
      '<ul class="ob-list"><li>Los usamos solo para armar tu rueda y tu plan.</li><li>Solo tú los ves: ninguna organización ni administrador tiene acceso.</li>' +
      '<li>Puedes retirar este permiso cuando quieras, y se borran.</li><li>Si no aceptas, igual te armamos un plan según tu objetivo.</li></ul>' +
      '<label class="ob-accept"><input type="checkbox" data-field="consentCheck"' + (ctx.consentCheck ? ' checked' : '') + '> <span>Acepto que Tok guarde estos datos de salud para armar mi rueda y mi plan. Declaro ser mayor de 18 años.</span></label>' +
      '<p class="ob-legal">Texto en revisión legal (' + CONSENT_VERSION + ').</p>' +
      cta('Acepto y sigo', 'consent', !ctx.consentCheck) + skip('Seguir sin esto');
    if (st.indexOf('p:') === 0) {
      P = Plan.pillar(st.slice(2)); i = Plan.PILLARS.indexOf(P) + 1;
      return head('Pilar ' + i + ' de 6 · ' + P.label, P.q, '') +
        '<div class="ob-scale">' + [1, 2, 3, 4, 5].map(function (n) { return opt('score', n, String(n), s.pillars[P.id] === n); }).join('') + '</div>' +
        '<div class="ob-anchors"><p><b>1</b> ' + E(P.lo) + '</p><p><b>5</b> ' + E(P.hi) + '</p></div>' + skip();
    }
    if (st === 'rueda') return head('Tu punto de partida', 'Tu rueda de hoy', 'No es una nota: es desde donde partes. La repetimos en 4 semanas para ver cómo te mueves.') +
      '<div class="ob-rueda">' + Rueda.radarSVG(s.pillars) + '</div>' + cta('Armar mi plan');
    if (st === 'armando') return head('', 'Armando tu plan…', '') +
      '<div class="ob-loader"><b data-pct>0%</b><div class="ob-bar"><i data-bar></i></div><ul class="ob-steps">' +
      ['Leyendo tus objetivos', consentOk(s) ? 'Buscando tus 2 pilares más bajos' : 'Eligiendo por dónde partir', 'Ajustando a ' + (s.minutes || 20) + ' min al día', 'Ordenando tus 4 semanas']
        .map(function (t) { return '<li>' + E(t) + '</li>'; }).join('') + '</ul></div>';
    if (st === 'plan') {
      var p = plan(s);
      return head('Tu plan · ' + p.weeks + ' semanas', 'Hecho para ti', Plan.intro(p)) +
        p.focus.map(function (f, k) {
          return '<div class="ob-habit"><div class="ob-habit-top"><span class="ob-tag">' + E(f.label) + (f.score ? ' · ' + f.score + '/5' : '') + '</span><span class="ob-meta">' + E(f.meta) + '</span></div>' +
            '<p>' + E(f.habit) + '</p><small>En tu registro diario: “' + E(f.short) + '”</small></div>';
        }).join('') +
        (p.refer ? '<div class="ob-refer"><b>Esto conviene verlo con un profesional.</b> Tu plan sirve igual, y cuando quieras puedes sumar a alguien de tu equipo desde Tok.</div>' : '') +
        (offerDirectory(s) ? '<div class="ob-dir"><b>¿Quieres que te acompañe un profesional?</b> Al entrar vas a ver el directorio de Tok en Hoy: coaches, kinesiólogos, nutricionistas, psicólogos y médicos con ficha revisada por Sizigia Lab. Tú eliges a quién sumar y qué le compartes.</div>' : '') +
        programHTML(s, ctx) +
        '<p class="ob-sign">Plan base del ' + E(p.signedBy) + '</p><p class="ob-legal">' + E(p.disclaimer) + '</p>' + cta('Guardar mi plan');
    }
    if (st === 'cuenta') {
      if (!ctx.demo && !PUBLICO) return head('Vista previa', 'Guarda tu plan', 'Muy pronto vas a poder crear tu cuenta aquí. Por ahora esta página es una vista previa.') +
        '<p class="ob-alt"><a href="tok.html">Volver a Tok</a></p>';
      if (s.done) return head('Listo', 'Tu plan quedó guardado', ctx.demo ? 'Esto es una demo: en la versión real aquí entras a Mi perfil con tus 2 hábitos ya cargados en tu registro diario' +
          (s.program && Programs && Programs.program(s.program.id) ? ' y tu programa "' + Programs.program(s.program.id).title + '" en Hoy.' : '.') : 'Te llevamos a Mi perfil.') +
        (ctx.demo ? cta('Empezar de nuevo', 'reset') : '');
      // Ya entró con su correo (viene de Mi perfil o de la tarjeta en Hoy): sin código. Si ya tiene cuenta, tampoco nombre ni términos.
      if (ctx.session) return head('Último paso', 'Guarda tu plan', 'Entraste con ' + ctx.session.email + '.') +
        (ctx.session.account ? '' :
          '<label class="ob-field"><span>Tu nombre</span><input data-field="name" autocomplete="name" maxlength="80" value="' + E(s.name) + '"></label>' +
          '<label class="ob-accept"><input type="checkbox" data-field="terms"' + (s.terms ? ' checked' : '') + '> <span>' + E(TERMS_TEXT) + '</span></label>' +
          '<p class="ob-legal">Texto en revisión legal (' + TERMS_VERSION + ').</p>') +
        (ctx.error ? '<p class="ob-err">' + E(ctx.error) + '</p>' : '') + cta(ctx.busy ? 'Guardando…' : 'Guardar mi plan', 'save', ctx.busy) +
        '<button type="button" class="ob-skip" data-act="signout">Usar otro correo</button>';
      if (!s.codeSent) return head('Último paso', 'Guarda tu plan con tu correo', 'Te mandamos un código de 8 dígitos. Sin contraseña.') +
        '<label class="ob-field"><span>Tu nombre</span><input data-field="name" autocomplete="name" maxlength="80" value="' + E(s.name) + '"></label>' +
        '<label class="ob-field"><span>Correo</span><input data-field="email" type="email" autocomplete="email" inputmode="email" value="' + E(s.email) + '"></label>' +
        '<label class="ob-accept"><input type="checkbox" data-field="terms"' + (s.terms ? ' checked' : '') + '> <span>' + E(TERMS_TEXT) + '</span></label>' +
        '<p class="ob-legal">Texto en revisión legal (' + TERMS_VERSION + ').</p>' +
        (ctx.error ? '<p class="ob-err">' + E(ctx.error) + '</p>' : '') + cta(ctx.busy ? 'Enviando…' : 'Enviarme el código', 'send', ctx.busy);
      return head('Último paso', 'Ingresa tu código', 'Lo enviamos a ' + s.email + '.') +
        '<label class="ob-field"><span>Código de 8 dígitos</span><input data-field="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" value="' + E(ctx.code || '') + '"></label>' +
        '<p class="ob-note">Si abres el link del correo en otro equipo, tus respuestas no viajan: vuelve a esta pestaña e ingresa el código.</p>' +
        (ctx.error ? '<p class="ob-err">' + E(ctx.error) + '</p>' : '') + cta(ctx.busy ? 'Creando…' : 'Crear mi cuenta', 'verify', ctx.busy) +
        '<button type="button" class="ob-skip" data-act="resend">Cambiar correo</button>';
    }
    return '';
  }

  function frame(s, ctx) {
    var showBack = ['inicio', 'armando', 'menor'].indexOf(s.step) < 0 && !(s.step === 'cuenta' && s.done);
    return '<div class="ob-top">' + (showBack ? '<button type="button" class="ob-back" data-act="back" aria-label="Volver">←</button>' : '<span></span>') +
      '<div class="ob-progress" aria-hidden="true"><i style="width:' + progress(s) + '%"></i></div></div>' +
      (ctx.demo ? '<div class="ob-demo">Demo · textos provisorios, por validar con el Dr. Acuña</div>' : '') +
      '<section class="ob-screen" data-step="' + E(s.step) + '">' + screen(s, ctx) + '</section>';
  }

  /* ---------- Montaje en el navegador ---------- */
  function mount(el, opts) {
    opts = opts || {};
    var store = opts.storage || root.localStorage;
    var now = function () { return Date.now(); };
    var s = load(store && store.getItem(KEY), now());
    var ctx = { demo: !!opts.demo, consentCheck: false, error: '', busy: false, code: '', now: now() };
    var timer = null;

    function persist() { s.at = now(); try { store && store.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
    var client = opts.client || null;
    function track(step) { if (!ctx.demo && typeof opts.track === 'function') { try { opts.track(step); } catch (e) {} } }
    function go(step) { s.step = step; ctx.error = ''; persist(); draw(); track(step); try { root.scrollTo(0, 0); } catch (e) {} }
    function forward() { var err = validate(s.step, s, now()); if (err) { ctx.error = err; return draw(); } go(next(s, now())); }

    function draw() {
      el.innerHTML = frame(s, ctx);
      var f = el.querySelector('.ob-screen h1'); if (f) { f.setAttribute('tabindex', '-1'); try { f.focus({ preventScroll: true }); } catch (e) {} }
      if (s.step === 'armando') animate();
    }

    function animate() {
      clearInterval(timer);
      var t0 = now(), D = opts.loaderMs == null ? 2200 : opts.loaderMs;
      var lis = el.querySelectorAll('.ob-steps li');
      timer = setInterval(function () {
        var k = Math.min(1, (now() - t0) / D), pct = Math.round(k * 100);
        var b = el.querySelector('[data-pct]'), bar = el.querySelector('[data-bar]');
        if (b) b.textContent = pct + '%'; if (bar) bar.style.width = pct + '%';
        for (var i = 0; i < lis.length; i++) lis[i].className = k * lis.length > i + 0.4 ? 'ok' : '';
        if (k >= 1) { clearInterval(timer); setTimeout(function () { if (s.step === 'armando') go('plan'); }, 350); }
      }, 60);
    }

    // Cuenta real: código por correo, crear (o reclamar) la ficha y guardar respuestas, perfil, plan y hábitos.
    async function send() {
      var err = validate('cuenta', s, now()); if (err) { ctx.error = err; return draw(); }
      s.email = s.email.trim().toLowerCase(); s.name = s.name.trim();
      if (ctx.demo) { s.codeSent = true; persist(); return draw(); }
      if (!client) { ctx.error = friendlyError('network'); return draw(); }
      ctx.busy = true; ctx.error = ''; draw();
      var r = await client.auth.signInWithOtp({ email: s.email, options: { shouldCreateUser: true, emailRedirectTo: root.location.origin + root.location.pathname } });
      ctx.busy = false;
      if (r.error) { ctx.error = friendlyError(r.error.message); return draw(); }
      s.codeSent = true; persist(); draw(); track('codigo');
    }
    async function verify() {
      if (!/^\d{8}$/.test(ctx.code)) { ctx.error = ERRORS.codigo; return draw(); }
      if (ctx.demo) { s.done = true; persist(); return draw(); }
      if (ctx.verified) return finish(); // el código ya sirvió; falló el guardado y se reintenta
      ctx.busy = true; ctx.error = ''; draw();
      var r = await client.auth.verifyOtp({ email: s.email, token: ctx.code, type: 'email' });
      if (r.error) { ctx.busy = false; ctx.error = friendlyError(r.error.message); return draw(); }
      ctx.verified = true;
      return finish();
    }
    async function finish() {
      ctx.busy = true; ctx.error = ''; draw();
      var r = await client.rpc('create_my_bitacora', { p_name: s.name || 'Mi perfil', p_accept: true, p_terms_version: TERMS_VERSION });
      if (!r.error) r = await client.rpc('save_onboarding', { p_data: payload(s) });
      // El programa va aparte: si falla, el plan ya quedó guardado y la persona lo puede empezar desde Hoy.
      if (!r.error && s.program && s.program.id) {
        var rp = await client.rpc('start_program', { p_program: s.program.id, p_ack: !!s.program.ack });
        if (rp.error && !/ya tienes/.test(rp.error.message || '')) console.warn('start_program', rp.error);
      }
      ctx.busy = false;
      if (r.error) { console.error('onboarding', r.error); ctx.error = friendlyError(r.error.message); return draw(); }
      s.done = true; draw(); track('listo');
      try { store && store.removeItem(KEY); store && store.removeItem('tok_via'); store && store.setItem('tok_last_app', 'persona'); } catch (e) {}
      setTimeout(function () { root.location.href = 'rueda_final.html'; }, 900);
    }

    el.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-act]'); if (!b || b.disabled) return;
      var act = b.getAttribute('data-act'), val = b.getAttribute('data-val');
      if (act === 'next') return forward();
      if (act === 'back') return go(prev(s));
      if (act === 'skip') {
        if (s.step.indexOf('p:') === 0) delete s.pillars[s.step.slice(2)];
        if (s.step === 'consentimiento') { s.consent = false; s.pillars = {}; }
        if (s.step === 'tiene') s.has = [];
        return go(next(s, now()));
      }
      if (act === 'reset') { s = fresh(now()); ctx.consentCheck = false; ctx.code = ''; persist(); return draw(); }
      if (act === 'goal') { s.goals = toggleGoal(s.goals, val); ctx.error = ''; persist(); return draw(); }
      if (act === 'has') { s.has = toggleHas(s.has, val); persist(); if (val === 'nada') return go(next(s, now())); return draw(); }
      if (act === 'sex') { s.sex = s.sex === val ? null : val; persist(); return draw(); }
      if (act === 'minutes') { s.minutes = Number(val); return go(next(s, now())); }
      if (act === 'style') { s.style = val; return go(next(s, now())); }
      if (act === 'activity') { s.activity = val; return go(next(s, now())); }
      if (act === 'score') { s.pillars[s.step.slice(2)] = Number(val); return go(next(s, now())); }
      if (act === 'consent') { s.consent = { version: CONSENT_VERSION, at: new Date(now()).toISOString() }; return go(next(s, now())); }
      if (act === 'pg-on' || act === 'pg-ack') {
        var pk = pickProgram(s, val, act === 'pg-ack');
        ctx.pgAck = pk.needsAck ? val : null; ctx.pgDeclined = null; s.program = pk.program; persist(); return draw();
      }
      if (act === 'pg-off') { s.program = null; persist(); return draw(); }
      if (act === 'pg-decline') { ctx.pgAck = null; ctx.pgDeclined = val; if (s.program && s.program.id === val) s.program = null; persist(); return draw(); }
      if (act === 'pg-others') { ctx.pgOthers = true; return draw(); }
      if (act === 'send') return send();
      if (act === 'verify') return verify();
      if (act === 'resend') { s.codeSent = false; ctx.code = ''; persist(); return draw(); }
      if (act === 'save') {
        var se = validate('cuenta-sesion', { name: s.name, terms: s.terms, hasAccount: !!ctx.session.account }, now());
        if (se) { ctx.error = se; return draw(); }
        if (!ctx.session.account) s.name = String(s.name || '').trim();
        return finish();
      }
      if (act === 'signout') { ctx.session = null; s.codeSent = false; s.email = ''; persist(); return client.auth.signOut().then(draw, draw); }
    });
    el.addEventListener('change', function (ev) {
      var f = ev.target.getAttribute('data-field'); if (!f) return;
      if (f === 'birthYear') s.birthYear = ev.target.value ? Number(ev.target.value) : null;
      if (f === 'country') s.country = ev.target.value;
      if (f === 'consentCheck') { ctx.consentCheck = ev.target.checked; return draw(); }
      if (f === 'terms') { s.terms = ev.target.checked; ctx.error = ''; }
      persist();
    });
    el.addEventListener('input', function (ev) {
      var f = ev.target.getAttribute('data-field'); if (!f) return;
      if (f === 'name') s.name = ev.target.value;
      if (f === 'email') s.email = ev.target.value;
      if (f === 'code') ctx.code = ev.target.value.replace(/\D/g, '').slice(0, 8);
      persist();
    });

    if (s.step === 'armando') s.step = 'plan';
    if (s.step === 'cuenta' && !s.email) s.codeSent = false;
    draw(); track(s.step);
    if (!ctx.demo && client) {
      client.auth.getSession().then(function (r) {
        var sess = r && r.data && r.data.session, mail = sess && sess.user ? String(sess.user.email || '').toLowerCase() : '';
        if (!mail) return;
        // Volvió desde el link del correo con sesión abierta: terminar sin pedir el código.
        if (s.step === 'cuenta' && s.codeSent && !s.done && s.terms && mail === s.email) return finish();
        // Ya entró con su correo (Mi perfil la manda aquí si no tiene cuenta, o la tarjeta "Arma tu plan" en Hoy): no se pide código.
        ctx.session = { email: mail, name: '' };
        s.email = mail; persist();
        client.from('patients').select('name').eq('auth_user_id', sess.user.id).maybeSingle().then(function (p) {
          if (p && p.data) { ctx.session.account = true; ctx.session.name = String(p.data.name || '').trim(); }
          draw();
        }, draw);
      });
    }
    return { state: function () { return s; } };
  }

  var api = { PUBLICO: PUBLICO, TERMS_VERSION: TERMS_VERSION, friendlyError: friendlyError, KEY: KEY, STEPS: STEPS, MIN_AGE: MIN_AGE, MAX_GOALS: MAX_GOALS, CONSENT_VERSION: CONSENT_VERSION, MINUTES: MINUTES, STYLES: STYLES, ACTIVITY: ACTIVITY, HAS: HAS,
    fresh: fresh, load: load, consentOk: consentOk, age: age, visible: visible, progress: progress, validate: validate, next: next, prev: prev,
    toggleGoal: toggleGoal, toggleHas: toggleHas, offerDirectory: offerDirectory, plan: plan, payload: payload, programs: programs, pickProgram: pickProgram, screen: screen, frame: frame, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TokOnboarding = api;
})(typeof window !== 'undefined' ? window : this);
