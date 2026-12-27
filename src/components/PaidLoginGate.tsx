import { useEffect, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { Check, Clock, Copy, LogOut, MessageCircle, Wallet } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { AppSettings, PaymentRequest, Profile } from '../types';
import { buildWhatsAppLink } from '../utils/limits';

interface PaidLoginGateProps {
  profile: Profile;
  appSettings: AppSettings;
  onSignOut: () => Promise<void>;
}

export function PaidLoginGate({ profile, appSettings, onSignOut }: PaidLoginGateProps) {
  const [tid, setTid] = useState('');
  const [senderNumber, setSenderNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [requests, setRequests] = useState<PaymentRequest[]>([]);

  useEffect(() => {
    const q = query(
      collection(db, 'paymentRequests'),
      where('userId', '==', profile.uid),
      limit(10)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentRequest, 'id'>) }))
          .filter((r) => r.plan === 'paid_login');
        setRequests(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'paymentRequests')
    );
    return unsub;
  }, [profile.uid]);

  const pendingReq = requests.find((r) => r.status === 'pending');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(appSettings.jazzCashNumber);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanTid = tid.trim().slice(0, 40);
    const cleanSender = senderNumber.trim().slice(0, 20);
    if (cleanTid.length < 4) {
      setError('Enter a valid JazzCash Transaction ID (TID).');
      return;
    }
    if (cleanSender.replace(/\D/g, '').length < 7) {
      setError('Enter your JazzCash mobile number.');
      return;
    }
    setSubmitting(true);
    try {
      await setDoc(doc(collection(db, 'paymentRequests')), {
        userId: profile.uid,
        userName: profile.displayName.slice(0, 60),
        userHandle: profile.handle.slice(0, 30),
        plan: 'paid_login',
        amountRs: appSettings.loginFeeRs,
        tid: cleanTid,
        senderNumber: cleanSender,
        targetPostId: '',
        targetPostText: '',
        status: 'pending',
        adminNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setTid('');
      setSenderNumber('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'paymentRequests');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-[#E8EBF0] p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="font-display text-xl font-bold text-[#111827] tracking-tight">
              Loopia
            </span>
            <h1 className="font-display text-lg font-semibold text-[#111827] mt-2">
              Activate Your Account
            </h1>
            <p className="text-sm text-[#5B6472] mt-1">
              One-time activation fee:{' '}
              <span className="font-semibold text-[#111827] tabular-nums">
                Rs. {appSettings.loginFeeRs}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E8EBF0] text-xs font-medium text-[#5B6472] hover:text-rose-600 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>

        <div className="rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] p-4 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#111827]">
              <Wallet className="w-4 h-4 text-[#2563EB]" />
              JazzCash Details
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-[#E8EBF0] text-[11px] font-medium cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-sm font-semibold text-[#111827] tabular-nums">
            {appSettings.jazzCashNumber} — {appSettings.jazzCashName}
          </p>
          <p className="text-[#5B6472]">
            Send Rs. {appSettings.loginFeeRs}, then submit your TID below. Admin will approve your account shortly.
          </p>
        </div>

        {pendingReq ? (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-2 text-xs text-amber-800">
            <p className="font-semibold flex items-center gap-1.5">
              <Clock className="w-4 h-4" />
              Waiting for Admin Approval
            </p>
            <p>
              Your TID <span className="font-semibold">{pendingReq.tid}</span> from{' '}
              <span className="tabular-nums">{pendingReq.senderNumber}</span> is under review.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-[#5B6472] mb-1">
                JazzCash Transaction ID (TID)
              </label>
              <input
                type="text"
                value={tid}
                onChange={(e) => setTid(e.target.value)}
                maxLength={40}
                placeholder="e.g., 1234567890"
                className="w-full h-11 px-3.5 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5B6472] mb-1">
                Sender JazzCash number
              </label>
              <input
                type="text"
                inputMode="tel"
                value={senderNumber}
                onChange={(e) => setSenderNumber(e.target.value)}
                maxLength={20}
                placeholder="03XX-XXXXXXX"
                className="w-full h-11 px-3.5 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>
            {error && <p className="text-xs text-rose-600">{error}</p>}
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Submitting...' : 'Submit Payment for Approval'}
            </button>
          </form>
        )}

        <a
          href={buildWhatsAppLink(
            appSettings.whatsappNumber,
            `Assalam o Alaikum! @${profile.handle} sent Rs. ${appSettings.loginFeeRs} for Loopia activation.${pendingReq ? ` TID: ${pendingReq.tid}.` : ''}`
          )}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
        >
          <MessageCircle className="w-4 h-4" />
          Send Screenshot on WhatsApp ({appSettings.whatsappNumber})
        </a>
      </div>
    </div>
  );
}
