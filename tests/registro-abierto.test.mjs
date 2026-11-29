import { createRequire } from 'node:module'; import assert from 'node:assert/strict';
const A = createRequire(import.meta.url)('../assets/registro-abierto.js');

// Nombre sugerido desde el correo
assert.equal(A.nameFromEmail('maria.jose_perez@x.cl'), 'Maria Jose Perez');
assert.equal(A.nameFromEmail('ddiegodiaz+toktest3@gmail.com'), 'Ddiegodiaz Toktest');
assert.equal(A.nameFromEmail('123@x.cl'), '');
assert.equal(A.nameFromEmail(''), '');

// Validación persona
assert.match(A.validate('persona', { name: ' a ', accept: true }), /nombre/);
assert.match(A.validate('persona', { name: 'Ana', accept: false }), /casilla/);
assert.equal(A.validate('persona', { name: 'Ana', accept: true }), '');
assert.match(A.validate('persona', { name: 'x'.repeat(81), accept: true }), /nombre/);
// Validación profesional: rol obligatorio y de la lista
assert.match(A.validate('profesional', { name: 'Ana', role: '', accept: true }), /rol/);
assert.match(A.validate('profesional', { name: 'Ana', role: 'brujo', accept: true }), /rol/);
assert.equal(A.validate('profesional', { name: 'Ana', role: 'entrenador', accept: true }), '');
// Los roles coinciden con el check de professionals (sin 'familia', que solo se usa al invitar)
A.ROLES.forEach(r => assert.ok(['medico','entrenador','preparador','psicologo','nutricionista','kinesiologo','familia','otro'].includes(r[0]), r[0]));

// Errores de la base → mensaje para la persona
assert.match(A.friendlyError('correo en uso'), /ya tiene una cuenta/);
assert.match(A.friendlyError('ERROR: nombre invalido (P0001)'), /nombre/);
assert.match(A.friendlyError('algo raro'), /Intenta de nuevo/);

// El formulario escapa el correo y muestra el rol solo al profesional
const st = { name: 'Ana', role: '', accept: false, busy: false, error: '' };
assert.doesNotMatch(A.form('persona', '<b>@x.cl', st), /<b>@x/);
assert.doesNotMatch(A.form('persona', 'a@x.cl', st), /alta-role/);
assert.match(A.form('profesional', 'a@x.cl', st), /alta-role/);
assert.equal(A.TERMS_VERSION, 'registro-v0-borrador');
console.log('registro-abierto: ok');
