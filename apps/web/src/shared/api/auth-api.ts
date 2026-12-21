import type {
  AvatarResponse,
  CatalogueLocale,
  ChangePasswordInput,
  ForgotPasswordInput,
  LoginInput,
  MfaBrowserSignInPending,
  RegisterInput,
  ResendVerificationInput,
  ResetPasswordInput,
  SessionsListResponse,
  UpdateProfileInput,
  UserResponse,
  VerifyEmailInput,
} from '@amcore/shared'

import { getErrorCode } from './errors'
import { apiClient } from './http-client'

interface UserEnvelope {
  user: UserResponse
  contextSession?: string
}

interface MeResponse {
  /** `null` when the access token is valid but its user no longer exists. */
  user: UserResponse | null
  contextSession?: string
}

interface MessageResponse {
  message: string
}

/** The application composition selects a literal endpoint family, never user input. */
export type AuthActionBase = '/auth' | '/product-admin/auth'
export type BrowserLoginResponse = UserEnvelope | MfaBrowserSignInPending

/** A live attempt requires an explicit decision before new credentials are dispatched. */
export class PendingBrowserFlowError extends Error {
  constructor(public readonly flowBinding: string) {
    super('PENDING_BROWSER_FLOW')
  }
}

export class ActiveBrowserSessionError extends Error {
  constructor(
    public readonly base: AuthActionBase | '/console/auth',
    public readonly contextSession: string
  ) {
    super('BROWSER_SESSION_ACTIVE')
  }
}

/** The server rejected the neutral preparation before receiving form credentials. */
export class BrowserPreparationChangedError extends Error {
  constructor(cause: unknown) {
    super('BROWSER_PREPARATION_CHANGED', { cause })
  }
}

export interface BrowserSignInEntry {
  returnEntryId?: string
  entryKind?: 'console'
  locale?: CatalogueLocale
}

export async function startBrowserSignIn(
  base: AuthActionBase | '/console/auth',
  entry: BrowserSignInEntry & { intent: 'sign-in' | 'register' | 'recover' | 'passive' },
  signal?: AbortSignal
): Promise<string> {
  const bootstrap = await apiClient
    .post<
      | { attemptId: string }
      | { kind: 'resume_required'; flowBinding: string }
      | { kind: 'session_active'; contextSession: string }
    >(`${base}/browser-context`, entry, { signal })
    .catch((error: unknown) => {
      if (getErrorCode(error) === 'AUTH_CONTEXT_CHANGED')
        throw new BrowserPreparationChangedError(error)
      throw error
    })
  if ('kind' in bootstrap) {
    if (bootstrap.kind === 'session_active')
      throw new ActiveBrowserSessionError(base, bootstrap.contextSession)
    throw new PendingBrowserFlowError(bootstrap.flowBinding)
  }
  return bootstrap.attemptId
}

async function passwordSignIn(
  base: AuthActionBase,
  data: LoginInput,
  entry?: BrowserSignInEntry
): Promise<BrowserLoginResponse> {
  const attemptId = await startBrowserSignIn(base, { ...entry, intent: 'sign-in' })
  return apiClient.post<BrowserLoginResponse>(`${base}/login`, data, {
    headers: { 'x-amcore-login-attempt': attemptId },
  })
}

export function authActions(base: AuthActionBase, entry?: BrowserSignInEntry) {
  return {
    login: (data: LoginInput) => passwordSignIn(base, data, entry),
    logout: (contextSession?: string) =>
      apiClient.post<MessageResponse>(`${base}/logout`, undefined, {
        headers: contextSession ? { 'x-amcore-context-session': contextSession } : {},
      }),
    changePassword: (data: ChangePasswordInput, contextSession: string) =>
      apiClient.post<void>(`${base}/change-password`, data, {
        headers: { 'x-amcore-context-session': contextSession },
      }),
    forgotPassword: (data: ForgotPasswordInput) =>
      apiClient.post<MessageResponse>(`${base}/forgot-password`, data),
    resetPassword: (data: ResetPasswordInput) =>
      apiClient.post<void>(`${base}/reset-password`, data),
    verifyEmail: (data: VerifyEmailInput) => apiClient.post<void>(`${base}/verify-email`, data),
    resendVerification: (data: ResendVerificationInput) =>
      apiClient.post<MessageResponse>(`${base}/resend-verification`, data),
  }
}

/**
 * All calls go through this app's own same-origin `/api/*` Route Handlers
 * (ADR-068), never `apps/api` directly — no access token ever reaches this
 * client. Completed login and registration return a user envelope. Login
 * can also return 202 with a restricted MFA flow instead of a session.
 */
export const authApi = {
  register: async (data: RegisterInput): Promise<UserEnvelope> => {
    const attemptId = await startBrowserSignIn('/auth', { intent: 'register' })
    return apiClient.post<UserEnvelope>('/auth/register', data, {
      headers: { 'x-amcore-login-attempt': attemptId },
    })
  },

  login: (data: LoginInput): Promise<BrowserLoginResponse> => passwordSignIn('/auth', data),

  logout: (contextSession?: string): Promise<MessageResponse> =>
    apiClient.post<MessageResponse>('/auth/logout', undefined, {
      headers: contextSession ? { 'x-amcore-context-session': contextSession } : {},
    }),

  // Always the same enumeration-safe message regardless of whether the
  // account exists — never rendered as-is (it's backend English prose);
  // the frontend shows its own translated confirmation on success instead.
  forgotPassword: (data: ForgotPasswordInput): Promise<MessageResponse> =>
    apiClient.post<MessageResponse>('/auth/forgot-password', data),

  resetPassword: (data: ResetPasswordInput): Promise<void> =>
    apiClient.post<void>('/auth/reset-password', data),

  verifyEmail: (data: VerifyEmailInput): Promise<void> =>
    apiClient.post<void>('/auth/verify-email', data),

  resendVerification: (data: ResendVerificationInput): Promise<MessageResponse> =>
    apiClient.post<MessageResponse>('/auth/resend-verification', data),

  getMe: async (signal?: AbortSignal): Promise<MeResponse> => {
    let contextSession: string | undefined
    const result = await apiClient.get<MeResponse>('/auth/me', {
      signal,
      onResponseHeaders: (headers) => {
        contextSession = headers.get('x-amcore-context-session') ?? undefined
      },
    })
    return { ...result, ...(contextSession ? { contextSession } : {}) }
  },

  updateMe: (data: UpdateProfileInput): Promise<UserEnvelope> =>
    apiClient.patch<UserEnvelope>('/auth/me', data),

  // `/auth/sessions*` are dedicated Route Handlers, not the generic proxy —
  // the backend identifies the "current" session from the raw
  // `refresh_token` cookie, which the generic proxy never forwards. See
  // `shared/api/bff/sessions-handler.ts`. `locale` is sent explicitly as
  // `Accept-Language` — the BFF route isn't under `[locale]`, so it cannot
  // infer the active UI locale on its own, and the browser's own
  // `Accept-Language` need not match the manually selected UI language.
  getSessions: (
    page: number,
    limit: number,
    locale: CatalogueLocale
  ): Promise<SessionsListResponse> =>
    apiClient.get<SessionsListResponse>(`/auth/sessions?page=${page}&limit=${limit}`, {
      headers: { 'Accept-Language': locale },
    }),

  revokeSession: (sessionId: string): Promise<void> =>
    apiClient.delete<void>(`/auth/sessions/${encodeURIComponent(sessionId)}`),

  revokeOtherSessions: (): Promise<void> => apiClient.delete<void>('/auth/sessions'),

  // `/auth/me/avatar` needs no dedicated Route Handler — the generic proxy
  // already streams request bodies unmodified, which is exactly what a
  // multipart upload needs.
  uploadAvatar: (file: File): Promise<AvatarResponse> => {
    const form = new FormData()
    form.set('file', file)
    return apiClient.postForm<AvatarResponse>('/auth/me/avatar', form)
  },

  deleteAvatar: (): Promise<void> => apiClient.delete<void>('/auth/me/avatar'),
}
