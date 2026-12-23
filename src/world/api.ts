import type {
  ChatApiRequest,
  ChatApiResponse,
  GiveItemApiResponse,
  InventoryItem,
  PlayerMode,
  Resident,
  TickApiResponse,
  WorldEventApiResponse,
  WorldState,
} from './types';

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `خطای سرور (${res.status})`);
  }
  return data as T;
}

export async function checkServerHealth(): Promise<{ ok: boolean; hasKey: boolean }> {
  const res = await fetch('/api/health');
  if (!res.ok) return { ok: false, hasKey: false };
  return (await res.json()) as { ok: boolean; hasKey: boolean };
}

export function sendChatToResident(payload: ChatApiRequest): Promise<ChatApiResponse> {
  return postJson<ChatApiResponse>('/api/world/chat', payload);
}

export function giveItemToResident(payload: {
  world: Pick<WorldState, 'townName' | 'settings' | 'player' | 'recentEvents' | 'rumors' | 'groups'>;
  resident: Resident;
  item: InventoryItem;
  playerMode: PlayerMode;
}): Promise<GiveItemApiResponse> {
  return postJson<GiveItemApiResponse>('/api/world/give-item', payload);
}

export function runAutonomousTick(
  world: Pick<WorldState, 'townName' | 'settings' | 'player' | 'recentEvents' | 'rumors' | 'groups'>,
  resident: Resident,
  partner?: Resident
): Promise<TickApiResponse> {
  return postJson<TickApiResponse>('/api/world/tick', { world, resident, partner });
}

export function broadcastWorldEvent(
  world: Pick<WorldState, 'townName' | 'settings' | 'player' | 'recentEvents'>,
  residents: Resident[],
  eventText: string,
  kind: 'event' | 'miracle' | 'sky_voice' | 'reveal_all' = 'event'
): Promise<WorldEventApiResponse> {
  return postJson<WorldEventApiResponse>('/api/world/event', {
    world,
    residents,
    eventText,
    kind,
  });
}

export interface GeneratedResidentPayload {
  name: string;
  age: number;
  job: string;
  personality: string;
  bio: string;
  coreGoal: string;
  mood: string;
  innerThought: string;
  actionLabel: string;
  locationId: string;
  shirtColor: string;
  pantsColor: string;
  hairColor: string;
}

export function generateNewResident(hint: string, existingNames: string[]): Promise<GeneratedResidentPayload> {
  return postJson<GeneratedResidentPayload>('/api/world/generate-resident', { hint, existingNames });
}
