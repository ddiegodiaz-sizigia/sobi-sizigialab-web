import { createRequire } from 'node:module'; import assert from 'node:assert/strict';
const O = createRequire(import.meta.url)('../assets/onboarding.js');

const NOW = Date.UTC(2026, 11, 1, 15, 0);
const DAY = 24 * 3600 * 1000;

// Publicado desde el 01-12: fuera de la demo se crea la cuenta de verdad
assert.equal(O.PUBLICO, true);
assert.equal(O.TERMS_VERSION, 'registro-v0-borrador');
assert.equal(O.MIN_AGE, 18);
assert.equal(O.CONSENT_VERSION, 'salud-v0-borrador');
// Mismos valores de training_style que perfil.js y el check de patients
assert.deepEqual(O.STYLES.map(s => s[0]), ['competitivo', 'salud', 'poco']);
// Actividad física: mismos valores que perfil.js (ACTIVITY) y el check de set_my_profile_v2; va después de "cómo entrenas"
assert.deepEqual(O.ACTIVITY.map(s => s[0]), ['nada', '1_2', '3_4', '5_mas']);
assert.equal(O.STEPS.indexOf('actividad'), O.STEPS.indexOf('estilo') + 1);

// Guardado local: válido 7 días, versión y paso conocidos; si no, parte de cero
const s0 = O.fresh(NOW);
assert.equal(s0.step, 'inicio');
const saved = JSON.stringify(Object.assign(O.fresh(NOW), { step: 'tiempo', goals: ['dormir'] }));
assert.equal(O.load(saved, NOW + 6 * DAY).step, 'tiempo');
assert.equal(O.load(saved, NOW + 8 * DAY).step, 'inicio');
assert.equal(O.load('{malo', NOW).step, 'inicio');
assert.equal(O.load(JSON.stringify(Object.assign(O.fresh(NOW), { v: 99, step: 'tiempo' })), NOW).step, 'inicio');
assert.equal(O.load(JSON.stringify(Object.assign(O.fresh(NOW), { step: 'hackeado' })), NOW).step, 'inicio');
assert.equal(O.load(null, NOW).step, 'inicio');

// Objetivos: hasta 3, en el orden en que se tocan; quitar uno sube a los demás
let g = O.toggleGoal([], 'grasa'); g = O.toggleGoal(g, 'dormir'); g = O.toggleGoal(g, 'estres'); g = O.toggleGoal(g, 'fuerza');
assert.deepEqual(g, ['grasa', 'dormir', 'estres']);
assert.deepEqual(O.toggleGoal(g, 'grasa'), ['dormir', 'estres']);
// Qué tiene: "nada" limpia
assert.deepEqual(O.toggleHas(['gimnasio'], 'wearable'), ['gimnasio', 'wearable']);
assert.deepEqual(O.toggleHas(['gimnasio'], 'gimnasio'), []);
assert.deepEqual(O.toggleHas(['gimnasio'], 'nada'), []);

// Validación por paso
const st = (o) => Object.assign(O.fresh(NOW), o);
assert.match(O.validate('objetivos', st({}), NOW), /objetivo/);
assert.equal(O.validate('objetivos', st({ goals: ['dormir'] }), NOW), '');
assert.match(O.validate('actividad', st({}), NOW), /días/);
assert.equal(O.validate('actividad', st({ activity: '3_4' }), NOW), '');
assert.equal(O.payload(st({ goals: ['dormir'], activity: '1_2' })).activity_level, '1_2');
assert.match(O.validate('datos', st({ birthYear: null }), NOW), /año/);
assert.match(O.validate('datos', st({ birthYear: 1900 }), NOW), /año/);
assert.match(O.validate('datos', st({ birthYear: 1990, country: 'chile' }), NOW), /país/);
assert.equal(O.validate('datos', st({ birthYear: 1990, country: 'CL' }), NOW), '');
assert.match(O.validate('cuenta', st({ name: 'A', email: 'a@x.cl' }), NOW), /nombre/);
assert.match(O.validate('cuenta', st({ name: 'Ana', email: 'ana@' }), NOW), /correo/);
assert.match(O.validate('cuenta', st({ name: ' Ana ', email: ' ana@x.cl ' }), NOW), /casilla/);
assert.equal(O.validate('cuenta', st({ name: ' Ana ', email: ' ana@x.cl ', terms: true }), NOW), '');
// Errores del servidor en palabras simples
assert.match(O.friendlyError('Token has expired or is invalid'), /venció/);
assert.match(O.friendlyError('For security purposes, you can only request this after 42 seconds'), /un minuto/);
assert.match(O.friendlyError('menor de edad'), /18/);
assert.match(O.friendlyError('correo en uso'), /ya tiene una cuenta/);
assert.match(O.friendlyError('algo raro'), /Vuelve a intentar/);

// Menores de 18 no siguen
assert.equal(O.next(st({ step: 'datos', birthYear: 2010 }), NOW), 'menor');
assert.equal(O.next(st({ step: 'datos', birthYear: 2008 }), NOW), 'consentimiento'); // 2026 - 2008 = 18 (por año; el consentimiento pide declararlo)

// Con consentimiento: 6 pilares y rueda; sin él, del consentimiento al plan
const yes = st({ consent: { version: O.CONSENT_VERSION, at: 'x' } });
assert.equal(O.visible(yes).length, 18);
assert.equal(O.next(Object.assign({}, yes, { step: 'consentimiento' }), NOW), 'p:sueno');
assert.equal(O.next(Object.assign({}, yes, { step: 'p:sustancias' }), NOW), 'rueda');
const no = st({ consent: false });
assert.equal(O.visible(no).length, 11);
assert.equal(O.next(Object.assign({}, no, { step: 'consentimiento' }), NOW), 'armando');
assert.equal(O.prev(Object.assign({}, no, { step: 'plan' })), 'consentimiento');
assert.equal(O.prev(Object.assign({}, yes, { step: 'plan' })), 'rueda');
// Un consentimiento de otra versión no vale
assert.equal(O.consentOk(st({ consent: { version: 'salud-v-otra', at: 'x' } })), false);
// Progreso
assert.equal(O.progress(st({ step: 'inicio' })), 0);
assert.equal(O.progress(Object.assign({}, yes, { step: 'cuenta' })), 100);

// Payload: sin consentimiento no viajan pilares, aunque existan en el navegador
const base = { goals: ['grasa', 'dormir'], minutes: 20, style: 'salud', has: ['gimnasio'], birthYear: 1985, country: 'CL', sex: null, pillars: { sueno: 1, movimiento: 2 } };
let pl = O.payload(st(Object.assign({}, base, { consent: false })));
assert.equal(pl.pillars, null);
assert.equal(pl.consent, null);
assert.equal(pl.plan.mode, 'objetivo');
assert.equal(pl.training_style, 'salud');
assert.equal(pl.sex, null);
pl = O.payload(st(Object.assign({}, base, { consent: { version: O.CONSENT_VERSION, at: '2026-12-01T15:00:00.000Z' } })));
assert.deepEqual(pl.pillars, { sueno: 1, movimiento: 2 });
assert.deepEqual(pl.consent, { version: 'salud-v0-borrador', accepted_at: '2026-12-01T15:00:00.000Z' });
assert.equal(pl.plan.mode, 'pilares');
assert.equal(pl.plan.refer, true);

// Pantallas: escapan, marcan el orden de objetivos, consentimiento obliga a marcar la casilla
const html = (o, ctx) => O.screen(st(o), Object.assign({ now: NOW }, ctx));
assert.match(html({ step: 'objetivos', goals: ['dormir', 'grasa'] }), /<i class="ob-n">2<\/i><span>Bajar grasa/);
assert.match(html({ step: 'consentimiento' }), /data-act="consent" disabled/);
assert.doesNotMatch(html({ step: 'consentimiento' }, { consentCheck: true }), /data-act="consent" disabled/);
assert.match(html({ step: 'p:estres' }), /Pilar 4 de 6/);
assert.match(html({ step: 'cuenta', name: '<b>x' }, { demo: true }), /&lt;b&gt;x/);
// Fuera de la demo: formulario de correo con aceptación de términos (sin vista previa)
assert.match(html({ step: 'cuenta' }, { demo: false }), /data-field="email"/);
assert.match(html({ step: 'cuenta' }, { demo: false }), /data-field="terms"/);
assert.doesNotMatch(html({ step: 'cuenta' }, { demo: false }), /Vista previa/);
assert.match(html({ step: 'cuenta', terms: true }, { demo: false }), /data-field="terms" checked/);
// El plan muestra el texto legal y la firma
const planHtml = html(Object.assign({}, base, { step: 'plan', consent: false }));
assert.match(planHtml, /no una indicación médica/);
assert.match(planHtml, /Dr\. Manuel Acuña/);
// Ninguna pantalla dice SOBI ni "bitácora" (regla de copy)
O.STEPS.concat(['menor']).forEach(step => {
  const h = html(Object.assign({}, base, { step, consent: { version: O.CONSENT_VERSION, at: 'x' } }), { demo: true });
  assert.doesNotMatch(h, /SOBI|bitácora/i, step);
});
console.log('onboarding: ok');

// Llega con sesión abierta (desde Mi perfil o la tarjeta "Arma tu plan" en Hoy): no se pide código (02-12)
const nueva = { session: { email: 'a@x.cl', account: false, name: '' } }, conCuenta = { session: { email: 'a@x.cl', account: true, name: 'Ana Pérez' } };
assert.match(html({ step: 'inicio' }, nueva), /Antes de entrar/);
assert.doesNotMatch(html({ step: 'inicio' }, nueva), /Ya tienes cuenta|Ir a Mi perfil/i);
assert.match(html({ step: 'inicio' }, conCuenta), /Hola, Ana/);
assert.match(html({ step: 'inicio' }, conCuenta), /Ahora no, ir a Mi perfil/);
assert.match(html({ step: 'cuenta' }, nueva), /data-act="save"/);
assert.match(html({ step: 'cuenta' }, nueva), /data-field="name"/);
assert.match(html({ step: 'cuenta' }, nueva), /data-field="terms"/);
assert.doesNotMatch(html({ step: 'cuenta' }, nueva), /data-field="email"|data-field="code"|Enviarme el código/);
assert.doesNotMatch(html({ step: 'cuenta' }, conCuenta), /data-field="name"|data-field="terms"/);
assert.match(html({ step: 'cuenta' }, conCuenta), /Entraste con a@x\.cl/);
assert.match(O.validate('cuenta-sesion', { name: 'A', terms: true }, NOW), /nombre/);
assert.match(O.validate('cuenta-sesion', { name: 'Ana', terms: false }, NOW), /casilla/);
assert.equal(O.validate('cuenta-sesion', { name: 'Ana', terms: true }, NOW), '');
assert.equal(O.validate('cuenta-sesion', { hasAccount: true }, NOW), '');
console.log('onboarding con sesión: ok');

// Directorio (03-12): se ofrece en el plan a quien no marcó "Un profesional que ya me atiende"
assert.equal(O.offerDirectory({ has: [] }), true);
assert.equal(O.offerDirectory({ has: ['gimnasio', 'wearable'] }), true);
assert.equal(O.offerDirectory({ has: ['profesional'] }), false);
assert.equal(O.offerDirectory(null), false);
console.log('onboarding directorio OK');
