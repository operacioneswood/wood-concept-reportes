// js/permisos.js — Quién ve las pestañas de Diseño.
// Proyectos, Muestras, Acabados por definir, Cronograma de fábrica (y 🔔 Actualizaciones) las ve todo el que tiene acceso. Las demás pestañas y los
// reportes guardados, solo el administrador y quien tenga el permiso "reportes" (👥 Personas).
(function () {
  if (typeof VistaProyectos === 'undefined') return;
  var V = VistaProyectos;
  var st = document.createElement('style');
  st.textContent = 'body:not(.ve-reportes) .nav-btn[data-screen]:not([data-screen="proyectos"]):not([data-screen="muestras"]):not([data-screen="acabados"]):not([data-screen="cronofab"]), body:not(.ve-reportes) #nav-saved { display: none !important; }';
  document.head.appendChild(st);
  function ve() { return !!(V.yo && (V.yo.es_admin || (V.yo.permisos || {}).reportes)); }
  function pintar() { document.body.classList.toggle('ve-reportes', ve()); }
  var cargarUsuario = V._cargarUsuario;
  V._cargarUsuario = async function () { var ok = await cargarUsuario.apply(this, arguments); pintar(); return ok; };
  var pantallaEntrar = V._pantallaEntrar;
  V._pantallaEntrar = function () { pintar(); return pantallaEntrar.apply(this, arguments); };
  if (typeof App !== 'undefined') {
    var mostrar = App._showScreen;
    App._showScreen = function (id) { if (id !== 'proyectos' && id !== 'muestras' && id !== 'acabados' && id !== 'cronofab' && !ve()) return; return mostrar.call(this, id); };
  }
})();
