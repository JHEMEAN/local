// Modo escáner del celular: elegir local → foto (cámara nativa) → recorte con jscanify → revisión de calidad → envío al PC.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const token = new URLSearchParams(location.search).get('t') || '';
  const LADO_MAX = 1500;      // lado mayor de la imagen enviada (el PC hace una versión liviana para ahorrar tokens)
  const LADO_PROCESO = 1600;  // tamaño de trabajo para detectar la hoja

  const estado = { local: null, foto: null, esquinas: null, enviadas: [], blob: null };
  const guardarPref = (k, v) => { try { localStorage.setItem('pf-' + k, v); } catch (e) { /* sin almacenamiento */ } };
  const leerPref = (k) => { try { return localStorage.getItem('pf-' + k); } catch (e) { return null; } };
  const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  function toast(texto, tipo = '', ms = 3200) {
    const t = $('toast');
    t.textContent = texto; t.className = 'toast ' + tipo; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms);
  }
  function cargando(si, texto) { $('cargando').hidden = !si; if (texto) $('cargando-txt').textContent = texto; }
  function paso(id) { for (const p of document.querySelectorAll('.paso')) p.hidden = p.id !== id; window.scrollTo(0, 0); }

  // ---------- OpenCV (se carga en segundo plano: ~9 MB desde el PC) ----------
  let cvListo = null;
  function cargarOpenCV() {
    if (cvListo) return cvListo;
    cvListo = new Promise((ok, mal) => {
      const s = document.createElement('script');
      s.src = '/vendor/opencv.js';
      s.async = true;
      s.onload = () => {
        const esperar = () => {
          // Ojo: el módulo de OpenCV es "thenable"; resolver la promesa con él causa un ciclo infinito. Se resuelve con true.
          if (window.cv && window.cv.Mat) return ok(true);
          if (window.cv && typeof window.cv.then === 'function') return window.cv.then((mod) => { delete mod.then; window.cv = mod; ok(true); });
          if (window.cv) { window.cv.onRuntimeInitialized = () => ok(true); return; }
          setTimeout(esperar, 100);
        };
        esperar();
      };
      s.onerror = () => mal(new Error('No se pudo cargar el detector de bordes'));
      document.head.append(s);
    });
    return cvListo;
  }

  // ---------- inicio ----------
  async function iniciar() {
    $('fecha').value = hoy();
    try {
      const r = await fetch('/api/movil/info?t=' + encodeURIComponent(token));
      const info = await r.json();
      if (!r.ok) throw new Error(info.error || 'Error');
      $('fecha').value = info.hoy;
      const previo = leerPref('local');
      $('locales').replaceChildren(...info.locales.map((l) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'local'; b.textContent = l.nombre; b.dataset.id = l.id;
        b.onclick = () => elegirLocal(l.id);
        return b;
      }));
      if (previo && info.locales.some((l) => l.id === previo)) elegirLocal(previo);
      $('estado').className = 'estado ok';
    } catch (e) {
      $('estado').className = 'estado mal';
      toast(e.message || 'No hay conexión con el PC. Revisa que estén en la misma red.', 'error', 8000);
    }
    cargarOpenCV().catch(() => {});
    conectarWS();
  }
  function elegirLocal(id) {
    estado.local = id; guardarPref('local', id);
    for (const b of document.querySelectorAll('.local')) b.classList.toggle('activo', b.dataset.id === id);
  }

  // ---------- foto ----------
  for (const id of ['foto-camara', 'foto-galeria']) {
    $(id).addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      if (!estado.local) { toast('Primero elige el local de la hoja.', 'error'); return; }
      await abrirFoto(f);
    });
  }

  async function abrirFoto(archivo) {
    cargando(true, 'Abriendo la foto…');
    try {
      const img = await cargarImagen(archivo);
      const esc = Math.min(1, LADO_PROCESO / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * esc); c.height = Math.round(img.height * esc);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      estado.foto = c;
      const v = $('vista');
      v.width = c.width; v.height = c.height;
      v.getContext('2d').drawImage(c, 0, 0);
      estado.esquinas = esquinasPorDefecto(c);
      try {
        cargando(true, 'Buscando los bordes de la hoja…');
        await Promise.race([cargarOpenCV(), new Promise((_, mal) => setTimeout(() => mal(new Error('tiempo')), 25000))]);
        const det = detectar(c);
        if (det) { estado.esquinas = det; $('ayuda-recorte').textContent = 'Se detectó la hoja. Ajusta las esquinas amarillas si hace falta.'; }
        else $('ayuda-recorte').textContent = 'No se encontró la hoja automáticamente. Arrastra las esquinas amarillas.';
      } catch (e) {
        $('ayuda-recorte').textContent = 'El detector de bordes no está disponible. Ajusta las esquinas o envía la foto sin recortar.';
      }
      dibujarMarco();
      paso('paso-recorte');
    } catch (e) {
      toast('No se pudo abrir la foto: ' + e.message, 'error');
    } finally { cargando(false); }
  }

  function cargarImagen(archivo) {
    return new Promise((ok, mal) => {
      const url = URL.createObjectURL(archivo);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); ok(img); };
      img.onerror = () => mal(new Error('formato no compatible'));
      img.src = url;
    });
  }

  function esquinasPorDefecto(c) {
    const m = 0.06;
    return { topLeftCorner: { x: c.width * m, y: c.height * m }, topRightCorner: { x: c.width * (1 - m), y: c.height * m }, bottomLeftCorner: { x: c.width * m, y: c.height * (1 - m) }, bottomRightCorner: { x: c.width * (1 - m), y: c.height * (1 - m) } };
  }

  function detectar(c) {
    const scanner = new window.jscanify();
    const mat = window.cv.imread(c);
    try {
      const contorno = scanner.findPaperContour(mat);
      if (!contorno) return null;
      const e = scanner.getCornerPoints(contorno, mat);
      contorno.delete && contorno.delete();
      const ok = ['topLeftCorner', 'topRightCorner', 'bottomLeftCorner', 'bottomRightCorner'].every((k) => e[k] && isFinite(e[k].x));
      if (!ok) return null;
      // descarta detecciones muy pequeñas (menos del 20% de la foto)
      const area = Math.abs(poligonoArea([e.topLeftCorner, e.topRightCorner, e.bottomRightCorner, e.bottomLeftCorner]));
      if (area < c.width * c.height * 0.2) return null;
      return e;
    } finally { mat.delete(); }
  }
  function poligonoArea(p) { let a = 0; for (let i = 0; i < p.length; i++) { const j = (i + 1) % p.length; a += p[i].x * p[j].y - p[j].x * p[i].y; } return a / 2; }

  // ---------- marco con esquinas arrastrables ----------
  const ORDEN = ['topLeftCorner', 'topRightCorner', 'bottomRightCorner', 'bottomLeftCorner'];
  function dibujarMarco() {
    const svg = $('marco');
    const c = estado.foto;
    svg.setAttribute('viewBox', `0 0 ${c.width} ${c.height}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    const e = estado.esquinas;
    const r = Math.max(c.width, c.height) * 0.022;
    svg.innerHTML = `<polygon points="${ORDEN.map((k) => `${e[k].x},${e[k].y}`).join(' ')}"/>` +
      ORDEN.map((k) => `<circle data-k="${k}" cx="${e[k].x}" cy="${e[k].y}" r="${r}"/>`).join('');
  }
  (function arrastre() {
    const svg = $('marco');
    let activa = null;
    const punto = (ev) => {
      const b = svg.getBoundingClientRect();
      const t = ev.touches ? ev.touches[0] : ev;
      return { x: ((t.clientX - b.left) / b.width) * estado.foto.width, y: ((t.clientY - b.top) / b.height) * estado.foto.height };
    };
    const inicio = (ev) => {
      if (!estado.foto) return;
      const p = punto(ev);
      let mejor = null, d = Infinity;
      for (const k of ORDEN) { const q = estado.esquinas[k]; const dd = Math.hypot(q.x - p.x, q.y - p.y); if (dd < d) { d = dd; mejor = k; } }
      if (d < Math.max(estado.foto.width, estado.foto.height) * 0.15) { activa = mejor; ev.preventDefault(); }
    };
    const mover = (ev) => {
      if (!activa) return;
      ev.preventDefault();
      const p = punto(ev);
      estado.esquinas[activa] = { x: Math.max(0, Math.min(estado.foto.width, p.x)), y: Math.max(0, Math.min(estado.foto.height, p.y)) };
      dibujarMarco();
    };
    const fin = () => { activa = null; };
    svg.addEventListener('pointerdown', (ev) => { inicio(ev); if (activa) svg.setPointerCapture(ev.pointerId); });
    svg.addEventListener('pointermove', mover);
    svg.addEventListener('pointerup', fin);
    svg.addEventListener('pointercancel', fin);
  })();

  // ---------- recorte, calidad y compresión ----------
  $('btn-repetir').onclick = () => paso('paso-inicio');
  $('btn-otra').onclick = () => paso('paso-inicio');
  $('btn-completa').onclick = () => preparar(estado.foto);
  $('btn-recortar').onclick = () => {
    const e = estado.esquinas;
    if (!window.cv || !window.cv.Mat) return preparar(recortarSimple(estado.foto, e));
    cargando(true, 'Enderezando la hoja…');
    setTimeout(() => {
      try {
        const ancho = Math.round(Math.max(dist(e.topLeftCorner, e.topRightCorner), dist(e.bottomLeftCorner, e.bottomRightCorner)));
        const alto = Math.round(Math.max(dist(e.topLeftCorner, e.bottomLeftCorner), dist(e.topRightCorner, e.bottomRightCorner)));
        const res = new window.jscanify().extractPaper(estado.foto, ancho, alto, e);
        preparar(res || estado.foto);
      } catch (er) { toast('No se pudo enderezar: se envía sin recortar.', 'error'); preparar(estado.foto); }
      finally { cargando(false); }
    }, 30);
  };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function recortarSimple(c, e) {
    const xs = ORDEN.map((k) => e[k].x), ys = ORDEN.map((k) => e[k].y);
    const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
    const r = document.createElement('canvas'); r.width = w; r.height = h;
    r.getContext('2d').drawImage(c, x, y, w, h, 0, 0, w, h);
    return r;
  }

  let base = null;
  function preparar(origen) {
    base = origen;
    $('gris').checked = leerPref('gris') === '1';
    pintarFinal();
    const alertas = calidad(origen);
    $('alertas').replaceChildren(...alertas.map((t) => { const d = document.createElement('div'); d.className = 'alerta'; d.textContent = t; return d; }));
    paso('paso-enviar');
  }
  $('gris').onchange = () => { guardarPref('gris', $('gris').checked ? '1' : '0'); pintarFinal(); };

  function pintarFinal() {
    const esc = Math.min(1, LADO_MAX / Math.max(base.width, base.height));
    const f = $('final');
    f.width = Math.round(base.width * esc); f.height = Math.round(base.height * esc);
    const ctx = f.getContext('2d');
    ctx.filter = $('gris').checked ? 'grayscale(1) contrast(1.15)' : 'none';
    ctx.drawImage(base, 0, 0, f.width, f.height);
    ctx.filter = 'none';
  }

  /** Aviso de foto oscura o borrosa (brillo medio y varianza del laplaciano). */
  function calidad(c) {
    const esc = Math.min(1, 480 / Math.max(c.width, c.height));
    const w = Math.max(8, Math.round(c.width * esc)), h = Math.max(8, Math.round(c.height * esc));
    const t = document.createElement('canvas'); t.width = w; t.height = h;
    const ctx = t.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(c, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    const g = new Float32Array(w * h);
    let suma = 0;
    for (let i = 0; i < w * h; i++) { const v = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]; g[i] = v; suma += v; }
    const brillo = suma / (w * h);
    let m = 0, m2 = 0, n = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = g[i - w] + g[i + w] + g[i - 1] + g[i + 1] - 4 * g[i];
      m += l; m2 += l * l; n++;
    }
    const varianza = m2 / n - (m / n) ** 2;
    const avisos = [];
    if (brillo < 85) avisos.push('La foto se ve oscura. Si cuesta leerla, tómala con más luz.');
    if (varianza < 45) avisos.push('La foto se ve borrosa. Sostén el celular quieto y toca la pantalla para enfocar.');
    return avisos;
  }

  // ---------- envío ----------
  /** Convierte el lienzo final en JPEG. Algunos celulares devuelven null en toBlob: se usa toDataURL como respaldo. */
  function lienzoAJpeg(c) {
    return new Promise((ok) => {
      try {
        c.toBlob((bl) => {
          if (bl && bl.size) return ok(bl);
          try {
            const url = c.toDataURL('image/jpeg', 0.8);
            const bin = atob(url.split(',')[1]);
            const arr = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
            ok(new Blob([arr], { type: 'image/jpeg' }));
          } catch (e) { ok(null); }
        }, 'image/jpeg', 0.8);
      } catch (e) { ok(null); }
    });
  }

  let pendiente = null; // foto lista que no se pudo enviar (para reintentar sin tomarla otra vez)
  async function enviar(blob, local, fecha) {
    const ctrl = new AbortController();
    const espera = setTimeout(() => ctrl.abort(), 60000);
    try {
      const r = await fetch('/api/movil/escaneo?t=' + encodeURIComponent(token), {
        method: 'POST', body: blob, signal: ctrl.signal,
        headers: { 'content-type': 'image/jpeg', 'x-local': local, 'x-fecha': fecha },
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`${d.error || 'el PC respondió con un error'} (código ${r.status})`);
      return d;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('el PC tardó demasiado en responder (más de 60 segundos)');
      if (e instanceof TypeError) throw new Error('no hay conexión con el PC. Revisa que el celular siga en la misma red y que la app esté abierta en el PC');
      throw e;
    } finally { clearTimeout(espera); }
  }

  $('btn-enviar').onclick = async () => {
    const b = $('btn-enviar');
    b.disabled = true;
    cargando(true, 'Enviando al PC…');
    try {
      const blob = pendiente ? pendiente.blob : await lienzoAJpeg($('final'));
      if (!blob || !blob.size) throw new Error('el celular no pudo preparar la imagen. Prueba "Tomar otra" o activa "Blanco y negro"');
      const local = pendiente ? pendiente.local : estado.local;
      const fecha = pendiente ? pendiente.fecha : ($('fecha').value || hoy());
      pendiente = { blob, local, fecha };
      const d = await enviar(blob, local, fecha);
      pendiente = null;
      b.textContent = 'Enviar al PC';
      const nombre = (document.querySelector(`.local[data-id="${local}"]`) || {}).textContent || '';
      estado.enviadas.unshift({ id: d.id, nombre, estado: 'pendiente', kb: Math.round(blob.size / 1024) });
      pintarEnviadas();
      toast('Enviada. El PC la está leyendo.', 'ok');
      paso('paso-inicio');
    } catch (e) {
      b.textContent = 'Reintentar envío';
      toast('No se pudo enviar: ' + e.message + '.', 'error', 12000);
    } finally { b.disabled = false; cargando(false); }
  };
  $('btn-otra').addEventListener('click', () => { pendiente = null; $('btn-enviar').textContent = 'Enviar al PC'; });

  const TEXTOS = { pendiente: 'En cola', leyendo: 'Leyendo…', listo: 'Lista en el PC', error: 'Error al leer', sin_conexion: 'Esperando internet', sin_clave: 'En cola (falta clave)' };
  function pintarEnviadas() {
    $('enviadas').hidden = !estado.enviadas.length;
    $('lista-enviadas').replaceChildren(...estado.enviadas.map((e) => {
      const li = document.createElement('li');
      const a = document.createElement('span'); a.textContent = `${e.nombre} · ${e.kb} KB`;
      const s = document.createElement('span'); s.className = 'e ' + e.estado; s.textContent = TEXTOS[e.estado] || e.estado;
      li.append(a, s);
      return li;
    }));
  }

  function conectarWS() {
    let ws;
    try { ws = new WebSocket(`ws://${location.host}/ws?t=${encodeURIComponent(token)}`); } catch (e) { return; }
    ws.onopen = () => { $('estado').className = 'estado ok'; };
    ws.onclose = () => { $('estado').className = 'estado mal'; setTimeout(conectarWS, 3000); };
    ws.onmessage = (m) => {
      const { tipo, datos } = JSON.parse(m.data);
      if (tipo !== 'escaneo') return;
      const e = estado.enviadas.find((x) => x.id === datos.id);
      if (e) { e.estado = datos.estado; pintarEnviadas(); }
    };
  }

  iniciar();
})();
