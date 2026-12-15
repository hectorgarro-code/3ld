const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/lib/produccion-consolidada.ts'), 'utf8');
const scope = { exports: {} };
vm.runInNewContext(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, scope);
const { consolidarProduccion, fechaProduccion } = scope.exports;

const item = (id, estado, cantidad, fields = {}) => ({
  id, estado, cantidad, producto_id: 10, producto_base_nombre: 'Cuenco', pedido_id: 100, ...fields,
});
const grupos = consolidarProduccion([
  item(1, 'aprobado', '3.00', { descripcion: 'Cuenco rojo', fecha_entrega_estimada: '2026-12-20' }),
  item(2, 'en_produccion', 2, { descripcion: 'Cuenco verde', pedido_id: 101, fecha_entrega_estimada: '2026-12-18' }),
  item(3, 'terminado', 4, { pedido_id: 102, fecha_entrega_estimada: '2026-12-16' }),
  item(4, 'aprobado', '2.10', { descripcion: 'Cuenco azul' }),
  item(5, 'en_produccion', '0.20'),
  item(6, 'entregado', 30),
  item(7, 'anulado', 20),
  item(8, 'cobrado', 30),
  item(9, 'presupuesto', 30),
  item(10, 'aprobado', 2, { producto_id: 11 }),
  item(11, 'aprobado', 1, { producto_id: null, producto_base_nombre: null, descripcion: 'A medida' }),
  item(12, 'aprobado', 1, { producto_id: null, producto_base_nombre: null, descripcion: 'A medida' }),
  item(13, 'terminado', 8, { producto_id: 12, fecha_entrega_estimada: '2026-12-19' }),
]);
assert.equal(grupos.length, 5);
const cuencos = grupos[0];
assert.equal(cuencos.id, 'producto-10');
assert.equal(cuencos.producto, 'Cuenco');
assert.equal(cuencos.pedido, 5.1);
assert.equal(cuencos.enProceso, 2.2);
assert.equal(cuencos.terminado, 4);
assert.equal(cuencos.faltante, 7.3);
assert.equal(cuencos.pedidosPendientes, 2);
assert.equal(cuencos.entrega, '2026-12-18');
assert.equal(cuencos.lineas.length, 5);
assert.equal(cuencos.lineas[1].descripcion, 'Cuenco verde');
assert.equal(grupos[1].id, 'producto-11');
assert.equal(grupos[1].producto, 'Cuenco');
assert.ok(grupos.some(grupo => grupo.id === 'linea-11'));
assert.ok(grupos.some(grupo => grupo.id === 'linea-12'));
const terminado = grupos.find(grupo => grupo.id === 'producto-12');
assert.equal(terminado.faltante, 0);
assert.equal(terminado.pedidosPendientes, 0);
assert.equal(terminado.entrega, null);
assert.equal(fechaProduccion('2026-12-18'), '18/12/2026');
console.log('OK: unidades por estado, variantes, identidad, pedidos únicos, entregas y líneas sin producto.');
