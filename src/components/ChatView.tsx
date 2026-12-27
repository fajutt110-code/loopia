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
    <div className="bg-white rounded-2xl border border-[#E8EBF0] overflow-hidden min-h-[560px] grid grid-cols-1 md:grid-cols-12">
      {/* Sidebar Conversations */}
      <aside
        className={`md:col-span-4 border-r border-[#E8EBF0] flex flex-col ${
          activeConversationId ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="px-4 py-3.5 border-b border-[#E8EBF0] flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-[#111827]">
            Messages
          </h2>
          <button
            type="button"
            onClick={openNewChatDirectory}
            aria-label="Start new chat"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-medium hover:bg-blue-700 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#F1F5F9]">
          {conversations.length === 0 ? (
            <div className="p-6 text-center">
              <MessageCircle className="w-7 h-7 text-[#94A3B8] mx-auto mb-2" />
              <p className="text-sm font-medium text-[#111827]">No chats yet</p>
              <p className="text-xs text-[#64748B] mt-1 mb-4">
                Start a direct message with another creator.
              </p>
              <button
                type="button"
                onClick={openNewChatDirectory}
                className="px-4 py-2 rounded-xl bg-[#111827] text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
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
                    isSelected ? 'bg-blue-50' : 'hover:bg-[#F7F8FA]'
                  }`}
                >
                  <Avatar src={peer.photo} name={peer.name} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#111827] truncate">
                        {peer.name}
                      </span>
                      <span className="text-[11px] text-[#94A3B8] shrink-0">
                        {formatRelativeTime(conv.updatedAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[#5B6472] truncate mt-0.5">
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
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <MessageCircle className="w-10 h-10 text-[#CBD5E1] mb-3" />
            <h3 className="font-display text-base font-semibold text-[#111827]">
              Select a conversation
            </h3>
            <p className="text-sm text-[#64748B] mt-1 max-w-xs">
              Pick a chat from the left or start a new live conversation with any creator on Loopia.
            </p>
          </div>
        ) : (
          <>
            <div className="px-4 py-3 border-b border-[#E8EBF0] flex items-center gap-3">
              <button
                type="button"
                onClick={() => onSelectConversation(null)}
                className="md:hidden p-2 -ml-2 text-[#5B6472] hover:text-[#111827] cursor-pointer"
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
                      <p className="font-display text-sm font-semibold text-[#111827] truncate">
                        {peer.name}
                      </p>
                      <p className="text-xs text-[#64748B]">Direct Message</p>
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[#F9FAFB]">
              {messages.length === 0 ? (
                <p className="text-center text-xs text-[#94A3B8] py-8">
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
                            ? 'bg-[#2563EB] text-white rounded-br-md'
                            : 'bg-white border border-[#E8EBF0] text-[#111827] rounded-bl-md'
                        }`}
                      >
                        <p>{msg.text}</p>
                        <p
                          className={`text-[10px] mt-1 ${
                            mine ? 'text-blue-100' : 'text-[#94A3B8]'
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
              <div className="px-4 py-2 text-xs text-rose-700 bg-rose-50 border-t border-rose-200">
                {chatError}
              </div>
            )}

            <form
              onSubmit={handleSend}
              className="p-3 border-t border-[#E8EBF0] bg-white flex items-center gap-2"
            >
              <input
                type="text"
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                maxLength={1000}
                placeholder={`Write a message (${Math.max(0, effectiveLimits.maxDailyMessages - normalizeUserLimits(currentProfile.uid, userLimits).dailyMessages)} left today)...`}
                className="flex-1 min-w-0 h-11 px-4 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
              />
              <button
                type="submit"
                disabled={!messageText.trim() || sending}
                aria-label="Send message"
                className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-40 cursor-pointer shrink-0"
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
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#E8EBF0] max-h-[80vh] flex flex-col overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E8EBF0]">
              <h3 className="font-display text-base font-semibold text-[#111827]">
                Start New Chat
              </h3>
              <button
                type="button"
                onClick={() => setDirectoryOpen(false)}
                className="p-2 rounded-lg text-[#64748B] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-3 space-y-1">
              {loadingDirectory ? (
                <p className="text-sm text-[#64748B] text-center py-8">Loading creators...</p>
              ) : directory.length === 0 ? (
                <p className="text-sm text-[#64748B] text-center py-8">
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
                    className="w-full text-left flex items-center gap-3 p-3 rounded-xl hover:bg-[#F7F8FA] transition-colors cursor-pointer"
                  >
                    <Avatar src={user.photoURL} name={user.displayName} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#111827] truncate">
                        {user.displayName}
                      </p>
                      <p className="text-xs text-[#64748B] truncate">@{user.handle}</p>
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
