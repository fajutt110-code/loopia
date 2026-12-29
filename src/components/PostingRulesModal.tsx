import { ShieldCheck, Ban, Gauge, X } from 'lucide-react';
import { APP_LIMITS } from '../utils/limits';
import { POSTING_RULES_SUMMARY } from '../utils/moderation';

interface PostingRulesModalProps {
  open: boolean;
  onClose: () => void;
}

export function PostingRulesModal({ open, onClose }: PostingRulesModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1220]/55 backdrop-blur-sm p-0 sm:p-4 fade-in-soft"
      role="dialog"
      aria-modal="true"
      aria-label="Posting rules and fair-use limits"
    >
      <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-[#E5E9F0] max-h-[88vh] flex flex-col overflow-hidden shadow-2xl sheet-enter">
        <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mt-2.5 sm:hidden" />
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#EEF1F6]">
          <h2 className="font-display text-lg font-bold tracking-[-0.015em] text-[#0B1220]">
            Posting Rules &amp; Limits
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-xl text-[#838FA1] hover:text-[#0B1220] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5 text-sm">
          <section className="space-y-2.5">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-emerald-700">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              Allowed Content
            </h3>
            <ul className="space-y-1.5 text-[#525E70] leading-relaxed pl-6 list-disc">
              {POSTING_RULES_SUMMARY.allowed.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>

          <section className="space-y-2.5 pt-4 border-t border-[#EEF1F6]">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-rose-700">
              <Ban className="w-4 h-4 shrink-0" />
              Automatically Blocked
            </h3>
            <ul className="space-y-1.5 text-[#525E70] leading-relaxed pl-6 list-disc">
              {POSTING_RULES_SUMMARY.blocked.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>

          <section className="space-y-2.5 pt-4 border-t border-[#EEF1F6]">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-[#0B1220]">
              <Gauge className="w-4 h-4 text-[#2563EB] shrink-0" />
              Free vs Creator Pro Limits
            </h3>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="bg-[#F6F8FB] rounded-xl p-3">
                <p className="text-[#525E70] font-medium">Profile Posts / Day</p>
                <p className="font-display text-base font-bold text-[#0B1220] tabular-nums mt-0.5">
                  {APP_LIMITS.maxDailyProfilePosts} <span className="text-xs font-semibold text-[#2563EB]">(Pro: 10)</span>
                </p>
              </div>
              <div className="bg-[#F6F8FB] rounded-xl p-3">
                <p className="text-[#525E70] font-medium">Page Posts / Day</p>
                <p className="font-display text-base font-bold text-[#0B1220] tabular-nums mt-0.5">
                  {APP_LIMITS.maxDailyPagePosts} <span className="text-xs font-semibold text-[#2563EB]">(Pro: 10)</span>
                </p>
              </div>
              <div className="bg-[#F6F8FB] rounded-xl p-3">
                <p className="text-[#525E70] font-medium">Pages per Profile</p>
                <p className="font-display text-base font-bold text-[#0B1220] tabular-nums mt-0.5">
                  {APP_LIMITS.maxPagesPerProfile} <span className="text-xs font-semibold text-[#2563EB]">(Pro: 3)</span>
                </p>
              </div>
              <div className="bg-[#F6F8FB] rounded-xl p-3">
                <p className="text-[#525E70] font-medium">Groups per Profile</p>
                <p className="font-display text-base font-bold text-[#0B1220] tabular-nums mt-0.5">
                  {APP_LIMITS.maxGroupsPerProfile} <span className="text-xs font-semibold text-[#2563EB]">(Pro: 5)</span>
                </p>
              </div>
              <div className="bg-[#F6F8FB] rounded-xl p-3">
                <p className="text-[#525E70] font-medium">Comments / Day</p>
                <p className="font-display text-base font-bold text-[#0B1220] tabular-nums mt-0.5">
                  {APP_LIMITS.maxDailyComments} <span className="text-xs font-semibold text-[#2563EB]">(Pro: 50)</span>
                </p>
              </div>
              <div className="bg-[#F6F8FB] rounded-xl p-3">
                <p className="text-[#525E70] font-medium">Chat Messages / Day</p>
                <p className="font-display text-base font-bold text-[#0B1220] tabular-nums mt-0.5">
                  {APP_LIMITS.maxDailyMessages} <span className="text-xs font-semibold text-[#2563EB]">(Pro: 100)</span>
                </p>
              </div>
            </div>
            <p className="text-xs text-[#838FA1]">
              New account registrations are capped at {APP_LIMITS.maxDailySignups} per day to keep the community fast and free.
            </p>
          </section>
        </div>

        <div className="px-5 py-3.5 border-t border-[#EEF1F6] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="btn-ink px-5 py-2 text-sm cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
