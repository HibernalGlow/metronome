export type SoundWaveform = 'sine' | 'triangle' | 'square' | 'sawtooth';

export type SoundPresetId =
  | 'chime'
  | 'woodblock'
  | 'glyph'
  | 'bell'
  | 'drop'
  | 'chord'
  | 'tick'
  | 'synth';

export interface SoundParams {
  frequencyHz: number;
  durationMs: number;
  repeat: 1 | 2 | 3;
  intervalMs: number;
  waveform: SoundWaveform;
  brightness: number;
  pitchGlide: number;
}

export type SoundConfigMap = Partial<Record<SoundPresetId, Partial<SoundParams>>>;

export interface SoundPresetDefinition {
  id: SoundPresetId;
  name: string;
  tag: string;
  description: string;
  defaults: SoundParams;
}

export const SOUND_LIMITS = {
  frequencyHz: { min: 180, max: 2400, step: 10 },
  durationMs: { min: 25, max: 900, step: 5 },
  intervalMs: { min: 60, max: 320, step: 10 },
  brightness: { min: 0, max: 1, step: 0.05 },
  pitchGlide: { min: -0.6, max: 0.6, step: 0.05 },
} as const;

export const SOUND_WAVEFORMS: Array<{ id: SoundWaveform; label: string }> = [
  { id: 'sine', label: '正弦' },
  { id: 'triangle', label: '三角' },
  { id: 'square', label: '方波' },
  { id: 'sawtooth', label: '锯齿' },
];

export const SOUND_PRESETS: SoundPresetDefinition[] = [
  {
    id: 'chime',
    name: '柔和木琴',
    tag: '双泛音',
    description: '清透温和的木琴谐振，久听不累',
    defaults: {
      frequencyHz: 660,
      durationMs: 130,
      repeat: 1,
      intervalMs: 110,
      waveform: 'sine',
      brightness: 0.3,
      pitchGlide: 0,
    },
  },
  {
    id: 'woodblock',
    name: '节拍木鱼',
    tag: '脆响',
    description: '传统机械节拍器木质敲击，边界分明',
    defaults: {
      frequencyHz: 920,
      durationMs: 75,
      repeat: 1,
      intervalMs: 95,
      waveform: 'triangle',
      brightness: 0.45,
      pitchGlide: -0.35,
    },
  },
  {
    id: 'glyph',
    name: '点阵脉冲',
    tag: '硬件风',
    description: '利落的 Nothing 风格双点微鸣，节奏紧凑',
    defaults: {
      frequencyHz: 1050,
      durationMs: 65,
      repeat: 2,
      intervalMs: 95,
      waveform: 'square',
      brightness: 0.25,
      pitchGlide: 0.08,
    },
  },
  {
    id: 'bell',
    name: '颂钵清铃',
    tag: '余韵',
    description: '柔和清亮的金属泛音微钟，短促不刺耳',
    defaults: {
      frequencyHz: 530,
      durationMs: 420,
      repeat: 1,
      intervalMs: 140,
      waveform: 'sine',
      brightness: 0.42,
      pitchGlide: 0,
    },
  },
  {
    id: 'drop',
    name: '清澈水滴',
    tag: '滑音',
    description: '轻盈上扬的气泡水滴声，反馈轻巧',
    defaults: {
      frequencyHz: 580,
      durationMs: 110,
      repeat: 1,
      intervalMs: 110,
      waveform: 'sine',
      brightness: 0.15,
      pitchGlide: 0.55,
    },
  },
  {
    id: 'chord',
    name: '轻柔双音',
    tag: '五度',
    description: '根音与纯五度柔和上行，完成感强',
    defaults: {
      frequencyHz: 520,
      durationMs: 160,
      repeat: 2,
      intervalMs: 105,
      waveform: 'triangle',
      brightness: 0.35,
      pitchGlide: 0,
    },
  },
  {
    id: 'tick',
    name: '机械滴答',
    tag: '极简',
    description: '腕表快门般的极短脆响，不打断心流',
    defaults: {
      frequencyHz: 1480,
      durationMs: 40,
      repeat: 1,
      intervalMs: 85,
      waveform: 'triangle',
      brightness: 0.65,
      pitchGlide: -0.5,
    },
  },
  {
    id: 'synth',
    name: '自由合成',
    tag: '自定义',
    description: '带滤波共鸣的通用合成器，随心捏音色',
    defaults: {
      frequencyHz: 440,
      durationMs: 180,
      repeat: 1,
      intervalMs: 120,
      waveform: 'sawtooth',
      brightness: 0.5,
      pitchGlide: 0,
    },
  },
];

const VALID_PRESET_IDS = new Set<SoundPresetId>(SOUND_PRESETS.map((p) => p.id));
const VALID_WAVEFORMS = new Set<SoundWaveform>(['sine', 'triangle', 'square', 'sawtooth']);
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

type AudioContextCtor = typeof AudioContext;
let sharedAudioCtx: AudioContext | null = null;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export function getSoundPreset(id: SoundPresetId): SoundPresetDefinition {
  return SOUND_PRESETS.find((p) => p.id === id) ?? SOUND_PRESETS[0];
}

export function sanitizeSoundPresetId(raw: unknown): SoundPresetId {
  return typeof raw === 'string' && VALID_PRESET_IDS.has(raw as SoundPresetId)
    ? (raw as SoundPresetId)
    : 'chime';
}

function clampRange(val: number, min: number, max: number, step: number): number {
  const clamped = Math.max(min, Math.min(max, val));
  const snapped = Math.round(clamped / step) * step;
  return Number(snapped.toFixed(4));
}

export function clampSoundParams(
  raw: Partial<SoundParams> | undefined,
  fallback: SoundParams
): SoundParams {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const repeatRaw = raw.repeat;
  const repeat: 1 | 2 | 3 =
    repeatRaw === 1 || repeatRaw === 2 || repeatRaw === 3 ? repeatRaw : fallback.repeat;
  const waveform: SoundWaveform =
    raw.waveform && VALID_WAVEFORMS.has(raw.waveform) ? raw.waveform : fallback.waveform;

  return {
    frequencyHz:
      typeof raw.frequencyHz === 'number' && Number.isFinite(raw.frequencyHz)
        ? clampRange(raw.frequencyHz, SOUND_LIMITS.frequencyHz.min, SOUND_LIMITS.frequencyHz.max, SOUND_LIMITS.frequencyHz.step)
        : fallback.frequencyHz,
    durationMs:
      typeof raw.durationMs === 'number' && Number.isFinite(raw.durationMs)
        ? clampRange(raw.durationMs, SOUND_LIMITS.durationMs.min, SOUND_LIMITS.durationMs.max, SOUND_LIMITS.durationMs.step)
        : fallback.durationMs,
    repeat,
    intervalMs:
      typeof raw.intervalMs === 'number' && Number.isFinite(raw.intervalMs)
        ? clampRange(raw.intervalMs, SOUND_LIMITS.intervalMs.min, SOUND_LIMITS.intervalMs.max, SOUND_LIMITS.intervalMs.step)
        : fallback.intervalMs,
    waveform,
    brightness:
      typeof raw.brightness === 'number' && Number.isFinite(raw.brightness)
        ? clampRange(raw.brightness, SOUND_LIMITS.brightness.min, SOUND_LIMITS.brightness.max, SOUND_LIMITS.brightness.step)
        : fallback.brightness,
    pitchGlide:
      typeof raw.pitchGlide === 'number' && Number.isFinite(raw.pitchGlide)
        ? clampRange(raw.pitchGlide, SOUND_LIMITS.pitchGlide.min, SOUND_LIMITS.pitchGlide.max, SOUND_LIMITS.pitchGlide.step)
        : fallback.pitchGlide,
  };
}

export function sanitizeSoundConfigs(raw: unknown): SoundConfigMap {
  if (!raw || typeof raw !== 'object') return {};
  const out: SoundConfigMap = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!VALID_PRESET_IDS.has(key as SoundPresetId) || !val || typeof val !== 'object') continue;
    const id = key as SoundPresetId;
    const preset = getSoundPreset(id);
    const cleaned = clampSoundParams(val as Partial<SoundParams>, preset.defaults);
    const diff: Partial<SoundParams> = {};
    if (cleaned.frequencyHz !== preset.defaults.frequencyHz) diff.frequencyHz = cleaned.frequencyHz;
    if (cleaned.durationMs !== preset.defaults.durationMs) diff.durationMs = cleaned.durationMs;
    if (cleaned.repeat !== preset.defaults.repeat) diff.repeat = cleaned.repeat;
    if (cleaned.intervalMs !== preset.defaults.intervalMs) diff.intervalMs = cleaned.intervalMs;
    if (cleaned.waveform !== preset.defaults.waveform) diff.waveform = cleaned.waveform;
    if (cleaned.brightness !== preset.defaults.brightness) diff.brightness = cleaned.brightness;
    if (cleaned.pitchGlide !== preset.defaults.pitchGlide) diff.pitchGlide = cleaned.pitchGlide;
    if (Object.keys(diff).length > 0) {
      out[id] = diff;
    }
  }
  return out;
}

export function getEffectiveSoundParams(
  id: SoundPresetId,
  overrides?: SoundConfigMap
): SoundParams {
  const preset = getSoundPreset(id);
  return clampSoundParams(overrides?.[id], preset.defaults);
}

export function isSoundCustomized(
  id: SoundPresetId,
  overrides?: SoundConfigMap
): boolean {
  const entry = overrides?.[id];
  if (!entry) return false;
  const def = getSoundPreset(id).defaults;
  const eff = getEffectiveSoundParams(id, overrides);
  return (
    eff.frequencyHz !== def.frequencyHz ||
    eff.durationMs !== def.durationMs ||
    eff.repeat !== def.repeat ||
    eff.intervalMs !== def.intervalMs ||
    eff.waveform !== def.waveform ||
    eff.brightness !== def.brightness ||
    eff.pitchGlide !== def.pitchGlide
  );
}

export function formatPitchNote(hz: number): string {
  const safeHz = Math.max(20, Math.min(20000, hz));
  const midi = Math.round(69 + 12 * Math.log2(safeHz / 440));
  const noteIdx = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[noteIdx]}${octave}`;
}

function scheduleVoice(
  ctx: AudioContext,
  dest: AudioNode,
  presetId: SoundPresetId,
  params: SoundParams,
  pulseFreq: number,
  startAt: number,
  durSec: number,
  peakGain: number
): void {
  const safeStartFreq = Math.max(60, Math.min(10000, pulseFreq));
  const targetRatio = Math.max(0.25, Math.min(2.5, 1 + params.pitchGlide));
  const safeEndFreq = Math.max(55, Math.min(12000, safeStartFreq * targetRatio));
  const attack = Math.min(0.009, Math.max(0.003, durSec * 0.16));
  const stopAt = startAt + durSec + 0.04;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  const cutoff = Math.min(14000, Math.max(700, safeStartFreq * (1.5 + params.brightness * 7.5)));
  filter.frequency.setValueAtTime(cutoff, startAt);
  filter.Q.setValueAtTime(presetId === 'synth' ? 1 + params.brightness * 3.5 : 0.8, startAt);
  filter.connect(dest);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, startAt);
  env.gain.linearRampToValueAtTime(peakGain, startAt + attack);
  if (presetId === 'glyph') {
    const holdEnd = startAt + Math.max(attack + 0.006, durSec * 0.42);
    env.gain.setValueAtTime(peakGain * 0.9, holdEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);
  } else if (presetId === 'bell') {
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, peakGain * 0.42), startAt + durSec * 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);
  } else {
    env.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);
  }
  env.connect(filter);

  const spawnOsc = (
    type: SoundWaveform,
    freqStart: number,
    freqEnd: number,
    gainScale: number
  ) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, startAt);
    if (Math.abs(freqEnd - freqStart) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, startAt + durSec);
    }
    if (Math.abs(gainScale - 1) > 0.001) {
      const vg = ctx.createGain();
      vg.gain.setValueAtTime(gainScale, startAt);
      osc.connect(vg);
      vg.connect(env);
    } else {
      osc.connect(env);
    }
    osc.start(startAt);
    osc.stop(stopAt);
  };

  if (presetId === 'chime') {
    spawnOsc(params.waveform, safeStartFreq, safeEndFreq, 1);
    spawnOsc('triangle', safeStartFreq * 2, safeEndFreq * 2, 0.1 + params.brightness * 0.35);
  } else if (presetId === 'woodblock') {
    const woodEnd = Math.max(55, safeStartFreq * Math.min(targetRatio, 0.72));
    spawnOsc(params.waveform, safeStartFreq, woodEnd, 1);
    spawnOsc('sine', safeStartFreq * 1.58, woodEnd * 1.58, 0.22 + params.brightness * 0.28);
  } else if (presetId === 'glyph') {
    spawnOsc(params.waveform, safeStartFreq, safeEndFreq, 0.75);
    spawnOsc('sine', safeStartFreq * 2, safeEndFreq * 2, 0.12 + params.brightness * 0.2);
  } else if (presetId === 'bell') {
    spawnOsc(params.waveform, safeStartFreq, safeEndFreq, 0.9);
    spawnOsc('sine', safeStartFreq * 2.756, safeEndFreq * 2.756, 0.12 + params.brightness * 0.26);
    spawnOsc('sine', safeStartFreq * 4.07, safeEndFreq * 4.07, 0.05 + params.brightness * 0.18);
  } else if (presetId === 'drop') {
    spawnOsc(params.waveform, safeStartFreq, safeEndFreq, 1);
    if (params.brightness > 0.1) {
      spawnOsc('sine', safeStartFreq * 1.5, safeEndFreq * 1.5, params.brightness * 0.22);
    }
  } else if (presetId === 'chord') {
    spawnOsc(params.waveform, safeStartFreq, safeEndFreq, 0.9);
    if (params.repeat === 1) {
      spawnOsc('sine', safeStartFreq * 1.498, safeEndFreq * 1.498, 0.55);
    } else {
      spawnOsc('sine', safeStartFreq * 2, safeEndFreq * 2, 0.12 + params.brightness * 0.2);
    }
  } else if (presetId === 'tick') {
    spawnOsc(params.waveform, safeStartFreq, Math.max(80, safeStartFreq * 0.45), 0.95);
    if (typeof ctx.createBuffer === 'function' && typeof ctx.sampleRate === 'number') {
      const sampleCount = Math.max(64, Math.floor(ctx.sampleRate * Math.min(0.025, durSec)));
      const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let s = 0; s < sampleCount; s += 1) {
        data[s] = (Math.random() * 2 - 1) * (1 - s / sampleCount);
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(Math.min(8000, safeStartFreq * 1.8), startAt);
      bp.Q.setValueAtTime(2.2, startAt);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(peakGain * (0.2 + params.brightness * 0.45), startAt);
      ng.gain.exponentialRampToValueAtTime(0.0001, startAt + Math.min(0.025, durSec));
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(dest);
      noise.start(startAt);
      noise.stop(startAt + 0.03);
    }
  } else {
    // synth: 通用双振荡微失谐滤波合成器
    spawnOsc(params.waveform, safeStartFreq, safeEndFreq, 0.72);
    spawnOsc(params.waveform, safeStartFreq * 1.004, safeEndFreq * 1.004, 0.48);
  }
}

/**
 * 仅在声音模式或用户主动试听时惰性创建 AudioContext。
 * 静默模式与通知模式绝不应调用此函数。
 */
export function playSoundPreset(
  presetId: SoundPresetId,
  paramsInput?: Partial<SoundParams>,
  volume: number = 0.45
): boolean {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return false;
  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctor();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => undefined);
    }

    const preset = getSoundPreset(presetId);
    const params = clampSoundParams(paramsInput, preset.defaults);
    const clampedVol = Math.max(0.05, Math.min(1, volume)) * 0.22;
    const durSec = params.durationMs / 1000;
    const onsetGapSec = Math.max(durSec * 0.35, params.intervalMs / 1000);
    const baseTime = (sharedAudioCtx.currentTime ?? 0) + 0.015;
    const chordMultipliers = [1, 1.498, 2.0];

    for (let i = 0; i < params.repeat; i += 1) {
      const pulseFreq =
        preset.id === 'chord'
          ? params.frequencyHz * (chordMultipliers[i] ?? 1)
          : params.frequencyHz;
      scheduleVoice(
        sharedAudioCtx,
        sharedAudioCtx.destination,
        preset.id,
        params,
        pulseFreq,
        baseTime + i * onsetGapSec,
        durSec,
        clampedVol
      );
    }
    return true;
  } catch {
    return false;
  }
}
