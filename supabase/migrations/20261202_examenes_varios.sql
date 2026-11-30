-- Exámenes: subir varios documentos a la vez. Ejecutar en Supabase > SQL Editor. Idempotente.
-- Requiere 20261026_examenes.sql y 20261101_organizaciones.sql.
-- Cada documento entra sin resultados (los valores se anotan después, con save_document, en los exámenes que importan
-- para las tendencias). Deja UNA entrada en la bitácora por subida, no una por documento.
-- Mismas reglas que save_document: la persona o un admin de su organización; el archivo tiene que estar en la carpeta
-- de la persona. Texto de la bitácora: mantener en sincronía con bulkJournal() de assets/examenes.js.

create or replace function public.save_documents_bulk(p_patient uuid, p_docs jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := public.is_patient_admin(p_patient);
  v_n integer;
  v_d jsonb;
  v_date date;
  v_path text;
  v_id uuid;
  v_ids uuid[] := '{}';
begin
  if p_patient is null or not (v_admin or coalesce(p_patient = public.current_patient_id(), false)) then raise exception 'sin permiso'; end if;
  if p_docs is null or jsonb_typeof(p_docs) <> 'array' then raise exception 'lista de documentos inválida'; end if;
  v_n := jsonb_array_length(p_docs);
  if v_n < 1 or v_n > 50 then raise exception 'entre 1 y 50 documentos por vez'; end if;

  for v_d in select e from jsonb_array_elements(p_docs) as e loop
    v_date := (v_d->>'doc_date')::date;
    if v_date is null or v_date > current_date then raise exception 'fecha inválida'; end if;
    v_path := nullif(v_d->>'storage_path', '');
    if v_path is null or split_part(v_path, '/', 1) <> p_patient::text then raise exception 'ruta de archivo inválida'; end if;
    insert into public.documents (patient_id, doc_date, category, title, issuer, notes, storage_path, file_name, mime_type, size_bytes, created_by_kind)
    values (p_patient, v_date, v_d->>'category', btrim(v_d->>'title'), nullif(btrim(v_d->>'issuer'), ''), nullif(btrim(v_d->>'notes'), ''),
            v_path, v_d->>'file_name', v_d->>'mime_type', (v_d->>'size_bytes')::int, case when v_admin then 'admin' else 'paciente' end)
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;

  insert into public.journal_entries (patient_id, entry_date, kind, title, body, author_kind, scope)
  select p_patient, current_date, 'examen', 'Documentos subidos: ' || v_n,
         (select string_agg(c.lbl || ' ' || c.n, ' · ' order by c.ord)
            from (select case d2.category when 'laboratorio' then 'Laboratorio' when 'imagen' then 'Imagen' when 'informe' then 'Informe'
                                          when 'receta' then 'Receta' else 'Otro' end as lbl,
                         case d2.category when 'laboratorio' then 1 when 'imagen' then 2 when 'informe' then 3 when 'receta' then 4 else 5 end as ord,
                         count(*) as n
                  from public.documents d2 where d2.id = any (v_ids) group by d2.category) c)
         || '. Del ' || to_char(min(d.doc_date), 'DD-MM-YYYY')
         || case when max(d.doc_date) <> min(d.doc_date) then ' al ' || to_char(max(d.doc_date), 'DD-MM-YYYY') else '' end || '.',
         case when v_admin then 'admin' else 'paciente' end, 'examenes'
  from public.documents d where d.id = any (v_ids);
  return v_n;
end $$;
revoke all on function public.save_documents_bulk(uuid, jsonb) from public, anon;
grant execute on function public.save_documents_bulk(uuid, jsonb) to authenticated;
