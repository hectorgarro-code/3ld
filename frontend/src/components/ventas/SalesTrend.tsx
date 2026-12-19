import type { Report } from '@/lib/salesReport'

const money = (c:number) => '$'+(c/100).toLocaleString('es-AR',{maximumFractionDigits:2})
const shortDate = (day:string) => day.slice(5).split('-').reverse().join('/')

export default function SalesTrend({data,start,id,channel}:{
  data:Report; start:string; id:number; channel:string
}) {
  const day = 86400000
  const width = Math.ceil(data.days/14)
  const date = (index:number) => shortDate(new Date(Date.parse(start)+day*index).toISOString().slice(0,10))
  const bars = Array.from({length:Math.ceil(data.days/width)},(_,i)=>({
    first:date(i*width),last:date(Math.min(data.days-1,(i+1)*width-1)),current:0,previous:0
  }))
  for (const line of data.lines) {
    if ((id && line.product!==id) || (channel && line.channel!==channel)) continue
    const current=line.date>=start
    const index=Math.floor((Date.parse(line.date)-Date.parse(current?start:data.previous))/(day*width))
    bars[index][current?'current':'previous']+=line.cents
  }
  const peak=Math.max(0,...bars.flatMap(b=>[b.current,b.previous]))
  if (!peak) return null
  return <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-bold">Evolución de las ventas · {width===1?'por día':'cada '+width+' días'}</h2>
      <div className="flex gap-4 text-xs text-slate-600">
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded bg-teal-700"/>Actual</span>
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded bg-slate-300"/>Anterior</span>
      </div>
    </div>
    <div className="mt-3 overflow-x-auto"><div className="flex gap-2" style={{minWidth:bars.length*56}}>
      <span className="text-xs text-slate-500">{money(peak)}</span>
      {bars.map(b=>{
        const label=b.first+' al '+b.last+' · '+money(b.current)+' · Anterior '+money(b.previous)
        return <div key={b.first} className="flex-1 text-center text-xs text-slate-600">
          <div className="flex h-28 items-end justify-center gap-0.5 border-b bg-slate-50" role="img" aria-label={label} title={label}>
            <span className="w-1/3 max-w-8 rounded-t bg-slate-300" style={{height:100*b.previous/peak+'%'}}/>
            <span className="w-1/3 max-w-8 rounded-t bg-teal-700" style={{height:100*b.current/peak+'%'}}/>
          </div>
          <span className="mt-1 block">{b.first}</span>
        </div>
      })}
    </div></div>
    <details className="mt-3 text-xs text-slate-600"><summary className="cursor-pointer font-bold text-teal-800">Ver importes por intervalo</summary>
      {bars.map(b=><p key={b.first} className="border-b py-1">{b.first} al {b.last} · {money(b.current)} · Anterior {money(b.previous)}</p>)}
    </details>
  </section>
}
