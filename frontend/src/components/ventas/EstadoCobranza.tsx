import { formatARS } from '@/lib/cost-calculator'
import type { CobranzaPedido } from '@/types/pedidos'

const estados = {
  pendiente: ['Pendiente de cobro', 'bg-amber-50 text-amber-800'],
  parcial: ['Cobro parcial', 'bg-sky-50 text-sky-800'],
  cobrado: ['Cobrado', 'bg-emerald-50 text-emerald-800'],
}

export function EstadoCobranza({ cobranza }: { cobranza?: CobranzaPedido }) {
  if (!cobranza) return null
  const [label, color] = estados[cobranza.estado]
  return <span className={'inline-flex rounded-full px-2 py-1 text-xs font-semibold ' + color}>
    {label}{cobranza.saldo > 0 && ' · ' + formatARS(cobranza.saldo / 100)}
  </span>
}
