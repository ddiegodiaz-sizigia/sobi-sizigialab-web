/* Registro abierto: la persona o el profesional crea su cuenta solo, después de entrar con su correo.
   Persona (rueda_final.html): SizigiaAlta.persona(el, { sb, email, onDone }) → create_my_bitacora.
   Profesional (equipo.html): SizigiaAlta.profesional(el, { sb, email, onDone }) → register_professional.
   Migración: supabase/migrations/20261130_registro_abierto.sql. Prueba: tests/registro-abierto.test.mjs. */
(function (root) {
  var TERMS_VERSION = 'registro-v0-borrador';
  var ROLES = [['medico', 'Médico'], ['entrenador', 'Entrenador'], ['preparador', 'Preparador físico'], ['kinesiologo', 'Kinesiólogo'],
    ['nutricionista', 'Nutricionista'], ['psicologo', 'Psicólogo'], ['otro', 'Otro']];
  var ERRORS = {
    'nombre invalido': 'Escribe tu nombre (2 a 80 caracteres).',
    'falta aceptacion': 'Para crear tu cuenta, marca la casilla de aceptación.',
    'rol invalido': 'Elige tu rol.',
    'correo en uso': 'Este correo ya tiene una cuenta. Sal y vuelve a entrar; si sigue, escríbenos.',
    'sin sesion': 'Tu sesión venció. Vuelve a entrar con tu correo.'
  };

  function E(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // Nombre sugerido desde el correo: "maria.jose_perez@x.cl" → "Maria Jose Perez".
  function nameFromEmail(email) {
    var local = String(email || '').split('@')[0].replace(/[0-9]+/g, ' ').replace(/[._+-]+/g, ' ').trim();
    if (!local) return '';
    return local.split(/\s+/).map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(); }).join(' ').slice(0, 80);
  }

  function validate(kind, v) {
    var name = String(v.name || '').trim();
    if (name.length < 2 || name.length > 80) return ERRORS['nombre invalido'];
    if (kind === 'profesional' && !ROLES.some(function (r) { return r[0] === v.role; })) return ERRORS['rol invalido'];
    if (v.accept !== true) return ERRORS['falta aceptacion'];
    return '';
  }

  // Traduce el error de la base a un mensaje para la persona.
  function friendlyError(msg) {
    msg = String(msg || '');
    for (var k in ERRORS) if (msg.indexOf(k) !== -1) return ERRORS[k];
    return 'No pudimos crear tu cuenta. Intenta de nuevo en un momento.';
  }

  var COPY = {
    persona: {
      title: 'Crea tu bitácora',
      lead: 'Es tu primera vez en Tok con <b>{{EMAIL}}</b>. Crea tu cuenta en un paso: registra tu día, sube tus exámenes y suma a tu equipo cuando quieras.',
      accept: 'Acepto que Sizigia Lab guarde mis datos para usar Tok. Mis datos son míos: yo decido qué profesional ve qué, y puedo retirar el acceso o descargarlos cuando quiera.',
      cta: 'Crear mi bitácora'
    },
    profesional: {
      title: 'Crea tu cuenta profesional',
      lead: 'Es tu primera vez en Tok con <b>{{EMAIL}}</b>. Crea tu cuenta y verás aquí a las personas que te den acceso a sus datos.',
      accept: 'Acepto que Sizigia Lab guarde mis datos de profesional y me comprometo a usar los datos de cada persona solo para acompañarla, dentro de lo que ella autorice.',
      cta: 'Crear mi cuenta'
    }
  };

  function form(kind, email, state) {
    var c = COPY[kind];
    var h = '<div class="tok-auth" style="text-align:left">' +
      '<img class="tok-logo" src="assets/tok/tok-lockup-horizontal-sin-bajada.svg" alt="Tok">' +
      '<h2 style="text-align:center">' + c.title + '</h2>' +
      '<p style="font-size:15.5px;line-height:1.5;margin:0 0 20px;text-align:center">' + c.lead.replace('{{EMAIL}}', E(email)) + '</p>' +
      '<label for="alta-name" style="font-size:14px;font-weight:600">Tu nombre</label>' +
      '<input id="alta-name" type="text" autocomplete="name" maxlength="80" value="' + E(state.name) + '" style="margin-top:6px">';
    if (kind === 'profesional') {
      h += '<label for="alta-role" style="font-size:14px;font-weight:600">Tu rol</label>' +
        '<select id="alta-role" style="width:100%;padding:12px 14px;border:1px solid var(--line);border-radius:10px;margin:6px 0 12px;font-size:16px;background:#fff">' +
        '<option value="">Elige…</option>' + ROLES.map(function (r) { return '<option value="' + r[0] + '"' + (state.role === r[0] ? ' selected' : '') + '>' + r[1] + '</option>'; }).join('') + '</select>';
    }
    h += '<label style="display:flex;gap:10px;align-items:flex-start;font-size:14px;line-height:1.45;margin:6px 0 18px;cursor:pointer">' +
      '<input id="alta-accept" type="checkbox"' + (state.accept ? ' checked' : '') + ' style="width:20px;height:20px;margin:1px 0 0;flex:none">' +
      '<span>' + c.accept + '</span></label>' +
      '<button class="tok-primary" id="alta-go"' + (state.busy ? ' disabled' : '') + '>' + (state.busy ? 'Creando…' : c.cta) + '</button>' +
      (state.error ? '<p style="margin-top:14px;font-size:15px;color:#A13D2D">' + E(state.error) + '</p>' : '') +
      '<p style="margin-top:22px;font-size:14px;text-align:center"><a href="#" id="alta-out" style="color:inherit">Usar otro correo</a></p></div>';
    return h;
  }

  function mount(kind, el, opts) {
    var state = { name: nameFromEmail(opts.email), role: '', accept: false, busy: false, error: '' };
    function read() {
      var n = el.querySelector('#alta-name'), r = el.querySelector('#alta-role'), a = el.querySelector('#alta-accept');
      state.name = n ? n.value : state.name; state.role = r ? r.value : state.role; state.accept = !!(a && a.checked);
    }
    function draw() {
      el.innerHTML = form(kind, opts.email, state);
      el.querySelector('#alta-go').onclick = submit;
      el.querySelector('#alta-out').onclick = function (ev) { ev.preventDefault(); opts.sb.auth.signOut().then(function () { location.reload(); }); };
    }
    async function submit() {
      read();
      state.error = validate(kind, state);
      if (state.error) return draw();
      state.busy = true; draw();
      var res = kind === 'persona'
        ? await opts.sb.rpc('create_my_bitacora', { p_name: state.name.trim(), p_accept: true, p_terms_version: TERMS_VERSION })
        : await opts.sb.rpc('register_professional', { p_name: state.name.trim(), p_role: state.role, p_accept: true, p_terms_version: TERMS_VERSION });
      state.busy = false;
      if (res.error) { state.error = friendlyError(res.error.message); return draw(); }
      opts.onDone(res.data);
    }
    draw();
  }

  var api = {
    TERMS_VERSION: TERMS_VERSION, ROLES: ROLES, nameFromEmail: nameFromEmail, validate: validate, friendlyError: friendlyError, form: form,
    persona: function (el, opts) { mount('persona', el, opts); },
    profesional: function (el, opts) { mount('profesional', el, opts); }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SizigiaAlta = api;
})(typeof window !== 'undefined' ? window : this);
