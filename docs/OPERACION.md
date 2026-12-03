# Operación: pruebas, Supabase y git en este PC

Movido desde CLAUDE.md el 01-12-2026. Ese mismo día se confirmó que el PC ya tiene Node (v26) y `gh` (sesión de ddiegodiaz-sizigia). Si se instala la CLI de Supabase, actualizar aquí.

## Pruebas
Todas las pruebas: `node --test tests/` (22 archivos, todos pasan el 01-12). Una sola: `node tests/<modulo>.test.mjs`. Ojo: `node tests/*.test.mjs` corre solo el primer archivo (los demás quedan como argumentos).
- Servidor local para el navegador integrado: `preview_start` con `sitio-node` (`.claude/launch.json`, puerto 8770, Node sin dependencias). Los `sitio-*` con PowerShell apuntan a scratchpads de sesiones viejas.
- `supabase/tests/roles_rls.test.mjs` corre Postgres en memoria y necesita PGlite: `npm i --no-save @electric-sql/pglite` y después `node supabase/tests/roles_rls.test.mjs` (igual `invitacion.test.mjs`, `limites_plan.test.mjs`, `programas.test.mjs`, `chat.test.mjs`, `transcripts.test.mjs`, `directorio.test.mjs` y `ciclo.test.mjs`). Por eso `node --test` sin carpeta la marca como fallida.

Método anterior, sin Node (por si se corre en otro PC): las pruebas se corren en Edge headless con un perfil aparte (`--user-data-dir`), cargando el módulo con `module={exports:{}}`, un shim de `assert` y uno de `require` (panel-coach usa semaforo y registro-comun). Edge solo entrega `--dump-dom` con `Start-Process -RedirectStandardOutput`. Para ver páginas en el navegador integrado hace falta un servidor local (sin Node: un `HttpListener` de PowerShell). Si se instala Node, basta `node tests/*.test.mjs`. Más rápido: con el servidor local abierto en el navegador integrado, correr todas las pruebas desde la herramienta de JavaScript (XHR síncrono para `require` y `readFileSync`, `new Function` con `module`, quitar las líneas `import` y reemplazar `import.meta.url` por la URL del test).
- Probar en navegador: la demo es `rueda_final.html?demo=1` (sin red, usa semilla). Para probar sin Supabase, stub de `window.supabase.createClient`.

- (02-12) No reescribir archivos con `Get-Content -Raw` + `Set-Content` en PowerShell 5.1: lee UTF-8 como ANSI y rompe los acentos (ñ → Ã±). Usar las herramientas de edición, o `[IO.File]::ReadAllText` / `WriteAllText`, que mantienen UTF-8.
- El navegador integrado no siempre puede abrir `sitio-node` si otra sesión ya usa el puerto: `navigate` a `http://localhost:<puerto>` sirve igual, porque todos sirven esta misma carpeta.

## Cómo trabajar con git aquí
Si hay `.git/*.lock` huérfanos, renombrarlos a `.git/stale-*`. Commits con autor Diego Díaz.
Diego prefiere que Claude haga todo: aplicar la migración en Supabase (SQL Editor en el navegador integrado, con prueba en transacción que se deshace), commit, `git push` y crear el PR con `gh pr create --base main` (ya no por el navegador). El merge a `main` lo aprueba Diego (publica en producción). Después: verificar en `sizigialab.cl/rueda_final.html?demo=1`.
Las migraciones se aplican a mano en Supabase > SQL Editor (no hay CLI de Supabase).
SQL Editor: escribir el SQL en una sola línea, sin comentarios y sin barras invertidas (el editor autocompleta al presionar Enter y el teclado simulado altera `\`); verificar el largo leyendo el modelo de Monaco antes de Run.
Más rápido: cargar el SQL con `monaco.editor.getModels()[0].setValue(...)` desde la herramienta de JavaScript del navegador (Ctrl+V no funciona). Para una migración larga: push de la rama y `fetch('https://raw.githubusercontent.com/ddiegodiaz-sizigia/sobi-sizigialab-web/<commit>/supabase/migrations/<archivo>')` desde la pestaña de Supabase (el repo es público; localhost está bloqueado), comparando el largo con el archivo. Prueba en transacción: un bloque `do` que termina en `raise exception` con los resultados se deshace solo; después, contar que no quedan filas de prueba.
(02-12) Si `getModels()[0]` no es el editor visible, usar `monaco.editor.getEditors()[0].setValue(...)` y clic en Run desde JS. Con el panel del navegador oculto, la grilla de resultados no se dibuja y las capturas quedan pegadas: leer siempre el resultado como texto de un `raise exception` en `document.body.innerText`. Una migración con `drop function` abre el aviso "Potential issue detected": clic en el botón "Run query". Migración y prueba se pueden correr juntas (migración + bloque `do` que termina en error): todo se deshace, incluida la migración.

## Worker de Cloudflare (02-12)
El sitio ya no es solo archivos: `wrangler.jsonc` tiene `main: worker/index.mjs` (ruta `/api/chat`) y `npm install` trae `@anthropic-ai/sdk`. Para probar el empaquetado sin publicar: `npx wrangler deploy --dry-run --outdir <carpeta temporal>`. Los secretos (`ANTHROPIC_API_KEY`) se cargan en el panel de Cloudflare, sobreviven a cada deploy y nunca van al repo (el repo es público). `node_modules/` está en `.gitignore`.
