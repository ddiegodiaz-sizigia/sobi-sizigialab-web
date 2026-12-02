import { createRequire } from 'node:module'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const req = createRequire(import.meta.url);
const I = req('../assets/invitar.js'), Q = req('../assets/mi-equipo.js'), A = req('../assets/registro-abierto.js');
const sql = readFileSync(new URL('../supabase/migrations/20261208_invitacion_profesional.sql', import.meta.url), 'utf8');

// Link: va a la app de la persona con ?i=código, sin barra doble
assert.equal(I.inviteUrl('https://sizigialab.cl/', 'k7m4pq9tzx'), 'https://sizigialab.cl/rueda_final.html?i=k7m4pq9tzx');
assert.equal(A.parseInvite('?i=k7m4pq9tzx'), 'k7m4pq9tzx', 'la app de la persona lee el código que arma el panel');

// Mensaje de WhatsApp: datos pedidos en orden fijo, el link al final, sin datos de salud ni "SOBI"
const t = I.waText('https://x.cl/rueda_final.html?i=k7m4pq9tzx', ['lesiones', 'semaforo', 'nada']);
assert.match(t, /te pido: semáforo y registro y lesiones\)/);
assert.match(t, /tú eliges qué me compartes/);
assert.match(t, /https:\/\/x\.cl\/rueda_final\.html\?i=k7m4pq9tzx$/);
assert.doesNotMatch(t, /SOBI|bitácora/i);
assert.equal(I.listText(['a', 'b', 'c']), 'a, b y c'); assert.equal(I.listText(['a']), 'a'); assert.equal(I.listText([]), '');
assert.match(I.waLink('a b'), /^https:\/\/wa\.me\/\?text=a%20b$/, 'sin número: el profesional elige el contacto');
assert.deepEqual(I.scopeLabels(['equipo', 'semaforo']), ['Semáforo y registro', 'Conversación del equipo']);

// Conteo
assert.equal(I.joinedText(0), 'Nadie se ha sumado con este link todavía');
assert.equal(I.joinedText(1), '1 persona se sumó con este link');
assert.equal(I.joinedText(12), '12 personas se sumaron con este link');

// Código: mismo alfabeto en la app y en SQL (sin 0, o, 1, l, i)
assert.ok(I.validCode('k7m4pq9tzx')); assert.ok(!I.validCode('k7m4pq9tz0')); assert.ok(!I.validCode('K7M4PQ9TZX')); assert.ok(!I.validCode('k7m4pq9tz'));
assert.match(sql, /check \(code ~ '\^\[2-9a-hjkmnp-z\]\{10\}\$'\)/);
const alpha = sql.match(/declare a text := '([^']+)'/)[1];
assert.equal(alpha, '23456789abcdefghjkmnpqrstuvwxyz'); assert.equal(alpha.length, 31);
assert.ok([...alpha].every(c => I.validCode(c.repeat(10))), 'todo carácter que genera SQL lo acepta la app');

// SQL: tipos de dato iguales a la app; la persona concede, el profesional solo pide
const arr = sql.match(/scopes <@ array\[([^\]]+)\]/)[1].split(',').map(s => s.trim().replace(/'/g, ''));
assert.deepEqual(arr.sort(), Q.SCOPES.map(s => s.key).sort());
assert.match(sql, /enable row level security/);
assert.doesNotMatch(sql, /create policy [^;]*for (insert|update|delete|all)/i, 'nadie escribe care_invites directo');
assert.match(sql, /if not v_scopes <@ \(v_inv\.scopes \|\| coalesce\(v_prev, '\{\}'\)\) then raise exception 'dato no pedido'/);
assert.match(sql, /p_accepted is not true then raise/);
assert.match(sql, /revoke all on function public\.care_invite_new_code\(\) from public, anon, authenticated/);
assert.match(sql, /from public, anon;\s*grant execute on function [^;]*care_invite_info\(text\)[^;]* to authenticated/, 'anon no ve invitaciones');
assert.doesNotMatch(sql.slice(sql.indexOf('care_invite_info(p_code text)'), sql.indexOf('-- 8)')), /email/, 'la info no expone el correo');
assert.doesNotMatch(sql, /drop table|delete from/i);

// Persona: oferta y validación (mi-equipo.js)
const o = Q.inviteOffer({ scopes: ['semaforo', 'lesiones'], current_scopes: ['examenes'] });
assert.deepEqual(o.allowed, ['semaforo', 'lesiones', 'examenes']); assert.deepEqual(o.selected, o.allowed); assert.deepEqual(o.already, ['examenes']);
assert.equal(Q.validateAccept(['lesiones'], o.allowed), null, 'puede compartir menos de lo pedido');
assert.match(Q.validateAccept([], o.allowed), /al menos un dato/);
assert.match(Q.validateAccept(['semaforo', 'salud_mental'], o.allowed), /no está en lo que te pidieron/);
assert.deepEqual(Q.inviteOffer(null).allowed, []);

// Código guardado 7 días (registro-abierto.js)
const now = 1_800_000_000_000, raw = at => JSON.stringify({ code: 'k7m4pq9tzx', at });
assert.equal(A.parseInvite('?via=equipo&i=K7M4PQ9TZX'), 'k7m4pq9tzx', 'acepta mayúsculas');
assert.equal(A.parseInvite('?i=k7m4pq9tz0'), null); assert.equal(A.parseInvite('?i='), null); assert.equal(A.parseInvite(''), null);
assert.equal(A.inviteFrom(raw(now - 6 * 864e5), now), 'k7m4pq9tzx');
assert.equal(A.inviteFrom(raw(now - 8 * 864e5), now), null, 'vence a los 7 días');
assert.equal(A.inviteFrom(raw(now + 1000), now), null); assert.equal(A.inviteFrom('{mal', now), null);
assert.equal(A.inviteFrom(JSON.stringify({ code: '<script>', at: now }), now), null);
// Alta con link: copia propia, sin la pantalla de "No encontramos tu inscripción"
const f = A.form('persona', 'p@x.cl', { name: 'P', invited: true });
assert.match(f, /Te invitaron a Tok/); assert.doesNotMatch(f, /No encontramos/);

console.log('invitar: OK');
