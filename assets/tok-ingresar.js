// Acceso rápido para quien ya tiene cuenta (tok.html).
// "Ingresar" en el menú abre dos opciones (Mi bitácora / Panel del equipo) y recuerda la última usada en este navegador.
// Si hay sesión de Supabase guardada, el menú lo dice ("Continuar ...") y lleva directo, sin pasar por "Crear cuenta".
// No lee datos de la sesión: solo si existe la clave en localStorage. Núcleo puro exportado para Node (tests/tok-ingresar.test.mjs).
(function (root) {
  var APPS = {
    persona: { href: 'rueda_final.html', label: 'Mi bitácora', short: 'mi bitácora', sub: 'Personas y atletas' },
    profesional: { href: 'equipo.html', label: 'Panel del equipo', short: 'mi panel', sub: 'Profesionales' }
  };
  var KEY = 'tok_last_app';
  function appFor(href) {
    var h = String(href || '').split(/[?#]/)[0].split('/').pop();
    for (var k in APPS) if (APPS[k].href === h) return k;
    return null;
  }
  // Orden del menú (última usada primero) y texto del botón
  function menu(last, hasSession) {
    var order = APPS[last] ? [last].concat(Object.keys(APPS).filter(function (k) { return k !== last; })) : Object.keys(APPS);
    return {
      button: hasSession && APPS[last] ? 'Ir a ' + APPS[last].short : 'Ingresar',
      items: order.map(function (k, i) {
        return { key: k, href: APPS[k].href, label: APPS[k].label, sub: APPS[k].sub, recent: i === 0 && !!APPS[last] };
      })
    };
  }
  function hasSessionIn(storage) {
    try {
      for (var i = 0; i < storage.length; i++) { var k = storage.key(i); if (/^sb-.*-auth-token$/.test(k)) return true; }
    } catch (e) {}
    return false;
  }
  var core = { APPS: APPS, KEY: KEY, appFor: appFor, menu: menu, hasSessionIn: hasSessionIn };
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }
  root.TokIngresar = core;

  var ls = null; try { ls = window.localStorage; } catch (e) {}
  var get = function () { try { return ls && ls.getItem(KEY); } catch (e) { return null; } };
  var set = function (v) { try { ls && ls.setItem(KEY, v); } catch (e) {} };

  // Cualquier enlace a una de las apps recuerda la elección
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('a[href]');
    var k = a && appFor(a.getAttribute('href'));
    if (k) set(k);
  });

  var drop = document.querySelector('[data-ingresar]');
  if (!drop) return;
  var btn = drop.querySelector('button'), list = drop.querySelector('.nav-drop-menu');
  var m = menu(get(), ls ? hasSessionIn(ls) : false);
  btn.textContent = m.button;
  list.innerHTML = m.items.map(function (it) {
    return '<a href="' + it.href + '"><b>' + it.label + (it.recent ? ' <i>último usado</i>' : '') + '</b><span>' + it.sub + '</span></a>';
  }).join('');
  function close() { drop.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); }
  btn.addEventListener('click', function (ev) {
    ev.stopPropagation();
    var open = drop.classList.toggle('open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  document.addEventListener('click', function (ev) { if (!drop.contains(ev.target)) close(); });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') close(); });
})(typeof window !== 'undefined' ? window : globalThis);
