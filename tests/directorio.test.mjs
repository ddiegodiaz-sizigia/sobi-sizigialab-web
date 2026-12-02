import { createRequire } from 'node:module'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const req = createRequire(import.meta.url);
const D = req('../assets/directorio.js'), Q = req('../assets/mi-equipo.js');
const sql = readFileSync(new URL('../supabase/migrations/20261213_directorio.sql', import.meta.url), 'utf8');
const js = readFileSync(new URL('../assets/directorio.js', import.meta.url), 'utf8');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Mismas reglas que la base
const full = { headline: 'Kinesióloga, U. de Chile', specialty: 'Rodilla', bio: 'x'.repeat(40), city: 'Ñuñoa', modality: 'ambas', photo_path: 'u/1.jpg' };
assert.equal(D.validate(full, true), null, 'ficha completa se puede enviar');
assert.match(D.validate({ ...full, photo_path: null }, true), /foto/);
assert.match(D.validate({ ...full, bio: 'corta' }, true), /40 caracteres/);
assert.match(D.validate({ ...full, city: '' }, true), /comuna/);
assert.equal(D.validate({ headline: 'a' }, false), null, 'guardar borrador incompleto está bien');
assert.match(D.validate({ ...full, bio: 'x'.repeat(401) }, false), /400/);
assert.match(sql, /char_length\(bio\) <= 400/); assert.match(sql, /char_length\(v\.bio\) < 40/); assert.match(sql, /char_length\(headline\) <= 80/);
assert.equal(D.LIMITS.headline, 80); assert.equal(D.LIMITS.specialty, 60); assert.equal(D.LIMITS.city, 60);

// Normalizar: espacios, modalidad desconocida, registro vacío
const n = D.normalize({ headline: '  Coach   de fuerza ', modality: 'tele', sis_registry: '  ', bio: 'a\n\n\n\nb' });
assert.equal(n.headline, 'Coach de fuerza'); assert.equal(n.modality, 'ambas'); assert.equal(n.sis_registry, null); assert.equal(n.bio, 'a\n\nb');

// Estados: los 5 de la base, más "sin ficha"
for (const s of ['borrador', 'en_revision', 'publicado', 'pausado', 'rechazado']) { assert.ok(sql.includes("'" + s + "'")); assert.ok(D.STATUS[s], s); }
assert.equal(D.statusInfo(null).label, 'Sin ficha');
assert.ok(D.canSubmit(null) && D.canSubmit('borrador') && D.canSubmit('rechazado'));
assert.ok(!D.canSubmit('en_revision') && !D.canSubmit('publicado'));

// Roles: los de Mi equipo menos familia (la base lo rechaza)
assert.deepEqual(Object.keys(D.ROLES).sort(), Object.keys(Q.ROLES).filter(k => k !== 'familia').sort());
assert.match(sql, /'familia' then raise exception 'rol sin directorio'/);

// Foto: carpeta del usuario (la política de storage lo exige)
assert.equal(D.photoPath('abc', 123), 'abc/123.jpg');
assert.equal(D.initials('Dra. Paula Rojas Soto'), 'PS'); assert.equal(D.initials('Ignacio'), 'I');

// Filtro del demo: igual que directory_search (rol, online, texto en nombre/título/especialidad/comuna/descripción, verificado primero)
const list = [
  { name: 'A', role: 'entrenador', headline: '', specialty: 'Fuerza', city: 'Ñuñoa', bio: '', modality: 'presencial', sis_verified: false },
  { name: 'B', role: 'kinesiologo', headline: 'Kine', specialty: 'Rodilla', city: 'Providencia', bio: '', modality: 'ambas', sis_verified: true },
  { name: 'C', role: 'nutricionista', headline: '', specialty: 'Sueño', city: 'Las Condes', bio: 'online', modality: 'online', sis_verified: false }
];
assert.deepEqual(D.filterList(list, '', '', false).map(p => p.name), ['B', 'A', 'C']);
assert.deepEqual(D.filterList(list, 'entrenador', '', false).map(p => p.name), ['A']);
assert.deepEqual(D.filterList(list, '', '', true).map(p => p.name), ['B', 'C']);
assert.deepEqual(D.filterList(list, '', 'ÑUÑOA', false).map(p => p.name), ['A']);

// Tarjeta: escapa, muestra el sello solo si está verificado, nunca "recomendado"
const card = D.cardHTML({ name: '<b>X</b>', role: 'kinesiologo', headline: 'Kine', specialty: 'Rodilla', city: 'Ñuñoa', modality: 'online', bio: 'Hola\nchao', sis_verified: true }, null, esc);
assert.ok(card.includes('&lt;b&gt;X&lt;/b&gt;') && !card.includes('<b>X</b>'));
assert.match(card, /Inscrito en el Registro de Prestadores/); assert.match(card, /Hola<br>chao/); assert.match(card, /Online · Ñuñoa/);
assert.doesNotMatch(D.cardHTML({ name: 'Y', role: 'entrenador', modality: 'ambas' }, 'https://x/f.jpg', esc), /Registro de Prestadores/);
const copy = js.split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
assert.doesNotMatch(copy, /recomendad/i, 'el directorio no recomienda (solo lo dice el comentario)');
assert.doesNotMatch(copy, /SOBI|bit[aá]cora/i, 'copy público sin SOBI ni bitácora');

// La búsqueda no devuelve correo; la persona suma con grant_care_link (consentimiento y tope del plan de siempre)
const searchSql = sql.slice(sql.indexOf('function public.directory_search'), sql.indexOf('-- 8)'));
assert.doesNotMatch(searchSql.split('language sql')[0], /email/);
assert.match(searchSql, /d\.status = 'publicado'/); assert.match(searchSql, /auth\.uid\(\) is not null/);
console.log('directorio ok');
