import { createRequire } from 'node:module'; import assert from 'node:assert/strict';
const H = createRequire(import.meta.url)('../assets/hoy.js');
const T = '2026-10-21';
const day = n => { const d = new Date(Date.parse(T + 'T00:00:00Z') - n * 86400000); return d.toISOString().slice(0, 10); };

// Navegación: espacio y sub-sección válidos
assert.deepEqual(H.normalizeNav(null), { space: 'hoy', sub: { historia: 'bitacora', cuerpo: 'medidas', equipo: 'equipo' } });
assert.deepEqual(H.normalizeNav({ space: 'cuerpo', sub: { cuerpo: 'lesiones', historia: 'nada' } }).sub, { historia: 'bitacora', cuerpo: 'lesiones', equipo: 'equipo' });
assert.equal(H.normalizeNav({ space: 'rueda' }).space, 'hoy');
assert.deepEqual(H.ORDER, ['hoy', 'historia', 'cuerpo', 'equipo']);
// Cada pantalla que existía tiene un lugar (salvo Resumen, que pasa a Hoy)
const subs = [].concat(...H.ORDER.map(k => H.SPACES[k].subs.map(s => s[0])));
['bitacora', 'medidas', 'examenes', 'lesiones', 'nutricion', 'equipo', 'sesiones', 'recursos', 'data'].forEach(t => assert.ok(subs.includes(t), t));

// Indicador: último valor frente al promedio de los días anteriores
const pts = [8, 7, 7.5, 8, 7, 7.5, 8].map((v, k) => ({ iso: day(7 - k), value: v })); // promedio 7,5
let i = H.indicator(pts.concat([{ iso: T, value: 6 }]), T, { dec: true });
assert.equal(i.value, 6); assert.equal(i.dir, 'down'); assert.equal(i.text, 'Bajo tu promedio (7,6)');
i = H.indicator(pts.concat([{ iso: T, value: 7.6 }]), T, { dec: true });
assert.equal(i.dir, 'flat'); assert.match(i.text, /^Como tu promedio/);
i = H.indicator(pts.concat([{ iso: T, value: 9 }]), T, { dec: true });
assert.equal(i.dir, 'up'); assert.match(i.text, /^Sobre/);
// Registro viejo: no se muestra como si fuera de hoy
assert.equal(H.indicator([{ iso: day(5), value: 7 }], T).value, null);
assert.equal(H.indicator([{ iso: day(5), value: 7 }], T, { maxAge: 13 }).value, 7);
// Menos de 3 registros previos: sin comparación
i = H.indicator([{ iso: day(1), value: 5 }, { iso: T, value: 6 }], T);
assert.equal(i.value, 6); assert.equal(i.avg, null); assert.match(i.text, /sin promedio/);
assert.equal(H.indicator([], T).text, 'Sin registro reciente');
// Futuro y vacíos no cuentan
assert.equal(H.indicator([{ iso: '2026-10-25', value: 3 }, { iso: T, value: null }], T).value, null);

// Lectura del día
assert.equal(H.reading({ level: 'gris', reasons: [] }, false).title, 'Aún no registras hoy');
assert.equal(H.reading({ level: 'gris', reasons: [] }, true).title, 'Aún faltan datos para calcular tu lectura');
let r = H.reading({ level: 'amarillo', reasons: [{ text: 'Sueño promedio de 6,0 h' }, { text: 'Fatiga alta' }] }, true);
assert.equal(r.word, 'Precaución'); assert.equal(r.title, 'Sueño promedio de 6,0 h'); assert.match(r.text, /Y 1 señal más\.$/);
r = H.reading({ level: 'rojo', reasons: [{ text: 'Dolor 7/10' }] }, true);
assert.equal(r.tone, 'rojo'); assert.match(r.text, /equipo/); assert.doesNotMatch(r.text, /señal/);
assert.equal(H.reading({ level: 'verde', reasons: [] }, true).word, 'Todo en orden');
assert.equal(H.reading(null, false).tone, 'gris');

// Tercer indicador
assert.equal(H.thirdMetric({ injuries: true, cycle: true, mode: 'deportivo' }), 'dolor');
assert.equal(H.thirdMetric({ injuries: false, cycle: true, mode: 'comun', habits: true }), 'ciclo');
assert.equal(H.thirdMetric({ mode: 'comun', habits: true }), 'habitos');
assert.equal(H.thirdMetric({ mode: 'comun', habits: false }), 'estres');
assert.equal(H.thirdMetric({ mode: 'deportivo' }), 'animo');
// Hábitos del plan de inicio en el registro deportivo: también van como tercer indicador
assert.equal(H.thirdMetric({ mode: 'deportivo', habits: true }), 'habitos');
assert.equal(H.thirdMetric({ mode: 'deportivo', habits: true, injuries: true }), 'dolor');
const hl = { '2026-10-20': { habits: { A: 1, B: 0 } }, '2026-10-21': { habits: { A: 1, B: 1, Viejo: 0 } }, '2026-10-19': { mood: 6 }, '2026-10-18': { habits: { Viejo: 1 } } };
assert.deepEqual(H.habitPoints(hl, ['A', 'B']), [{ iso: '2026-10-20', value: 50 }, { iso: '2026-10-21', value: 100 }]);
assert.deepEqual(H.habitPoints(hl, []), []);

// Lo que viene
assert.deepEqual(H.upcoming({}), []);
const u = H.upcoming({ unread: 2, meals: { meals: 4, logged: 1 }, profileMissing: true });
assert.deepEqual(u.map(x => x.key), ['mensajes', 'comidas', 'perfil']);
assert.equal(u[0].text, 'Tienes 2 mensajes nuevos de tu equipo'); assert.deepEqual([u[0].space, u[0].sub], ['equipo', 'equipo']);
assert.equal(u[1].text, 'Registraste 1 de 4 comidas de tu plan de hoy'); assert.deepEqual([u[1].space, u[1].sub], ['cuerpo', 'nutricion']);
assert.equal(H.upcoming({ unread: 1 })[0].text, 'Tienes un mensaje nuevo de tu equipo');
assert.equal(H.upcoming({ meals: { meals: 3, logged: 0 } })[0].text, 'Tu plan de hoy tiene 3 comidas por registrar');
assert.deepEqual(H.upcoming({ meals: { meals: 3, logged: 3 } }), [], 'plan completo: nada pendiente');

// Invitación de un profesional: primera, con su destino en Mi equipo
const ui = H.upcoming({ invite: { name: 'Camila Reyes' }, unread: 1, meals: { meals: 3, logged: 0 }, profileMissing: true });
assert.equal(ui.length, 3); assert.equal(ui[0].key, 'invitacion'); assert.equal(ui[0].text, 'Camila Reyes te invitó a su equipo: elige qué le compartes');
assert.deepEqual([ui[0].space, ui[0].sub], ['equipo', 'equipo']);
assert.deepEqual(H.upcoming({ invite: { name: '' } }), [], 'sin nombre no se muestra');

console.log('hoy OK');

// Tarjeta "Arma tu plan": solo quien llegó sola y no hizo el onboarding (02-12)
assert.equal(H.needsPlan({ selfRegistered: true, hasAnswers: false }), true);
assert.equal(H.needsPlan({ selfRegistered: true, hasAnswers: true }), false);
assert.equal(H.needsPlan({ selfRegistered: false, hasAnswers: false }), false, 'persona de una organización');
assert.equal(H.needsPlan(null), false, 'mientras carga no se muestra');
console.log('hoy plan OK');

// Directorio en "Lo que viene" (03-12): llegó sola, hizo el onboarding sin marcar profesional y no tiene equipo activo
const base = { selfRegistered: true, hasAnswers: true, hasPro: false, activeTeam: 0 };
assert.equal(H.wantsDirectory(base), true);
assert.equal(H.wantsDirectory({ ...base, hasPro: true }), false, 'ya tiene un profesional');
assert.equal(H.wantsDirectory({ ...base, activeTeam: 1 }), false, 'ya sumó a alguien');
assert.equal(H.wantsDirectory({ ...base, activeTeam: null }), false, 'mientras carga el equipo no se muestra');
assert.equal(H.wantsDirectory({ ...base, hasAnswers: false }), false, 'primero va "Arma tu plan"');
assert.equal(H.wantsDirectory({ ...base, selfRegistered: false }), false, 'persona de una organización');
assert.equal(H.wantsDirectory(null), false);
const ud = H.upcoming({ directory: true });
assert.deepEqual(ud.map(x => [x.key, x.space, x.sub, x.act]), [['directorio', 'equipo', 'equipo', 'dir']]);
// La invitación y los mensajes van antes; el directorio antes de "Completa tu perfil"
assert.deepEqual(H.upcoming({ invite: { name: 'Camila' }, unread: 1, directory: true, profileMissing: true }).map(x => x.key), ['invitacion', 'mensajes', 'directorio']);
assert.deepEqual(H.upcoming({ directory: true, profileMissing: true }).map(x => x.key), ['directorio', 'perfil']);
console.log('hoy directorio OK');
