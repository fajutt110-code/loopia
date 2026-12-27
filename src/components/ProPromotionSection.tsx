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
import {
  AlertCircle,
  BadgeCheck,
  Check,
  Clock,
  Copy,
  MessageCircle,
  Megaphone,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AppSettings,
  PaymentPlan,
  PaymentRequest,
  Post,
  Profile,
  UserEntitlement,
} from '../types';
import { buildWhatsAppLink, isProActive } from '../utils/limits';
import { formatRelativeTime } from '../utils/videoLinks';

interface ProPromotionSectionProps {
  currentProfile: Profile;
  userPosts: Post[];
  appSettings: AppSettings;
  entitlement: UserEntitlement | null;
}

const PLAN_LABELS: Record<PaymentPlan, string> = {
  paid_login: 'Paid Account Activation',
  creator_pro: 'Creator Pro (Verified)',
  featured_post: 'Featured Post Promotion',
};

export function ProPromotionSection({
  currentProfile,
  userPosts,
  appSettings,
  entitlement,
}: ProPromotionSectionProps) {
  const [myRequests, setMyRequests] = useState<PaymentRequest[]>([]);
  const [modalPlan, setModalPlan] = useState<Exclude<PaymentPlan, 'paid_login'> | null>(null);
  const [tid, setTid] = useState('');
  const [senderNumber, setSenderNumber] = useState('');
  const [targetPostId, setTargetPostId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [copiedJC, setCopiedJC] = useState(false);

  const proActive = isProActive(entitlement);
  const proExpiryText =
    proActive && entitlement?.proUntilMs
      ? new Date(entitlement.proUntilMs).toLocaleDateString(undefined, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      : '';

  useEffect(() => {
    const q = query(
      collection(db, 'paymentRequests'),
      where('userId', '==', currentProfile.uid),
      limit(20)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PaymentRequest, 'id'>),
          }))
          .sort((a, b) => {
            const am = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : 0;
            const bm = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
            return bm - am;
          });
        setMyRequests(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'paymentRequests')
    );
    return unsub;
  }, [currentProfile.uid]);

  const handleCopyNumber = async () => {
    try {
      await navigator.clipboard.writeText(appSettings.jazzCashNumber);
      setCopiedJC(true);
      window.setTimeout(() => setCopiedJC(false), 1800);
    } catch {
      // ignore
    }
  };

  const openPlanModal = (plan: Exclude<PaymentPlan, 'paid_login'>) => {
    setError('');
    setSuccessMsg('');
    setTid('');
    setSenderNumber('');
    setTargetPostId(plan === 'featured_post' ? userPosts[0]?.id || '' : '');
    setModalPlan(plan);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!modalPlan || submitting) return;
    setError('');

    const cleanTid = tid.trim().slice(0, 40);
    const cleanSender = senderNumber.trim().slice(0, 20);
    if (cleanTid.length < 4) {
      setError('Enter a valid JazzCash Transaction ID (TID).');
      return;
    }
    if (cleanSender.replace(/\D/g, '').length < 7) {
      setError('Enter the JazzCash mobile number you sent payment from.');
      return;
    }

    let chosenPostId = '';
    let chosenPostText = '';
    if (modalPlan === 'featured_post') {
      const targetPost = userPosts.find((p) => p.id === targetPostId);
      if (!targetPost) {
        setError('Please select one of your posts to promote.');
        return;
      }
      chosenPostId = targetPost.id;
      chosenPostText = (targetPost.text || `${targetPost.platform} video link`).slice(0, 140);
    }

    const amountRs =
      modalPlan === 'creator_pro' ? appSettings.proFeeRs : appSettings.featuredFeeRs;

    setSubmitting(true);
    try {
      const reqRef = doc(collection(db, 'paymentRequests'));
      await setDoc(reqRef, {
        userId: currentProfile.uid,
        userName: currentProfile.displayName.slice(0, 60),
        userHandle: currentProfile.handle.slice(0, 30),
        plan: modalPlan,
        amountRs,
        tid: cleanTid,
        senderNumber: cleanSender,
        targetPostId: chosenPostId,
        targetPostText: chosenPostText,
        status: 'pending',
        adminNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setModalPlan(null);
      setSuccessMsg(
        'Payment request submitted! Admin will verify your JazzCash TID and approve shortly.'
      );
      window.setTimeout(() => setSuccessMsg(''), 5000);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'paymentRequests');
    } finally {
      setSubmitting(false);
    }
  };

  const whatsappSupportUrl = buildWhatsAppLink(
    appSettings.whatsappNumber,
    `Assalam o Alaikum! I am @${currentProfile.handle} on Loopia. Sending payment screenshot / question about Pro or Featured Promotion.`
  );

  return (
    <section className="bg-white rounded-2xl border border-[#E8EBF0] p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-[#111827] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#2563EB]" />
            Pro &amp; Channel Promotion
          </h3>
          <p className="text-xs text-[#5B6472] mt-0.5">
            {proActive
              ? `Creator Pro active until ${proExpiryText}. Enjoy verified badge and higher limits.`
              : appSettings.paidLoginEnabled
                ? `Account signup is currently Rs. ${appSettings.loginFeeRs}. Upgrade or promote posts below.`
                : 'Account login is free right now. Upgrade to Pro or promote a post at the top of the feed.'}
          </p>
        </div>

        <a
          href={whatsappSupportUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-700 hover:bg-emerald-100 transition-colors whitespace-nowrap"
        >
          <MessageCircle className="w-3.5 h-3.5" />
          WhatsApp Support
        </a>
      </div>

      {/* JazzCash Payment Info Strip */}
      <div className="rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <Wallet className="w-4 h-4 text-[#2563EB] shrink-0" />
          <div className="min-w-0">
            <p className="text-[#111827] font-semibold">
              JazzCash: <span className="tabular-nums">{appSettings.jazzCashNumber}</span>
              <span className="font-normal text-[#5B6472]"> · {appSettings.jazzCashName}</span>
            </p>
            <p className="text-[#64748B]">
              WhatsApp screenshot/help: <span className="tabular-nums">{appSettings.whatsappNumber}</span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleCopyNumber}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#E8EBF0] text-xs font-medium text-[#374151] hover:bg-slate-50 cursor-pointer"
        >
          {copiedJC ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          {copiedJC ? 'Copied' : 'Copy Number'}
        </button>
      </div>

      {successMsg && (
        <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
          <Check className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Plans Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="rounded-xl border border-[#E8EBF0] p-4 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-display font-semibold text-[#111827]">
                <BadgeCheck className="w-4 h-4 text-[#2563EB]" />
                Creator Pro
              </span>
              <span className="font-display text-sm font-bold text-[#111827] tabular-nums">
                Rs. {appSettings.proFeeRs}
                <span className="text-[11px] font-normal text-[#64748B]">/{appSettings.proDays}d</span>
              </span>
            </div>
            <ul className="text-xs text-[#5B6472] space-y-1 leading-relaxed">
              <li>Verified blue tick on profile &amp; posts</li>
              <li>10 posts/day on profile &amp; pages (up from 2)</li>
              <li>3 pages &amp; 5 groups per profile</li>
              <li>50 comments/day &amp; 100 chat messages/day</li>
            </ul>
          </div>
          <button
            type="button"
            onClick={() => openPlanModal('creator_pro')}
            className="w-full py-2.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-blue-700 transition-colors cursor-pointer"
          >
            {proActive ? 'Extend Creator Pro' : `Get Creator Pro — Rs. ${appSettings.proFeeRs}`}
          </button>
        </div>

        <div className="rounded-xl border border-[#E8EBF0] p-4 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-display font-semibold text-[#111827]">
                <Megaphone className="w-4 h-4 text-amber-600" />
                Featured Post
              </span>
              <span className="font-display text-sm font-bold text-[#111827] tabular-nums">
                Rs. {appSettings.featuredFeeRs}
                <span className="text-[11px] font-normal text-[#64748B]">/{appSettings.featuredDays}d</span>
              </span>
            </div>
            <ul className="text-xs text-[#5B6472] space-y-1 leading-relaxed">
              <li>Pinned at the top of the public feed</li>
              <li>Highlighted Featured label for {appSettings.featuredDays} days</li>
              <li>Best for promoting YouTube, TikTok &amp; Instagram links</li>
              <li>Admin verified via JazzCash TID</li>
            </ul>
          </div>
          <button
            type="button"
            onClick={() => openPlanModal('featured_post')}
            disabled={userPosts.length === 0}
            className="w-full py-2.5 rounded-xl bg-[#111827] text-white text-xs font-semibold hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {userPosts.length === 0
              ? 'Publish a Post First'
              : `Promote a Post — Rs. ${appSettings.featuredFeeRs}`}
          </button>
        </div>
      </div>

      {/* Pricing Transparency Note */}
      <p className="text-[11px] text-[#64748B]">
        Login status:{' '}
        <span className="font-medium text-[#374151]">
          {appSettings.paidLoginEnabled
            ? `Paid Activation (Rs. ${appSettings.loginFeeRs} one-time)`
            : 'Free Login (Early Community Offer)'}
        </span>
        . All payments are verified manually by the admin via JazzCash TID.
      </p>

      {/* User's Payment Requests History */}
      {myRequests.length > 0 && (
        <div className="pt-4 border-t border-[#F1F5F9] space-y-2">
          <h4 className="font-display text-xs font-semibold text-[#111827]">
            My Payment Requests
          </h4>
          <div className="divide-y divide-[#F1F5F9]">
            {myRequests.slice(0, 5).map((req) => (
              <div
                key={req.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[#111827]">
                    {PLAN_LABELS[req.plan]} ·{' '}
                    <span className="tabular-nums">Rs. {req.amountRs}</span>
                  </p>
                  <p className="text-[#64748B] truncate">
                    TID: {req.tid} · {formatRelativeTime(req.createdAt)}
                    {req.adminNote ? ` · ${req.adminNote}` : ''}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 font-medium capitalize ${
                    req.status === 'approved'
                      ? 'text-emerald-700'
                      : req.status === 'rejected'
                        ? 'text-rose-600'
                        : 'text-amber-700'
                  }`}
                >
                  {req.status === 'pending' && <Clock className="w-3.5 h-3.5" />}
                  {req.status === 'approved' && <Check className="w-3.5 h-3.5" />}
                  {req.status === 'rejected' && <AlertCircle className="w-3.5 h-3.5" />}
                  {req.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Submit Payment Request Modal */}
      {modalPlan && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#E8EBF0] max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E8EBF0]">
              <div>
                <h3 className="font-display text-base font-semibold text-[#111827]">
                  {PLAN_LABELS[modalPlan]}
                </h3>
                <p className="text-xs text-[#5B6472] tabular-nums">
                  Amount: Rs.{' '}
                  {modalPlan === 'creator_pro' ? appSettings.proFeeRs : appSettings.featuredFeeRs}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalPlan(null)}
                className="p-2 rounded-lg text-[#64748B] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-4">
              <div className="rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] p-3.5 text-xs space-y-1">
                <p className="font-semibold text-[#111827]">
                  Send Rs.{' '}
                  {modalPlan === 'creator_pro' ? appSettings.proFeeRs : appSettings.featuredFeeRs}{' '}
                  to JazzCash:
                </p>
                <p className="text-[#374151] tabular-nums">
                  Number: <span className="font-semibold">{appSettings.jazzCashNumber}</span>
                </p>
                <p className="text-[#374151]">
                  Name: <span className="font-semibold">{appSettings.jazzCashName}</span>
                </p>
              </div>

              {modalPlan === 'featured_post' && (
                <div>
                  <label className="block text-xs font-medium text-[#5B6472] mb-1.5">
                    Select post to promote ({appSettings.featuredDays} days)
                  </label>
                  <select
                    value={targetPostId}
                    onChange={(e) => setTargetPostId(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB]"
                  >
                    {userPosts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {(p.text || `${p.platform} video`).slice(0, 55)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#5B6472] mb-1.5">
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
                <label className="block text-xs font-medium text-[#5B6472] mb-1.5">
                  Your JazzCash sender number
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

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F1F5F9]">
                <a
                  href={buildWhatsAppLink(
                    appSettings.whatsappNumber,
                    `Assalam o Alaikum! @${currentProfile.handle} submitted ${PLAN_LABELS[modalPlan]} (Rs. ${modalPlan === 'creator_pro' ? appSettings.proFeeRs : appSettings.featuredFeeRs}). TID: ${tid || '(pending)'}. Sending screenshot here.`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:underline"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Send screenshot on WhatsApp
                </a>

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => setModalPlan(null)}
                    className="px-4 py-2 rounded-xl text-sm text-[#5B6472] hover:bg-[#F3F4F6] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2 rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? 'Sending...' : 'Submit TID'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
