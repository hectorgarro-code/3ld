const assert = require('node:assert/strict')
const ts = require('typescript')
const vm = require('node:vm')
const fs = require('node:fs')
const code = fs.readFileSync(__dirname+'/../src/lib/salesReport.ts','utf8')
const scope = {exports:{}}
vm.runInNewContext(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,scope)
const {summarize} = scope.exports
const a={id:'a',nombre:'Alex'},b={id:'b',nombre:'Steve'},c={id:'c',nombre:'Sunny'}
const catalog=[{id:1,name:'Figuras',active:true,options:[a,b,c]},{id:2,name:'Reventa',options:[],active:true,resale:true,stock:1,min:3}]
const sale={product:1,channel:'tienda',order:1,date:'2026-12-10',due:'2026-12-14',state:'aprobado',options:[b],qty:2,cents:1266667}
const lines=[sale,{...sale,qty:1,options:[a],cents:633333},{...sale,order:2,date:'2026-11-20'},
 {...sale,order:3,product:2,channel:'pos',options:[],cents:10000}]
const run=(id=0,channel='')=>summarize({catalog,lines,days:30},'2026-12-01','2026-12-30',id,channel)
const r=run()
assert.equal(r.cents,1910000)
assert.equal(r.prevQty,2)
assert.equal(r.orders,2)
assert.equal(r.pairs[0].count,1)
assert.equal(r.variantRows[0].name,'Steve')
assert.equal(r.variantRows[2].qty,0)
assert.equal(r.stock[0].coverage,15)
assert.equal(r.stock[0].shortage,2)
assert.equal(r.pending[0].overdue,3)
assert.equal(run(1).cents,1900000)
assert.equal(run(0,'pos').qty,2)
assert.equal(run(1,'pos').orders,0)
lines.push({...sale,order:4,options:[a,b]},{...sale,order:5,options:[]})
assert.equal(run().unknown,2)
assert.equal(run().pairs[0].count,2)
assert.equal(run().variantRows[0].shared,true)
assert.equal(run().variantRows[0].qty,4)
console.log('OK: importes, filtros, períodos, pares, pendientes, variantes sin ventas, kits y cobertura')
