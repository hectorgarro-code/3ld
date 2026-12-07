export function estadoPagoTienda(estado?: string | null): string {
  switch (estado) {
    case 'approved': return 'Pago acreditado'
    case 'pending':
    case 'in_process':
    case 'authorized': return 'Pago pendiente'
    case 'rejected': return 'Pago rechazado'
    case 'cancelled': return 'Pago cancelado'
    case 'refunded': return 'Pago reintegrado'
    case 'charged_back': return 'Contracargo'
    case 'in_mediation': return 'En mediación'
    default: return 'Sin pago registrado'
  }
}
