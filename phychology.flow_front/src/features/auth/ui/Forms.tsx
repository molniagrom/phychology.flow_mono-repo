import { useRef, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { createPath, parsePath, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/shared/api'
import { SESSION_KEY } from '@/entities/session'
import { loginPsychologist, registerPsychologist } from '../api/auth'
import { authErrorMessage, loginSchema, registerSchema, type LoginFields, type RegisterFields } from '../model/forms'
import type { Copy } from '@/shared/i18n'

type AuthFormProps = { copy: Copy; link: (path: string) => string; onPendingChange: (pending: boolean) => void }

export function RegisterForm({ copy, link, onPendingChange }: AuthFormProps) {
  const navigate = useNavigate()
  const sending = useRef(false)
  const [serverError, setServerError] = useState('')
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<RegisterFields>({ resolver: zodResolver(registerSchema) })
  const submit = handleSubmit(async values => {
    setServerError('')
    try {
      await registerPsychologist({ displayName: values.displayName, email: values.email, password: values.password })
      const loginPath = parsePath(link('/login'))
      const params = new URLSearchParams(loginPath.search)
      params.set('registered', '1')
      navigate(createPath({ ...loginPath, search: `?${params}` }), { replace: true })
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) setError('email', { message: copy.authTaken }, { shouldFocus: true })
      if (error instanceof ApiError && error.status === 422) {
        for (const field of ['displayName', 'email', 'password'] as const) {
          if (error.fields[field]) setError(field, { message: copy.authFields }, { shouldFocus: true })
        }
      }
      setServerError(authErrorMessage(error, copy))
    }
  })
  return <form className="auth-form" noValidate onSubmit={event => {
    if (sending.current) { event.preventDefault(); return }
    sending.current = true
    onPendingChange(true)
    void submit(event).finally(() => { sending.current = false; onPendingChange(false) })
  }} aria-busy={isSubmitting} onInput={() => setServerError('')}>
    <label htmlFor="displayName">{copy.name}</label><input id="displayName" autoComplete="name" {...register('displayName')} aria-invalid={!!errors.displayName} aria-describedby="displayName-error" /><small id="displayName-error" role="alert">{errors.displayName && copy.authNameRule}</small>
    <label htmlFor="register-email">{copy.email}</label><input id="register-email" type="email" autoComplete="email" {...register('email')} aria-invalid={!!errors.email} aria-describedby="register-email-error" /><small id="register-email-error" role="alert">{errors.email && copy.authEmailRule}</small>
    <label htmlFor="register-password">{copy.password}</label><input id="register-password" type="password" autoComplete="new-password" {...register('password')} aria-invalid={!!errors.password} aria-describedby="register-password-error" /><small id="register-password-error" role="alert">{errors.password && copy.authPasswordRule}</small>
    <label htmlFor="confirmPassword">{copy.authConfirm}</label><input id="confirmPassword" type="password" autoComplete="new-password" {...register('confirmPassword')} aria-invalid={!!errors.confirmPassword} aria-describedby="confirmPassword-error" /><small id="confirmPassword-error" role="alert">{errors.confirmPassword && copy.authConfirmRule}</small>
    {serverError && <p role="alert">{serverError}</p>}
    <button className="button button-gold auth-submit" disabled={isSubmitting}>{isSubmitting ? copy.authRegistering : copy.register}</button>
  </form>
}

export function LoginForm({ copy, link, onPendingChange }: AuthFormProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const sending = useRef(false)
  const [serverError, setServerError] = useState('')
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<LoginFields>({ resolver: zodResolver(loginSchema) })
  const submit = handleSubmit(async values => {
    setServerError('')
    try {
      const user = await loginPsychologist(values)
      await queryClient.cancelQueries({ queryKey: SESSION_KEY })
      queryClient.setQueryData(SESSION_KEY, user)
      navigate(link('/psychologist/dashboard'), { replace: true })
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) {
        for (const field of ['email', 'password'] as const) {
          if (error.fields[field]) setError(field, { message: copy.authFields }, { shouldFocus: true })
        }
      }
      setServerError(authErrorMessage(error, copy))
    }
  })
  return <form className="auth-form" noValidate onSubmit={event => {
    if (sending.current) { event.preventDefault(); return }
    sending.current = true
    onPendingChange(true)
    void submit(event).finally(() => { sending.current = false; onPendingChange(false) })
  }} aria-busy={isSubmitting} onInput={() => setServerError('')}>
    <label htmlFor="login-email">{copy.email}</label><input id="login-email" type="email" autoComplete="username" {...register('email')} aria-invalid={!!errors.email} aria-describedby="login-email-error" /><small id="login-email-error" role="alert">{errors.email && copy.authEmailRule}</small>
    <label htmlFor="login-password">{copy.password}</label><input id="login-password" type="password" autoComplete="current-password" {...register('password')} aria-invalid={!!errors.password} aria-describedby="login-password-error" /><small id="login-password-error" role="alert">{errors.password && copy.authLoginPasswordRule}</small>
    {serverError && <p role="alert">{serverError}</p>}
    <button className="button button-gold auth-submit" disabled={isSubmitting}>{isSubmitting ? copy.authSigningIn : copy.login}</button>
  </form>
}
