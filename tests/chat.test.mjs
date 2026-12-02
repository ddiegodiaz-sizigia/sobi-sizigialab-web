import { createRequire } from 'node:module'; import assert from 'node:assert/strict';
const C = createRequire(import.meta.url)('../assets/chat.js');

// Formato: escapa HTML, negrita, listas y párrafos.
assert.equal(C.fmt('Hola <b>x</b>'), '<p>Hola &lt;b&gt;x&lt;/b&gt;</p>');
assert.equal(C.fmt('Uno **dos**\n\n- a\n- b\nFin'), '<p>Uno <b>dos</b></p><ul><li>a</li><li>b</li></ul><p>Fin</p>');
assert.equal(C.fmt('- solo lista'), '<ul><li>solo lista</li></ul>');

// Tope y errores.
assert.equal(C.quotaText(3, 60), 'Te quedan 57 de 60 mensajes este mes.');
assert.equal(C.quotaText(60, 60), 'Usaste los 60 mensajes de este mes.');
assert.equal(C.quotaText(null, 60), '');
['sesion', 'apagado', 'menor', 'perfil', 'mensaje', 'ia', 'red'].forEach(k => assert.equal(C.errorText(k), C.ERRORS[k]));
assert.ok(C.errorText('otro').length > 0);
// Copy: sin SOBI ni "Mi bitácora".
assert.ok(!/SOBI|bitácora/i.test(Object.values(C.ERRORS).join(' ')));
console.log('chat: OK');
