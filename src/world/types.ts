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

export interface ChatMessage {
  id: string;
  role: 'player' | 'resident' | 'miracle' | 'system';
  speakerName: string;
  text: string;
  innerThought?: string;
  action?: string;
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
  believesPlayerIsGod: boolean;
  knowsAiOrSimulation: boolean; // default false; only changes if God explicitly reveals it
  playerRelation: RelationshipState;
  relations: Record<string, { score: number; note: string }>; // other residentId -> -100..100
  memories: MemoryItem[];
  chatHistory: ChatMessage[];
  lastThoughtAt: number;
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
  type: 'thought' | 'conversation' | 'player_chat' | 'event' | 'miracle' | 'god_edit' | 'reveal';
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
}

export interface ChatApiRequest {
  world: Pick<WorldState, 'townName' | 'settings' | 'player' | 'recentEvents'>;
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
}

export interface TickApiResponse {
  residentId: string;
  partnerId?: string;
  innerThought: string;
  speech: string;
  partnerSpeech?: string;
  action: string;
  mood: string;
  happinessDelta: number;
  energyDelta: number;
  destinationId: LocationId;
  memoryToAdd: string;
  partnerMemoryToAdd?: string;
  relationDelta?: number;
  relationNote?: string;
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
