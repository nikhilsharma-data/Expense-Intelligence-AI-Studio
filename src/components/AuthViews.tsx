import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { ApiError, apiRequest } from '../api';
import authHeroImg from '../assets/images/auth_finance_hero_1797320890709.jpg';

export function PasswordResetView({
  token,
  onComplete,
}: {
  token: string;
  onComplete: (notice: string) => void;
}) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await apiRequest<{ message: string }>('reset-password', {
        method: 'POST',
        body: { token, new_password: newPassword },
      });
      onComplete('Password reset successfully. You can now sign in.');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Could not reach the password reset service. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f6f7f5] px-6 py-12">
      <div className="w-full max-w-md rounded-2xl border border-[#e4e7e4] bg-white p-8 shadow-xs">
        <div className="mb-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0f766e] font-display text-xs font-bold text-white">
              EI
            </div>
            <span className="font-display text-sm font-semibold text-slate-900">
              Expense Intelligence
            </span>
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
            🔐 Reset your password
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Choose a new password with at least 8 characters.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            <span className="font-medium">Error: </span>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="reset-new-password"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              New password
            </label>
            <div className="relative">
              <input
                id="reset-new-password"
                type={showPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 pr-10 text-sm text-slate-900 placeholder-slate-400 transition-colors focus:border-[#0f766e] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f766e]/25"
                placeholder="Min. 8 characters"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1.5 text-slate-400 hover:text-slate-700"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="reset-confirm-password"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Confirm new password
            </label>
            <input
              id="reset-confirm-password"
              type={showPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-900 placeholder-slate-400 transition-colors focus:border-[#0f766e] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f766e]/25"
              placeholder="Re-enter your password"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="h-11 w-full rounded-lg bg-[#0f766e] px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#0d5e57] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f766e] disabled:opacity-60"
          >
            {loading ? 'Updating password...' : 'Reset password'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function AuthScreen({
  initialWarning,
  initialSuccess,
  onLoginSuccess,
}: {
  initialWarning: string | null;
  initialSuccess: string | null;
  onLoginSuccess: (payload: { userId: number; name: string; accessToken: string }) => void;
}) {
  const [tab, setTab] = useState<'login' | 'signup'>('login');
  const [warning, setWarning] = useState<string | null>(initialWarning);
  const [success, setSuccess] = useState<string | null>(initialSuccess);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [showForgot, setShowForgot] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotLoading, setForgotLoading] = useState(false);

  const [signupName, setSignupName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setWarning(null);

    if (!loginEmail.trim() || !loginPassword) {
      setError('Enter both email and password.');
      return;
    }

    setLoading(true);
    try {
      const { data } = await apiRequest<{
        status: string;
        user_id: number;
        name: string;
        access_token: string;
      }>('login', {
        method: 'POST',
        body: { email: loginEmail.trim(), password: loginPassword },
      });
      onLoginSuccess({
        userId: data.user_id,
        name: data.name,
        accessToken: data.access_token,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    setForgotError(null);
    setForgotMessage(null);
    if (!forgotEmail.trim()) {
      setForgotError('Enter your account email.');
      return;
    }
    setForgotLoading(true);
    try {
      const { data } = await apiRequest<{ message?: string }>('forgot-password', {
        method: 'POST',
        body: { email: forgotEmail.trim() },
      });
      setForgotMessage(data.message || 'If an account exists, a reset link will be sent.');
    } catch (err) {
      setForgotError(
        err instanceof ApiError
          ? err.message
          : 'Could not reach the password reset service. Please try again.',
      );
    } finally {
      setForgotLoading(false);
    }
  }

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setWarning(null);

    if (!signupName.trim() || !signupEmail.trim() || signupPassword.length < 6) {
      setError('Enter a name, valid email, and password with at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      await apiRequest('signup', {
        method: 'POST',
        body: {
          name: signupName.trim(),
          email: signupEmail.trim(),
          password: signupPassword,
        },
      });
      setSuccess('Account created! Sign in with your email and password to continue.');
      setLoginEmail(signupEmail.trim());
      setLoginPassword('');
      setSignupName('');
      setSignupEmail('');
      setSignupPassword('');
      setTab('login');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Signup failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen grid-cols-1 bg-[#f6f7f5] lg:grid-cols-12">
      {/* Left editorial visual panel — clean photography, minimal copy */}
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-stone-200 to-teal-900/20 lg:col-span-6 lg:flex">
        <img
          src={authHeroImg}
          alt="Sunlit stone workspace with matte emerald ceramic vessel symbolizing calm financial clarity"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/15 to-transparent" />

        <div className="absolute top-8 left-10 flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0f766e] font-display text-sm font-bold text-white shadow-sm">
            EI
          </div>
          <span className="font-display text-base font-semibold tracking-tight text-white drop-shadow-xs">
            Expense Intelligence
          </span>
        </div>

        <div className="absolute right-10 bottom-10 left-10 max-w-md">
          <h1 className="font-display text-3xl font-bold leading-tight tracking-tight text-white">
            Your money, clearly organized. ✨
          </h1>
          <p className="mt-2 text-sm text-white/85">
            Track spending, budgets, and monthly forecasts in one calm workspace.
          </p>
        </div>
      </div>

      {/* Right sign-in panel — immediate focal point on mobile and desktop */}
      <div className="flex items-center justify-center px-6 py-10 lg:col-span-6 lg:px-14">
        <div className="w-full max-w-[420px] rounded-2xl border border-[#e4e7e4] bg-white p-7 shadow-xs sm:p-9">
          {/* Mobile brand header */}
          <div className="mb-6 flex items-center gap-2.5 lg:hidden">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0f766e] font-display text-xs font-bold text-white">
              EI
            </div>
            <span className="font-display text-base font-semibold tracking-tight text-slate-900">
              Expense Intelligence
            </span>
          </div>

          <div className="mb-6">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              {tab === 'login' ? 'Welcome back 👋' : 'Create your account ✨'}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {tab === 'login'
                ? 'Sign in to view your statements and budgets.'
                : 'Start organizing your expenses in seconds.'}
            </p>
          </div>

          {warning && (
            <div
              role="status"
              className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              <span className="font-medium">Notice: </span>
              {warning}
            </div>
          )}
          {success && (
            <div
              role="status"
              className="mb-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
            >
              <span className="font-medium">Done: </span>
              {success}
            </div>
          )}

          {/* Segmented mode control */}
          <div className="mb-6 grid grid-cols-2 gap-1 rounded-lg bg-[#f1f4f2] p-1">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
              }}
              className={`h-9 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                tab === 'login'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('signup');
                setError(null);
              }}
              className={`h-9 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                tab === 'signup'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create account
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              <span className="font-medium">Unable to continue: </span>
              {error}
            </div>
          )}

          {tab === 'login' ? (
            <div>
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-email"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Email address
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-900 placeholder-slate-400 transition-colors focus:border-[#0f766e] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f766e]/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showLoginPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 pr-10 text-sm text-slate-900 placeholder-slate-400 transition-colors focus:border-[#0f766e] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f766e]/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((v) => !v)}
                      aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1.5 text-slate-400 hover:text-slate-700"
                    >
                      {showLoginPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="mt-1 h-11 w-full rounded-lg bg-[#0f766e] px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#0d5e57] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f766e] disabled:opacity-60"
                >
                  {loading ? 'Signing in...' : 'Sign in'}
                </button>
              </form>

              <div className="mt-4 flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setLoginEmail('alex.demo@example.com');
                    setLoginPassword('DemoPass123!');
                    setError(null);
                  }}
                  className="font-medium text-[#0f766e] transition-colors hover:text-[#0d5e57]"
                >
                  Fill demo account →
                </button>

                <button
                  type="button"
                  onClick={() => setShowForgot((prev) => !prev)}
                  className="inline-flex items-center gap-1 font-medium text-slate-500 transition-colors hover:text-slate-900"
                >
                  {showForgot ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  Forgot password?
                </button>
              </div>

              {showForgot && (
                <form
                  onSubmit={handleForgotPassword}
                  className="mt-4 space-y-3 border-t border-slate-100 pt-4"
                >
                  <div>
                    <label
                      htmlFor="forgot-email"
                      className="mb-1.5 block text-xs font-medium text-slate-600"
                    >
                      Account email
                    </label>
                    <input
                      id="forgot-email"
                      type="email"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder-slate-400 focus:border-[#0f766e] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={forgotLoading}
                    className="h-9 rounded-lg border border-slate-200 bg-[#f6f7f5] px-4 text-xs font-semibold text-slate-700 transition-colors hover:border-[#0f766e] hover:text-[#0f766e] disabled:opacity-60"
                  >
                    {forgotLoading ? 'Sending...' : 'Send reset link'}
                  </button>
                  {forgotMessage && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                      {forgotMessage}
                    </div>
                  )}
                  {forgotError && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                      {forgotError}
                    </div>
                  )}
                </form>
              )}
            </div>
          ) : (
            <form onSubmit={handleSignup} className="space-y-4">
              <div>
                <label
                  htmlFor="signup-name"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Full name
                </label>
                <input
                  id="signup-name"
                  type="text"
                  autoComplete="name"
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value)}
                  placeholder="Alex Morgan"
                  className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-900 placeholder-slate-400 transition-colors focus:border-[#0f766e] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f766e]/20"
                />
              </div>

              <div>
                <label
                  htmlFor="signup-email"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Email address
                </label>
                <input
                  id="signup-email"
                  type="email"
                  autoComplete="email"
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-900 placeholder-slate-400 transition-colors focus:border-[#0f766e] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f766e]/20"
                />
              </div>

              <div>
                <label
                  htmlFor="signup-password"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="signup-password"
                    type={showSignupPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={signupPassword}
                    onChange={(e) => setSignupPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 pr-10 text-sm text-slate-900 placeholder-slate-400 transition-colors focus:border-[#0f766e] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f766e]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSignupPassword((v) => !v)}
                    aria-label={showSignupPassword ? 'Hide password' : 'Show password'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1.5 text-slate-400 hover:text-slate-700"
                  >
                    {showSignupPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="mt-1 h-11 w-full rounded-lg bg-[#0f766e] px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#0d5e57] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f766e] disabled:opacity-60"
              >
                {loading ? 'Creating account...' : 'Create account'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
