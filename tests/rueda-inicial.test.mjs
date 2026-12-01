import { createRequire } from 'node:module'; import assert from 'node:assert/strict';
const R = createRequire(import.meta.url)('../assets/rueda-inicial.js');

assert.deepEqual(R.AXES.map(a => a[0]), ['sueno', 'movimiento', 'nutricion', 'estres', 'relaciones', 'sustancias']);

// Geometría: primer eje arriba; valor 5 llega al radio, valor 1 a un quinto
let pts = R.points({ sueno: 5, estres: 1 }, 100, 0, 0);
assert.deepEqual(pts[0], [0, -100, 5]);
assert.deepEqual(pts[3], [0, 20, 1]);
// Sin respuesta (o fuera de rango) → centro y null, no 0
assert.deepEqual(pts[1], [0, 0, null]);
assert.equal(R.points({ movimiento: 7 }, 100, 0, 0)[1][2], null);

// SVG: polígono solo con 3 o más respuestas, "—" para los saltados, escapa y resume
const full = R.radarSVG({ sueno: 2, movimiento: 3, nutricion: 4, estres: 1, relaciones: 5, sustancias: 3 });
assert.match(full, /^<svg[^>]*viewBox/);
assert.match(full, /fill-opacity/);
assert.match(full, /2\/5/);
assert.doesNotMatch(full, /—/);
const few = R.radarSVG({ sueno: 2, movimiento: 3 });
assert.doesNotMatch(few, /fill-opacity/);
assert.equal((few.match(/—/g) || []).length, 4);
assert.match(R.radarSVG({}), /aria-label="Tu rueda: Sueño sin respuesta/);
assert.match(R.summary({ sueno: 4 }), /Sueño 4 de 5, Movimiento sin respuesta/);
console.log('rueda-inicial: ok');
