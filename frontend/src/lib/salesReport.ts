export type Choice = { id: string; nombre: string }
export type CatalogItem = {
  id: number; name: string; options: Choice[]; active: boolean; resale: boolean; stock: number; min: number
}
export type Sale = {
  order: number; number: string; date: string; channel: string; product: number; qty: number; cents: number
  state: string; due: string; options: Choice[]; source: string
}
export type Report = { days: number; previous: string; catalog: CatalogItem[]; lines: Sale[] }
export const channels: Record<string,string> = {tienda:'Tienda web',pos:'POS',manual:'Manual',sin_confirmar:'Sin confirmar'}
export const states: Record<string,string> = {aprobado:'Pedido',en_produccion:'En proceso',terminado:'Terminado',entregado:'Entregado',cobrado:'Cobrado'}

function row(product: CatalogItem, name: string, key: string) {
  return {product, name, key, qty:0, prev:0, prevCents:0, cents:0, shared:false, orders:new Set<number>(), last:'',
    queued:0, working:0, due:'', overdue:0}
}
type Stat = ReturnType<typeof row>
function add(r: Stat, sale: Sale, current: boolean, shared=false, today='') {
  if (!current) { r.prev += sale.qty; r.prevCents += sale.cents; return }
  r.qty += sale.qty
  r.orders.add(sale.order)
  if (shared) r.shared = true
  else r.cents += sale.cents
  if (sale.date > r.last) r.last = sale.date
  if (!r.product.resale && ['aprobado','en_produccion'].includes(sale.state)) {
    if (sale.state === 'aprobado') r.queued += sale.qty
    else r.working += sale.qty
    if (sale.due && (!r.due || sale.due < r.due)) r.due = sale.due
    if (sale.due && sale.due < today) r.overdue += sale.qty
  }
}
export function summarize(data: Report, start: string, today: string, id: number, channel: string) {
  const products = new Map<number, Stat>()
  const variants = new Map<string, Stat>()
  const sources = new Map<string, Stat>()
  const baskets = new Map<string, Set<string>>()
  const history: Sale[] = []
  const orders = new Set<number>()
  const prevOrders = new Set<number>()
  let cents=0, previous=0, qty=0, prevQty=0, unknown=0
  for (const product of data.catalog) {
    if (id && product.id !== id) continue
    products.set(product.id,row(product,product.name,String(product.id)))
    for (const piece of product.options) {
      const key = product.id + ':' + piece.id
      variants.set(key,row(product,piece.nombre,key))
    }
  }
  for (const line of data.lines) {
    const product = products.get(line.product)
    if (!product || (channel && line.channel !== channel)) continue
    const current = line.date >= start
    if (current) {
      history.push(line)
      orders.add(line.order)
      cents += line.cents
      qty += line.qty
      if (product.product.options.length && !line.options.length) unknown += line.qty
    } else {
      previous += line.cents
      prevQty += line.qty
      prevOrders.add(line.order)
    }
    add(product,line,current,false,today)
    const source = sources.get(line.channel) ?? row(product.product,channels[line.channel] || line.channel,line.channel)
    add(source,line,current)
    sources.set(line.channel,source)
    for (const piece of line.options) {
      const key = line.product + ':' + piece.id
      const variant = variants.get(key) ?? row(product.product,piece.nombre,key)
      add(variant,line,current,line.options.length>1,today)
      variants.set(key,variant)
      if (current) {
        const basketKey = line.order + ':' + line.product
        const basket = baskets.get(basketKey) ?? new Set<string>()
        basket.add(key)
        baskets.set(basketKey,basket)
      }
    }
  }
  const pairs = new Map<string,{product:CatalogItem; a:string;b:string;count:number}>()
  for (const basket of baskets.values()) {
    const keys = Array.from(basket).sort()
    for (let a=0;a<keys.length;a++) for (let b=a+1;b<keys.length;b++) {
      const key = JSON.stringify([keys[a],keys[b]])
      const first = variants.get(keys[a])!
      const pair = pairs.get(key) ?? {product:first.product,a:first.name,b:variants.get(keys[b])!.name,count:0}
      pair.count++
      pairs.set(key,pair)
    }
  }
  const rank = (a: Stat,b: Stat) => b.qty-a.qty || b.cents-a.cents || a.product.name.localeCompare(b.product.name,'es') || a.name.localeCompare(b.name,'es')
  const productRows = [...products.values()].sort(rank)
  const variantRows = [...variants.values()].sort(rank)
  const pending = productRows.filter(r=>r.working+r.queued>0).sort((a,b)=>b.overdue-a.overdue || (a.due||'9999').localeCompare(b.due||'9999'))
  const stock = productRows.filter(r=>r.product.resale && r.product.active).map(r=>({
    ...r, coverage:r.qty>0 ? Math.max(0,r.product.stock)*data.days/r.qty : null,
    shortage:Math.max(0,r.product.min-r.product.stock),
  })).sort((a,b)=>b.shortage-a.shortage || (a.coverage??Infinity)-(b.coverage??Infinity))
  return {history,products,productRows,variantRows,pending,stock,unknown,cents,previous,qty,prevQty,
    orders:orders.size,prevOrders:prevOrders.size,channels:[...sources.values()].sort((a,b)=>b.cents-a.cents),
    pairs:[...pairs.values()].sort((a,b)=>b.count-a.count)}
}
