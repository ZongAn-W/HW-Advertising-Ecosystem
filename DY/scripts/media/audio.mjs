import fs from 'node:fs';
import { DURATION, TAU, clamp, mulberry32 } from './canvas-kit.mjs';

const SR = 44100;
const N = Math.round(SR * DURATION);
const midiToFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

function addPad(L, R, chords, gain) {
  const barLen = DURATION / chords.length;
  chords.forEach((chord, chordIndex) => {
    const start = chordIndex * barLen;
    const end = start + barLen + 0.65;
    const startIndex = Math.max(0, Math.floor(start * SR));
    const endIndex = Math.min(N, Math.ceil(end * SR));
    chord.forEach((midi, noteIndex) => {
      const frequency = midiToFreq(midi);
      const pan = ((noteIndex + chordIndex) % 2 === 0 ? -1 : 1) * (0.18 + 0.08 * noteIndex);
      const panL = Math.cos((pan + 1) * Math.PI * 0.25);
      const panR = Math.sin((pan + 1) * Math.PI * 0.25);
      const noteWeight = (noteIndex === 0 ? 0.85 : 0.6) * gain;
      for (let i = startIndex; i < endIndex; i++) {
        const t = i / SR;
        const local = t - start;
        const attack = clamp(local / 0.7, 0, 1);
        const release = clamp((barLen + 0.65 - local) / 0.95, 0, 1);
        const lfo = 1 + 0.1 * Math.sin(TAU * 0.17 * t + noteIndex * 1.3 + chordIndex);
        const env = attack * release * lfo * noteWeight;
        const leftWave =
          Math.sin(TAU * frequency * t) +
          0.22 * Math.sin(TAU * frequency * 2 * t + 0.4) +
          0.07 * Math.sin(TAU * frequency * 3 * t);
        const rightWave =
          Math.sin(TAU * frequency * 1.0028 * t + 0.2) +
          0.22 * Math.sin(TAU * frequency * 2.0056 * t + 0.9) +
          0.07 * Math.sin(TAU * frequency * 3.008 * t);
        L[i] += leftWave * env * panL;
        R[i] += rightWave * env * panR;
      }
    });
  });
}

function addMelody(L, R, config, seed) {
  const rng = mulberry32(seed);
  const { scale, bpm, density, wave, melodyGain } = config;
  const beat = 60 / bpm;
  const events = [];
  const totalBeats = Math.floor((DURATION - 0.6) / beat);
  let cursor = Math.floor(scale.length / 2);
  for (let beatIndex = 0; beatIndex < totalBeats; beatIndex++) {
    const time = 0.25 + beatIndex * beat;
    if (rng() < density) {
      const step = [-2, -1, -1, 0, 1, 1, 2, 3][Math.floor(rng() * 8)];
      cursor = clamp(cursor + step, 0, scale.length - 1);
      events.push({
        time,
        midi: scale[cursor],
        duration: beat * (rng() < 0.22 ? 1.7 : 0.9),
        amp: 0.75 + rng() * 0.25,
        pan: (rng() - 0.5) * 0.55,
      });
      if (rng() < 0.22 && beatIndex < totalBeats - 1) {
        const neighbor = clamp(cursor + (rng() < 0.5 ? 1 : 2), 0, scale.length - 1);
        events.push({
          time: time + beat * 0.5,
          midi: scale[neighbor],
          duration: beat * 0.55,
          amp: 0.56 + rng() * 0.18,
          pan: (rng() - 0.5) * 0.55,
        });
      }
    }
  }

  for (const event of events) {
    const frequency = midiToFreq(event.midi);
    const panL = Math.cos((event.pan + 1) * Math.PI * 0.25);
    const panR = Math.sin((event.pan + 1) * Math.PI * 0.25);
    for (let echo = 0; echo < 3; echo++) {
      const echoGain = [1, 0.28, 0.11][echo];
      const onset = event.time + echo * 0.33;
      const startIndex = Math.floor(onset * SR);
      const endIndex = Math.min(N, Math.floor((onset + event.duration + 2.4) * SR));
      if (startIndex >= N) continue;
      for (let i = startIndex; i < endIndex; i++) {
        const local = i / SR - onset;
        let envelope;
        let timbre;
        if (wave === 'bell') {
          envelope = (1 - Math.exp(-local * 90)) * Math.exp(-local * 2.8);
          timbre =
            Math.sin(TAU * frequency * local) +
            0.34 * Math.sin(TAU * frequency * 2 * local) * Math.exp(-local * 3.5) +
            0.15 * Math.sin(TAU * frequency * 3.01 * local) * Math.exp(-local * 5);
        } else if (wave === 'pluck') {
          envelope = (1 - Math.exp(-local * 120)) * Math.exp(-local * 4.1);
          timbre =
            Math.sin(TAU * frequency * local) +
            0.2 * Math.sin(TAU * frequency * 2 * local) * Math.exp(-local * 6);
        } else {
          envelope = (1 - Math.exp(-local * 24)) * Math.exp(-local * 1.55);
          timbre =
            Math.sin(TAU * frequency * local) +
            0.2 * Math.sin(TAU * frequency * 2 * local) +
            0.06 * Math.sin(TAU * frequency * 3 * local);
        }
        const sample = timbre * envelope * event.amp * echoGain * melodyGain;
        L[i] += sample * panL;
        R[i] += sample * panR;
      }
    }
  }
}

function addNoise(L, R, kind, gain, rng) {
  if (!kind || kind === 'none') return;
  let lp = 0;
  let lp2 = 0;
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const white = rng() * 2 - 1;
    let sample = 0;
    if (kind === 'rain') {
      lp += 0.075 * (white - lp);
      const hiss = white - lp;
      const swell = 0.84 + 0.16 * Math.sin(TAU * 0.13 * t + 0.4);
      sample = hiss * swell * gain;
    } else if (kind === 'waves') {
      lp += 0.008 * (white - lp);
      lp2 += 0.012 * (lp - lp2);
      const wave = Math.pow(0.5 + 0.5 * Math.sin(TAU * t / 4 - 1.3), 1.7);
      const env = 0.14 + 0.86 * wave;
      sample = lp2 * env * gain * 15;
    } else if (kind === 'wind') {
      lp += 0.018 * (white - lp);
      lp2 += 0.028 * (lp - lp2);
      const band = lp - lp2;
      const env = 0.55 + 0.45 * Math.sin(TAU * t / 5.2 + 0.6);
      sample = band * env * gain * 17;
    }
    const decorL = 1 + 0.08 * Math.sin(TAU * 0.21 * t);
    const decorR = 1 - 0.08 * Math.sin(TAU * 0.21 * t + 0.4);
    L[i] += sample * decorL;
    R[i] += sample * decorR;
  }
}

function addCrickets(L, R, gain) {
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const window = (t + 0.2) % 2.15;
    if (window > 0.72) continue;
    const cell = Math.pow(Math.max(0, Math.sin(TAU * 31 * t)), 4);
    const carrierA = Math.sin(TAU * 3450 * t + 0.5 * Math.sin(TAU * 78 * t));
    const carrierB = Math.sin(TAU * 3780 * t + 0.5 * Math.sin(TAU * 91 * t));
    L[i] += carrierA * cell * gain;
    R[i] += carrierB * cell * gain * 0.85;
  }
}

function addChimes(L, R, notes, gain) {
  for (const note of notes) {
    const frequency = midiToFreq(note.midi);
    const startIndex = Math.floor(note.time * SR);
    const endIndex = Math.min(N, Math.floor((note.time + 2.2) * SR));
    const panL = Math.cos((note.pan + 1) * Math.PI * 0.25);
    const panR = Math.sin((note.pan + 1) * Math.PI * 0.25);
    for (let i = startIndex; i < endIndex; i++) {
      const local = i / SR - note.time;
      const env = (1 - Math.exp(-local * 150)) * Math.exp(-local * 2.4);
      const wave =
        Math.sin(TAU * frequency * local) +
        0.3 * Math.sin(TAU * frequency * 2.41 * local) * Math.exp(-local * 4) +
        0.12 * Math.sin(TAU * frequency * 4.03 * local) * Math.exp(-local * 7);
      const sample = wave * env * gain;
      L[i] += sample * panL;
      R[i] += sample * panR;
    }
  }
}

/**
 * 合成一段 8 秒、44.1kHz 的原创氛围配乐，并返回左/右声道浮点数组。
 */
export function synthesizeAudio(config, seed = 1) {
  const L = new Float32Array(N);
  const R = new Float32Array(N);
  const rng = mulberry32(seed * 7919 + 13);
  addPad(L, R, config.chords, config.padGain ?? 0.16);
  addMelody(L, R, {
    scale: config.scale,
    bpm: config.bpm,
    density: config.density ?? 0.55,
    wave: config.wave ?? 'soft',
    melodyGain: config.melodyGain ?? 0.14,
  }, seed * 31 + 5);
  addNoise(L, R, config.noise ?? 'none', config.noiseGain ?? 0.04, mulberry32(seed * 101 + 17));
  if (config.crickets) addCrickets(L, R, config.cricketsGain ?? 0.01);
  if (config.chimes) addChimes(L, R, config.chimes, config.chimesGain ?? 0.1);

  let peak = 0;
  for (let i = 0; i < N; i++) {
    const fadeIn = Math.min(1, i / (SR * 0.25));
    const fadeOut = Math.min(1, (N - 1 - i) / (SR * 0.5));
    const fade = fadeIn * fadeOut;
    L[i] *= fade;
    R[i] *= fade;
    peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  }
  const norm = peak > 0 ? 0.78 / peak : 1;
  for (let i = 0; i < N; i++) {
    L[i] *= norm;
    R[i] *= norm;
  }
  return { left: L, right: R, sampleRate: SR };
}

export function writeWav(filePath, { left, right, sampleRate }) {
  const frames = left.length;
  const dataSize = frames * 4;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  const toInt16 = (value) => Math.round(clamp(value, -1, 1) * 32767);
  for (let i = 0; i < frames; i++) {
    buffer.writeInt16LE(toInt16(left[i]), 44 + i * 4);
    buffer.writeInt16LE(toInt16(right[i]), 46 + i * 4);
  }
  fs.writeFileSync(filePath, buffer);
}
