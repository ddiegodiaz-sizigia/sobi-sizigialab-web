// Directorio de profesionales. Tres vistas:
// - Profesional (equipo.html, tarjeta "Mi ficha en el directorio" dentro del panel): foto, título, especialidad, descripción, comuna,
//   modalidad y N° de registro (opcional). Guarda borrador, envía a revisión, pausa.
// - Persona (Mi equipo, mi-equipo.js lo carga al tocar "Buscar en el directorio"): busca fichas publicadas y suma al profesional
//   con el mismo flujo de permisos y consentimiento de Mi equipo (grant_care_link, con el tope del plan).
// - Revisión (revision.html, solo tabla admins: Manuel o el equipo): aprueba o rechaza con motivo, y marca "inscrito en el Registro de Prestadores".
// Backend: supabase/migrations/20261213_directorio.sql. Núcleo puro exportado para Node (tests/directorio.test.mjs).
// Copy: "inscrito en el Registro de Prestadores" y nunca "recomendado": Sizigia Lab revisa la ficha, no garantiza la atención.
(function (root) {
  'use strict';
  var ROLES = { medico: 'Médico', entrenador: 'Entrenador', preparador: 'Preparador físico', psicologo: 'Psicólogo', nutricionista: 'Nutricionista', kinesiologo: 'Kinesiólogo', otro: 'Otro' };
  var MODALITY = { presencial: 'Presencial', online: 'Online', ambas: 'Presencial y online' };
  var LIMITS = { headline: 80, specialty: 60, bio: 400, bioMin: 40, city: 60, registry: 40 };
  var STATUS = {
    nueva: { label: 'Sin ficha', tone: 'gray', text: 'Arma tu ficha para que las personas que llegan solas a Tok te encuentren. Antes de publicarla, el equipo de Sizigia Lab la revisa y conversa contigo.' },
    borrador: { label: 'Borrador', tone: 'gray', text: 'Tu ficha está guardada pero no se ve en el directorio. Cuando esté completa, envíala a revisión.' },
    en_revision: { label: 'En revisión', tone: 'amber', text: 'El equipo de Sizigia Lab está revisando tu ficha y te escribirá para una conversación corta. Mientras tanto no aparece en el directorio.' },
    publicado: { label: 'Publicada', tone: 'green', text: 'Tu ficha aparece en el directorio. Si la editas, vuelve a revisión y deja de verse hasta que se apruebe.' },
    pausado: { label: 'Pausada', tone: 'gray', text: 'Tu ficha está oculta. Puedes volver a mostrarla cuando quieras, sin pasar de nuevo por revisión.' },
    rechazado: { label: 'No aprobada', tone: 'red', text: 'Tu ficha no fue aprobada. Revisa el motivo, ajústala y vuelve a enviarla.' }
  };

  // ---------- Núcleo puro ----------
  function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function cleanBio(s) { return String(s == null ? '' : s).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim(); }
  function normalize(p) {
    p = p || {};
    return { headline: clean(p.headline), specialty: clean(p.specialty), bio: cleanBio(p.bio), city: clean(p.city),
      modality: MODALITY[p.modality] ? p.modality : 'ambas', photo_path: p.photo_path || null, sis_registry: clean(p.sis_registry) || null };
  }
  // Para guardar: solo largos máximos. Para enviar a revisión: además lo mínimo (mismas reglas que submit_my_directory_profile).
  function validate(p, forSubmit) {
    var n = normalize(p);
    if (n.headline.length > LIMITS.headline) return 'El título puede tener hasta ' + LIMITS.headline + ' caracteres.';
    if (n.specialty.length > LIMITS.specialty) return 'La especialidad puede tener hasta ' + LIMITS.specialty + ' caracteres.';
    if (n.bio.length > LIMITS.bio) return 'La descripción puede tener hasta ' + LIMITS.bio + ' caracteres.';
    if (n.city.length > LIMITS.city) return 'La comuna puede tener hasta ' + LIMITS.city + ' caracteres.';
    if (n.sis_registry && n.sis_registry.length > LIMITS.registry) return 'El N° de registro puede tener hasta ' + LIMITS.registry + ' caracteres.';
    if (!forSubmit) return null;
    if (!n.photo_path) return 'Falta tu foto. Una foto de tu cara ayuda a que te elijan.';
    if (n.headline.length < 3) return 'Falta tu título (por ejemplo, "Kinesióloga, Universidad de Chile").';
    if (n.specialty.length < 3) return 'Falta tu especialidad o foco.';
    if (n.bio.length < LIMITS.bioMin) return 'Escribe al menos ' + LIMITS.bioMin + ' caracteres sobre a quién acompañas y cómo.';
    if (n.city.length < 2) return 'Falta tu comuna o ciudad.';
    return null;
  }
  function statusInfo(status) { return STATUS[status] || STATUS.nueva; }
  function canSubmit(status) { return !status || status === 'borrador' || status === 'rechazado'; }
  function initials(name) {
    var w = clean(name).replace(/^(dr|dra)\.?\s+/i, '').split(' ').filter(Boolean);
    return ((w[0] || '?').charAt(0) + (w.length > 1 ? w[w.length - 1].charAt(0) : '')).toUpperCase();
  }
  function photoPath(uid, now) { return uid + '/' + (now || Date.now()) + '.jpg'; }
  function roleLabel(role) { return ROLES[role] || 'Profesional'; }
  // Mismo filtro que directory_search, para el demo sin red.
  function filterList(list, role, text, online) {
    var t = clean(text).toLowerCase();
    return (list || []).filter(function (p) {
      if (role && p.role !== role) return false;
      if (online && p.modality === 'presencial') return false;
      if (!t) return true;
      return [p.name, p.headline, p.specialty, p.city, p.bio].join(' ').toLowerCase().indexOf(t) >= 0;
    }).sort(function (a, b) { return (b.sis_verified ? 1 : 0) - (a.sis_verified ? 1 : 0); });
  }
  // Tarjeta como la ve la persona. photoUrl: URL pública o null (iniciales). action: html del botón (opcional).
  function cardHTML(p, photoUrl, esc, action) {
    var pic = photoUrl ? '<img class="dir-pic" src="' + esc(photoUrl) + '" alt="Foto de ' + esc(p.name) + '" loading="lazy">' : '<div class="dir-pic dir-ini" aria-hidden="true">' + esc(initials(p.name)) + '</div>';
    return '<div class="dir-card">' + pic + '<div class="dir-txt"><div class="dir-name">' + esc(p.name) + '</div>' +
      '<div class="dir-head">' + esc(p.headline || roleLabel(p.role)) + '</div>' +
      '<div class="dir-tags"><span class="dir-tag">' + esc(roleLabel(p.role)) + '</span>' + (p.specialty ? '<span class="dir-tag">' + esc(p.specialty) + '</span>' : '') +
      '<span class="dir-tag">' + esc(MODALITY[p.modality] || '') + (p.city ? ' · ' + esc(p.city) : '') + '</span>' +
      (p.sis_verified ? '<span class="dir-tag dir-ok" title="Sizigia Lab revisó su inscripción en el Registro Nacional de Prestadores Individuales de Salud">Inscrito en el Registro de Prestadores</span>' : '') + '</div>' +
      (p.bio ? '<div class="dir-bio">' + esc(p.bio).replace(/\n/g, '<br>') + '</div>' : '') + (action || '') + '</div></div>';
  }

  var core = { ROLES: ROLES, MODALITY: MODALITY, LIMITS: LIMITS, STATUS: STATUS, normalize: normalize, validate: validate, statusInfo: statusInfo,
    canSubmit: canSubmit, initials: initials, photoPath: photoPath, roleLabel: roleLabel, filterList: filterList, cardHTML: cardHTML };
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }

  // ---------- Pantalla ----------
  var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var css = '.dir-card{display:flex;gap:12px;align-items:flex-start;padding:12px 0;border-top:1px solid var(--line)}.dir-card:first-child{border-top:0}' +
    '.dir-pic{width:64px;height:64px;border-radius:50%;object-fit:cover;flex:0 0 64px;background:#f1efec}.dir-ini{display:flex;align-items:center;justify-content:center;font-weight:700;color:#6b7280;font-size:20px}' +
    '.dir-txt{flex:1;min-width:0}.dir-name{font-weight:700;font-size:15.5px}.dir-head{font-size:14px;color:var(--muted);margin-top:1px}.dir-tags{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}' +
    '.dir-tag{font-size:12px;padding:2px 8px;border-radius:999px;background:#f1efec}.dir-ok{background:#dcfce7;color:#166534}.dir-bio{font-size:14px;line-height:1.5;margin-top:6px}' +
    '.dir-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.dir-sub{font-size:13px;color:var(--muted);line-height:1.5}.dir-err{font-size:13px;color:#b91c1c;margin-top:8px}.dir-okm{font-size:13px;color:#065f46;margin-top:8px}' +
    '.dir-st{display:inline-block;font-size:12px;font-weight:600;padding:2px 9px;border-radius:999px}.dir-st.gray{background:#f1efec}.dir-st.amber{background:#fef3c7;color:#92400e}.dir-st.green{background:#dcfce7;color:#166534}.dir-st.red{background:#fee2e2;color:#991b1b}' +
    '.dir-form label{display:block;font-size:13px;font-weight:600;margin:10px 0 3px}.dir-form label small{font-weight:400;color:var(--muted)}' +
    '.dir-form input[type=text],.dir-form select,.dir-form textarea{width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:8px;padding:7px 9px;font:inherit;font-size:14px;margin:0}' +
    '.dir-form textarea{min-height:90px;resize:vertical}.dir-count{font-size:11.5px;color:var(--muted);text-align:right}.dir-photo{display:flex;gap:12px;align-items:center;margin-top:4px}' +
    '.dir-filters{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}.dir-filters input[type=text]{flex:1 1 200px;border:1px solid var(--line);border-radius:8px;padding:7px 9px;font:inherit;font-size:14px}' +
    '.dir-filters select{border:1px solid var(--line);border-radius:8px;padding:7px 9px;font:inherit;font-size:14px}.dir-filters label{font-size:14px;display:flex;gap:5px;align-items:center}' +
    '.dir-box{background:var(--paper,#fff);border:1px solid var(--line);border-radius:12px;margin-bottom:12px}.dir-box>summary{list-style:none;cursor:pointer;padding:11px 14px;display:flex;justify-content:space-between;gap:8px;align-items:center;font-size:14px}' +
    '.dir-box>summary::-webkit-details-marker{display:none}.dir-b{padding:0 14px 14px}.dir-preview{margin-top:12px;padding:10px 12px;border:1px dashed var(--line);border-radius:10px}';
  function ensureCss() { if (!document.getElementById('directorio-css')) { var s = document.createElement('style'); s.id = 'directorio-css'; s.textContent = css; document.head.appendChild(s); } }
  function publicUrl(sb, path) {
    if (!path) return null;
    if (/^(https?:|data:)/.test(path)) return path;
    return sb ? sb.storage.from('directorio').getPublicUrl(path).data.publicUrl : null;
  }
  // Achica la foto a 600 px (lado mayor) en JPEG antes de subirla: menos de 200 KB en general.
  function resizeImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var max = 600, s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? resolve(b) : reject(new Error('foto')); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('foto')); };
      img.src = url;
    });
  }

  // ===== Profesional =====
  // pro.profile: null (sin ficha) | fila de my_directory_profile. pro.form: copia editable.
  var pro = { sb: null, demo: false, uid: null, name: '', role: '', loaded: false, loading: false, profile: null, form: null, busy: false, msg: '', err: '', open: null, localPhoto: null };
  function demoProfile() {
    return { headline: 'Entrenadora, INACAP', specialty: 'Fuerza para mayores de 40', bio: 'Acompaño a personas que vuelven a entrenar después de años sin moverse. Planes cortos, en casa o en el gimnasio, con foco en constancia.',
      city: 'Ñuñoa', modality: 'ambas', photo_path: null, sis_registry: null, sis_verified: false, status: 'borrador', review_note: null, name: 'Camila Reyes', role: 'entrenador' };
  }
  async function proLoad() {
    if (pro.loading || pro.loaded) return;
    pro.loading = true;
    if (pro.demo) { pro.profile = demoProfile(); pro.name = pro.profile.name; pro.role = pro.profile.role; }
    else {
      var r = await pro.sb.rpc('my_directory_profile');
      if (r.error) { console.warn('my_directory_profile', r.error); pro.err = 'No se pudo cargar tu ficha del directorio.'; }
      else pro.profile = (r.data || [])[0] || null;
      if (pro.profile) { pro.name = pro.profile.name; pro.role = pro.profile.role; }
    }
    pro.form = normalize(pro.profile || {});
    pro.loading = false; pro.loaded = true; proPaint();
  }
  function proPaint() { var el = document.getElementById('dir_pro'); if (el) el.outerHTML = proHTML(); }
  function proBody() {
    if (!pro.loaded) return '<div class="dir-sub">Cargando…</div>';
    if (pro.role === 'familia') return '<div class="dir-sub">El directorio es para profesionales.</div>';
    var status = pro.profile ? pro.profile.status : null, info = statusInfo(status), f = pro.form, h = '';
    h += '<div style="margin-bottom:6px"><span class="dir-st ' + info.tone + '">' + E(info.label) + '</span></div><div class="dir-sub">' + E(info.text) + '</div>';
    if (status === 'rechazado' && pro.profile.review_note) h += '<div class="dir-err"><b>Motivo:</b> ' + E(pro.profile.review_note) + '</div>';
    var photo = pro.localPhoto || publicUrl(pro.sb, f.photo_path);
    h += '<div class="dir-form">';
    h += '<label>Foto <small>(de tu cara, con buena luz)</small></label><div class="dir-photo">' +
      (photo ? '<img class="dir-pic" src="' + E(photo) + '" alt="Tu foto">' : '<div class="dir-pic dir-ini">' + E(initials(pro.name)) + '</div>') +
      '<input type="file" accept="image/jpeg,image/png,image/webp" onchange="SizigiaDirectorio.pickPhoto(this)"' + (pro.busy ? ' disabled' : '') + '></div>';
    var field = function (key, label, hint, max) {
      return '<label for="dir_' + key + '">' + label + (hint ? ' <small>' + hint + '</small>' : '') + '</label><input type="text" id="dir_' + key + '" maxlength="' + max + '" value="' + E(f[key] || '') + '" oninput="SizigiaDirectorio.set(\'' + key + '\',this.value)">';
    };
    h += field('headline', 'Título', '(por ejemplo, "Kinesióloga, Universidad de Chile")', LIMITS.headline);
    h += field('specialty', 'Especialidad o foco', '(por ejemplo, "Rehabilitación de rodilla")', LIMITS.specialty);
    h += '<label for="dir_bio">Descripción <small>(a quién acompañas y cómo; sin precios ni datos de contacto)</small></label><textarea id="dir_bio" maxlength="' + LIMITS.bio + '" oninput="SizigiaDirectorio.set(\'bio\',this.value);document.getElementById(\'dir_bio_n\').textContent=this.value.length+\' / ' + LIMITS.bio + '\'">' + E(f.bio) + '</textarea>' +
      '<div class="dir-count" id="dir_bio_n">' + f.bio.length + ' / ' + LIMITS.bio + '</div>';
    h += field('city', 'Comuna o ciudad', '', LIMITS.city);
    h += '<label for="dir_mod">Atiendes</label><select id="dir_mod" onchange="SizigiaDirectorio.set(\'modality\',this.value)">' +
      Object.keys(MODALITY).map(function (k) { return '<option value="' + k + '"' + (f.modality === k ? ' selected' : '') + '>' + MODALITY[k] + '</option>'; }).join('') + '</select>';
    h += field('sis_registry', 'N° de registro en la Superintendencia de Salud', '(opcional; si eres profesional de la salud lo revisamos y tu ficha lo muestra)', LIMITS.registry);
    h += '</div>';
    h += '<div class="dir-preview"><div class="dir-sub" style="margin-bottom:4px">Así te ve una persona en el directorio:</div>' +
      cardHTML({ name: pro.name, role: pro.role, headline: f.headline, specialty: f.specialty, bio: f.bio, city: f.city, modality: f.modality, sis_verified: !!(pro.profile && pro.profile.sis_verified) }, photo, E) + '</div>';
    h += '<div class="dir-acts"><button class="btn" onclick="SizigiaDirectorio.save(false)"' + (pro.busy ? ' disabled' : '') + '>Guardar</button>';
    if (canSubmit(status)) h += '<button class="btn primary" onclick="SizigiaDirectorio.save(true)"' + (pro.busy ? ' disabled' : '') + '>Guardar y enviar a revisión</button>';
    if (status === 'publicado') h += '<button class="btn" onclick="SizigiaDirectorio.pause(true)">Ocultar por ahora</button>';
    if (status === 'pausado') h += '<button class="btn primary" onclick="SizigiaDirectorio.pause(false)">Volver a mostrar</button>';
    h += '</div>';
    if (status === 'publicado' || status === 'pausado') h += '<div class="dir-sub" style="margin-top:6px">Si guardas cambios, tu ficha vuelve a revisión y deja de verse hasta que se apruebe.</div>';
    if (pro.msg) h += '<div class="dir-okm">' + E(pro.msg) + '</div>';
    if (pro.err) h += '<div class="dir-err">' + E(pro.err) + '</div>';
    return h;
  }
  function proHTML() {
    ensureCss();
    if (!pro.loaded) proLoad();
    var status = pro.profile ? pro.profile.status : null, info = statusInfo(status);
    var open = pro.open != null ? pro.open : (status === 'rechazado');
    return '<details class="dir-box" id="dir_pro"' + (open ? ' open' : '') + ' ontoggle="SizigiaDirectorio.setOpen(this.open)"><summary><span><b>Mi ficha en el directorio</b> <span class="dir-sub">· ' + E(info.label) + '</span></span><span class="dir-sub">Ver</span></summary>' +
      '<div class="dir-b">' + proBody() + '</div></details>';
  }
  async function pickPhoto(input) {
    var file = input.files && input.files[0]; if (!file) return;
    pro.err = ''; pro.msg = '';
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { pro.err = 'Usa una foto JPG, PNG o WebP.'; return proPaint(); }
    pro.busy = true; proPaint();
    try {
      var blob = await resizeImage(file);
      if (pro.localPhoto) URL.revokeObjectURL(pro.localPhoto);
      pro.localPhoto = URL.createObjectURL(blob);
      if (pro.demo) pro.form.photo_path = 'demo/foto.jpg';
      else {
        var path = photoPath(pro.uid), up = await pro.sb.storage.from('directorio').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
        if (up.error) throw up.error;
        pro.form.photo_path = path;
      }
      pro.msg = 'Foto lista. Guarda para que quede en tu ficha.';
    } catch (e) { console.warn('foto directorio', e); pro.err = 'No se pudo subir la foto. Prueba con otra imagen.'; }
    pro.busy = false; proPaint();
  }
  async function save(submit) {
    var f = normalize(pro.form), status = pro.profile ? pro.profile.status : null;
    pro.err = validate(f, submit); pro.msg = '';
    if (pro.err) return proPaint();
    if ((status === 'publicado' || status === 'pausado') && !window.confirm('Tu ficha vuelve a revisión y deja de verse en el directorio hasta que se apruebe. ¿Guardar cambios?')) return;
    pro.busy = true; proPaint();
    try {
      var next;
      if (pro.demo) next = status === 'publicado' || status === 'pausado' || status === 'en_revision' ? 'en_revision' : 'borrador';
      else {
        var r = await pro.sb.rpc('save_my_directory_profile', { p_headline: f.headline, p_specialty: f.specialty, p_bio: f.bio, p_city: f.city, p_modality: f.modality, p_photo_path: f.photo_path, p_sis_registry: f.sis_registry });
        if (r.error) throw r.error;
        next = r.data;
      }
      if (submit && next !== 'en_revision') {
        if (!pro.demo) { var s = await pro.sb.rpc('submit_my_directory_profile'); if (s.error) throw s.error; }
        next = 'en_revision';
      }
      var keep = pro.profile || {};
      pro.profile = Object.assign({}, keep, f, { status: next, review_note: next === 'en_revision' ? null : keep.review_note, sis_verified: !!keep.sis_verified && keep.sis_registry === f.sis_registry, name: pro.name, role: pro.role });
      pro.form = normalize(pro.profile);
      pro.msg = next === 'en_revision' ? 'Ficha enviada a revisión. Te escribiremos para una conversación corta antes de publicarla.' : 'Ficha guardada.';
    } catch (e) {
      console.warn('directorio guardar', e);
      pro.err = /ficha incompleta/.test(e && e.message || '') ? 'Falta completar la ficha antes de enviarla.' : 'No se pudo guardar. Intenta de nuevo en un momento.';
    }
    pro.busy = false; proPaint();
  }
  async function pause(paused) {
    if (paused && !window.confirm('¿Ocultar tu ficha del directorio? Puedes volver a mostrarla cuando quieras.')) return;
    if (!pro.demo) {
      var r = await pro.sb.rpc('pause_my_directory_profile', { p_paused: paused });
      if (r.error) { console.warn('pause directorio', r.error); pro.err = 'No se pudo cambiar. Intenta de nuevo.'; return proPaint(); }
    }
    pro.profile.status = paused ? 'pausado' : 'publicado'; pro.msg = paused ? 'Ficha oculta.' : 'Tu ficha vuelve a verse en el directorio.'; pro.err = ''; proPaint();
  }

  // ===== Persona =====
  var per = { sb: null, demo: false, onChange: null, onAdd: null, open: false, role: '', text: '', online: false, loading: false, list: null, err: '', seq: 0, joined: [] };
  function demoList() {
    return [
      { professional_id: 'dir-1', name: 'Paula Rojas', role: 'kinesiologo', headline: 'Kinesióloga, Universidad de Chile', specialty: 'Rodilla y vuelta al deporte', bio: 'Acompaño la vuelta a moverse después de una lesión, con ejercicios que puedes hacer en casa.', city: 'Providencia', modality: 'ambas', photo_path: null, sis_verified: true, in_team: true, no_room: false },
      { professional_id: 'dir-2', name: 'Ignacio Soto', role: 'nutricionista', headline: 'Nutricionista, PUC', specialty: 'Alimentación para energía y sueño', bio: 'Cambios simples en lo que comes para dormir mejor y tener energía durante el día.', city: 'Las Condes', modality: 'online', photo_path: null, sis_verified: true, in_team: false, no_room: false },
      { professional_id: 'dir-3', name: 'Camila Reyes', role: 'entrenador', headline: 'Entrenadora, INACAP', specialty: 'Fuerza para mayores de 40', bio: 'Planes cortos para volver a entrenar después de años sin moverte, en casa o en el gimnasio.', city: 'Ñuñoa', modality: 'ambas', photo_path: null, sis_verified: false, in_team: false, no_room: false },
      { professional_id: 'dir-4', name: 'Andrea Lagos', role: 'psicologo', headline: 'Psicóloga, U. Diego Portales', specialty: 'Estrés y hábitos', bio: 'Acompañamiento breve para ordenar la rutina y bajar el estrés del día a día.', city: 'Santiago', modality: 'online', photo_path: null, sis_verified: true, in_team: false, no_room: true }
    ];
  }
  async function search() {
    var seq = ++per.seq;
    per.loading = true; per.err = ''; perPaint();
    if (per.demo) { per.list = filterList(demoList().map(function (p) { if (per.joined.indexOf(p.professional_id) >= 0) p.in_team = true; return p; }), per.role, per.text, per.online); }
    else {
      var r = await per.sb.rpc('directory_search', { p_role: per.role || null, p_text: clean(per.text) || null, p_online: per.online });
      if (seq !== per.seq) return;
      if (r.error) { console.warn('directory_search', r.error); per.err = 'No se pudo cargar el directorio. Intenta de nuevo.'; per.list = []; }
      else per.list = r.data || [];
    }
    per.loading = false; perPaint();
  }
  function perPaint() { if (per.onChange) per.onChange(); }
  function personaHTML() {
    ensureCss();
    if (!per.open) return '';
    if (per.list == null && !per.loading) search();
    var h = '<div class="card" id="dir_persona" style="margin-bottom:16px"><h3>Buscar un profesional</h3>' +
      '<div class="card-sub">Profesionales que se inscribieron en Tok y pasaron una revisión del equipo de Sizigia Lab. Tú eliges a quién sumar y qué datos le compartes.</div>';
    h += '<div class="dir-filters"><input type="text" id="dir_q" placeholder="Especialidad, comuna o nombre" value="' + E(per.text) + '" onkeydown="if(event.key===\'Enter\')SizigiaDirectorio.setText(this.value)" onchange="SizigiaDirectorio.setText(this.value)">' +
      '<select onchange="SizigiaDirectorio.setRole(this.value)"><option value="">Todas las áreas</option>' + Object.keys(ROLES).filter(function (k) { return k !== 'otro'; }).map(function (k) { return '<option value="' + k + '"' + (per.role === k ? ' selected' : '') + '>' + ROLES[k] + '</option>'; }).join('') + '</select>' +
      '<label><input type="checkbox"' + (per.online ? ' checked' : '') + ' onchange="SizigiaDirectorio.setOnline(this.checked)"> Online</label></div>';
    if (per.loading && !per.list) h += '<div class="dir-sub">Buscando…</div>';
    else if (per.err) h += '<div class="dir-err">' + E(per.err) + '</div>';
    else if (!per.list.length) h += '<div class="dir-sub">No encontramos profesionales con esos filtros. Prueba con otra palabra o quita "Online".</div>';
    else h += '<div>' + per.list.map(function (p) {
      var act = p.in_team ? '<div class="dir-sub" style="margin-top:8px">Ya está en tu equipo.</div>'
        : p.no_room ? '<div class="dir-sub" style="margin-top:8px">No está sumando personas por ahora.</div>'
        : '<div class="dir-acts"><button class="btn small primary" onclick="SizigiaDirectorio.add(\'' + E(p.professional_id) + '\')">Sumar a mi equipo</button></div>';
      return cardHTML(p, per.demo ? null : publicUrl(per.sb, p.photo_path), E, act);
    }).join('') + '</div>';
    h += '<div class="dir-sub" style="margin-top:10px">Sizigia Lab revisa cada ficha antes de publicarla, pero no garantiza la atención. Lo que te digan en una consulta es responsabilidad de cada profesional. <a href="#" onclick="SizigiaDirectorio.close();return false">Cerrar</a></div>';
    return h + '</div>';
  }
  function add(id) {
    var p = (per.list || []).filter(function (x) { return x.professional_id === id; })[0];
    if (!p || !per.onAdd) return;
    per.onAdd({ id: p.professional_id, name: p.name, role: p.role });
  }

  // ===== Revisión (revision.html) =====
  var rev = { sb: null, el: null, demo: false, rows: null, err: '', busy: null, notes: {}, sis: {}, filter: 'en_revision' };
  function demoQueue() {
    return [
      { professional_id: 'r1', name: 'Camila Reyes', email: 'camila@ejemplo.cl', role: 'entrenador', headline: 'Entrenadora, INACAP', specialty: 'Fuerza para mayores de 40', bio: 'Planes cortos para volver a entrenar después de años sin moverte.', city: 'Ñuñoa', modality: 'ambas', photo_path: null, sis_registry: null, sis_verified: false, status: 'en_revision', submitted_at: new Date(Date.now() - 2 * 864e5).toISOString() },
      { professional_id: 'r2', name: 'Ignacio Soto', email: 'ignacio@ejemplo.cl', role: 'nutricionista', headline: 'Nutricionista, PUC', specialty: 'Energía y sueño', bio: 'Cambios simples en lo que comes para dormir mejor.', city: 'Las Condes', modality: 'online', photo_path: null, sis_registry: '512345', sis_verified: false, status: 'en_revision', submitted_at: new Date(Date.now() - 864e5).toISOString() },
      { professional_id: 'r3', name: 'Paula Rojas', email: 'paula@ejemplo.cl', role: 'kinesiologo', headline: 'Kinesióloga, U. de Chile', specialty: 'Rodilla', bio: 'Vuelta a moverse después de una lesión.', city: 'Providencia', modality: 'ambas', photo_path: null, sis_registry: '498765', sis_verified: true, status: 'publicado', reviewed_by: 'manuel@ejemplo.cl', reviewed_at: new Date(Date.now() - 9 * 864e5).toISOString() }
    ];
  }
  async function revLoad() {
    if (rev.demo) rev.rows = demoQueue();
    else {
      var r = await rev.sb.rpc('directory_review_queue');
      if (r.error) { rev.err = /sin permiso/.test(r.error.message) ? 'Tu correo no está en la lista de revisión de Sizigia Lab.' : 'No se pudo cargar la lista.'; rev.rows = []; }
      else rev.rows = r.data || [];
    }
    revPaint();
  }
  function revPaint() {
    if (!rev.el) return;
    if (rev.rows == null) { rev.el.innerHTML = '<div class="dir-sub">Cargando…</div>'; return; }
    var counts = {}; rev.rows.forEach(function (r) { counts[r.status] = (counts[r.status] || 0) + 1; });
    var tabs = [['en_revision', 'Por revisar'], ['publicado', 'Publicadas'], ['rechazado', 'No aprobadas'], ['pausado', 'Pausadas']];
    var h = '<div class="dir-filters">' + tabs.map(function (t) { return '<button class="btn small' + (rev.filter === t[0] ? ' primary' : '') + '" onclick="SizigiaDirectorio.revFilter(\'' + t[0] + '\')">' + t[1] + ' (' + (counts[t[0]] || 0) + ')</button>'; }).join('') + '</div>';
    if (rev.err) h += '<div class="dir-err">' + E(rev.err) + '</div>';
    var rows = rev.rows.filter(function (r) { return r.status === rev.filter; });
    if (!rows.length && !rev.err) h += '<div class="dir-sub">Nada en esta lista.</div>';
    h += rows.map(function (r) {
      var id = E(r.professional_id), busy = rev.busy === r.professional_id;
      var meta = '<div class="dir-sub" style="margin-top:6px">' + E(r.email) + (r.submitted_at ? ' · enviada el ' + E(new Date(r.submitted_at).toLocaleDateString('es-CL')) : '') +
        (r.reviewed_by ? ' · revisó ' + E(r.reviewed_by) : '') + '</div>' +
        '<div class="dir-sub">N° de registro: ' + (r.sis_registry ? '<b>' + E(r.sis_registry) + '</b> · <a href="https://rnpi.superdesalud.gob.cl/" target="_blank" rel="noopener">Buscar en el Registro de Prestadores</a>' : 'no indicó') + '</div>' +
        (r.review_note ? '<div class="dir-sub">Nota: ' + E(r.review_note) + '</div>' : '');
      var acts = '';
      if (r.status === 'en_revision') {
        acts = '<div class="dir-form"><label>Motivo o nota <small>(obligatorio para no aprobar; el profesional lo ve)</small></label><textarea maxlength="400" oninput="SizigiaDirectorio.revNote(\'' + id + '\',this.value)">' + E(rev.notes[r.professional_id] || '') + '</textarea></div>' +
          (r.sis_registry ? '<label style="display:flex;gap:6px;align-items:center;font-size:14px;margin-top:8px"><input type="checkbox"' + (rev.sis[r.professional_id] ? ' checked' : '') + ' onchange="SizigiaDirectorio.revSis(\'' + id + '\',this.checked)"> Lo encontré inscrito en el Registro de Prestadores</label>' : '') +
          '<div class="dir-acts"><button class="btn small primary"' + (busy ? ' disabled' : '') + ' onclick="SizigiaDirectorio.revDecide(\'' + id + '\',true)">Aprobar y publicar</button><button class="btn small danger"' + (busy ? ' disabled' : '') + ' onclick="SizigiaDirectorio.revDecide(\'' + id + '\',false)">No aprobar</button></div>';
      } else if (r.status === 'publicado' || r.status === 'pausado') {
        acts = '<div class="dir-form"><label>Motivo para bajarla <small>(el profesional lo ve)</small></label><textarea maxlength="400" oninput="SizigiaDirectorio.revNote(\'' + id + '\',this.value)">' + E(rev.notes[r.professional_id] || '') + '</textarea></div>' +
          '<div class="dir-acts"><button class="btn small danger"' + (busy ? ' disabled' : '') + ' onclick="SizigiaDirectorio.revDecide(\'' + id + '\',false)">Bajar del directorio</button></div>';
      }
      return '<div class="card" style="margin-bottom:12px">' + cardHTML(r, rev.demo ? null : publicUrl(rev.sb, r.photo_path), E, meta + acts) + '</div>';
    }).join('');
    rev.el.innerHTML = h;
  }
  async function revDecide(id, approve) {
    var note = clean(rev.notes[id]);
    if (!approve && !note) { rev.err = 'Escribe el motivo: el profesional lo ve en su ficha.'; return revPaint(); }
    var row = rev.rows.filter(function (r) { return r.professional_id === id; })[0];
    if (!approve && !window.confirm((row.status === 'en_revision' ? 'No aprobar' : 'Bajar del directorio') + ' la ficha de ' + row.name + '?')) return;
    rev.busy = id; rev.err = ''; revPaint();
    if (!rev.demo) {
      var r = await rev.sb.rpc('review_directory_profile', { p_professional: id, p_approve: approve, p_note: note || null, p_sis_verified: !!rev.sis[id] });
      if (r.error) { console.warn('review_directory_profile', r.error); rev.busy = null; rev.err = 'No se pudo guardar. Intenta de nuevo.'; return revPaint(); }
    }
    row.status = approve ? 'publicado' : 'rechazado'; row.review_note = note || null; row.sis_verified = approve && !!rev.sis[id] && !!row.sis_registry;
    rev.busy = null; delete rev.notes[id]; revPaint();
  }

  root.SizigiaDirectorio = Object.assign({}, core, {
    // Profesional. opts: { sb, demo, uid (auth.uid, carpeta de la foto) }
    mountPro: function (opts) { pro.sb = opts.sb || null; pro.demo = !!opts.demo; pro.uid = opts.uid || null; },
    proHTML: proHTML, pickPhoto: pickPhoto, save: save, pause: pause,
    set: function (k, v) { pro.form[k] = v; },
    setOpen: function (v) { pro.open = v; },
    // Persona. opts: { sb, demo, onChange (vuelve a dibujar Mi equipo), onAdd({id,name,role}) (abre el flujo de permisos) }
    mountPersona: function (opts) { per.sb = opts.sb || null; per.demo = !!opts.demo; per.onChange = opts.onChange; per.onAdd = opts.onAdd; },
    personaHTML: personaHTML, add: add, search: search,
    openSearch: function () { per.open = true; perPaint(); },
    close: function () { per.open = false; perPaint(); },
    isOpen: function () { return per.open; },
    // Después de sumar a alguien: vuelve a buscar (in_team viene de la base; en el demo se marca a mano).
    refresh: function (id) { if (id) per.joined.push(id); per.list = null; },
    setText: function (v) { if (per.text !== v) { per.text = v; search(); } },
    setRole: function (v) { per.role = v; search(); },
    setOnline: function (v) { per.online = v; search(); },
    // Revisión. opts: { sb, demo, el }
    mountReview: function (opts) { rev.sb = opts.sb || null; rev.demo = !!opts.demo; rev.el = opts.el; ensureCss(); revPaint(); revLoad(); },
    revFilter: function (f) { rev.filter = f; rev.err = ''; revPaint(); },
    revNote: function (id, v) { rev.notes[id] = v; },
    revSis: function (id, v) { rev.sis[id] = v; },
    revDecide: revDecide
  });
})(typeof window !== 'undefined' ? window : globalThis);
