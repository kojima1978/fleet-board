"use client";

import { useEffect, useRef } from "react";
import { startBgm } from "@/lib/bgm";
import { useBgmEnabled, useBgmVolume } from "@/lib/device-mode";

// 画面を切り替えても途切れないよう、全画面共通の土台に1つだけ置く。
export function BgmPlayer() {
  const enabled = useBgmEnabled();
  const volume = useBgmVolume();
  const volumeRef = useRef(volume);
  const player = useRef<ReturnType<typeof startBgm>>(null);
  useEffect(() => {
    volumeRef.current = volume;
    player.current?.setVolume(volume);
  }, [volume]);
  useEffect(() => {
    if (!enabled) return;
    const current = startBgm(volumeRef.current);
    player.current = current;
    return () => { current?.stop(); player.current = null; };
  }, [enabled]);
  return null;
}
