export type WeatherType = 'sunny' | 'cloudy' | 'rainy' | 'snowy' | 'stormy' | 'foggy';
export type SeasonType = 'spring' | 'summer' | 'autumn' | 'winter';
export type GravityMode = 'normal' | 'low' | 'zero';
export type PlayerMode = 'god' | 'human';
export type TimeSpeed = 0 | 1 | 2 | 5;

export type LocationId =
  | 'plaza'
  | 'cafe'
  | 'bakery'
  | 'library'
  | 'clinic'
  | 'park'
  | 'market'
  | 'home_north'
  | 'home_east'
  | 'home_south';

export interface WorldLocation {
  id: LocationId;
  name: string;
  description: string;
  x: number;
  z: number;
  radius: number;
}

export interface MemoryItem {
  id: string;
  text: string;
  day: number;
  timeMinutes: number;
  source: 'life' | 'player' | 'resident' | 'event' | 'god';
  importance: number; // 1..10
}

export interface RelationshipState {
  trust: number; // 0..100
  friendship: number; // 0..100
  fear: number; // 0..100
  suspicion: number; // 0..100 — how suspicious they are of you being unnatural
  summary: string;
}

export type ResidentActivityState =
  | 'working'
  | 'walking'
  | 'waiting_player'
  | 'leading_player'
  | 'following_player'
  | 'talking'
  | 'resting';

export interface ResidentGoal {
  title: string;
  reason: string;
  destinationId: LocationId;
  progress: number; // 0..100
  status: 'active' | 'waiting' | 'done';
}

export interface InventoryItem {
  id: string;
  name: string;
  description: string;
  fromName: string;
  day: number;
  timeMinutes: number;
  kind: 'food' | 'drink' | 'item' | 'photo' | 'clue';
}

export interface CapturedPhoto {
  id: string;
  dataUrl: string;
  caption: string;
  photographerId: string;
  photographerName: string;
  locationName: string;
  day: number;
  timeMinutes: number;
}

export interface ActiveGuide {
  residentId: string;
  destinationId: LocationId;
  reason: string;
  mode: 'lead' | 'follow';
}

export type ResidentActionType =
  | 'none'
  | 'take_photo'
  | 'lead_player'
  | 'follow_player'
  | 'give_item'
  | 'trade_money'
  | 'start_goal'
  | 'wait_here'
  | 'walk_to';

export interface ExecutedAction {
  type: ResidentActionType;
  destinationId?: LocationId;
  itemName?: string;
  itemDesc?: string;
  itemKind?: InventoryItem['kind'];
  moneyDelta?: number; // positive = resident gives player, negative = player pays resident
  photoCaption?: string;
  goalTitle?: string;
  goalReason?: string;
  goalProgress?: number;
}

export interface SocialRumor {
  id: string;
  text: string;
  originName: string;
  kind: 'gossip' | 'miracle' | 'conflict' | 'goal' | 'secret';
  credibility: number; // 0..100
  intensity: number; // 1..10
  knownBy: string[]; // resident IDs who have heard this rumor
  day: number;
  timeMinutes: number;
}

export interface SocialGroup {
  id: string;
  name: string;
  description: string;
  mood: 'friendly' | 'secret' | 'tense';
  memberIds: string[];
  createdDay: number;
}

export interface ResidentRelationEdge {
  score: number; // -100..100 (warmth/friendship)
  trust?: number; // 0..100
  suspicion?: number; // 0..100
  stance?: 'ally' | 'friend' | 'neutral' | 'rival';
  note: string;
}

export interface ChatMessage {
  id: string;
  role: 'player' | 'resident' | 'miracle' | 'system';
  speakerName: string;
  text: string;
  innerThought?: string;
  action?: string;
  executedActionLabel?: string;
  photoDataUrl?: string;
  timeLabel: string;
}

export interface Resident {
  id: string;
  name: string;
  age: number;
  job: string;
  appearance: {
    skin: string;
    hair: string;
    shirt: string;
    pants: string;
    accent: string;
  };
  personality: string;
  bio: string;
  coreGoal: string;
  beliefAboutReality: string;
  homeId: LocationId;
  currentLocationId: LocationId;
  targetLocationId: LocationId;
  x: number;
  z: number;
  heading: number;
  speed: number;
  mood: string;
  energy: number; // 0..100
  hunger: number; // 0..100
  happiness: number; // 0..100
  money: number;
  innerThought: string;
  lastSpeech: string;
  speechTimer: number; // seconds remaining for 3D overhead speech bubble
  actionLabel: string;
  activeGoal?: ResidentGoal;
  activityState?: ResidentActivityState;
  believesPlayerIsGod: boolean;
  knowsAiOrSimulation: boolean; // default false; only changes if God explicitly reveals it
  playerRelation: RelationshipState;
  relations: Record<string, ResidentRelationEdge>; // other residentId -> edge
  memories: MemoryItem[];
  chatHistory: ChatMessage[];
  lastThoughtAt: number;
}

export interface ShopProduct {
  id: string;
  name: string;
  description: string;
  kind: InventoryItem['kind'];
  basePrice: number;
  stock: number;
  maxStock: number;
}

export type SupplyStatus = 'normal' | 'scarce' | 'surplus';

export interface TownShop {
  id: string;
  locationId: LocationId;
  name: string;
  ownerId: string;
  ownerName: string;
  supply: SupplyStatus;
  priceMultiplier: number; // e.g. 0.85 surplus, 1.0 normal, 1.45 scarce
  reason?: string;
  products: ShopProduct[];
}

export interface PlayerStallItem {
  id: string;
  name: string;
  description: string;
  kind: InventoryItem['kind'];
  price: number;
  listedDay: number;
}

export interface RemotePeer {
  id: string;
  name: string;
  shirt: string;
  x: number;
  z: number;
  heading: number;
  interiorId?: LocationId | null;
  lastChat?: string;
}

export interface PlayerAvatar {
  name: string;
  job: string;
  bio: string;
  shirt: string;
  pants: string;
  hair: string;
  skin: string;
  x: number;
  z: number;
  heading: number;
  targetX: number | null;
  targetZ: number | null;
  visibleInWorld: boolean;
  auraHidden: boolean; // Always hidden in human mode; toggleable in god mode
  money?: number;
  inventory?: InventoryItem[];
}

export interface WorldSettings {
  day: number;
  timeMinutes: number; // 0..1439
  timeSpeed: TimeSpeed;
  weather: WeatherType;
  season: SeasonType;
  temperatureC: number;
  gravity: GravityMode;
  lightsOn: boolean | 'auto';
  autoAiEnabled: boolean;
  freezeAllResidents: boolean;
  activeShake: number; // transient quake/thunder impulse
  activeFlash: number; // transient lightning flash
  activeMeteor: number; // transient meteor pulse
}

export interface WorldLogEntry {
  id: string;
  day: number;
  timeMinutes: number;
  type: 'thought' | 'conversation' | 'player_chat' | 'event' | 'miracle' | 'god_edit' | 'reveal' | 'rumor' | 'conflict' | 'group' | 'trade';
  actorName: string;
  secondaryName?: string;
  text: string;
  innerThought?: string;
}

export interface WorldState {
  version: number;
  townName: string;
  settings: WorldSettings;
  player: PlayerAvatar;
  residents: Resident[];
  logs: WorldLogEntry[];
  recentEvents: string[];
  photos?: CapturedPhoto[];
  activeGuide?: ActiveGuide | null;
  rumors?: SocialRumor[];
  groups?: SocialGroup[];
  shops?: TownShop[];
  playerStall?: PlayerStallItem[];
}

export interface ChatApiRequest {
  world: Pick<WorldState, 'townName' | 'settings' | 'player' | 'recentEvents' | 'rumors' | 'groups'>;
  resident: Resident;
  message: string;
  actionType?: 'talk' | 'gift' | 'invite_cafe' | 'share_secret' | 'joke' | 'reveal_god' | 'show_miracle';
  playerMode: PlayerMode;
  miracleDescription?: string;
}

export interface ChatApiResponse {
  reply: string;
  innerThought: string;
  action: string;
  mood: string;
  happinessDelta: number;
  trustDelta: number;
  friendshipDelta: number;
  fearDelta: number;
  suspicionDelta: number;
  believesPlayerIsGod: boolean;
  knowsAiOrSimulation: boolean;
  memoryToAdd: string;
  destinationId: LocationId;
  relationSummary: string;
  executedAction?: ExecutedAction;
}

export interface GiveItemApiResponse {
  reply: string;
  innerThought: string;
  action: string;
  mood: string;
  happinessDelta: number;
  trustDelta: number;
  friendshipDelta: number;
  suspicionDelta: number;
  memoryToAdd: string;
  relationSummary: string;
  goalUpdate?: {
    title?: string;
    reason?: string;
    destinationId?: LocationId;
    progress?: number;
    status?: 'active' | 'waiting' | 'done';
  };
  rumorToCreate?: {
    text: string;
    kind: SocialRumor['kind'];
    credibility: number;
  };
  executedAction?: ExecutedAction;
}

export interface TickApiResponse {
  residentId: string;
  partnerId?: string;
  innerThought: string;
  speech: string;
  partnerSpeech?: string;
  dialogueTurns?: Array<{ speakerId: string; text: string }>;
  action: string;
  mood: string;
  happinessDelta: number;
  energyDelta: number;
  destinationId: LocationId;
  memoryToAdd: string;
  partnerMemoryToAdd?: string;
  relationDelta?: number;
  trustDelta?: number;
  suspicionDelta?: number;
  relationNote?: string;
  conflictFlag?: boolean;
  rumorToCreate?: {
    text: string;
    kind: SocialRumor['kind'];
    credibility: number;
    intensity?: number;
  };
  rumorSpreadId?: string;
  groupUpdate?: {
    name: string;
    description: string;
    mood: SocialGroup['mood'];
    memberIds: string[];
  };
  goalUpdate?: {
    title?: string;
    reason?: string;
    destinationId?: LocationId;
    progress?: number;
    status?: 'active' | 'waiting' | 'done';
  };
  executedAction?: ExecutedAction;
}

export interface WorldEventReaction {
  residentId: string;
  speech: string;
  innerThought: string;
  action: string;
  mood: string;
  happinessDelta: number;
  trustDelta: number;
  fearDelta: number;
  suspicionDelta: number;
  believesPlayerIsGod: boolean;
  memoryToAdd: string;
  destinationId: LocationId;
}

export interface WorldEventApiResponse {
  summary: string;
  reactions: WorldEventReaction[];
}

export interface ResidentProjection {
  id: string;
  name: string;
  job: string;
  x: number;
  y: number;
  visible: boolean;
  speech: string;
  mood: string;
  believesPlayerIsGod: boolean;
  isSelected: boolean;
  isNearby: boolean;
}
