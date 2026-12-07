import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import type { ApiResponse } from '@/types'

interface Aviso {
  id: number
  numero_pedido: string
  total: number
  fecha: string
}

interface AvisosTienda {
  total: number
  pedidos: Aviso[]
}

const queryKey = ['avisos-pedidos-tienda']

export function useAvisosPedidosTienda(userId?: number) {
  return useQuery({
    queryKey: [...queryKey, userId],
    enabled: userId != null,
    refetchInterval: 30000,
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<AvisosTienda>>('/pedidos/tienda/avisos')
      return data.data
    },
  })
}

export function useMarcarPedidoAtendido() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (id: number) => {
      await api.put('/pedidos/' + id + '/atendido')
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey }),
        client.invalidateQueries({ queryKey: ['pedidos'] }),
      ])
    },
  })
}
