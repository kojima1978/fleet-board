import assert from "node:assert/strict";
import { BGM_DUCK_RATIO, BGM_GAIN, bgmLoopRange } from "../lib/bgm";
import { beginFuelGuidance, beginOperationSound, beginParkingGuidance, endFuelGuidance, endOperationSound, endParkingGuidance, isGuidanceSoundActive, onGuidanceSoundStart } from "../lib/guidance-audio-priority";

const wave = (before: number, sound: number, after: number) => [...Array(before).fill(0), ...Array(sound).fill(0.5), ...Array(after).fill(0)] as number[];
assert.deepEqual(bgmLoopRange([wave(20, 900, 30)], 1000), { start: 0.02, end: 0.92 }, "前後の短い無音を除いてくり返す");
assert.deepEqual(bgmLoopRange([wave(800, 2000, 800)], 1000), { start: 0.5, end: 3.1 }, "長い無音は曲の一部として残す");
assert.deepEqual(bgmLoopRange([wave(20, 900, 30), wave(0, 950, 0)], 1000), { start: 0, end: 0.95 }, "片側だけでも鳴っていれば残す");
assert.ok(BGM_GAIN.small < BGM_GAIN.medium && BGM_GAIN.medium < BGM_GAIN.large && BGM_DUCK_RATIO < 1);

let starts = 0;
const unsubscribe = onGuidanceSoundStart(() => { starts += 1; });
const fake = { paused: false, pause: () => { fake.paused = true; } };
const audio = fake as unknown as HTMLAudioElement;
assert.equal(isGuidanceSoundActive(), false);
beginParkingGuidance(audio);
assert.equal(starts, 1, "駐車案内の開始をBGMへ知らせる");
assert.equal(isGuidanceSoundActive(), true);
endParkingGuidance(audio);
assert.equal(isGuidanceSoundActive(), false);
beginFuelGuidance(audio);
assert.equal(starts, 2, "ガソリン案内の開始をBGMへ知らせる");
audio.pause();
assert.equal(isGuidanceSoundActive(), false, "途中で止めた案内のためにBGMを小さいままにしない");
endFuelGuidance(audio);
const stop = () => {};
beginOperationSound(stop);
assert.equal(starts, 3, "効果音の開始をBGMへ知らせる");
assert.equal(isGuidanceSoundActive(), true);
endOperationSound(stop);
assert.equal(isGuidanceSoundActive(), false);
unsubscribe();
beginOperationSound(stop);
assert.equal(starts, 3);
endOperationSound(stop);

console.log("BGM tests passed");
