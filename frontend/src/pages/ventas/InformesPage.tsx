import SalesTrend from '@/components/ventas/SalesTrend'
import { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Download, RefreshCw, ArrowUpRight } from 'lucide-react'
import api from '@/lib/api'
import { channels, states, summarize, type Report } from '@/lib/salesReport'

const tabs = ['Productos','Variantes','Historial','Combinaciones','Canales','Taller','Reposición'] as const
type Tab = typeof tabs[number]
type Cell = string | number
type Table = { headers: string[]; rows: Cell[][]; note:string; link?:number[]; drill?:string[] }
const number = (n:number) => n.toLocaleString('es-AR',{maximumFractionDigits:2})
const money = (c:number) => '$' + number(Math.round(c)/100)
const fmt = (s:string) => s ? s.split('-').reverse().join('/') : '—'
const shift = (day:string,n:number) => new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10)
const field = 'min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900'
const empty:Report = {days:1,previous:'',catalog:[],lines:[]}
function exportTable(table:Table,file:string) {
  const format = (cell:Cell) => {
    const text = typeof cell === 'number' ? String(cell).replace('.',',') : cell.replace(/^[\s]*[=+@-]/,m=>"'"+m)
    return '"' + text.replaceAll('"','""') + '"'
  }
  const csv = [table.headers,...table.rows].map(r=>r.map(format).join(';')).join('\r\n')
  const url=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a')
  a.href=url; a.download=file+'.csv'; a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

export default function InformesPage() {
  const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Buenos_Aires'}).format(new Date())
  const [from,setFrom]=useState(shift(today,-29))
  const [to,setTo]=useState(today)
  const [id,setId]=useState(0)
  const [channel,setChannel]=useState('')
  const [tab,setTab]=useState<Tab>('Productos')
  const [search,setSearch]=useState('')
  const [onlySold,setSold]=useState(false)
  const [key,setKey]=useState('')
  const [page,setPage]=useState(0)
  const valid=!!from && !!to && from<=to && to<=today && shift(from,365)>=to
  const query=useQuery<Report>({
    queryKey:['informe-ventas',from,to],enabled:valid,
    queryFn:async()=> (await api.get('/dashboard/ventas-variantes',{params:{desde:from,hasta:to}})).data.data,
    staleTime:30000,retry:1,
  })
  const data=query.data??empty
  const report=useMemo(()=>summarize(data,from,today,id,channel),[data,from,today,id,channel])
  const options=useMemo(()=>[...data.catalog].sort((a,b)=>a.name.localeCompare(b.name,'es')),[data])
  const selectTab=(t:Tab,variant='')=>{setTab(t);setPage(0);setSearch('');setKey(variant)}
  const filtered=(...values:string[])=>values.join(' ').toLocaleLowerCase('es').includes(search.trim().toLocaleLowerCase('es'))
  const target=report.variantRows.find(v=>v.key===key)
  const makeTable=():Table=>{
    if(tab==='Historial'){
      const rows=report.history.filter(l=>(!key || l.options.some(o=>l.product+':'+o.id===key)) &&
        filtered(l.number,report.products.get(l.product)!.name,...l.options.map(o=>o.nombre)))
      return {headers:['Pedido','Fecha','Canal','Producto','Selección','Cantidad','Importe línea','Estado','Identificación'],
        note:'Abrí el número de pedido para ver el detalle. En selecciones múltiples se muestra el importe de la línea completa.',
        link:rows.map(l=>l.order),
        rows:rows.map(l=>[l.number,fmt(l.date),channels[l.channel]??'Sin confirmar',report.products.get(l.product)!.name,
          l.options.map(o=>o.nombre).join(', ') || (report.products.get(l.product)!.product.options.length?'Sin identificar':'—'),
          l.qty,money(l.cents),states[l.state],l.source || '—'])}
    }
    if(tab==='Canales') return {headers:['Canal','Pedidos','Unidades','Importe','Por pedido','Importe anterior'],
      note:'El importe por pedido incluye solamente los artículos del filtro. Los pedidos sin origen registrado se muestran por separado.',
      rows:report.channels.filter(r=>filtered(r.name)).map(r=>[r.name,r.orders.size,r.qty,money(r.cents),r.orders.size?money(r.cents/r.orders.size):'—',money(r.prevCents)])}
    if(tab==='Combinaciones') return {headers:['Producto','Variante A','Variante B','Pedidos juntos'],
      note:'Pares de variantes del mismo artículo que los clientes eligieron juntos. Cada par cuenta una vez por pedido, aunque se repita una figura.',
      rows:report.pairs.filter(r=>filtered(r.product.name,r.a,r.b)).map(r=>[r.product.name,r.a,r.b,r.count])}
    if(tab==='Taller') return {headers:['Producto','Por iniciar','En proceso','Total pendiente','Vencidas','Próxima entrega'],
      note:'Trabajo pendiente de los pedidos ingresados en el período. Excluye reventa, artículos terminados y entregados. Consultá Variantes para ver el detalle por modelo.',
      rows:report.pending.filter(r=>filtered(r.name)).map(r=>[r.name,r.queued,r.working,r.queued+r.working,r.overdue,fmt(r.due)])}
    if(tab==='Reposición') return {headers:['Producto','Stock actual','Mínimo','Faltan para mínimo','Vendidas','Días de cobertura'],
      note:'Solo reventa. Cobertura estimada según el stock actual y el promedio diario del período y canal elegidos. Sin ventas no se calcula cobertura.',
      rows:report.stock.filter(r=>filtered(r.name)).map(r=>[r.name,r.product.stock,r.product.min,r.shortage,r.qty,r.coverage===null?'—':Math.round(r.coverage*10)/10])}
    const variants=tab==='Variantes'
    const list=(variants?report.variantRows:report.productRows).filter(r=>(!onlySold || r.qty>0) && filtered(r.product.name,r.name))
    return {headers:['Producto',...(variants?['Variante']:[]),'Unidades','Anterior','Cambio','Pedidos','Importe','Pendientes','Última venta'],
      note:variants?'Tocá el nombre de una variante para ver sus pedidos. Cada pieza seleccionada suma su cantidad. Si comparte precio con otras piezas, se indica “Conjunto” para evitar duplicar importes.':'Ordenado por unidades. El cambio compara unidades con el período anterior. Los artículos sin ventas quedan al final. Tocá un producto para consultar sus pedidos.',
      drill:list.map(r=>variants?r.key:String(r.product.id)),
      rows:list.map(r=>[r.product.name,...(variants?[r.name]:[]),r.qty,r.prev,r.qty-r.prev,r.orders.size,r.shared?'Conjunto':money(r.cents),r.working+r.queued,fmt(r.last)])}
  }
  const table=makeTable()
  const size=25
  const max=Math.max(0,Math.ceil(table.rows.length/size)-1)
  const current=Math.min(max,page)
  const offset=current*size
  const stats=[
    ['Ventas de productos',money(report.cents),money(report.previous)],
    ['Pedidos',number(report.orders),number(report.prevOrders)],
    ['Unidades',number(report.qty),number(report.prevQty)],
    ['Promedio por pedido',report.orders?money(report.cents/report.orders):'—',report.prevOrders?money(report.previous/report.prevOrders):'—']
  ]
  return <main className="mx-auto max-w-screen-2xl space-y-5 p-3 text-slate-900 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-black tracking-tight">Ventas y variantes</h1>
        <p className="text-sm text-slate-600">Demanda, producción y reposición por fecha de pedido</p></div>
      <button className="inline-flex items-center gap-2 rounded-lg border bg-white px-4 py-2 text-sm font-semibold" disabled={!valid||query.isFetching} onClick={()=>query.refetch()}><RefreshCw size={15}/>{query.isFetching?'Consultando…':'Actualizar'}</button>
    </div>
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap gap-2">{[7,30,90,365].map(n=><button key={n} className={'rounded-full px-3 py-1.5 text-xs font-semibold '+(to===today&&from===shift(today,1-n)?'bg-slate-900 text-white':'bg-slate-100')} onClick={()=>{setFrom(shift(today,1-n));setTo(today);setPage(0)}}>Últimos {n} días</button>)}</div>
      <div className="grid grid-cols-2 gap-3 text-xs font-semibold text-slate-600 lg:grid-cols-5">
        <label>Desde<input type="date" className={field} value={from} max={today} onChange={e=>{setFrom(e.target.value);setPage(0)}}/></label>
        <label>Hasta<input type="date" className={field} value={to} max={today} onChange={e=>{setTo(e.target.value);setPage(0)}}/></label>
        <label className="col-span-2">Artículo<select className={field} value={id} onChange={e=>{setId(+e.target.value);setKey('');setSearch('');setPage(0)}}>
          <option value={0}>Todos los artículos</option>
          {id>0&&!options.some(p=>p.id===id)&&<option value={id}>Artículo #{id}</option>}
          {options.map(p=><option key={p.id} value={p.id}>{p.name}{p.options.length?' · '+p.options.length+' variantes':''}</option>)}
        </select></label>
        <label className="col-span-2 lg:col-span-1">Canal<select className={field} value={channel} onChange={e=>{setChannel(e.target.value);setPage(0)}}><option value="">Todos los canales</option>{Object.entries(channels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      </div>
    </section>
    {!valid?<p role="alert">Elegí fechas en orden hasta hoy, con un máximo de 366 días.</p>:query.isError?<p role="alert">No se pudieron cargar los informes. Probá Actualizar.</p>:!query.data?<p>Cargando informes…</p>:<>
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">{stats.map(([label,value,previous],i)=><div key={label} className={'rounded-2xl border p-4 shadow-sm '+(i?'border-slate-200 bg-white':'border-teal-900 bg-teal-900 text-white')}>
        <div className="text-sm font-semibold">{label}</div><div className="my-1 break-words text-xl font-black tracking-tight sm:text-2xl">{value}</div><div className="text-xs opacity-80">Anterior {previous}</div>
      </div>)}</section>
      <div className="text-xs leading-relaxed text-slate-600">Comparación del {fmt(data.previous)} al {fmt(shift(from,-1))}. Los indicadores responden a las fechas, el artículo y el canal.
        <details className="mt-1"><summary className="cursor-pointer font-semibold text-teal-800">Cómo se calculan las ventas</summary>
          Pedidos aceptados del local y pagos aprobados de la tienda. Se excluyen presupuestos, anulaciones, envíos y líneas sin producto. Los importes descuentan la bonificación general y no incluyen impuestos adicionales. No representan cobranzas. Se excluyen pagos web revertidos, sin descontar reintegros parciales registrados por separado. Un kit es una unidad en Productos y sus opciones elegidas se cuentan individualmente en Variantes.</details>
      </div>
      {tab==='Productos'&&<SalesTrend data={data} start={from} id={id} channel={channel}/>}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <nav aria-label="Informes de ventas" className="flex flex-wrap gap-1 border-b bg-slate-50 p-2">{tabs.map(t=><button key={t} aria-pressed={tab===t} className={'rounded-lg px-3 py-2 text-sm font-bold '+(t===tab?'bg-teal-800 text-white':'text-slate-600 hover:bg-slate-200')} onClick={()=>selectTab(t)}>{t}</button>)}</nav>
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-3"><h2 className="mr-auto text-lg font-bold">{tab} · {table.rows.length}</h2>
            {['Productos','Variantes'].includes(tab)&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlySold} onChange={e=>{setSold(e.target.checked);setPage(0)}}/>Solo con ventas</label>}
            <input aria-label="Buscar en la tabla" placeholder="Buscar en la tabla" type="search" value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}} className={field+' sm:max-w-56'}/>
            <button disabled={!table.rows.length} onClick={()=>exportTable(table,'3LD-'+tab+'-'+from+'-'+to)} className="flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"><Download size={16}/>Exportar CSV</button>
          </div>
          {key&&<button className="rounded-full bg-teal-50 px-3 py-1 text-sm font-bold text-teal-900" onClick={()=>setKey('')}>{target?.name??'Variante'} · Quitar filtro ×</button>}
          <p className="text-sm text-slate-600">{table.note}</p>
          {tab==='Historial'&&id>0&&<button className="text-sm font-bold text-teal-800 underline" onClick={()=>selectTab(key?'Variantes':'Productos')}>Volver al ranking</button>}
          {tab==='Variantes'&&report.unknown>0&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Hay {number(report.unknown)} unidades sin selección identificable. Se incluyen en Productos y quedan fuera del ranking de variantes.</p>}
        </div>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm">
          <thead className="bg-slate-100 text-xs text-slate-600"><tr>{table.headers.map(h=><th key={h} className="whitespace-nowrap px-4 py-3">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{table.rows.slice(offset,offset+size).map((r,i)=><tr key={i} className="hover:bg-slate-50">{r.map((cell,j)=><td key={j} className={'px-4 py-3 tabular-nums '+(table.headers[j]==='Producto'?'min-w-56 max-w-md font-medium':'whitespace-nowrap')}>
            {table.link&&j===0?<Link className="inline-flex items-center font-bold text-teal-800 underline" to={'/pedidos/'+table.link[i+offset]}>{cell}<ArrowUpRight size={14}/></Link>
              :table.drill&&j===(tab==='Variantes'?1:0)?<button className="text-left font-semibold text-teal-800 hover:underline" onClick={()=>{const k=table.drill![i+offset];setId(Number(k.split(':')[0]));selectTab('Historial',tab==='Variantes'?k:'')}}>{cell}</button>
              :typeof cell==='number'?number(cell):cell}
          </td>)}</tr>)}</tbody>
        </table></div>
        {!table.rows.length?<p className="p-8 text-center text-slate-500">Sin resultados para esta selección.</p>:<footer className="flex items-center justify-between gap-2 border-t px-4 py-3 text-sm">
          <button disabled={!current} onClick={()=>setPage(current-1)} className="font-bold disabled:opacity-40">Anterior</button>
          <span>{offset+1}–{Math.min(offset+size,table.rows.length)} de {table.rows.length}</span>
          <button disabled={current===max} onClick={()=>setPage(current+1)} className="font-bold disabled:opacity-40">Siguiente</button>
        </footer>}
      </section>
    </>}
  </main>
}
