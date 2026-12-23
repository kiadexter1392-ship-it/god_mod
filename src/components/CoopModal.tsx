import { useState } from 'react';
import { Check, Copy, Link2, Send, Users, X } from 'lucide-react';
import type { RemotePeer } from '../world/types';

export interface CoopChatMessage {
  id: string;
  senderName: string;
  text: string;
  isSelf?: boolean;
  ts: number;
}

interface CoopModalProps {
  roomId: string | null;
  connected: boolean;
  peers: RemotePeer[];
  messages: CoopChatMessage[];
  playerName: string;
  onCreateOrJoinRoom: (roomId: string) => void;
  onLeaveRoom: () => void;
  onSendChat: (text: string) => void;
  onClose: () => void;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function CoopModal({
  roomId,
  connected,
  peers,
  messages,
  playerName,
  onCreateOrJoinRoom,
  onLeaveRoom,
  onSendChat,
  onClose,
}: CoopModalProps) {
  const [joinInput, setJoinInput] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [copied, setCopied] = useState(false);

  const inviteUrl = roomId
    ? `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomId)}`
    : '';

  const handleCopy = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback: ignore if clipboard blocked
    }
  };

  const handleSend = () => {
    const clean = chatInput.trim();
    if (!clean) return;
    onSendChat(clean);
    setChatInput('');
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0b1017]/80 flex items-center justify-center p-3 sm:p-5" dir="rtl">
      <div className="w-full max-w-md max-h-[86dvh] flex flex-col rounded-2xl bg-[#131a23] border border-[#344256] text-[#f4f0e8] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[#263140] bg-[#161f2b]">
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-xl bg-[#153126] border border-[#44c995]/50 flex items-center justify-center">
              <Users className="h-4.5 w-4.5 text-[#7df0be]" />
            </div>
            <div>
              <h2 className="text-sm font-bold">دعوت دوستان به بام‌شهر</h2>
              <p className="text-[11px] text-[#9fb0c4]">یک نسخه مشترک با آب‌وهوا، شایعه‌ها و بازار همگام</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="cursor-pointer h-8 w-8 rounded-lg bg-[#202a38] hover:bg-[#2c3a4d] flex items-center justify-center text-[#cfd8e3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {!roomId ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => onCreateOrJoinRoom(generateRoomCode())}
                className="cursor-pointer w-full min-h-[44px] rounded-xl bg-[#2f8465] hover:bg-[#3a9c78] text-white text-xs font-bold flex items-center justify-center gap-2"
              >
                <Link2 className="h-4 w-4" />
                <span>ساخت لینک دعوت جدید</span>
              </button>

              <div className="flex items-center gap-2 pt-2 border-t border-[#243040]">
                <input
                  type="text"
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12))}
                  placeholder="کد اتاق (مثلاً AB12CD)"
                  dir="ltr"
                  className="flex-1 rounded-xl bg-[#1a2431] border border-[#324358] px-3 py-2 text-xs text-center font-mono-num text-[#f4f0e8]"
                />
                <button
                  type="button"
                  disabled={joinInput.length < 3}
                  onClick={() => onCreateOrJoinRoom(joinInput)}
                  className="cursor-pointer min-h-[38px] px-4 rounded-xl bg-[#e0a84b] disabled:bg-[#2a3342] disabled:text-[#7e8b9c] text-[#141b24] text-xs font-bold"
                >
                  ورود
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="rounded-xl bg-[#17202c] border border-[#2d3b4f] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${connected ? 'bg-[#5ee7b7]' : 'bg-[#f2bd52]'}`}
                    />
                    <span className="text-xs font-bold">
                      اتاق <span dir="ltr" className="font-mono-num text-[#9df3cf]">{roomId}</span>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onLeaveRoom}
                    className="cursor-pointer text-[11px] text-[#ffb5b5] hover:underline font-bold"
                  >
                    خروج از اتاق
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={inviteUrl}
                    dir="ltr"
                    className="flex-1 rounded-lg bg-[#10161f] border border-[#2a3647] px-2.5 py-1.5 text-[11px] text-[#b8c7d9]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="cursor-pointer min-h-[34px] px-3 rounded-lg bg-[#e0a84b] text-[#141b24] text-[11px] font-bold flex items-center gap-1 shrink-0"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'کپی شد' : 'کپی لینک'}</span>
                  </button>
                </div>
              </div>

              {/* Active Friends */}
              <div>
                <h3 className="text-xs font-bold text-[#c6d3e1] mb-2">
                  افراد حاضر در شهر ({peers.length + 1})
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  <span className="rounded-lg bg-[#2c2414] border border-[#e0a84b]/60 px-2.5 py-1 text-[11px] font-bold text-[#f7d88b]">
                    {playerName || 'شما'} (تو)
                  </span>
                  {peers.map((p) => (
                    <span
                      key={p.id}
                      className="rounded-lg bg-[#153126] border border-[#44c995]/50 px-2.5 py-1 text-[11px] font-bold text-[#9df3cf]"
                    >
                      {p.name}
                    </span>
                  ))}
                </div>
              </div>

              {/* In-room Friend Chat */}
              <div className="rounded-xl bg-[#10161f] border border-[#263242] p-2.5 flex flex-col gap-2">
                <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                  {messages.length === 0 ? (
                    <p className="text-[11px] text-[#7f92a8] text-center py-3">
                      لینک را برای دوستت بفرست تا با هم در بام‌شهر قدم بزنید و گفتگو کنید.
                    </p>
                  ) : (
                    messages.map((m) => (
                      <div key={m.id} className="text-[11px] leading-snug">
                        <span className={`font-bold ${m.isSelf ? 'text-[#f2c15a]' : 'text-[#7df0be]'}`}>
                          {m.senderName}:{' '}
                        </span>
                        <span className="text-[#dce5ef]">{m.text}</span>
                      </div>
                    ))
                  )}
                </div>
                <div className="flex items-center gap-1.5 pt-1 border-t border-[#1e2835]">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSend();
                    }}
                    placeholder="پیام کوتاه به دوستان..."
                    className="flex-1 rounded-lg bg-[#19222f] border border-[#2f3d52] px-2.5 py-1.5 text-xs text-[#f4f0e8]"
                  />
                  <button
                    type="button"
                    onClick={handleSend}
                    aria-label="ارسال پیام"
                    className="cursor-pointer h-8 w-8 rounded-lg bg-[#2f8465] hover:bg-[#3a9c78] text-white flex items-center justify-center shrink-0"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
