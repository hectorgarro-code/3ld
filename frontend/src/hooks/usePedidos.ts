import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import type { Pedido, PedidoEstado, PaginatedResponse, ApiResponse, PedidoItem, PedidoItemFlattened } from '@/types'

interface PedidosParams {
  q?: string
  origen?: 'tienda' | 'local' | 'no_tienda' | 'sin_confirmar'
  bandeja?: 'sin_atender' | 'pagados' | 'pendientes'
  estados?: PedidoEstado[]
  cliente_ids?: number[]
  page?: number
  per_page?: number
  listado_cobranza?: 1
  ocultar_cobrados?: 1
}

async function cargarPedidosPaginados<T extends { id: number }>(
  ruta: string, filtros: Record<string, unknown>, signal: AbortSignal, all: boolean,
): Promise<PaginatedResponse<T>> {
  const fetchPage = (params: Record<string, unknown>) =>
    api.get<PaginatedResponse<T>>(ruta, { params, signal }).then(response => response.data)
  if (!all) return fetchPage(filtros)

  const first = await fetchPage({ ...filtros, page: 1, per_page: 1000 })
  const items = new Map(first.data.map(item => [item.id, item]))
  let lastPage = first.meta.last_page
  for (let page = 2; page <= lastPage; page++) {
    const next = await fetchPage({ ...filtros, page, per_page: 1000 })
    next.data.forEach(item => items.set(item.id, item))
    lastPage = next.meta.last_page
  }
  return { ...first, data: [...items.values()] }
}

export function usePedidos(params?: PedidosParams & { search?: string; enabled?: boolean; all?: boolean }) {
  const { search, estados, cliente_ids, enabled = true, all = false, ...rest } = params ?? {}
  const apiParams: Record<string, any> = { ...rest }
  if (search) apiParams.q = search
  if (estados && estados.length > 0) apiParams.estados = estados.join(',')
  if (cliente_ids && cliente_ids.length > 0) apiParams.cliente_ids = cliente_ids.join(',')

  return useQuery<PaginatedResponse<Pedido>>({
    queryKey: ['pedidos', params],
    queryFn: ({ signal }) => cargarPedidosPaginados<Pedido>('/pedidos', apiParams, signal, all),
    refetchInterval: params?.origen === 'tienda' ? 30000 : false,
    enabled,
  })
}

export function usePedido(id: number | string | undefined) {
  return useQuery<Pedido>({
    queryKey: ['pedidos', id],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<Pedido>>(`/pedidos/${id}`)
      return data.data
    },
    enabled: !!id,
  })
}

type CreatePedidoPayload = Omit<Partial<Pedido>, 'items'> & {
  cobro_pos?: { clave: string; importe: number; medio: string }
  items?: (Omit<Partial<PedidoItem>, 'producto_id'> & { producto_id?: number | null })[]
}

export function useCreatePedido() {
  const queryClient = useQueryClient()
  return useMutation<Pedido, Error, CreatePedidoPayload>({
    mutationFn: async (payload) => {
      const { data } = await api.post<ApiResponse<Pedido>>('/pedidos', payload)
      return data.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['cuenta-corriente'] })
      queryClient.invalidateQueries({ queryKey: ['pedido_items'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useUpdatePedido() {
  const queryClient = useQueryClient()
  return useMutation<Pedido, Error, { id: number; payload: Partial<Pedido> }>({
    mutationFn: async ({ id, payload }) => {
      const { data } = await api.put<ApiResponse<Pedido>>(
        `/pedidos/${id}`,
        payload
      )
      return data.data
    },
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['pedidos', id] })
    },
  })
}

export function useCambiarEstadoPedido() {
  const queryClient = useQueryClient()
  return useMutation<
    Pedido,
    Error,
    { id: number; estado: PedidoEstado; notas?: string }
  >({
    mutationFn: async ({ id, estado, notas }) => {
      // Backend uses PUT /{id}/estado and field 'nota' (singular)
      const { data } = await api.put<ApiResponse<Pedido>>(
        `/pedidos/${id}/estado`,
        { estado, nota: notas }
      )
      return data.data
    },
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['pedidos', id] })
      queryClient.invalidateQueries({ queryKey: ['pedido_items'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function usePedidoItems(params?: PedidosParams & { search?: string; enabled?: boolean; all?: boolean; pedido_id?: number; solo_fabricacion?: number }) {
  const { search, estados, cliente_ids, enabled = true, all = false, ...rest } = params ?? {}
  const apiParams: Record<string, any> = { ...rest }
  if (search) apiParams.q = search
  if (estados && estados.length > 0) apiParams.estados = estados.join(',')
  if (cliente_ids && cliente_ids.length > 0) apiParams.cliente_ids = cliente_ids.join(',')

  return useQuery<PaginatedResponse<PedidoItemFlattened>>({
    queryKey: ['pedido_items', params],
    queryFn: ({ signal }) => cargarPedidosPaginados<PedidoItemFlattened>('/pedidos/items', apiParams, signal, all),
    enabled,
  })
}

export function useCambiarEstadoItem() {
  const queryClient = useQueryClient()
  return useMutation<
    void,
    Error,
    { id: number; estado: PedidoEstado }
  >({
    mutationFn: async ({ id, estado }) => {
      await api.put(`/pedidos/items/${id}/estado`, { estado })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pedido_items'] })
      queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useCambiarEstadoItemsBulk() {
  const queryClient = useQueryClient()
  return useMutation<
    void,
    Error,
    { ids: number[]; estado: PedidoEstado }
  >({
    mutationFn: async ({ ids, estado }) => {
      await api.put('/pedidos/items/bulk-estado', { ids, estado })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pedido_items'] })
      queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useAnularPedido() {
  const queryClient = useQueryClient()
  return useMutation<void, Error, number>({
    mutationFn: async (id: number) => {
      await api.delete(`/pedidos/${id}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['pedido_items'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useUpdatePedidoItem() {
  const queryClient = useQueryClient()
  return useMutation<any, Error, { id: number; payload: Record<string, any> }>({
    mutationFn: async ({ id, payload }) => {
      const { data } = await api.put(`/pedidos/items/${id}`, payload)
      return data.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['pedido_items'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useDeletePedidoItem() {
  const queryClient = useQueryClient()
  return useMutation<void, Error, number>({
    mutationFn: async (id: number) => {
      await api.delete(`/pedidos/items/${id}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['pedido_items'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useAddPedidoItem() {
  const queryClient = useQueryClient()
  return useMutation<any, Error, { pedidoId: number; payload: Record<string, any> }>({
    mutationFn: async ({ pedidoId, payload }) => {
      const { data } = await api.post(`/pedidos/${pedidoId}/items`, payload)
      return data.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['pedido_items'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}
