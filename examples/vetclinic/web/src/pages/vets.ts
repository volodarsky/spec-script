import { useQueries } from '@tanstack/react-query'
import { api, hooks } from '../api'

/** Врачи филиала с ФИО: список id — у филиала, имена — из карточек сотрудников; loading — список ещё не полон. */
export function useClinicVets(clinicId: string) {
  const clinic = hooks.useGetClinic(clinicId)
  const staff = useQueries({
    queries: (clinic.data?.vetIds ?? []).map(id => ({ queryKey: ['api', 'getStaff', id], queryFn: ({ signal }: { signal: AbortSignal }) => api.getStaff(id, { signal }) })),
  })
  return { vets: staff.flatMap(s => (s.data && s.data.status === 'Active' ? [s.data] : [])), loading: clinic.isPending || staff.some(s => s.isPending) }
}
