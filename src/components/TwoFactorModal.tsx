import React, { useEffect, useState } from 'react';
import { ShieldCheck, X, AlertCircle, Mail } from 'lucide-react';
import { auth, authFetch, setTwoFactorToken } from '../lib/firebase';

interface TwoFactorModalProps {
  open: boolean;
  enrolled: boolean; // kept for backward compat; email OTP does not use TOTP enrollment
  scope?: 'sensitive_read' | 'sensitive_write' | 'document_download' | 'admin_action';
  title?: string;
  description?: string;
  onClose: () => void;
  onVerified: (token: string) => void;
}

async function apiCall(url: string, init: RequestInit = {}): Promise<Response> {
  if (auth.currentUser) return authFetch(url, init);
  const headers = new Headers(init.headers);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(url, { ...init, credentials: 'include', headers });
}

function maskEmail(email: string): string {
  const value = String(email || '').trim();
  const at = value.indexOf('@');
  if (at <= 1) return value ? '***' : '';
  const name = value.slice(0, at);
  const domain = value.slice(at);
  return `${name[0]}${'*'.repeat(Math.min(6, Math.max(3, name.length - 1)))}${domain}`;
}

export const TwoFactorModal: React.FC<TwoFactorModalProps> = ({
  open,
  scope = 'sensitive_read',
  title = 'Admin 2FA Verification',
  description = 'Email verification required to access protected data.',
  onClose,
  onVerified,
}) => {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (!open) {
      setCode('');
      setError('');
      setInfo('');
      setLoading(false);
      setSending(false);
      setCooldown(0);
      return;
    }
    setCode('');
    setError('');
    setInfo('');
    // Auto-send OTP when modal opens for protected admin access.
    void sendOtp(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, scope]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  const sendOtp = async (auto = false) => {
    if (sending || cooldown > 0) return;
    setSending(true);
    setError('');
    if (!auto) setInfo('');
    try {
      const res = await apiCall('/api/auth/2fa/email/send', {
        method: 'POST',
        body: JSON.stringify({ scope }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to send verification code.');
      const masked = String(data.maskedEmail || data.email || '').trim();
      setMaskedEmail(masked || maskEmail(String(auth.currentUser?.email || '')));
      setInfo('A verification code has been sent to your admin email address.');
      setCooldown(Number(data.cooldownSeconds || 60));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send verification code.');
    } finally {
      setSending(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiCall('/api/auth/2fa/email/verify', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim(), scope }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Verification failed.');
      setTwoFactorToken(data.token || null);
      onVerified(data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
      <div className="bg-white border border-[#CBD5E1] rounded-2xl shadow-2xl max-w-md w-full p-6 relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close verification dialog"
          className="absolute top-4 right-4 p-1.5 rounded-lg text-[#64748B] hover:bg-[#F1F5F9]"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#0B1320]">{title}</h3>
            <p className="text-xs text-[#64748B]">{description}</p>
          </div>
        </div>

        <div className="mb-4 p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
          <div className="flex items-start gap-2.5">
            <Mail className="w-4 h-4 text-[#0F766E] mt-0.5 shrink-0" />
            <div className="text-xs text-[#334155]">
              <p className="font-semibold text-[#0B1320]">A verification code has been sent to:</p>
              <p className="mt-1 font-mono text-[#0B1320]">{maskedEmail || 'your registered admin email'}</p>
              <p className="mt-1 text-[#64748B]">Code expires in 5 minutes.</p>
            </div>
          </div>
        </div>

        {info && (
          <div className="mb-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
            {info}
          </div>
        )}
        {error && (
          <div className="mb-3 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleVerify} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#0B1320] mb-1.5">
              Enter 6-digit email verification code
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="000000"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD5E1] text-center font-mono text-lg tracking-widest focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <button
            type="submit"
            disabled={loading || code.length !== 6}
            className="w-full py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D625B] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {loading ? 'Verifying...' : 'Verify Email Code'}
          </button>

          <button
            type="button"
            onClick={() => void sendOtp(false)}
            disabled={sending || cooldown > 0}
            className="w-full py-2.5 rounded-xl border border-[#CBD5E1] text-[#0B1320] text-sm font-semibold hover:bg-[#F8FAFC] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {sending ? 'Sending...' : cooldown > 0 ? `Resend Code (${cooldown}s)` : 'Resend Code'}
          </button>
        </form>

        <p className="mt-3 text-[11px] text-[#64748B]">
          For security, codes are single-use and expire after 5 minutes.
        </p>
      </div>
    </div>
  );
};
