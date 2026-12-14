// MicroMotion core data model. Everything here is plain JSON so projects can be
// stored on disk, diffed in git and rendered identically in the browser and Node.

export type ProjectKind = 'story' | 'explainer';
export type CharacterStyle = 'toon' | 'bean' | 'stick';
export type FormatId = 'youtube' | 'reel' | 'shorts';

export interface Palette {
  name: string;
  primary: string;   // brand / main
  secondary: string; // second brand colour
  accent: string;    // highlight words, chips
  bg: string;        // dark background
  surface: string;   // cards
  text: string;      // main text on dark
  warm: string;      // warm light / gold
}

export interface ProjectStructure {
  /** series label, e.g. "پرونده‌های نیکا" */
  seriesTitle: string;
  /** e.g. "قسمت {n}" */
  episodeLabel: string;
  /** optional segment counter like "روز {n} از {total}" */
  dayCounter?: { label: string; total: number };
  intro: 'none' | 'titleCard' | 'hook';
  outro: 'brandCard' | 'cta' | 'question' | 'nextPart';
  ctaInstagram: string;
  ctaYoutube: string;
  hashtags: string[];
  /** explainer: header pill text, e.g. "بررسی بازی" */
  headerPill?: string;
}

export type AssetKind = 'logo' | 'background' | 'character' | 'image' | 'music' | 'sfx' | 'ambience' | 'voice';

export interface Asset {
  id: string;
  kind: AssetKind;
  file: string; // relative to project assets dir
  name: string; // human / lookup name (e.g. location name, sfx name)
  mime: string;
  width?: number;
  height?: number;
  duration?: number;
  source: 'upload' | 'cloudflare' | 'freesound' | 'gemini' | 'generated' | 'reference' | 'repo';
  credit?: string;
  /** reference clip this asset was extracted from (deleted together with the clip) */
  ref?: string;
  createdAt: string;
}

export type Role =
  | 'girl' | 'boy' | 'teenGirl' | 'teenBoy' | 'woman' | 'man'
  | 'grandma' | 'grandpa' | 'baby' | 'narrator' | 'cat' | 'dog' | 'crowd' | 'creature'
  | 'monkey' | 'rabbit' | 'bear' | 'bird';

export type Expression =
  | 'neutral' | 'happy' | 'laugh' | 'sad' | 'angry' | 'surprised' | 'scared'
  | 'thinking' | 'suspicious' | 'shy' | 'worried' | 'determined' | 'sleepy';

export type Pose =
  | 'idle' | 'talk' | 'wave' | 'point' | 'cross' | 'think' | 'cheer' | 'shrug'
  | 'hold' | 'walk' | 'run' | 'scared' | 'sad' | 'handsHips' | 'facepalm';

export interface VoiceSpec {
  provider: 'gemini';
  voiceName: string;     // Gemini prebuilt voice
  persona: string;       // audio profile for the TTS director prompt
  pitch: number;         // semitones applied in post (child +3, elder -1.5)
  rate: number;          // 1 = normal
}

export interface CharacterLook {
  skin: string;
  hair: string;
  hairStyle: 'short' | 'spiky' | 'long' | 'bun' | 'ponytail' | 'bald' | 'curly' | 'none';
  headwear: 'none' | 'headscarf' | 'cap' | 'strawHat' | 'cowboyHat' | 'witchHat' | 'beanie' | 'crown';
  headwearColor: string;
  outfit: 'hoodie' | 'shirt' | 'dress' | 'coat' | 'cardigan' | 'apron' | 'suit' | 'stripes';
  outfitColor: string;
  outfitColor2: string;
  pants: string;
  shoes: string;
  eyes: string;
  glasses: boolean;
  beard: boolean;
  freckles: boolean;
  blush: boolean;
  /** relative height in world units (adult ≈ 1) */
  height: number;
  /** body width factor */
  build: number;
  /** stick/bean style head colour */
  headColor: string;
}

export interface CustomArt {
  /** asset id per expression (must contain at least neutral) */
  expressions: Partial<Record<Expression, string>>;
  /** optional mouth-open variants for lip-sync, per expression */
  talking?: Partial<Record<Expression, string>>;
  /** pixel height of the figure inside the image is mapped to character height */
  anchorY?: number; // 0..1 feet position inside image (default 1)
}

export interface Character {
  id: string;
  name: string;          // display name (Persian)
  aliases: string[];     // other names used in scripts
  role: Role;
  age: number;
  gender: 'female' | 'male' | 'neutral';
  personality: string;
  color: string;         // speaker chip colour
  style: CharacterStyle;
  look: CharacterLook;
  voice: VoiceSpec;
  custom?: CustomArt;    // user designed artwork replaces procedural drawing
  /** taken from a reference clip: undone when that clip is deleted */
  fromRef?: { ref: string; created: boolean; lookBefore?: CharacterLook };
  /** a group that speaks as one (e.g. «میمون‌ها»): number of members drawn on stage */
  group?: number;
  seed: number;
}

export interface Project {
  id: string;
  name: string;
  kind: ProjectKind;
  description: string;
  palette: Palette;
  structure: ProjectStructure;
  characterStyle: CharacterStyle;
  logoText: string;
  logoAssetId?: string;
  characters: Character[];
  assets: Asset[];
  /** location slug -> background asset id (user upload or AI generated) */
  locations: Record<string, string>;
  /** visual/edit style learned from reference clips (applied to every episode) */
  style?: StyleProfile;
  /** ids of analysed reference clips belonging to the project */
  references?: string[];
  /** repository the project's files are synced from */
  repo?: RepoSource;
  /** subtitle look (defaults by kind/style; can be learned from a reference clip) */
  subtitle?: SubtitleStyle;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------- script ----

export type Directive =
  | { type: 'title'; title: string; subtitle?: string }
  | { type: 'card'; text: string; sub?: string }
  | { type: 'day'; n: number; total: number }
  | { type: 'quiz'; question: string; seconds: number }
  | { type: 'sfx'; name: string }
  | { type: 'sfxtext'; text: string }
  | { type: 'pause'; seconds: number }
  | { type: 'cta'; text: string }
  | { type: 'hud'; items: { label: string; value: string }[] }
  | { type: 'note'; text: string; signer?: string }
  | { type: 'camera'; shot: ShotType; target?: string; move?: CameraMove }
  | { type: 'pose'; who: string; pose: Pose }
  | { type: 'item'; who: string; item: string }
  | { type: 'enter'; who: string; side?: 'left' | 'right' }
  | { type: 'exit'; who: string; side?: 'left' | 'right' }
  | { type: 'flashback'; on: boolean }
  | { type: 'weather'; kind: Weather }
  | { type: 'music'; mood: MusicMood | 'stop' }
  | { type: 'transition'; kind: TransitionKind }
  | { type: 'highlight'; label: string }
  | { type: 'bigtext'; text: string }
  // explainer blocks
  | { type: 'headline'; text: string }
  | { type: 'image'; ref: string; credit?: string }
  | { type: 'tabs'; items: string[]; active: number }
  | { type: 'stat'; value: string; label: string }
  | { type: 'checklist'; title?: string; items: string[] }
  | { type: 'xlist'; items: string[] }
  | { type: 'compare'; left: { title: string; items: string[] }; right: { title: string; items: string[] } }
  | { type: 'badges'; items: string[] }
  | { type: 'rows'; items: { big: string; title: string; sub?: string }[] }
  | { type: 'toggles'; items: { title: string; sub?: string; on: boolean; lock?: boolean }[] }
  | { type: 'infocard'; tag?: string; title: string; sub?: string; chips: string[] }
  | { type: 'carousel'; refs: string[] }
  | { type: 'chips'; items: string[] }
  | { type: 'clear' }
  | { type: 'outro'; title: string; button?: string; pill?: string };

export type DirectiveType = Directive['type'];

export interface ScriptLine {
  kind: 'line';
  speaker: string;        // name as written in script
  text: string;
  emotion?: Expression;   // explicit or detected
  intensity?: number;     // 0..1
  delivery?: string;      // free text note e.g. "آروم و با ترس"
}
export interface ScriptAction { kind: 'action'; text: string }
export interface ScriptDirective { kind: 'directive'; directive: Directive }
export type ScriptItem = ScriptLine | ScriptAction | ScriptDirective;

export interface ScriptScene {
  location: string;       // free text: "کتابخانه"
  timeOfDay: TimeOfDay;
  mood?: MusicMood;
  ambience?: AmbienceKind;
  weather?: Weather;
  items: ScriptItem[];
}

export interface ParsedScript {
  title: string;
  episodeNumber?: number;
  cast: { name: string; description: string }[];
  scenes: ScriptScene[];
}

export type TimeOfDay = 'day' | 'sunset' | 'night' | 'dawn';
export type Weather = 'clear' | 'rain' | 'storm' | 'snow' | 'fireflies' | 'dust' | 'sparkles';
export type MusicMood = 'mystery' | 'adventure' | 'happy' | 'sad' | 'tense' | 'western' | 'calm' | 'epic' | 'upbeat' | 'none';
export type AmbienceKind = 'none' | 'rain' | 'storm' | 'wind' | 'night' | 'room' | 'cafe' | 'ocean' | 'forest' | 'city' | 'fire' | 'desert';
export type ShotType = 'wide' | 'medium' | 'closeup' | 'xcu' | 'ots' | 'insert' | 'low' | 'two';
export type CameraMove = 'static' | 'push' | 'pull' | 'panL' | 'panR' | 'shake' | 'punch' | 'drift' | 'tilt';
export type TransitionKind = 'cut' | 'fade' | 'dip' | 'whip' | 'zoom' | 'iris' | 'stripes' | 'blur';

export interface Episode {
  id: string;
  projectId: string;
  number: number;
  title: string;
  script: string;          // raw screenplay text
  parsed?: ParsedScript;
  /** per line voice clips: lineKey -> asset id */
  voices: Record<string, VoiceClip>;
  analysis?: ScriptAnalysis; // rule-based analysis snapshot (no AI)
  /** reference clips given for this episode (override the project style) */
  referenceIds?: string[];
  style?: StyleProfile;
  /** repo path this episode's script was imported from */
  sourcePath?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VoiceClip { assetId: string; duration: number; envelope: number[]; text?: string; voiceName?: string }

export interface ScriptAnalysis {
  lines: Record<string, { emotion: Expression; intensity: number; delivery: string }>;
  cast: Record<string, { role: Role; age: number; gender: 'female' | 'male' | 'neutral'; personality: string }>;
  locations: Record<string, { prompt: string; timeOfDay?: TimeOfDay; ambience?: AmbienceKind; mood?: MusicMood }>;
}

// -------------------------------------------------------------- timeline ----

export interface CharPlacement { id: string; x: number; depth: number; facing: 1 | -1 }

export interface CharKey {
  t: number;
  pose?: Pose;
  expression?: Expression;
  x?: number;
  facing?: 1 | -1;
  item?: string | null;
  visible?: boolean;
}

export interface TLScene {
  seed: number;
  start: number;
  end: number;
  location: string;
  locationKey: string;   // slug for background lookup
  timeOfDay: TimeOfDay;
  weather: Weather;
  ambience: AmbienceKind;
  mood: MusicMood;
  flashback: boolean;
  explainer: boolean;
  cast: CharPlacement[];
}

export interface TLShot {
  start: number;
  end: number;
  shot: ShotType;
  targets: string[];      // character ids
  listener?: string;      // for OTS
  move: CameraMove;
  transition: TransitionKind;
  insert?: string;        // item for insert shots
}

export interface TLLine {
  key: string;
  start: number;
  end: number;
  speakerId: string | null;   // null = narrator without body
  speakerName: string;
  text: string;
  emotion: Expression;
  intensity: number;
  envelope?: number[];        // mouth amplitude at 50 Hz
  voiceAssetId?: string;
  words: { text: string; start: number; end: number; hl: boolean }[];
  narration: boolean;
}

export interface TLOverlay {
  start: number;
  end: number;
  directive: Directive;
  /** explainer panel index (blocks of one section share a panel) */
  panel?: number;
}

export interface TLAudioCue {
  start: number;
  kind: 'voice' | 'sfx' | 'music' | 'ambience';
  name: string;        // sfx name / mood / ambience kind / asset id
  assetId?: string;
  end?: number;
  gain: number;
  pitch?: number;
  rate?: number;
}

export interface Timeline {
  duration: number;
  fps: number;
  scenes: TLScene[];
  shots: TLShot[];
  lines: TLLine[];
  overlays: TLOverlay[];
  charKeys: Record<string, CharKey[]>;
  audio: TLAudioCue[];
  title: string;
  episodeNumber: number;
}

export interface FormatSpec {
  id: FormatId;
  label: string;
  width: number;
  height: number;
  fps: number;
  maxDuration: number;
  /** safe area insets as fraction of height/width */
  safe: { top: number; bottom: number; left: number; right: number };
  cta: 'instagram' | 'youtube';
}

// ------------------------------------------------------- reference clips ----
// Everything below is measured with code (ffmpeg decode + signal processing);
// no vision or speech model is involved.

export type ShotScale = 'wide' | 'medium' | 'closeup' | 'xcu' | 'unknown';
export type ClipTransition = 'cut' | 'fade' | 'dip' | 'flash' | 'dissolve';

export interface ClipShot {
  start: number; end: number;
  scale: ShotScale; scaleConfidence: number;   // 0..1
  move: CameraMove; zoom: number; panX: number; panY: number; shake: number;
  transitionIn: ClipTransition;
  brightness: number; saturation: number; warmth: number;
  colors: string[];
  subjects: number;          // estimated number of moving figures
  keyframe: string;          // file name inside the reference folder
  thumb: string;
}

export interface SpeechSegment { start: number; end: number; f0: number; voice: 'child' | 'female' | 'male' | 'unknown'; speaker: number }

export interface ClipAnalysis {
  id: string;
  name: string;
  file: string;              // source video file (inside the reference folder)
  source: 'upload' | 'repo';
  status: 'analyzing' | 'ready' | 'error';
  error?: string;
  createdAt: string;
  meta: { duration: number; width: number; height: number; fps: number; aspect: string; hasAudio: boolean };
  shots: ClipShot[];
  stats: {
    shotCount: number; avgShot: number; medianShot: number; cutsPerMin: number;
    scaleMix: Partial<Record<ShotScale, number>>; moveMix: Partial<Record<CameraMove, number>>; transitionMix: Partial<Record<ClipTransition, number>>;
  };
  palette: string[];
  suggestedPalette: Palette;
  grade: { brightness: number; saturation: number; warmth: number };
  kindGuess: ProjectKind;
  audio: { lufs: number; bpm: number; beatStrength: number; speechRatio: number; mood: MusicMood; segments: SpeechSegment[]; speakers: { id: number; voice: SpeechSegment['voice']; f0: number; seconds: number }[] } | null;
  subtitle: SubtitleStyle | null;
  /** which episode it was given for (undefined = whole project) */
  episodeId?: string;
  /** clean background plates (figures + subtitles removed and filled) — usable as locations */
  plates: { id: string; file: string; shots: number[]; width: number; height: number }[];
  /** cut-out figures found by motion/background subtraction — usable as character art */
  candidates: { id: string; file: string; shot: number; box: [number, number, number, number]; colors: string[]; heightRatio: number;
    /** share of skin-tone pixels (people have it, panels and walls don't) */
    skin?: number;
    /** has a face (skin patch with eyes): a person or animal, not a lamp or a book */
    person?: boolean;
    /** found by the Python cast detector: `group` is then the identity of the character across the whole clip */
    by?: 'py'; traits?: { glasses: number; bangs: number; skin: string; hair: string; outfit: string }; group: number; kind: 'figure' | 'face' | 'prop' }[];
}

export interface StyleProfile {
  sourceIds: string[];
  label: string;
  avgShot: number;           // seconds per shot to aim for
  scaleWeights: Partial<Record<ShotType, number>>;
  moveWeights: Partial<Record<CameraMove, number>>;
  transitionWeights: Partial<Record<TransitionKind, number>>;
  mood?: MusicMood;
  targetLufs: number;
  aspect?: string;
}

export interface RepoSource {
  url: string;
  ref?: string;
  path?: string;             // optional sub folder
  lastSync?: string;
  commit?: string;
  /** repo path -> what it became */
  files: Record<string, { sha: string; kind: string; target?: string }>;
}

export interface SubtitleStyle {
  style: 'box' | 'shadow' | 'karaoke';
  /** burn subtitles into the video (an .srt/.vtt is always exported too) */
  burn: boolean;
  /** vertical centre as fraction of frame height (0 = auto by format safe area) */
  y: number;
  size: number;              // text scale multiplier
  boxColor: string;
  boxAlpha: number;
  textColor: string;
  chip: boolean;             // speaker name chip above the box
  chipColor?: string;        // fixed chip colour; default = character colour
  detected?: boolean;        // learned from a reference clip
}
