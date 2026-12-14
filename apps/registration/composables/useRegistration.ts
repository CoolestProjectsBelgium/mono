import type { ApprovalDto, QuestionDto, TshirtGroupDto, DojoDto, MunicipalityDto } from '~/types/api'
import { buildRegistrationPayload, type RegistrationFormState } from '~/utils/registration-payload'
import { getApiErrorMessage } from '~/utils/api-response'
import { mapApiMessageToFieldErrors } from '~/utils/validation/map-api-errors'

export type SubmitRegistrationResult =
  /** `activated`: the API activated it at once (a staff session was present). */
  | { ok: true, activated: boolean }
  | { ok: false, error?: string, fieldErrors?: Record<string, string> }

export function useRegistration() {
  const { apiFetch } = useApiClient()
  const { locale, t } = useI18n()
  const { notify } = useNotification()

  const langHeaders = () => ({ 'Accept-Language': locale.value })

  async function fetchTshirts(): Promise<TshirtGroupDto[] | null> {
    return apiFetch<TshirtGroupDto[]>('/tshirts', { headers: langHeaders() })
  }

  async function fetchQuestions(): Promise<QuestionDto[] | null> {
    return apiFetch<QuestionDto[]>('/questions', { headers: langHeaders() })
  }

  async function fetchDojos(): Promise<DojoDto[] | null> {
    return apiFetch<DojoDto[]>('/dojos', { headers: langHeaders() })
  }

  async function fetchApprovals(): Promise<ApprovalDto[] | null> {
    return apiFetch<ApprovalDto[]>('/approvals', { headers: langHeaders() })
  }

  async function fetchMunicipalities(): Promise<MunicipalityDto[] | null> {
    return apiFetch<MunicipalityDto[]>('/municipalities', { headers: langHeaders() })
  }

  async function submitRegistration(form: RegistrationFormState): Promise<SubmitRegistrationResult> {
    const payload = buildRegistrationPayload(form)
    try {
      const created = await apiFetch<{ id?: unknown } | null>('/registration', {
        method: 'POST',
        body: payload,
      })
      // Anonymous registrations get no body (a confirmation mail follows);
      // with a staff session the API returns the activated user.
      return { ok: true, activated: typeof created?.id === 'number' }
    }
    catch (error) {
      const apiMessage = getApiErrorMessage(error)
      const mapped = mapApiMessageToFieldErrors(apiMessage ?? '', t)
      notify('error', 'error_An error occurred', undefined, mapped.message)
      return { ok: false, error: mapped.message, fieldErrors: mapped.fieldErrors }
    }
  }

  return {
    fetchTshirts,
    fetchQuestions,
    fetchDojos,
    fetchApprovals,
    fetchMunicipalities,
    submitRegistration,
    buildRegistrationPayload,
  }
}
