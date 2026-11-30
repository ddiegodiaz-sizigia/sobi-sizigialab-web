import { createRequire } from 'node:module'; import assert from 'node:assert/strict';
const T = createRequire(import.meta.url)('../assets/tok-ingresar.js');

// Reconoce los enlaces a las apps (con query, hash o ruta)
assert.equal(T.appFor('rueda_final.html'), 'persona');
assert.equal(T.appFor('/equipo.html?demo=1'), 'profesional');
assert.equal(T.appFor('#ingresar'), null);
assert.equal(T.appFor(null), null);

// Sin historial: orden fijo, botón "Ingresar", nada marcado
let m = T.menu(null, false);
assert.equal(m.button, 'Ingresar');
assert.deepEqual(m.items.map(i => i.key), ['persona', 'profesional']);
assert.ok(m.items.every(i => !i.recent));
// Última usada primero y marcada
m = T.menu('profesional', false);
assert.deepEqual(m.items.map(i => i.key), ['profesional', 'persona']);
assert.equal(m.items[0].recent, true); assert.equal(m.items[1].recent, false);
assert.equal(m.button, 'Ingresar');
// Con sesión y última conocida: el botón lo dice
assert.equal(T.menu('persona', true).button, 'Ir a mi bitácora');
assert.equal(T.menu('profesional', true).button, 'Ir a mi panel');
// Sesión sin última conocida o valor basura: no adivina
assert.equal(T.menu(null, true).button, 'Ingresar');
assert.equal(T.menu('xx', true).button, 'Ingresar');

// Detecta sesión de Supabase por la clave
const store = keys => ({ length: keys.length, key: i => keys[i] });
assert.equal(T.hasSessionIn(store(['sb-emrlmvaelixpxrinzzzw-auth-token'])), true);
assert.equal(T.hasSessionIn(store(['tok_last_app', 'otra'])), false);
assert.equal(T.hasSessionIn(null), false);
console.log('tok-ingresar ok');
