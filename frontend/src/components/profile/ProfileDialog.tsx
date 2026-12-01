import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ApiError, getProfile, startGoogleProfileVerification, updateProfile } from '../../api/client';
import { useAuth } from '../../hooks/useAuth';
import type { AuthUser } from '../../types';

interface Fields { username: string; email: string; password: string; currentPassword: string }
const emptyFields: Fields = { username: '', email: '', password: '', currentPassword: '' };

type ProfileVerification = NonNullable<Awaited<ReturnType<typeof getProfile>>['credentialVerification']>;
export type VerificationResult = 'verified' | 'recent-sign-in' | 'unavailable' | 'failed';
const passwordVerification: ProfileVerification = { method: 'password', verified: false };
const verificationMessages: Record<VerificationResult, string> = {
  verified: 'Google verification has expired. Try again.',
  'recent-sign-in': 'Sign out of your Google Account, sign in again, then retry verification here.',
  unavailable: 'Google didn’t provide the sign-in time. Credential changes are locked until verification is available.',
  failed: 'Couldn’t verify your Google account. Try again with the account linked to Vantage.',
};


/** Account editing stays in the existing avatar flow; credentials remain in this dialog only. */
export default function ProfileDialog({ onClose, verificationResult }: {
  onClose: () => void;
  verificationResult?: VerificationResult;
}) {
  const { login, invalidateSession } = useAuth();
  const [verification, setVerification] = useState<ProfileVerification>(passwordVerification);
  const [verifying, setVerifying] = useState(false);
  const [profile, setProfile] = useState<AuthUser | null>(null);
  const [fields, setFields] = useState<Fields>(emptyFields);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const uid = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const savingRef = useRef(false);
  const googleOnly = verification.method === 'google';
  const credentialsLocked = googleOnly && !verification.verified;

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => {
      controllerRef.current?.abort();
      document.body.style.overflow = overflow;
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError(null);
    getProfile(controller.signal).then(({ user, credentialVerification }) => {
      if (controller.signal.aborted) return;
      setProfile(user);
      setVerification(credentialVerification ?? passwordVerification);
      if (verificationResult && credentialVerification?.method === 'google' && !credentialVerification.verified) {
        setError(verificationMessages[verificationResult]);
      }
      setFields({ ...emptyFields, username: user.username, email: user.email });
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) invalidateSession();
      else setError("Couldn't load your profile. Try again.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt, invalidateSession, verificationResult]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!profile || savingRef.current || verifying) return;
    setSaved(false);
    const username = fields.username.trim();
    const email = fields.email.trim().toLowerCase();
    if (!username || username.length > 100) { setError('Enter a username (up to 100 characters).'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) { setError('Enter a valid email address.'); return; }
    if (fields.password && (fields.password.length < 8 || new TextEncoder().encode(fields.password).length > 72)) {
      setError('Use at least 8 characters and at most 72 bytes for your new password.'); return;
    }
    const changes: Parameters<typeof updateProfile>[0] = {};
    if (username !== profile.username) changes.username = username;
    if (email !== profile.email) changes.email = email;
    if (fields.password) changes.password = fields.password;
    if (Object.keys(changes).length === 0) { setError('Make a change before saving.'); return; }
    const changesCredentials = Boolean(changes.email || changes.password);
    if (changesCredentials && credentialsLocked) { setError('Verify your Google account first.'); return; }
    if ((changes.email || changes.password) && fields.currentPassword) changes.currentPassword = fields.currentPassword;
    const controller = new AbortController();
    controllerRef.current = controller;
    savingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const { user, credentialVerification } = await updateProfile(changes, controller.signal);
      if (controller.signal.aborted) return;
      setProfile(user);
      setVerification(credentialVerification ?? passwordVerification);
      setFields({ ...emptyFields, username: user.username, email: user.email });
      login(user);
      setSaved(true);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) { invalidateSession(); return; }
      if (googleOnly && changesCredentials && failure instanceof ApiError && failure.status === 403) {
        setVerification({ method: 'google', verified: false });
        setFields((previous) => ({ ...previous, email: profile.email, password: '' }));
      }
      setError(failure instanceof ApiError && failure.status < 500 ? failure.message : "Couldn't save your profile. Try again.");
    } finally {
      savingRef.current = false;
      if (!controller.signal.aborted) setSubmitting(false);
    }
  }

  async function verifyWithGoogle() {
    if (verifying || savingRef.current) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setVerifying(true);
    setError(null);
    try {
      const { authorizationUrl } = await startGoogleProfileVerification(controller.signal);
      if (!controller.signal.aborted) window.location.assign(authorizationUrl);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) { invalidateSession(); return; }
      setError('Couldn’t start Google verification. Please try again.');
      setVerifying(false);
    }
  }

  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') { event.stopPropagation(); onClose(); return; }
    if (event.key !== 'Tab') return;
    const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])') ?? [])];
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }

  return <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/70 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Profile" tabIndex={-1} onKeyDown={keyboard} className="max-h-[calc(100dvh-2rem)] w-full max-w-[30rem] overflow-y-auto rounded-2xl border border-white/10 bg-vt-bar p-5 text-slate-100 shadow-2xl focus:outline-none sm:p-6">
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 className="m-0 text-lg font-semibold">Profile</h2>
        <button type="button" aria-label="Close profile" onClick={onClose} className="grid size-8 place-items-center rounded-full text-vt-muted hover:bg-white/10 hover:text-white">×</button>
      </div>
      {loading ? <p role="status" className="text-sm text-vt-muted">Loading profile…</p> : profile ? <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        {([
          ['username', 'Username', 'text', 'username'],
          ['email', 'Email', 'email', 'email'],
          ['password', 'New password', 'password', 'new-password'],
          ['currentPassword', 'Current password', 'password', 'current-password'],
        ] as const).filter(([name]) => !googleOnly || name !== 'currentPassword').map(([name, label, type, autoComplete]) => <div key={name} className="flex flex-col gap-1.5">
          <label htmlFor={`${uid}-${name}`} className="text-xs font-medium text-slate-300">{label}</label>
          <input id={`${uid}-${name}`} type={type} autoComplete={autoComplete} value={fields[name]} disabled={submitting || verifying || (credentialsLocked && name !== 'username')} onChange={(event) => { setFields((previous) => ({ ...previous, [name]: event.target.value })); setSaved(false); }} className="rounded-lg border border-transparent bg-vt-field px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-vt-blue" />
        </div>)}
        {googleOnly ? (
          credentialsLocked ? (
            <div className="flex flex-col items-start gap-2">
              <p className="m-0 text-xs text-vt-muted">Verify your Google account before changing your email or adding a password.</p>
              <button type="button" disabled={submitting || verifying} onClick={verifyWithGoogle} className="rounded-lg border border-white/15 px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-60">
                {verifying ? 'Opening Google…' : 'Verify with Google'}
              </button>
            </div>
          ) : <p role="status" className="m-0 text-xs text-vt-muted">Google verified. You can change your email or add a password now.</p>
        ) : (
          <p className="m-0 text-xs text-vt-muted">Leave the new password blank to keep it. Email or password changes require your current password.</p>
        )}
        {error && <p role="alert" className="m-0 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</p>}
        {saved && <p role="status" className="m-0 text-sm text-slate-200">Profile saved.</p>}
        <button type="submit" disabled={submitting || verifying} aria-busy={submitting} className="rounded-lg bg-vt-action py-2.5 text-sm font-semibold text-white hover:bg-vt-action-hover disabled:opacity-60">{submitting ? 'Saving…' : 'Save changes'}</button>
      </form> : <div className="flex flex-col gap-3"><p role="alert" className="m-0 text-sm text-red-200">{error}</p><button type="button" onClick={() => setAttempt((value) => value + 1)} className="rounded-lg border border-white/15 px-3 py-2 text-sm hover:bg-white/10">Retry</button></div>}
    </div>
  </div>;
}
