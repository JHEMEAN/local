// Configuración: clave de la API, locales y grupos, precios por local, caja y respaldo.
import { poner, el, icono, api, aviso, confirmar, leerNumero, numero, pesos, clonar } from './util.js';

let localPrecios = null;

export async function mostrar(v, app) {
  const cfg = clonar(await app.cargarConfig());
  app.estado = await api('/estado');
  localPrecios = localPrecios && cfg.precios[localPrecios] ? localPrecios : cfg.locales[0].id;
  let sucio = false;
  const marcar = () => { sucio = true; barra.classList.add('visible'); };

  const guardar = async () => {
    try {
      app.config = await api('/config', { method: 'PUT', body: cfg });
      sucio = false; barra.classList.remove('visible');
      aviso('Configuración guardada. Las cuentas nuevas usan estos precios.', 'ok');
      await app.guardarPendientes();
      if (!app.hayRevisionPendiente()) app.dia = null; // se recarga con la configuración nueva sin perder nada
    } catch (e) { aviso('No se pudo guardar: ' + e.message, 'error'); }
  };
  const barra = el('div.barra-guardar', el('span', 'Hay cambios sin guardar'), el('button.btn.btn-rojo', { type: 'button', onclick: guardar }, icono('guardar'), 'Guardar configuración'));

  const num = (obj, campo, opciones = {}) => el('input.c.pesos', {
    type: 'text', inputmode: 'decimal', value: obj[campo] == null ? '' : numero(obj[campo]), placeholder: opciones.placeholder || '', 'aria-label': opciones.etiqueta || campo,
    oninput: (e) => { const x = leerNumero(e.target.value); if (!Number.isNaN(x)) { obj[campo] = x; marcar(); } },
    onblur: (e) => { e.target.value = obj[campo] == null ? '' : numero(obj[campo]); },
  });
  const txt = (obj, campo, etiqueta) => el('input.c.texto', { type: 'text', value: obj[campo] || '', 'aria-label': etiqueta || campo, oninput: (e) => { obj[campo] = e.target.value; marcar(); } });

  const redibujar = () => { const y = window.scrollY; dibujar(); window.scrollTo(0, y); };

  function dibujar() {
    const precios = cfg.precios[localPrecios] || (cfg.precios[localPrecios] = { pollos: [], adicionales: [], partido: [], cobroPartido: 4000, costoPollo: null });
    const localSel = cfg.locales.find((l) => l.id === localPrecios);
    poner(v, el('div.pagina.config',
      el('div.pagina-cab', el('div', el('h1', 'Configuración'), el('p.ayuda', 'Los cambios de precios se aplican a las cuentas nuevas. En cada cuenta del día también se pueden cambiar los precios.'))),

      el('section.tarjeta',
        el('div.tarjeta-cab', el('h2', 'Lectura de fotos con IA')),
        app.estado.clave
          ? el('p.estado-ok', icono('check'), `Clave configurada (termina en …${app.estado.claveFin}). Modelo: ${app.estado.modelo}.`)
          : el('p.alerta-caja', icono('candado'), 'Falta la clave de la API de Claude. Sin ella las fotos quedan en cola; las cuentas se pueden llenar a mano.'),
        el('form.fila-acciones', { onsubmit: async (e) => {
          e.preventDefault();
          const inp = e.target.querySelector('input');
          try { await api('/clave', { method: 'POST', body: { clave: inp.value } }); aviso('Clave guardada en el PC. Se procesan las fotos en cola.', 'ok'); mostrar(v, app); } catch (er) { aviso(er.message, 'error'); }
        } }, el('input.c.texto', { type: 'password', placeholder: 'sk-ant-…', autocomplete: 'off', 'aria-label': 'Clave de la API' }), el('button.btn', { type: 'submit' }, icono('candado'), app.estado.clave ? 'Cambiar clave' : 'Guardar clave')),
        app.estado.clave ? el('div.fila-acciones', el('button.btn', { type: 'button', onclick: async (ev) => {
          const b = ev.currentTarget; b.disabled = true;
          try { const r = await api('/clave/probar', { method: 'POST' }); aviso(`La clave funciona con ${r.modelo}. El prompt fijo ocupa ${r.tokensPrompt} tokens.`, 'ok', { duracion: 7000 }); }
          catch (er) { aviso(er.message, 'error', { duracion: 9000 }); }
          finally { b.disabled = false; }
        } }, icono('check'), 'Probar clave'), el('span.ayuda', 'Verifica la clave y el modelo sin gastar saldo.')) : null,
        el('label.campo', el('span.etq', 'Modo de lectura'),
          el('select', { onchange: (e) => { cfg.lecturaIA = e.target.value; marcar(); } },
            el('option', { value: 'economico', selected: (cfg.lecturaIA || 'economico') === 'economico' }, 'Económico (recomendado): primero una lectura liviana; si quedan dudas, se relee completa'),
            el('option', { value: 'completo', selected: cfg.lecturaIA === 'completo' }, 'Siempre calidad completa (gasta más tokens)'))),
        el('p.ayuda', 'La clave se guarda solo en este PC (archivo .env) y nunca se envía al celular.')),

      el('section.tarjeta',
        el('div.tarjeta-cab', el('h2', 'Locales y grupos')),
        el('div.tabla-scroll', el('table.datos.editable',
          el('thead', el('tr', ['Local', 'Color', 'Tipo', 'Grupo', 'Le envía a', 'Lleva toda la sobra a', 'Retoma "sobró ayer"', 'Activo'].map((h) => el('th', h)))),
          el('tbody', cfg.locales.map((l) => el('tr',
            el('td', txt(l, 'nombre', 'Nombre del local')),
            el('td', el('input.color', { type: 'color', value: l.color || '#ffffff', 'aria-label': `Color de fondo de ${l.nombre}`, title: 'Color de fondo de la pestaña', oninput: (e) => { l.color = e.target.value; marcar(); } })),
            el('td', el('select', { onchange: (e) => { l.tipo = e.target.value; marcar(); redibujar(); } },
              [['principal', 'Pollo · principal'], ['satelite', 'Pollo · envía a otros'], ['tienda', 'Tienda (lista de ventas)'], ['arqueo', 'Solo arqueo de caja']].map(([k, t]) => el('option', { value: k, selected: l.tipo === k }, t)))),
            el('td', el('select', { onchange: (e) => { l.grupo = e.target.value; marcar(); } }, cfg.grupos.map((g) => el('option', { value: g.id, selected: l.grupo === g.id }, g.nombre)))),
            el('td', l.tipo === 'principal' || l.tipo === 'satelite' ? el('div.destinos', cfg.locales.filter((x) => x.id !== l.id && (x.tipo === 'principal' || x.tipo === 'satelite')).map((x) => el('label.check-chico',
              el('input', { type: 'checkbox', checked: (l.enviaA || []).includes(x.id), onchange: (e) => {
                l.enviaA = (l.enviaA || []).filter((d) => d !== x.id);
                if (e.target.checked) l.enviaA.push(x.id);
                marcar();
              } }), x.nombre))) : el('span.ayuda', '—')),
            el('td', l.tipo === 'principal' || l.tipo === 'satelite' ? el('select', { 'aria-label': 'Lleva toda la sobra a', title: 'Por defecto, toda la sobra del día se envía a este local', onchange: (e) => { l.todaLaSobraA = e.target.value || null; if (l.todaLaSobraA && !(l.enviaA || []).includes(l.todaLaSobraA)) l.enviaA = (l.enviaA || []).concat(l.todaLaSobraA); marcar(); redibujar(); } },
              el('option', { value: '' }, 'Nadie'),
              cfg.locales.filter((d) => d.id !== l.id && (d.tipo === 'principal' || d.tipo === 'satelite')).map((d) => el('option', { value: d.id, selected: l.todaLaSobraA === d.id }, d.nombre))) : el('span.ayuda', '—')),
            el('td', l.tipo === 'principal' || l.tipo === 'satelite' ? el('input', { type: 'checkbox', checked: l.arrastraSobra !== false, title: 'Si la hoja ya incluye los pollos que sobraron en la lista de entregados, déjalo sin marcar', 'aria-label': 'Retoma sobró ayer', onchange: (e) => { l.arrastraSobra = e.target.checked; marcar(); } }) : el('span.ayuda', '—')),
            el('td', el('input', { type: 'checkbox', checked: l.activo !== false, 'aria-label': 'Activo', onchange: (e) => { l.activo = e.target.checked; marcar(); } }))))))),
        el('div.fila-acciones',
          el('button.btn.btn-texto', { type: 'button', onclick: () => {
            const nombre = prompt('Nombre del nuevo local');
            if (!nombre) return;
            const id = nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Date.now().toString(36).slice(-3);
            cfg.locales.push({ id, nombre, tipo: 'satelite', grupo: cfg.grupos[0].id, activo: true, enviaA: [] });
            cfg.precios[id] = clonar(cfg.precios[cfg.locales[1] ? cfg.locales[1].id : cfg.locales[0].id]);
            marcar(); redibujar();
          } }, icono('mas'), 'Agregar local')),
        el('label.campo.corto', el('span.etq', 'Color de la pestaña "Cierre definitivo"'), el('input.color', { type: 'color', value: cfg.colorCierre || '#eef0f4', oninput: (e) => { cfg.colorCierre = e.target.value; marcar(); } })),
        el('h3', 'Grupos'),
        el('div.lista-grupos', cfg.grupos.map((g) => el('label.campo', el('span.etq', 'Nombre del grupo'), txt(g, 'nombre', 'Nombre del grupo')))),
        el('p.ayuda', 'El efectivo y los gastos se suman por grupo. El orden de los grupos es el orden de la barra de locales.')),

      el('section.tarjeta',
        el('div.tarjeta-cab', el('h2', 'Precios por local'),
          el('select', { 'aria-label': 'Local', onchange: (e) => { localPrecios = e.target.value; redibujar(); } }, cfg.locales.map((l) => el('option', { value: l.id, selected: l.id === localPrecios }, l.nombre)))),
        localSel && (localSel.tipo === 'arqueo' || localSel.tipo === 'tienda') ? el('p.ayuda', localSel.tipo === 'tienda' ? 'En la tienda cada venta se anota con su valor en la cuenta del día; no necesita lista de precios (temporal, hasta la facturación electrónica).' : 'Este local solo lleva arqueo de caja.') : [
          el('h3', 'Precios de pollo entero'),
          el('div.chips-edit', precios.pollos.map((p, i) => el('span.chip-edit',
            el('input.c.pesos', { type: 'text', inputmode: 'decimal', value: numero(p), 'aria-label': 'Precio de pollo', oninput: (e) => { const x = leerNumero(e.target.value); if (x) { precios.pollos[i] = x; marcar(); } } }),
            el('button.btn-icono', { type: 'button', 'aria-label': 'Quitar precio', onclick: () => { precios.pollos.splice(i, 1); marcar(); redibujar(); } }, icono('cerrar')))),
          el('button.btn.btn-texto', { type: 'button', onclick: () => { precios.pollos.push((precios.pollos[precios.pollos.length - 1] || 20000) + 1000); marcar(); redibujar(); } }, icono('mas'), 'Precio')),
          el('div.par',
            el('label', { title: 'Ganancia adicional por cada pollo partido (ya está dentro de la venta)' }, el('span.etq', 'Cobro por partir un pollo (ganancia adicional)'), num(precios, 'cobroPartido', { etiqueta: 'Cobro por partir' })),
            el('label', el('span.etq', 'Precio promedio por defecto'), num(precios, 'precioPromedio', { etiqueta: 'Precio promedio' })),
            el('label', { title: 'Promedio que sale cada pollo entero que llega al local. En el análisis se multiplica por los pollos vendidos del período. El partido y las piezas salen de estos mismos pollos.' }, el('span.etq', 'Costo promedio por pollo (por pollo vendido)'), num(precios, 'costoPollo', { etiqueta: 'Costo por pollo', placeholder: '20.000' }))),
          el('h3', localSel && localSel.tipo === 'principal' ? 'Adicionales que llegan' : 'Partido y adicionales que se llevan'),
          tablaProductos(precios.adicionales, true),
          el('h3', 'Piezas de sobra partido'),
          tablaProductos(precios.partido, false),
          el('div.fila-acciones', el('span.ayuda', 'Copiar precios desde:'), cfg.locales.filter((l) => l.id !== localPrecios && l.tipo !== 'arqueo').map((l) => el('button.btn.btn-mini', { type: 'button', onclick: async () => {
            if (!(await confirmar(`Se reemplazan los precios de ${localSel.nombre} por los de ${l.nombre}.`, 'Copiar'))) return;
            cfg.precios[localPrecios] = clonar(cfg.precios[l.id]); marcar(); redibujar();
          } }, l.nombre))),
        ]),

      el('section.tarjeta',
        el('div.tarjeta-cab', el('h2', 'Gastos fijos mensuales por defecto')),
        el('p.ayuda', 'Se usan en cualquier mes que no tenga gastos guardados (Análisis → Gastos del mes). Valores mensuales.'),
        el('div.gastos-grid', (cfg.unidadesGasto || []).map((u) => {
          cfg.gastosPorDefecto = cfg.gastosPorDefecto || {};
          const lista = cfg.gastosPorDefecto[u.id] || (cfg.gastosPorDefecto[u.id] = []);
          return el('div.gasto-unidad',
            el('div.gasto-cab', el('h3', u.nombre), el('strong', pesos(lista.reduce((t, x) => t + (Number(x.valor) || 0), 0)))),
            el('div.tabla.t-concepto', lista.map((x, i) => el('div.fila',
              txt(x, 'concepto', 'Concepto'),
              num(x, 'valor', { etiqueta: `Valor de ${x.concepto}` }),
              el('button.btn-icono', { type: 'button', 'aria-label': 'Quitar', onclick: () => { lista.splice(i, 1); marcar(); redibujar(); } }, icono('basura'))))),
            el('button.btn.btn-texto', { type: 'button', onclick: () => { lista.push({ concepto: '', valor: null }); marcar(); redibujar(); } }, icono('mas'), 'Agregar gasto'));
        }))),

      el('section.tarjeta',
        el('div.tarjeta-cab', el('h2', 'Ahorro diario')),
        el('p.ayuda', 'Se separa del cierre definitivo de cada día con cuentas. No se resta de la ganancia.'),
        el('div.par',
          el('label', el('span.etq', 'Lunes a viernes'), num(cfg.ahorro || (cfg.ahorro = { semana: 230000, finDeSemana: 280000 }), 'semana', { etiqueta: 'Ahorro de lunes a viernes' })),
          el('label', el('span.etq', 'Sábados y domingos'), num(cfg.ahorro, 'finDeSemana', { etiqueta: 'Ahorro de fin de semana' })))),

      el('section.tarjeta',
        el('div.tarjeta-cab', el('h2', 'Caja')),
        el('label.campo', el('span.etq', 'Casillas de "dinero sacado de caja" en todos los locales (separadas por coma)'),
          el('input.c.texto', { type: 'text', value: cfg.conceptosFueraCaja.join(', '), oninput: (e) => { cfg.conceptosFueraCaja = e.target.value.split(',').map((s) => s.trim()).filter(Boolean); marcar(); } })),
        el('h3', 'Casillas extra por local'),
        el('div.lista-grupos', cfg.locales.filter((l) => l.tipo !== 'arqueo').map((l) => el('label.campo', el('span.etq', l.nombre),
          el('input.c.texto', { type: 'text', placeholder: 'Ej: Pagado en facturas', value: ((cfg.conceptosFueraCajaPorLocal || {})[l.id] || []).join(', '),
            oninput: (e) => { cfg.conceptosFueraCajaPorLocal = cfg.conceptosFueraCajaPorLocal || {}; cfg.conceptosFueraCajaPorLocal[l.id] = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); marcar(); } })))),
        el('p.ayuda', 'En el cierre se suman por el nombre de la casilla: Nequi…, Fiado…, Irma…, …factura…; lo demás va a "Otros". El análisis muestra todas las casillas, también las que se agreguen en una cuenta del día.')),

      el('section.tarjeta',
        el('div.tarjeta-cab', el('h2', 'Respaldo automático')),
        el('p.ayuda', `La base de datos está en ${app.estado.datos}. Se respalda cada día y unos minutos después de guardar.`),
        el('label.campo', el('span.etq', 'Carpeta adicional de respaldo (USB, Google Drive, OneDrive…)'),
          el('input.c.texto', { type: 'text', value: cfg.respaldo.carpeta || '', placeholder: 'Ej: E:\\Respaldos o C:\\Users\\Local\\Google Drive\\PuntoFresco', oninput: (e) => { cfg.respaldo.carpeta = e.target.value.trim(); marcar(); } })),
        el('label.campo.corto', el('span.etq', 'Días de respaldo a conservar'), num(cfg.respaldo, 'conservar', { etiqueta: 'Días a conservar' })),
        el('div.fila-acciones',
          el('button.btn', { type: 'button', onclick: async () => {
            if (sucio) await guardar();
            const r = await api('/respaldo', { method: 'POST' });
            const malos = r.resultado.filter((x) => !x.ok);
            aviso(malos.length ? `Respaldo con errores: ${malos.map((m) => m.dir + ' — ' + m.error).join('; ')}` : 'Respaldo hecho', malos.length ? 'error' : 'ok');
            mostrar(v, app);
          } }, icono('guardar'), 'Respaldar ahora'),
          app.estado.respaldo ? el('span.ayuda', 'Último: ' + new Date(app.estado.respaldo.fecha).toLocaleString('es-CO')) : null)),

      el('section.tarjeta',
        el('div.tarjeta-cab', el('h2', 'Registro de errores')),
        el('p.ayuda', 'Si algo falla (una foto que no sube o no se lee), aquí queda anotado. Sirve para enviarlo a soporte.'),
        el('div.fila-acciones', el('button.btn', { type: 'button', onclick: async () => {
          const r = await api('/registro');
          modal('Registro de errores', [
            el('p.ayuda', r.archivo),
            r.lineas.length ? el('pre.registro', r.lineas.join('\n')) : el('p', 'No hay errores registrados.'),
            r.lineas.length ? el('div.acciones', el('button.btn', { type: 'button', onclick: () => navigator.clipboard.writeText(r.lineas.join('\n')).then(() => aviso('Registro copiado', 'ok')) }, 'Copiar')) : null,
          ], { ancho: true });
        } }, icono('nota'), 'Ver registro'))),

      el('section.tarjeta',
        el('div.tarjeta-cab', el('h2', 'Restablecer')),
        el('p.ayuda', 'Vuelve a los locales y precios originales del Excel. No borra las cuentas guardadas.'),
        el('button.btn', { type: 'button', onclick: async () => { if (await confirmar('¿Restablecer la configuración original?', 'Restablecer')) { await api('/config/restablecer', { method: 'POST' }); app.dia = null; mostrar(v, app); } } }, icono('recargar'), 'Restablecer configuración')),

      el('section.tarjeta',
        el('div.tarjeta-cab', el('h2', 'Exportar o importar la configuración')),
        el('p.ayuda', 'Guarda los locales, grupos, precios y conceptos en un archivo, para copiarlos a otro PC o enviarlos para revisión. No incluye la clave de la API ni las cuentas.'),
        el('div.fila-acciones',
          el('button.btn', { type: 'button', onclick: () => {
            const blob = new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' });
            const a = el('a', { href: URL.createObjectURL(blob), download: `punto-fresco-configuracion-${new Date().toISOString().slice(0, 10)}.json` });
            document.body.append(a); a.click(); a.remove();
          } }, icono('subir'), 'Exportar configuración'),
          el('button.btn', { type: 'button', onclick: () => {
            const inp = el('input', { type: 'file', accept: '.json,application/json' });
            inp.onchange = async () => {
              try {
                const nueva = JSON.parse(await inp.files[0].text());
                if (!Array.isArray(nueva.locales) || !nueva.precios) throw new Error('El archivo no es una configuración de Punto Fresco.');
                if (!(await confirmar('Se reemplaza la configuración actual por la del archivo.', 'Importar'))) return;
                await api('/config', { method: 'PUT', body: nueva });
                app.dia = null; aviso('Configuración importada', 'ok'); mostrar(v, app);
              } catch (e) { aviso(e.message, 'error'); }
            };
            inp.click();
          } }, icono('recargar'), 'Importar configuración'))),
      barra));
    if (sucio) barra.classList.add('visible');
  }

  function tablaProductos(lista, conCompra) {
    return el('div.tabla-scroll', el('table.datos.editable',
      el('thead', el('tr', el('th', 'Producto'), el('th', 'Precio venta'), conCompra ? el('th', { title: 'Para el pescado es el precio de compra por kilo (sirve para calcular los kilos de cada factura)' }, 'Precio compra') : null, el('th', { title: 'Otras formas en que lo escriben en las hojas, separadas por coma. Ayuda a la IA.' }, 'También lo escriben'), el('th', { title: 'Cuenta en el sector pescado (ganancia aparte y facturas)' }, 'Pescado'), el('th', 'Especial'), el('th', ''))),
      el('tbody', lista.map((p, i) => el('tr' + (p.especial ? '.especial' : ''),
        el('td', txt(p, 'nombre', 'Nombre')),
        el('td', num(p, 'precio', { etiqueta: 'Precio de venta' })),
        conCompra ? el('td', num(p, 'compra', { etiqueta: 'Precio de compra', placeholder: 'Opcional' })) : null,
        el('td', el('input.c.texto', { type: 'text', value: (p.alias || []).join(', '), placeholder: 'Ej: piernas', 'aria-label': 'Otras formas de escribirlo', oninput: (e) => { p.alias = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); marcar(); } })),
        el('td', el('input', { type: 'checkbox', checked: !!p.pescado, 'aria-label': 'Es pescado', onchange: (e) => { p.pescado = e.target.checked; marcar(); } })),
        el('td', el('label.check-chico', el('input', { type: 'checkbox', checked: !!p.especial, onchange: (e) => { p.especial = e.target.checked; marcar(); redibujar(); } }), icono('estrella'))),
        el('td', el('button.btn-icono', { type: 'button', 'aria-label': 'Quitar', onclick: () => { lista.splice(i, 1); marcar(); redibujar(); } }, icono('basura')))))),
      el('tfoot', el('tr', el('td', { colspan: conCompra ? 7 : 6 }, el('button.btn.btn-texto', { type: 'button', onclick: () => { lista.push({ nombre: 'Nuevo producto', precio: 0, compra: null, especial: false, alias: [] }); marcar(); redibujar(); } }, icono('mas'), 'Agregar producto'))))));
  }

  dibujar();
}

export { pesos };
