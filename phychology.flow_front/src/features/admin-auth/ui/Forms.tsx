import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Icon } from '@/shared/ui'
import { ApiError } from '@/shared/api'
import { errorText, type AdminCopy } from '@/shared/i18n/adminCopy'
import { loginAdmin, loginSchema, logoutAdmin } from '../api/adminAuth'

export function AdminLoginForm({ c }: { c: AdminCopy }) {
  const [visible, setVisible] = useState(false)
  const client = useQueryClient()
  const lock = useRef(false)
  const { register, handleSubmit, getValues, resetField, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' },
  })
  const login = useMutation({
    mutationFn: () => loginAdmin(client, getValues()), retry: false, networkMode: 'always',
    onError(error) {
      if (error instanceof ApiError && error.status === 422) {
        for (const field of ['email', 'password'] as const) if (error.fields[field]) setError(field, { message: c.invalid })
      }
    },
    onSettled: () => { resetField('password', { keepError: true }); setVisible(false) },
  })
  const submit = handleSubmit(async () => { await login.mutateAsync().catch(() => undefined) })
  return <form noValidate onSubmit={e => {
    e.preventDefault()
    if (lock.current) return
    lock.current = true
    void submit(e).finally(() => { lock.current = false })
  }} onInput={() => { if (login.isError) login.reset() }}>
    <label htmlFor="admin-email">{c.email}</label>
    <input id="admin-email" type="email" autoComplete="username" {...register('email')} readOnly={isSubmitting} aria-invalid={!!errors.email} aria-describedby="admin-email-error" />
    <small role="alert" id="admin-email-error">{errors.email && c.badEmail}</small>
    <label htmlFor="admin-password">{c.password}</label>
    <div className="ad-password">
      <input id="admin-password" type={visible ? 'text' : 'password'} autoComplete="current-password" {...register('password')} readOnly={isSubmitting} aria-invalid={!!errors.password} aria-describedby="admin-password-error" />
      <button type="button" aria-pressed={visible} aria-label={visible ? c.hide : c.show} onClick={() => setVisible(!visible)}><Icon name={visible ? 'eyeOff' : 'eye'} /></button>
    </div>
    <small role="alert" id="admin-password-error">{errors.password && c.badPassword}</small>
    {login.error && <p role="alert">{errorText(c, login.error)}</p>}
    <button className="ad-primary" disabled={isSubmitting}>{isSubmitting ? c.loading : c.enter}</button>
  </form>
}

export function AdminLogoutButton({ c }: { c: AdminCopy }) {
  const client = useQueryClient()
  const exit = useMutation({ mutationFn: () => logoutAdmin(client), retry: false, networkMode: 'always' })
  return <>
    <button disabled={exit.isPending} onClick={() => exit.mutate()}>{exit.isPending ? c.loading : c.exit}</button>
    {exit.isError && <span role="alert">{c.logoutError}</span>}
  </>
}
