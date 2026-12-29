import React, { useState } from 'react';
import { AlertCircle, ArrowRight, KeyRound, Lock, Mail, UserPlus, Users } from 'lucide-react';
import { api, AuthMeResponse, ServerUser } from '../utils/api';
import { BrandMark } from './BrandMark';

interface AuthScreenProps {
  yandexEnabled: boolean;
  inviteToken: string | null;
  inviteInfo: { roomName: string; role?: 'editor' | 'textEditor' | 'viewer' } | null;
  inviteError: string | null;
  initialError: string | null;
  onAuthenticated: (user: ServerUser) => void;
  onDismissInvite: () => void;
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  yandex_not_configured: 'Вход через Яндекс ID не настроен на сервере. Используйте вход по логину и паролю.',
  yandex_failed: 'Не удалось войти через Яндекс ID. Попробуйте ещё раз.',
  yandex_token: 'Яндекс ID не подтвердил вход. Попробуйте ещё раз.',
  yandex_info: 'Не удалось получить данные профиля Яндекса. Попробуйте ещё раз.',
};

export function AuthScreen({
  yandexEnabled,
  inviteToken,
  inviteInfo,
  inviteError,
  initialError,
  onAuthenticated,
  onDismissInvite,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [login, setLogin] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const yandexError = initialError ? AUTH_ERROR_MESSAGES[initialError] || initialError : null;
  const shownError = error || yandexError || inviteError;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    if (!login.trim() || !password) {
      setError('Введите логин и пароль');
      return;
    }
    if (mode === 'register' && password.length < 6) {
      setError('Пароль должен быть не короче 6 символов');
      return;
    }
    setSubmitting(true);
    try {
      const res: AuthMeResponse =
        mode === 'login'
          ? await api.login({ login: login.trim(), password })
          : await api.register({ login: login.trim(), displayName: displayName.trim(), password });
      if (res.user) onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось выполнить вход');
    } finally {
      setSubmitting(false);
    }
  };

  const returnTo = `${window.location.pathname}${window.location.search}`;

  return (
    <div className="auth-screen">
      <div className="auth-shell">
        <div className="auth-hero">
          <div className="auth-brand">
            <BrandMark />
            <div className="brand-text">
              <span className="brand-name">Корни</span>
              <span className="brand-tagline">семейное древо</span>
            </div>
          </div>
          <h1>Семейная история — вместе</h1>
          <p>
            Древо хранится на сервере в общей комнате. Приглашайте родных по ссылке, редактируйте вместе и
            возвращайтесь к любой версии из истории изменений.
          </p>
          <ul className="auth-features">
            <li>
              <Users size={16} /> Общая комната для всей семьи
            </li>
            <li>
              <KeyRound size={16} /> Вход по паролю или через Яндекс ID
            </li>
            <li>
              <ArrowRight size={16} /> История правок с авторами и откатом
            </li>
          </ul>
        </div>

        <div className="auth-panel">
          <div className="auth-tabs" role="tablist" aria-label="Вход или регистрация">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
            >
              Войти
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
            >
              Регистрация
            </button>
          </div>

          {inviteToken && (
            <div className={`auth-invite-banner ${inviteError ? 'error' : ''}`}>
              <Users size={16} />
              {inviteError ? (
                <span>{inviteError}</span>
              ) : inviteInfo ? (
                <span>
                  Вас приглашают в древо <strong>«{inviteInfo.roomName}»</strong>
                  {inviteInfo.role === 'viewer'
                    ? ' с доступом «только чтение»'
                    : inviteInfo.role === 'textEditor'
                      ? ' с правом редактировать сведения'
                      : ''}
                  . Войдите или создайте аккаунт, чтобы присоединиться.
                </span>
              ) : (
                <span>Проверяем ссылку-приглашение…</span>
              )}
              {inviteError && (
                <button type="button" className="auth-invite-dismiss" onClick={onDismissInvite}>
                  Продолжить без приглашения
                </button>
              )}
            </div>
          )}

          <form className="auth-form" onSubmit={handleSubmit}>
            <label className="field">
              <span className="field-label">Логин</span>
              <div className="auth-input-wrap">
                <Mail size={15} />
                <input
                  className="input"
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                  placeholder="например, anna или anna@mail.ru"
                  autoComplete="username"
                  autoFocus
                />
              </div>
            </label>

            {mode === 'register' && (
              <label className="field">
                <span className="field-label">Как вас зовут</span>
                <div className="auth-input-wrap">
                  <UserPlus size={15} />
                  <input
                    className="input"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Имя, которое увидят родные в истории"
                    autoComplete="name"
                  />
                </div>
              </label>
            )}

            <label className="field">
              <span className="field-label">Пароль</span>
              <div className="auth-input-wrap">
                <Lock size={15} />
                <input
                  className="input"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'Не короче 6 символов' : 'Ваш пароль'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                />
              </div>
            </label>

            {shownError && (
              <div className="auth-error" role="alert">
                <AlertCircle size={15} />
                <span>{shownError}</span>
              </div>
            )}

            <button type="submit" className="btn btn-primary auth-submit" disabled={submitting}>
              {submitting ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Создать аккаунт'}
              <ArrowRight size={16} />
            </button>
          </form>

          <div className="auth-divider">
            <span>или</span>
          </div>

          {yandexEnabled ? (
            <a className="btn auth-yandex" href={api.yandexStartUrl(returnTo)}>
              <span className="auth-yandex-logo" aria-hidden="true">
                Я
              </span>
              Войти через Яндекс ID
            </a>
          ) : (
            <button type="button" className="btn auth-yandex is-disabled" disabled title="Для Яндекс ID нужны YANDEX_CLIENT_ID и YANDEX_CLIENT_SECRET на сервере">
              <span className="auth-yandex-logo" aria-hidden="true">
                Я
              </span>
              Войти через Яндекс ID
            </button>
          )}
          {!yandexEnabled && (
            <p className="auth-yandex-hint">
              Вход через Яндекс ID появится, когда на сервере будут настроены <code>YANDEX_CLIENT_ID</code> и{' '}
              <code>YANDEX_CLIENT_SECRET</code>.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
