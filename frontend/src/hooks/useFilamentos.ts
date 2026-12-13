import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import type { Filamento, PaginatedResponse, ApiResponse } from '@/types'

interface FilamentosParams {
  q?: string
  page?: number
  per_page?: number
}

export function useFilamentos(params?: FilamentosParams & { search?: string; all?: boolean }) {
  const { search, all, ...rest } = params ?? {}
  const apiParams: FilamentosParams = { ...rest }
  if (search) apiParams.q = search

  return useQuery<Filamento[]>({
    queryKey: ['filamentos', params],
    queryFn: async ({ signal }) => {
      const fetchPage = (params: FilamentosParams) =>
        api.get<PaginatedResponse<Filamento>>('/filamentos', { params, signal }).then(response => response.data)
      if (!all) return (await fetchPage(apiParams)).data

      const first = await fetchPage({ ...apiParams, page: 1, per_page: 1000 })
      const filamentos = new Map(first.data.map(filamento => [filamento.id, filamento]))
      let lastPage = first.meta.last_page
      for (let page = 2; page <= lastPage; page++) {
        const next = await fetchPage({ ...apiParams, page, per_page: 1000 })
        next.data.forEach(filamento => filamentos.set(filamento.id, filamento))
        lastPage = next.meta.last_page
      }
      return [...filamentos.values()]
    },
  })
}

export function useCreateFilamento() {
  const queryClient = useQueryClient()
  return useMutation<Filamento, Error, Partial<Filamento>>({
    mutationFn: async (payload) => {
      const { data } = await api.post<ApiResponse<Filamento>>('/filamentos', { ...payload, color: payload.color ?? payload.color_nombre })
      return data.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['filamentos'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useUpdateFilamento() {
  const queryClient = useQueryClient()
  return useMutation<Filamento, Error, { id: number; payload: Partial<Filamento> }>({
    mutationFn: async ({ id, payload }) => {
      const { data } = await api.put<ApiResponse<Filamento>>(
        `/filamentos/${id}`,
        { ...payload, color: payload.color ?? payload.color_nombre }
      )
      return data.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['filamentos'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useDeleteFilamento() {
  const queryClient = useQueryClient()
  return useMutation<void, Error, number>({
    mutationFn: async (id) => {
      await api.delete(`/filamentos/${id}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['filamentos'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useUpdateStockFilamento() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, delta }: { id: number; delta: number }) => {
      const res = await api.put<ApiResponse<{ filamento: Filamento; delta: number; stock_nuevo: number }>>(
        `/filamentos/${id}/stock`,
        { delta }
      )
      return res.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['filamentos'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}
