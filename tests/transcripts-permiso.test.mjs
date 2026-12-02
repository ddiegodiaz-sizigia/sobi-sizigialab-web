// Notas de consulta (transcripts) por función: 20261212_transcripts_permiso.sql + admin.html + assets/admin-datos.js.
import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const sql = read('supabase/migrations/20261212_transcripts_permiso.sql');
const html = read('admin.html'), mod = read('assets/admin-datos.js'), eq = read('assets/mi-equipo.js');
const code = sql.replace(/^--.*$/gm, '');
const fn = name => { const i = sql.indexOf('create or replace function public.' + name + '('); assert.ok(i >= 0, name); return sql.slice(i, sql.indexOf('end $$;', i)); };

// Lectura: revisa permiso, registra (scope consultas) y después devuelve
const rd = fn('admin_transcripts');
assert.ok(rd.includes("if not public.is_patient_admin(p_patient) then raise exception 'sin permiso'"));
const log = rd.indexOf("public.admin_log_access(array[p_patient], 'consultas')");
assert.ok(log > 0 && log < rd.indexOf('return query'), 'registra antes de devolver');
assert.match(rd, /security definer set search_path = public/);
// Borrado: revisa la organización de la persona dueña de la nota
const del = fn('admin_delete_transcript');
assert.match(del, /if v_patient is null or not public\.is_patient_admin\(v_patient\) then raise exception 'sin permiso'/);
// Políticas: sin lectura del admin; queda solo insertar
assert.match(code, /drop policy if exists transcripts_admin_all on public\.transcripts;/);
assert.match(code, /create policy transcripts_admin_insert on public\.transcripts for insert with check \(public\.is_patient_admin\(patient_id\)\);/);
assert.equal((code.match(/create policy/g) || []).length, 1, 'una sola política nueva');
assert.doesNotMatch(code, /transcripts_patient_read/, 'la lectura de la persona no se toca');
assert.match(code, /revoke all on function public\.admin_transcripts\(uuid\), public\.admin_delete_transcript\(uuid\) from public, anon;/);
assert.match(code, /grant execute on function public\.admin_transcripts\(uuid\), public\.admin_delete_transcript\(uuid\) to authenticated;/);
assert.doesNotMatch(code, /drop table|truncate|delete from public\.transcripts\s*;/i, 'no borra datos en bloque');

// admin.html: ni lee ni borra transcripts directo; crear sigue por RLS
assert.ok(!/sb\.from\('transcripts'\)\.(select|delete|update)/.test(html), 'admin.html no lee ni borra transcripts directo');
assert.equal((html.match(/SizigiaAdmin\.loadTranscripts\(sb, id\)/g) || []).length, 2, 'pestaña y ficha');
assert.ok(html.includes('await SizigiaAdmin.deleteTranscript(sb, id);'));
assert.ok(html.includes("sb.from('transcripts').insert("));
assert.match(mod, /sb\.rpc\('admin_transcripts', \{ p_patient: id \}\)/);
assert.match(mod, /sb\.rpc\('admin_delete_transcript', \{ p_id: id \}\)/);
// Mi equipo nombra el acceso
assert.match(eq, /consultas: 'tus notas de consulta'/);
console.log('transcripts-permiso: OK');
