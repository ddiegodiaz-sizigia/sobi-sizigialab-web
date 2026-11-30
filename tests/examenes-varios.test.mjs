import { createRequire } from 'node:module'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const X = createRequire(import.meta.url)('../assets/examenes.js');
const T = '2026-11-29';

// Fecha desde el nombre del archivo (solo si es válida y no futura)
assert.equal(X.guessDate('Perfil_2024-03-15.pdf', T), '2024-03-15');
assert.equal(X.guessDate('IMG_20240315_101500.jpg', T), '2024-03-15');
assert.equal(X.guessDate('hemograma 15-03-2024.pdf', T), '2024-03-15');
assert.equal(X.guessDate('lab 5.3.24.pdf', T), '2024-03-05');
assert.equal(X.guessDate('resultado.pdf', T), '');
assert.equal(X.guessDate('lab 31-02-2024.pdf', T), '', 'fecha imposible');
assert.equal(X.guessDate('lab 2027-01-10.pdf', T), '', 'futura');
assert.equal(X.guessDate('lab 1985-01-10.pdf', T), '', 'muy antigua: probablemente no es la fecha del examen');
assert.equal(X.guessDate('Folio 12345678.pdf', T), '', 'un número largo no es fecha');

// Nombre sugerido
assert.equal(X.titleFromName('Perfil_lipidico_2024.pdf'), 'Perfil lipidico 2024');
assert.equal(X.titleFromName('.pdf'), 'Documento');

// Validación de la lista
const it = (o) => ({ name: 'a.pdf', title: 'Perfil', doc_date: '2024-03-15', category: 'laboratorio', ...o });
assert.equal(X.validateBulk([it(), it({ category: 'imagen' })], T), null);
assert.match(X.validateBulk([], T), /al menos un archivo/);
assert.match(X.validateBulk(Array.from({ length: X.MAX_BULK + 1 }, () => it()), T), /hasta 50/);
assert.match(X.validateBulk([it({ doc_date: '' })], T), /Falta la fecha del examen en «a\.pdf»/);
assert.match(X.validateBulk([it({ doc_date: '2026-12-01' })], T), /futura/);
assert.match(X.validateBulk([it({ title: ' ' })], T), /nombre/);
assert.match(X.validateBulk([it({ category: 'x' })], T), /tipo/);

// Una sola entrada en la hoja de vida, mismo texto que el SQL
let j = X.bulkJournal([it({ doc_date: '2019-02-03' }), it({ doc_date: '2026-11-15' }), it({ category: 'imagen', doc_date: '2022-01-01' }), it()], T);
assert.equal(j.title, 'Documentos subidos: 4'); assert.equal(j.entry_date, T); assert.equal(j.kind, 'examen'); assert.equal(j.scope, 'examenes');
assert.equal(j.body, 'Laboratorio 3 · Imagen 1. Del 03-02-2019 al 15-11-2026.');
assert.equal(X.bulkJournal([it({ category: 'informe' })], T).body, 'Informe 1. Del 15-03-2024.');

// Valores pendientes: solo entre los 4 laboratorios más recientes, con archivo y sin resultados
const docs = [
  { id: 'l1', category: 'laboratorio', doc_date: '2026-10-01', storage_path: 'p/1.pdf' },
  { id: 'l2', category: 'laboratorio', doc_date: '2026-06-01', storage_path: 'p/2.pdf' },
  { id: 'l3', category: 'laboratorio', doc_date: '2026-01-01', storage_path: 'p/3.pdf' },
  { id: 'l4', category: 'laboratorio', doc_date: '2025-06-01', storage_path: 'p/4.pdf' },
  { id: 'l5', category: 'laboratorio', doc_date: '2020-06-01', storage_path: 'p/5.pdf' },
  { id: 'rm', category: 'imagen', doc_date: '2026-11-01', storage_path: 'p/6.pdf' }
];
assert.deepEqual(X.pendingValues(docs, [{ document_id: 'l2' }], 4).map(d => d.id), ['l1', 'l3', 'l4'], 'el historial antiguo no se pide');
assert.deepEqual(X.pendingValues(docs, ['l1', 'l2', 'l3', 'l4'].map(id => ({ document_id: id })), 4), [], 'con los 4 recientes anotados no insiste');

// Migración
const sql = readFileSync(new URL('../supabase/migrations/20261202_examenes_varios.sql', import.meta.url), 'utf8');
assert.match(sql, /create or replace function public\.save_documents_bulk/);
assert.match(sql, /is_patient_admin\(p_patient\)/, 'admin de la organización, no is_admin()');
assert.match(sql, /coalesce\(p_patient = public\.current_patient_id\(\), false\)/, 'quien no es paciente no pasa');
assert.match(sql, /split_part\(v_path, '\/', 1\) <> p_patient::text/, 'el archivo es de la carpeta de la persona');
assert.match(sql, /v_n < 1 or v_n > 50/); assert.equal(X.MAX_BULK, 50);
assert.match(sql, /revoke all on function public\.save_documents_bulk\(uuid, jsonb\) from public, anon/);
assert.equal((sql.match(/insert into public\.journal_entries/g) || []).length, 1, 'una sola entrada por subida');
assert.doesNotMatch(sql, /--[^\n]*;\s*$/m);
for (const t of ['Documentos subidos: ', ' · ', '. Del ', ' al ', 'DD-MM-YYYY', "'Laboratorio'", "'Imagen'", "'Informe'", "'Receta'", "'Otro'"])
  assert.ok(sql.includes(t), 'SQL y bulkJournal comparten el texto: ' + t);
console.log('examenes-varios: OK');
