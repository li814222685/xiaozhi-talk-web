// 音频播放 — 通过 opus-decoder 解码 Opus 帧为 Float32 PCM，送入 AudioWorklet 播放
import { ref } from "vue";
import { tryOnScopeDispose } from "@vueuse/core";
import { OpusDecoder } from "opus-decoder";

export function useAudioPlayer() {
  const isPlaying = ref(false);
  // 音频播放链路是否就绪（AudioWorklet 加载成功）
  const isReady = ref(false);

  let audioContext: AudioContext | null = null;
  let playerNode: AudioWorkletNode | null = null;
  let gainNode: GainNode | null = null;
  let decoder: OpusDecoder | null = null;
  let initialized = false;
  let onEndedCallback: (() => void) | null = null;

  const isMuted = ref(false);

  // 初始化解码器和 AudioWorklet（只需调用一次）
  const init = async () => {
    if (initialized) return;

    try {
      decoder = new OpusDecoder({ sampleRate: 16000, channels: 1 });
      await decoder.ready;

      audioContext = new AudioContext({ sampleRate: 16000 });

      if (!audioContext.audioWorklet) {
        console.error("[AudioPlayer] AudioWorklet 不可用，需要 HTTPS 或 localhost 环境");
        return;
      }

      await audioContext.audioWorklet.addModule("/worklet/player-processor.js");
      playerNode = new AudioWorkletNode(audioContext, "player-processor");
      gainNode = audioContext.createGain();
      gainNode.gain.value = isMuted.value ? 0 : 1;
      playerNode.connect(gainNode);
      gainNode.connect(audioContext.destination);

      // 监听 worklet 队列播放完毕的通知
      playerNode.port.onmessage = (e) => {
        if (e.data?.type === "ended") {
          isPlaying.value = false;
          onEndedCallback?.();
        }
      };

      initialized = true;
      isReady.value = true;
    } catch (err) {
      // 非安全上下文（HTTP IP 部署）下 AudioContext/AudioWorklet 会抛异常，
      // 此时仅禁用音频播放，不阻断上层业务（文字对话、动画切换）
      console.error("[AudioPlayer] 音频初始化失败，仅支持文字交互:", err);
      isReady.value = false;
    }
  };

  // 注册播放结束回调
  const onEnded = (cb: () => void) => {
    onEndedCallback = cb;
  };

  // 恢复 suspended 状态（浏览器要求用户交互后才能播放）
  const resume = async () => {
    if (audioContext?.state === "suspended") {
      await audioContext.resume();
    }
  };

  // 解码一帧 Opus 数据并送入播放队列
  const play = (buffer: ArrayBuffer) => {
    if (!playerNode || !audioContext || !decoder) return;

    if (audioContext.state === "suspended") {
      audioContext.resume();
    }

    const opusFrame = new Uint8Array(buffer);
    const { channelData, samplesDecoded } = decoder.decodeFrame(opusFrame);

    if (samplesDecoded > 0 && channelData[0]) {
      playerNode.port.postMessage({ audioBuffer: channelData[0] }, [
        channelData[0].buffer,
      ]);
    }

    isPlaying.value = true;
  };

  const setMuted = (muted: boolean) => {
    isMuted.value = muted;
    if (gainNode) {
      gainNode.gain.value = muted ? 0 : 1;
    }
  };

  const stop = () => {
    if (playerNode) {
      playerNode.port.postMessage({ command: "clear" });
    }
    isPlaying.value = false;
  };

  const destroy = () => {
    stop();
    if (playerNode) {
      playerNode.disconnect();
      playerNode = null;
    }
    if (gainNode) {
      gainNode.disconnect();
      gainNode = null;
    }
    if (audioContext) {
      audioContext.close();
      audioContext = null;
    }
    if (decoder) {
      decoder.free();
      decoder = null;
    }
    initialized = false;
  };

  tryOnScopeDispose(destroy);

  return {
    isPlaying,
    isReady,
    isMuted,
    setMuted,
    init,
    resume,
    play,
    stop,
    onEnded,
  };
}
