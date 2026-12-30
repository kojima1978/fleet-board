"use client";

// 端末ごとのBGM。短い曲を切れ目なくくり返し、案内音声や効果音が鳴る間は小さくする。
import { isGuidanceSoundActive, onGuidanceSoundStart } from "./guidance-audio-priority";
import type { BgmVolume } from "./device-mode";

const BGM_FILE = "/audio/bgm.mp3";
export const BGM_GAIN: Record<BgmVolume, number> = { small: 0.1, medium: 0.2, large: 0.4 };
// 案内音声・効果音が鳴っている間の音量の割合。
export const BGM_DUCK_RATIO = 0.2;
const MAX_EDGE_SECONDS = 0.5;

// 曲の前後には短い無音が付くことがあるため、くり返しで音が途切れないよう除く。曲の休符まで削らないよう上限を設ける。
export function bgmLoopRange(channels: ArrayLike<number>[], sampleRate: number) {
  const length = channels[0]?.length ?? 0;
  const limit = Math.min(Math.floor(MAX_EDGE_SECONDS * sampleRate), Math.floor(length / 4));
  const silent = (index: number) => channels.every((channel) => Math.abs(channel[index]) < 0.001);
  let start = 0;
  while (start < limit && silent(start)) start += 1;
  let end = length;
  while (length - end < limit && silent(end - 1)) end -= 1;
  return { start: start / sampleRate, end: end / sampleRate };
}

// BGMを流し始め、止めるための関数と音量を変える関数を返す。
export function startBgm(initialVolume: BgmVolume) {
  if (typeof window.AudioContext !== "function") return null;
  let context: AudioContext;
  try { context = new window.AudioContext(); } catch { return null; }
  const output = context.createGain();
  output.gain.value = 0;
  output.connect(context.destination);
  let volume = initialVolume;
  let ducked = false;
  let stopped = false;
  let duckTimer = 0;

  const fade = (seconds: number) => {
    const target = BGM_GAIN[volume] * (ducked ? BGM_DUCK_RATIO : 1);
    output.gain.cancelScheduledValues(context.currentTime);
    output.gain.setTargetAtTime(target, context.currentTime, seconds / 3);
  };
  // 画面が隠れている間は止める。自動再生を制限された場合は、最初の操作で鳴らし始める。
  const syncPlayback = () => {
    if (stopped) return;
    if (document.hidden) void context.suspend().catch(() => {});
    else if (context.state !== "running") void context.resume().catch(() => {});
  };
  const onGesture = () => { if (context.state !== "running") syncPlayback(); };
  const unsubscribe = onGuidanceSoundStart(() => {
    window.clearInterval(duckTimer);
    ducked = true;
    fade(0.1);
    // 読み上げを含めて終わりを確実に知るため、鳴っている間だけ確認する。
    duckTimer = window.setInterval(() => {
      if (isGuidanceSoundActive()) return;
      window.clearInterval(duckTimer);
      ducked = false;
      fade(0.8);
    }, 200);
  });
  document.addEventListener("visibilitychange", syncPlayback);
  window.addEventListener("pointerdown", onGesture, true);
  window.addEventListener("keydown", onGesture, true);
  syncPlayback();

  void fetch(BGM_FILE).then(async (response) => {
    if (!response.ok) throw new Error("BGMを読み込めませんでした");
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    if (stopped) return;
    const range = bgmLoopRange(Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index)), buffer.sampleRate);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = range.start;
    source.loopEnd = range.end;
    source.connect(output);
    source.start(0, range.start);
    fade(0.8);
  }).catch(() => {
    // BGMは補助なので、読み込めなくても操作は続ける。
  });

  return {
    setVolume: (next: BgmVolume) => { volume = next; fade(0.2); },
    stop: () => {
      stopped = true;
      window.clearInterval(duckTimer);
      unsubscribe();
      document.removeEventListener("visibilitychange", syncPlayback);
      window.removeEventListener("pointerdown", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
      void context.close().catch(() => {});
    },
  };
}
