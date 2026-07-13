import { useState } from 'react'
import type { FormEvent } from 'react'
import { isSupabaseConfigured } from '../supabase'
import { ThemeMenu } from './ThemeMenu'
import { IconLayers } from './Icons'

interface Props {
  onSignIn: (
    email: string,
    password: string,
  ) => Promise<{ error: { message: string } | null }>
  onSignUp: (
    email: string,
    password: string,
  ) => Promise<{ error: { message: string } | null }>
}

type Mode = 'signin' | 'signup'

/** Экран входа/регистрации по email + паролю (Supabase Auth). */
export function AuthScreen({ onSignIn, onSignUp }: Props) {
  const [mode, setMode] = useState<Mode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setError('')
    setInfo('')
    if (!email.trim() || password.length < 6) {
      setError('Введите email и пароль не короче 6 символов.')
      return
    }
    setBusy(true)
    try {
      const { error } =
        mode === 'signin'
          ? await onSignIn(email.trim(), password)
          : await onSignUp(email.trim(), password)
      if (error) {
        setError(translateError(error.message))
      } else if (mode === 'signup') {
        setInfo(
          'Аккаунт создан. Если включено подтверждение по email — проверьте почту, затем войдите.',
        )
        setMode('signin')
      }
    } catch {
      setError('Не удалось связаться с сервером. Проверьте интернет.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative z-[1] grid h-app place-items-center px-5 safe-t safe-b safe-x">
      {/* Смена темы доступна и до входа */}
      <div className="absolute right-3 top-3">
        <ThemeMenu />
      </div>
      <div className="modal w-full max-w-[380px] rounded-xl3 p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="glass grid h-11 w-11 shrink-0 place-items-center rounded-xl2">
            <IconLayers className="h-6 w-6 text-ink" />
          </div>
          <div>
            <div className="text-[18px] font-bold leading-none tracking-tight">
              Bekmrz Board
            </div>
            <div className="text-dim mt-1 text-xs">
              {mode === 'signin' ? 'Вход в аккаунт' : 'Регистрация'}
            </div>
          </div>
        </div>

        {!isSupabaseConfigured && (
          <div className="mb-4 rounded-xl2 border border-amber-400/30 bg-amber-400/10 px-3 py-2.5 text-[12.5px] text-amber-200">
            Supabase не настроен: заполните VITE_SUPABASE_URL и
            VITE_SUPABASE_ANON_KEY в .env.local и перезапустите.
          </div>
        )}

        <form onSubmit={submit}>
          <label className="text-dim mb-1.5 block text-xs font-semibold">
            Email
          </label>
          <input
            className="input mb-3"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />

          <label className="text-dim mb-1.5 block text-xs font-semibold">
            Пароль
          </label>
          <input
            className="input mb-4"
            type="password"
            autoComplete={
              mode === 'signin' ? 'current-password' : 'new-password'
            }
            placeholder="Минимум 6 символов"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />

          {error && (
            <div className="mb-3 text-[12.5px] text-rose-300">{error}</div>
          )}
          {info && (
            <div className="mb-3 text-[12.5px] text-emerald-300">{info}</div>
          )}

          <button
            type="submit"
            className="btn btn-primary w-full justify-center"
            disabled={busy || !isSupabaseConfigured}
          >
            {busy
              ? 'Подождите…'
              : mode === 'signin'
                ? 'Войти'
                : 'Создать аккаунт'}
          </button>
        </form>

        <div className="text-dim mt-4 text-center text-[13px]">
          {mode === 'signin' ? 'Нет аккаунта?' : 'Уже есть аккаунт?'}{' '}
          <button
            className="font-semibold text-ink underline-offset-2 hover:underline"
            onClick={() => {
              setMode(mode === 'signin' ? 'signup' : 'signin')
              setError('')
              setInfo('')
            }}
          >
            {mode === 'signin' ? 'Зарегистрироваться' : 'Войти'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Перевод типовых ошибок Supabase на русский. */
function translateError(msg: string): string {
  const m = msg.toLowerCase()
  if (m.includes('invalid login')) return 'Неверный email или пароль.'
  if (m.includes('already registered') || m.includes('already exists'))
    return 'Такой email уже зарегистрирован — войдите.'
  if (m.includes('email not confirmed'))
    return 'Email не подтверждён. Проверьте почту.'
  if (m.includes('password')) return 'Пароль слишком простой или короткий.'
  return msg
}
