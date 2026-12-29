import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { ArrowLeft, MessageCircle, Plus, Send, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { ChatMessage, Conversation, Profile } from '../types';
import { getEffectiveLimits, getTodayDayKey, normalizeUserLimits, type UserLimits } from '../utils/limits';
import { checkContentModeration } from '../utils/moderation';
import { buildConversationId, formatRelativeTime } from '../utils/videoLinks';
import { Avatar } from './Avatar';

interface ChatViewProps {
  currentProfile: Profile;
  userLimits: UserLimits;
  isPro?: boolean;
  onLimitsChanged: (next: UserLimits) => void;
  activeConversationId: string | null;
  onSelectConversation: (id: string | null) => void;
  onStartChatWithUser: (peer: { uid: string; displayName: string; photoURL: string }) => Promise<void>;
}

export function ChatView({
  currentProfile,
  userLimits,
  isPro = false,
  onLimitsChanged,
  activeConversationId,
  onSelectConversation,
  onStartChatWithUser,
}: ChatViewProps) {
  const effectiveLimits = getEffectiveLimits(isPro);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messageText, setMessageText] = useState('');
  const [chatError, setChatError] = useState('');
  const [sending, setSending] = useState(false);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [directory, setDirectory] = useState<Profile[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const convQuery = query(
      collection(db, 'conversations'),
      where('participantIds', 'array-contains', currentProfile.uid),
      limit(30)
    );
    const unsub = onSnapshot(
      convQuery,
      (snap) => {
        const list: Conversation[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Conversation, 'id'>),
          }))
          .sort((a, b) => {
            const am = a.updatedAt && typeof a.updatedAt.toMillis === 'function' ? a.updatedAt.toMillis() : 0;
            const bm = b.updatedAt && typeof b.updatedAt.toMillis === 'function' ? b.updatedAt.toMillis() : 0;
            return bm - am;
          });
        setConversations(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'conversations')
    );
    return unsub;
  }, [currentProfile.uid]);

  useEffect(() => {
    setChatError('');
    if (!activeConversationId) {
      setMessages([]);
      return;
    }
    const msgPath = `conversations/${activeConversationId}/messages`;
    const msgQuery = query(
      collection(db, msgPath),
      orderBy('createdAt', 'asc'),
      limit(100)
    );
    const unsub = onSnapshot(
      msgQuery,
      (snap) => {
        const list: ChatMessage[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatMessage, 'id'>),
        }));
        setMessages(list);
        window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, msgPath)
    );
    return unsub;
  }, [activeConversationId]);

  const activeConv =
    conversations.find((c) => c.id === activeConversationId) || null;

  const getPeer = (conv: Conversation) => {
    if (conv.peerAId === currentProfile.uid) {
      return { id: conv.peerBId, name: conv.peerBName, photo: conv.peerBPhoto };
    }
    return { id: conv.peerAId, name: conv.peerAName, photo: conv.peerAPhoto };
  };

  const openNewChatDirectory = async () => {
    setDirectoryOpen(true);
    setLoadingDirectory(true);
    try {
      const q = query(
        collection(db, 'profiles'),
        where('isPublic', '==', true),
        limit(30)
      );
      const snap = await getDocs(q);
      const users: Profile[] = snap.docs
        .map((d) => d.data() as Profile)
        .filter((u) => u.uid !== currentProfile.uid);
      setDirectory(users);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'profiles');
    } finally {
      setLoadingDirectory(false);
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    setChatError('');
    const cleaned = messageText.trim().slice(0, 1000);
    if (!cleaned || !activeConversationId || sending) return;

    const mod = checkContentModeration([cleaned]);
    if (!mod.allowed) {
      setChatError(mod.reason || 'Message blocked by content guidelines.');
      return;
    }

    const limits = normalizeUserLimits(currentProfile.uid, userLimits);
    if (limits.dailyMessages >= effectiveLimits.maxDailyMessages) {
      setChatError(
        `Daily message limit reached (${effectiveLimits.maxDailyMessages}/${effectiveLimits.maxDailyMessages}). Try again tomorrow.`
      );
      return;
    }

    setSending(true);
    try {
      const batch = writeBatch(db);
      const msgRef = doc(collection(db, 'conversations', activeConversationId, 'messages'));
      batch.set(msgRef, {
        conversationId: activeConversationId,
        senderId: currentProfile.uid,
        senderName: currentProfile.displayName,
        text: cleaned,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'conversations', activeConversationId), {
        lastMessage: cleaned.slice(0, 300),
        lastSenderId: currentProfile.uid,
        updatedAt: serverTimestamp(),
      });
      const nextLimits: UserLimits = {
        ...limits,
        dayKey: getTodayDayKey(),
        dailyMessages: limits.dailyMessages + 1,
      };
      batch.set(doc(db, 'userLimits', currentProfile.uid), {
        ...nextLimits,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      onLimitsChanged(nextLimits);
      setMessageText('');
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.CREATE,
        `conversations/${activeConversationId}/messages`
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="surface-card overflow-hidden min-h-[560px] grid grid-cols-1 md:grid-cols-12">
      {/* Sidebar Conversations */}
      <aside
        className={`md:col-span-4 border-r border-[#EEF1F6] flex flex-col bg-white ${
          activeConversationId ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="px-4 py-3.5 border-b border-[#EEF1F6] flex items-center justify-between">
          <h2 className="font-display text-base font-bold tracking-[-0.015em] text-[#0B1220]">
            Messages
          </h2>
          <button
            type="button"
            onClick={openNewChatDirectory}
            aria-label="Start new chat"
            className="btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#EEF1F6]">
          {conversations.length === 0 ? (
            <div className="p-7 text-center">
              <div className="w-11 h-11 rounded-2xl bg-[#EEF4FF] text-[#2563EB] flex items-center justify-center mx-auto mb-3">
                <MessageCircle className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-[#0B1220]">No chats yet</p>
              <p className="text-xs text-[#525E70] mt-1 mb-4">
                Start a direct message with another creator.
              </p>
              <button
                type="button"
                onClick={openNewChatDirectory}
                className="btn-ink px-4 py-2 text-xs cursor-pointer"
              >
                Find Creators
              </button>
            </div>
          ) : (
            conversations.map((conv) => {
              const peer = getPeer(conv);
              const isSelected = conv.id === activeConversationId;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => onSelectConversation(conv.id)}
                  className={`w-full text-left px-4 py-3.5 flex items-center gap-3 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#EEF4FF]' : 'hover:bg-[#F6F8FB]'
                  }`}
                >
                  <Avatar src={peer.photo} name={peer.name} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#0B1220] truncate">
                        {peer.name}
                      </span>
                      <span className="text-[11px] text-[#838FA1] shrink-0">
                        {formatRelativeTime(conv.updatedAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[#525E70] truncate mt-0.5">
                      {conv.lastMessage || 'Say hello'}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Active Chat Thread */}
      <section
        className={`md:col-span-8 flex flex-col min-h-[480px] ${
          activeConversationId ? 'flex' : 'hidden md:flex'
        }`}
      >
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#F6F8FB]/50">
            <div className="w-12 h-12 rounded-2xl bg-white border border-[#E5E9F0] shadow-xs text-[#838FA1] flex items-center justify-center mb-3.5">
              <MessageCircle className="w-6 h-6" />
            </div>
            <h3 className="font-display text-base font-bold tracking-[-0.015em] text-[#0B1220]">
              Select a conversation
            </h3>
            <p className="text-sm text-[#525E70] mt-1 max-w-xs leading-relaxed">
              Pick a chat from the left or start a new live conversation with any creator on Loopia.
            </p>
          </div>
        ) : (
          <>
            <div className="px-4 py-3 border-b border-[#EEF1F6] bg-white flex items-center gap-3">
              <button
                type="button"
                onClick={() => onSelectConversation(null)}
                className="md:hidden p-2 -ml-2 rounded-xl text-[#525E70] hover:text-[#0B1220] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
                aria-label="Back to chats"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              {(() => {
                const peer = getPeer(activeConv);
                return (
                  <>
                    <Avatar src={peer.photo} name={peer.name} size="sm" />
                    <div className="min-w-0">
                      <p className="font-display text-sm font-bold text-[#0B1220] truncate">
                        {peer.name}
                      </p>
                      <p className="text-xs text-[#838FA1]">Direct Message</p>
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[#F6F8FB]">
              {messages.length === 0 ? (
                <p className="text-center text-xs text-[#838FA1] py-10">
                  Send your first message to start chatting.
                </p>
              ) : (
                messages.map((msg) => {
                  const mine = msg.senderId === currentProfile.uid;
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${mine ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[78%] px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed break-words ${
                          mine
                            ? 'bg-[#2563EB] text-white rounded-br-md shadow-[0_2px_10px_-3px_rgba(37,99,235,0.45)]'
                            : 'bg-white border border-[#E5E9F0] text-[#0B1220] rounded-bl-md shadow-[0_1px_3px_rgba(11,18,32,0.04)]'
                        }`}
                      >
                        <p>{msg.text}</p>
                        <p
                          className={`text-[10px] mt-1 ${
                            mine ? 'text-blue-100/90' : 'text-[#838FA1]'
                          }`}
                        >
                          {formatRelativeTime(msg.createdAt)}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {chatError && (
              <div className="px-4 py-2 text-xs font-medium text-rose-700 bg-rose-50 border-t border-rose-200">
                {chatError}
              </div>
            )}

            <form
              onSubmit={handleSend}
              className="p-3 border-t border-[#EEF1F6] bg-white flex items-center gap-2"
            >
              <input
                type="text"
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                maxLength={1000}
                placeholder={`Write a message (${Math.max(0, effectiveLimits.maxDailyMessages - normalizeUserLimits(currentProfile.uid, userLimits).dailyMessages)} left today)...`}
                className="input-pro flex-1 min-w-0 h-11 px-4 text-sm"
              />
              <button
                type="submit"
                disabled={!messageText.trim() || sending}
                aria-label="Send message"
                className="btn-primary inline-flex items-center justify-center w-11 h-11 disabled:opacity-40 disabled:shadow-none cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        )}
      </section>

      {/* Start New Chat Creator Directory Modal */}
      {directoryOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1220]/55 backdrop-blur-sm p-0 sm:p-4 fade-in-soft"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#E5E9F0] max-h-[80vh] flex flex-col overflow-hidden shadow-2xl sheet-enter">
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mt-2.5 sm:hidden" />
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#EEF1F6]">
              <h3 className="font-display text-base font-bold tracking-[-0.015em] text-[#0B1220]">
                Start New Chat
              </h3>
              <button
                type="button"
                onClick={() => setDirectoryOpen(false)}
                className="p-2 rounded-xl text-[#838FA1] hover:text-[#0B1220] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-3 space-y-1">
              {loadingDirectory ? (
                <p className="text-sm text-[#525E70] text-center py-8">Loading creators...</p>
              ) : directory.length === 0 ? (
                <p className="text-sm text-[#525E70] text-center py-8">
                  No other creators have joined yet. Share your app link so friends can sign in and chat live!
                </p>
              ) : (
                directory.map((user) => (
                  <button
                    key={user.uid}
                    type="button"
                    onClick={async () => {
                      setDirectoryOpen(false);
                      const convId = buildConversationId(currentProfile.uid, user.uid);
                      await onStartChatWithUser(user);
                      onSelectConversation(convId);
                    }}
                    className="w-full text-left flex items-center gap-3 p-3 rounded-xl hover:bg-[#F6F8FB] transition-colors cursor-pointer"
                  >
                    <Avatar src={user.photoURL} name={user.displayName} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#0B1220] truncate">
                        {user.displayName}
                      </p>
                      <p className="text-xs text-[#525E70] truncate">@{user.handle}</p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
