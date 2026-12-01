/* Plan base de la puerta 2 ("Empiezo por mi cuenta").
   buildStarterPlan(answers) → 1 hábito por cada uno de los 2 pilares más bajos, 4 semanas.
   Sin pilares (no aceptó el consentimiento o los saltó): plan según el objetivo 1.
   Textos, anclas y reglas: propuestas del doc "Tok: lo que necesitamos de Manuel" (PROVISORIAS hasta que Manuel valide).
   PROGRAMS: enchufe para los 3 programas base firmados por Manuel (vacío por ahora). */
(function (root) {
  var VERSION = 'plan-v0-borrador';
  var WEEKS = 4;
  var SIGNED_BY = 'Dr. Manuel Acuña';
  var DISCLAIMER = 'Esto es educación y hábitos, no una indicación médica. Si tienes una condición de salud, consúltalo con tu médico.';

  // short: lo que se marca en el registro diario (máx. 40 caracteres, límite de set_log_settings).
  var PILLARS = [
    { id: 'sueno', label: 'Sueño', q: '¿Cómo estás hoy en tu sueño?',
      lo: 'Duermo menos de 6 h o a horas muy distintas, y despierto cansado', hi: 'Duermo 7 a 9 h con horario estable y despierto descansado',
      habit: 'Despertar a la misma hora todos los días y salir 10 min a la luz natural en la mañana', short: 'Misma hora al despertar y luz AM', meta: 'Todos los días' },
    { id: 'movimiento', label: 'Movimiento', q: '¿Cómo estás hoy en movimiento?',
      lo: 'Paso casi todo el día sentado y no hago ejercicio', hi: 'Me muevo todos los días y hago fuerza y cardio cada semana',
      habit: 'Caminar 20 min al día y levantarte un par de minutos por cada hora sentado', short: 'Caminar 20 min y pausas activas', meta: 'Todos los días' },
    { id: 'nutricion', label: 'Nutrición', q: '¿Cómo estás hoy en tu alimentación?',
      lo: 'Como sobre todo ultraprocesados y a deshoras', hi: 'Como comida real casi siempre, con proteína en cada comida',
      habit: 'Proteína en cada comida, y ultraprocesados solo como excepción', short: 'Proteína en cada comida', meta: 'Todos los días' },
    { id: 'estres', label: 'Estrés y recuperación', q: '¿Cómo estás hoy en estrés y recuperación?',
      lo: 'Vivo tenso y no logro recuperarme', hi: 'Tengo presión, pero me recupero y tengo pausas reales',
      habit: 'Una pausa de recuperación de 10 min al día (NSDR o respiración guiada)', short: 'Pausa de 10 min (NSDR o respiración)', meta: 'Todos los días' },
    { id: 'relaciones', label: 'Relaciones', q: '¿Cómo estás hoy en tus relaciones?',
      lo: 'Me siento solo y no tengo con quién hablar de cómo estoy', hi: 'Tengo vínculos cercanos y los veo seguido',
      habit: 'Un encuentro presencial a la semana con alguien de confianza', short: 'Encuentro con alguien de confianza', meta: '1 vez a la semana' },
    { id: 'sustancias', label: 'Sustancias', q: '¿Cómo estás hoy con el alcohol, el tabaco y la cafeína?',
      lo: 'El alcohol, el tabaco o la cafeína me están pasando la cuenta', hi: 'Consumo poco o nada, y lo decido informado',
      habit: 'Al menos 3 días sin alcohol a la semana, y cafeína solo antes de las 14:00', short: 'Sin alcohol y café antes de 14 h', meta: '3 días o más a la semana' }
  ];

  // Objetivo → pilares que trabaja, en orden. Sirve para desempatar y para el plan sin pilares.
  var GOALS = [
    { id: 'dormir', label: 'Dormir mejor', pillars: ['sueno', 'estres'] },
    { id: 'energia', label: 'Tener más energía', pillars: ['sueno', 'movimiento'] },
    { id: 'grasa', label: 'Bajar grasa', pillars: ['nutricion', 'movimiento'] },
    { id: 'fuerza', label: 'Ganar fuerza o músculo', pillars: ['movimiento', 'nutricion'] },
    { id: 'estres', label: 'Manejar el estrés', pillars: ['estres', 'sueno'] },
    { id: 'deporte', label: 'Rendir mejor en mi deporte', pillars: ['movimiento', 'sueno'] },
    { id: 'envejecer', label: 'Envejecer mejor (40+)', pillars: ['movimiento', 'nutricion'] },
    { id: 'examen', label: 'Entender un examen alterado', pillars: ['nutricion', 'movimiento'], refer: true }
  ];

  var PROGRAMS = []; // { id, title, by, weeks, forGoals: [...], forPillars: [...] } — después

  function pillar(id) { for (var i = 0; i < PILLARS.length; i++) if (PILLARS[i].id === id) return PILLARS[i]; return null; }
  function goal(id) { for (var i = 0; i < GOALS.length; i++) if (GOALS[i].id === id) return GOALS[i]; return null; }
  function score(v) { return typeof v === 'number' && v >= 1 && v <= 5 && Math.floor(v) === v ? v : null; }

  // Orden de prioridad de los pilares según los objetivos (objetivo 1 primero).
  function goalOrder(goals) {
    var out = [];
    (goals || []).forEach(function (g) { var G = goal(g); if (G) G.pillars.forEach(function (p) { if (out.indexOf(p) < 0) out.push(p); }); });
    return out;
  }
  function rank(id, order) { var i = order.indexOf(id); return i < 0 ? 100 + PILLARS.indexOf(pillar(id)) : i; }

  function item(id, s) {
    var P = pillar(id);
    return { pillar: id, label: P.label, score: s == null ? null : s, habit: P.habit, short: P.short, meta: P.meta };
  }

  function buildStarterPlan(a) {
    a = a || {};
    var goals = (a.goals || []).filter(function (g) { return !!goal(g); }).slice(0, 3);
    var px = a.pillars || {};
    var order = goalOrder(goals);
    var answered = PILLARS.map(function (P) { return { id: P.id, s: score(px[P.id]) }; }).filter(function (x) { return x.s != null; });
    var mode, focus;
    if (answered.length >= 2) {
      answered.sort(function (x, y) { return x.s - y.s || rank(x.id, order) - rank(y.id, order); });
      if (answered[0].s >= 4) { mode = 'mantencion'; focus = [answered[0]]; }
      else { mode = 'pilares'; focus = answered.slice(0, 2); }
      focus = focus.map(function (x) { return item(x.id, x.s); });
    } else {
      mode = 'objetivo';
      var ids = order.length ? order.slice(0, 2) : ['sueno', 'movimiento'];
      focus = ids.map(function (id) { return item(id, score(px[id])); });
    }
    var refer = score(px.sueno) === 1 || score(px.estres) === 1 || goals.some(function (g) { return goal(g).refer; });
    return { version: VERSION, mode: mode, weeks: WEEKS, goals: goals, focus: focus, refer: refer, signedBy: SIGNED_BY, disclaimer: DISCLAIMER, program: null };
  }

  // "sueño y movimiento"; si un nombre ya lleva "y": "sueño, y estrés y recuperación".
  function joinNames(names) {
    names = names.map(function (n) { return n.toLowerCase(); });
    if (names.length < 2) return names.join('');
    return names[0] + (names.some(function (n) { return / y /.test(n); }) ? ', y ' : ' y ') + names[1];
  }

  function intro(plan) {
    var names = plan.focus.map(function (f) { return f.label; });
    if (plan.mode === 'mantencion') return 'Vas bien en todo. El plan es sostener lo que ya haces, partiendo por ' + names[0].toLowerCase() + '.';
    if (plan.mode === 'objetivo') {
      var g = plan.goals.length ? goal(plan.goals[0]).label.toLowerCase() : 'tu punto de partida';
      return 'Partimos por lo que más quieres: ' + g + '. Para eso trabajamos ' + joinNames(names) + '.';
    }
    return 'Partimos por tus 2 pilares más bajos: ' + joinNames(names) + '.';
  }

  var api = { VERSION: VERSION, WEEKS: WEEKS, SIGNED_BY: SIGNED_BY, DISCLAIMER: DISCLAIMER, PILLARS: PILLARS, GOALS: GOALS, PROGRAMS: PROGRAMS,
    pillar: pillar, goal: goal, joinNames: joinNames, goalOrder: goalOrder, buildStarterPlan: buildStarterPlan, intro: intro };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TokPlan = api;
})(typeof window !== 'undefined' ? window : this);
