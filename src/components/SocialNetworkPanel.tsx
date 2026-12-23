import { useMemo, useState } from 'react';
import { Flame, MessageSquare, ShieldAlert, Sparkles, Users } from 'lucide-react';
import { formatWorldClock } from '../world/simulation';
import type { Resident, SocialGroup, SocialRumor } from '../world/types';

interface SocialNetworkPanelProps {
  residents: Resident[];
  rumors: SocialRumor[];
  groups: SocialGroup[];
  busy: boolean;
  onSelectResident: (id: string) => void;
  onStartDialogue: (aId: string, bId: string) => Promise<void>;
}

const RUMOR_KIND_META: Record<
  SocialRumor['kind'],
  { label: string; color: string; bg: string; border: string }
> = {
  miracle: {
    label: 'معجزه',
    color: '#f9dc98',
    bg: '#3a2d15',
    border: '#e0a84b66',
  },
  conflict: {
    label: 'درگیری',
    color: '#ffb9b0',
    bg: '#3f1e1c',
    border: '#c8534666',
  },
  secret: {
    label: 'راز',
    color: '#dfc7ff',
    bg: '#2b2040',
    border: '#9872d666',
  },
  goal: {
    label: 'خبر کاری',
    color: '#a8dcff',
    bg: '#162838',
    border: '#5293c466',
  },
  gossip: {
    label: 'شایعه',
    color: '#c9e8d8',
    bg: '#162d26',
    border: '#3cd08f55',
  },
};

const GROUP_MOOD_META: Record<SocialGroup['mood'], { label: string; accent: string }> = {
  friendly: { label: 'هم‌پیمان', accent: '#3cd08f' },
  secret: { label: 'محرمانه', accent: '#c09cf5' },
  tense: { label: 'پرتنش', accent: '#ef6b5e' },
};

export function SocialNetworkPanel({
  residents,
  rumors,
  groups,
  busy,
  onSelectResident,
  onStartDialogue,
}: SocialNetworkPanelProps) {
  const [focusedId, setFocusedId] = useState<string>(residents[0]?.id ?? '');
  const [pairA, setPairA] = useState<string>(residents[0]?.id ?? '');
  const [pairB, setPairB] = useState<string>(residents[1]?.id ?? '');

  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of residents) map.set(r.id, r.name.split(' ')[0] || r.name);
    return map;
  }, [residents]);

  const { nodes, edges } = useMemo(() => {
    const cx = 170;
    const cy = 118;
    const rx = 118;
    const ry = 82;
    const nodeList = residents.map((r, i) => {
      const angle = (i / Math.max(1, residents.length)) * Math.PI * 2 - Math.PI / 2;
      return {
        resident: r,
        x: cx + Math.cos(angle) * rx,
        y: cy + Math.sin(angle) * ry,
      };
    });
    const nodeMap = new Map(nodeList.map((n) => [n.resident.id, n]));
    const edgeList: Array<{
      key: string;
      a: (typeof nodeList)[number];
      b: (typeof nodeList)[number];
      score: number;
      suspicion: number;
      note: string;
    }> = [];
    const seen = new Set<string>();
    for (const r of residents) {
      for (const [otherId, edge] of Object.entries(r.relations)) {
        const pairKey = [r.id, otherId].sort().join('__');
        if (seen.has(pairKey)) continue;
        const nA = nodeMap.get(r.id);
        const nB = nodeMap.get(otherId);
        if (!nA || !nB) continue;
        seen.add(pairKey);
        const reverseScore = nB.resident.relations[r.id]?.score;
        const avgScore =
          reverseScore !== undefined ? Math.round((edge.score + reverseScore) / 2) : edge.score;
        edgeList.push({
          key: pairKey,
          a: nA,
          b: nB,
          score: avgScore,
          suspicion: edge.suspicion ?? 0,
          note: edge.note,
        });
      }
    }
    return { nodes: nodeList, edges: edgeList };
  }, [residents]);

  const focusedResident = residents.find((r) => r.id === focusedId) ?? residents[0] ?? null;
  const focusedKnownRumors = focusedResident
    ? rumors.filter((rm) => rm.knownBy.includes(focusedResident.id))
    : [];

  return (
    <div className="space-y-3.5 text-xs">
      {/* Interactive SVG Social Relationship Graph */}
      <div className="rounded-xl bg-[#0e141c] border border-[#2a384a] p-2 space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="font-bold text-[#e0a84b]">نقشه روابط و اعتماد شهر</span>
          <span className="text-[10px] text-[#8fa1b6]">سبز: دوست · قرمز: تنش</span>
        </div>

        <svg viewBox="0 0 340 236" className="w-full h-auto block select-none">
          {/* Edges */}
          {edges.map((e) => {
            const isHighlighted =
              focusedId && (e.a.resident.id === focusedId || e.b.resident.id === focusedId);
            const stroke =
              e.score <= 25 ? '#e05a4d' : e.score >= 60 ? '#3cd08f' : '#64768a';
            const mx = (e.a.x + e.b.x) / 2;
            const my = (e.a.y + e.b.y) / 2 - 8;
            return (
              <g key={e.key} opacity={focusedId ? (isHighlighted ? 0.95 : 0.22) : 0.65}>
                <path
                  d={`M ${e.a.x} ${e.a.y} Q ${mx} ${my} ${e.b.x} ${e.b.y}`}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isHighlighted ? 2.6 : 1.5}
                  strokeDasharray={e.score <= 25 ? '4 3' : undefined}
                />
                {isHighlighted && (
                  <text
                    x={mx}
                    y={my + 4}
                    textAnchor="middle"
                    fill="#eef3f8"
                    fontSize="9"
                    fontWeight="bold"
                  >
                    {e.score}
                  </text>
                )}
              </g>
            );
          })}

          {/* Resident Nodes */}
          {nodes.map((n) => {
            const r = n.resident;
            const isFocused = r.id === focusedId;
            const ringColor = r.believesPlayerIsGod
              ? '#e0a84b'
              : r.playerRelation.suspicion >= 35
                ? '#e05a4d'
                : isFocused
                  ? '#5cb8ff'
                  : '#2d3b4d';
            return (
              <g
                key={r.id}
                onClick={() => setFocusedId(r.id)}
                className="cursor-pointer"
              >
                <circle
                  cx={n.x}
                  cy={n.y}
                  r={isFocused ? 20 : 17}
                  fill={r.appearance.shirt}
                  stroke={ringColor}
                  strokeWidth={isFocused ? 3.2 : 2.2}
                />
                <text
                  x={n.x}
                  y={n.y + 4}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="10"
                  fontWeight="bold"
                >
                  {r.name.split(' ')[0]}
                </text>
                <text
                  x={n.x}
                  y={n.y + 30}
                  textAnchor="middle"
                  fill={isFocused ? '#f7dca1' : '#9fb0c3'}
                  fontSize="8.5"
                >
                  دوستی {r.playerRelation.friendship}
                </text>
              </g>
            );
          })}
        </svg>

        {focusedResident && (
          <div className="rounded-lg bg-[#161f2c] border border-[#2a384a] p-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-bold text-[#f4f0e8] truncate">
                {focusedResident.name} · {focusedResident.mood}
              </div>
              <div className="text-[10px] text-[#9fb0c3] mt-0.5 flex flex-wrap items-center gap-x-2">
                <span>اعتماد به تو: {focusedResident.playerRelation.trust}%</span>
                <span>شک: {focusedResident.playerRelation.suspicion}%</span>
                <span>شایعه‌های شنیده: {focusedKnownRumors.length}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectResident(focusedResident.id)}
              className="cursor-pointer shrink-0 rounded-lg bg-[#243347] hover:bg-[#31455f] px-2.5 py-1.5 text-[11px] font-bold text-[#dce7f3]"
            >
              باز کردن
            </button>
          </div>
        )}
      </div>

      {/* Trigger Real Two-Way Social Dialogue */}
      <div className="rounded-xl bg-[#16212e] border border-[#2a3a4d] p-2.5 space-y-2">
        <div className="font-bold text-[#9fd4ff] flex items-center gap-1.5">
          <MessageSquare className="h-3.5 w-3.5" />
          شروع گفتگوی دونفره واقعی (AI)
        </div>
        <div className="flex items-center gap-1.5">
          <select
            value={pairA}
            onChange={(e) => setPairA(e.target.value)}
            className="flex-1 rounded-lg bg-[#0f151e] border border-[#2e3c50] px-2 py-1.5 text-[11px] text-[#f4f0e8]"
          >
            {residents.map((r) => (
              <option key={r.id} value={r.id}>{r.name.split(' ')[0]}</option>
            ))}
          </select>
          <span className="text-[#8fa1b6]">با</span>
          <select
            value={pairB}
            onChange={(e) => setPairB(e.target.value)}
            className="flex-1 rounded-lg bg-[#0f151e] border border-[#2e3c50] px-2 py-1.5 text-[11px] text-[#f4f0e8]"
          >
            {residents
              .filter((r) => r.id !== pairA)
              .map((r) => (
                <option key={r.id} value={r.id}>{r.name.split(' ')[0]}</option>
              ))}
          </select>
          <button
            type="button"
            disabled={busy || !pairA || !pairB || pairA === pairB}
            onClick={() => void onStartDialogue(pairA, pairB)}
            className="cursor-pointer rounded-lg bg-[#2f8465] hover:bg-[#389b77] px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
          >
            شروع
          </button>
        </div>
      </div>

      {/* Groups & Alliances */}
      <div className="space-y-2">
        <div className="font-bold text-[#e0a84b] flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5" />
          گروه‌ها و ائتلاف‌های بام‌شهر ({groups.length})
        </div>
        {groups.length === 0 ? (
          <div className="text-[11px] text-[#8fa1b6] rounded-xl bg-[#161f2b] p-3 text-center">
            هنوز گروه جدیدی شکل نگرفته است. با گفتگوهای روزمره ساکنان، گروه‌ها و درگیری‌ها خودبه‌خود شکل می‌گیرند.
          </div>
        ) : (
          groups.map((g) => {
            const meta = GROUP_MOOD_META[g.mood] ?? GROUP_MOOD_META.friendly;
            return (
              <div
                key={g.id}
                className="rounded-xl bg-[#17212e] border border-[#29384a] p-2.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#f4f0e8]">{g.name}</span>
                  <span
                    className="text-[10px] font-bold"
                    style={{ color: meta.accent }}
                  >
                    {meta.label}
                  </span>
                </div>
                {g.description && (
                  <p className="text-[11px] text-[#b4c3d4] leading-snug">{g.description}</p>
                )}
                <div className="flex flex-wrap gap-1 pt-1">
                  {g.memberIds.map((mid) => (
                    <button
                      key={mid}
                      type="button"
                      onClick={() => onSelectResident(mid)}
                      className="cursor-pointer rounded-md bg-[#223143] hover:bg-[#2d4057] px-2 py-0.5 text-[10px] text-[#dce7f3]"
                    >
                      {nameById.get(mid) ?? mid}
                    </button>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Spreading Rumors & Miracles Feed */}
      <div className="space-y-2">
        <div className="font-bold text-[#e0a84b] flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5" />
          شایعه‌ها و معجزه‌های در گردش ({rumors.length})
        </div>
        {rumors.length === 0 ? (
          <div className="text-[11px] text-[#8fa1b6] rounded-xl bg-[#161f2b] p-3 text-center">
            هنوز شایعه یا خبر مهمی در شهر نپیچیده است.
          </div>
        ) : (
          rumors.map((rm) => {
            const meta = RUMOR_KIND_META[rm.kind] ?? RUMOR_KIND_META.gossip;
            return (
              <div
                key={rm.id}
                className="rounded-xl p-2.5 space-y-1.5 border"
                style={{ backgroundColor: meta.bg, borderColor: meta.border }}
              >
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="font-bold flex items-center gap-1" style={{ color: meta.color }}>
                    {rm.kind === 'conflict' ? (
                      <Flame className="h-3 w-3" />
                    ) : rm.kind === 'miracle' ? (
                      <ShieldAlert className="h-3 w-3" />
                    ) : null}
                    {meta.label} · منبع: {rm.originName}
                  </span>
                  <span dir="ltr" className="font-mono-num text-[#b4c3d4]">
                    روز {rm.day} · {formatWorldClock(rm.timeMinutes)}
                  </span>
                </div>
                <p className="text-[11px] text-[#f4f0e8] leading-relaxed">{rm.text}</p>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-[#b4c3d4]">
                    <span>
                      باخبرها ({rm.knownBy.length}/{residents.length}):{' '}
                      {rm.knownBy.map((id) => nameById.get(id) ?? id).join('، ')}
                    </span>
                    <span dir="ltr" className="font-mono-num">
                      اعتبار {rm.credibility}%
                    </span>
                  </div>
                  <div className="h-1 rounded-full bg-black/35 overflow-hidden" dir="ltr">
                    <div
                      className="h-full transition-all"
                      style={{
                        width: `${rm.credibility}%`,
                        backgroundColor: meta.color,
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
