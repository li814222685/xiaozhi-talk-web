// TTS 合成录制 — 发送 speak 请求后，捕获服务端推送的 Opus 音频流，
// 解码累积为 PCM，收到 tts stop 后编码成 WAV 文件下载
import { ref, shallowRef, computed, watch } from "vue";
import { tryOnScopeDispose } from "@vueuse/core";
import { OpusDecoder } from "opus-decoder";
import type { useXiaozhiWebSocket } from "./useWebSocket";
import type { ServerMessage } from "@/types/messages";

type Ws = ReturnType<typeof useXiaozhiWebSocket>;

export type TtsSynthesisStatus = "idle" | "waiting" | "receiving" | "done" | "error";

// 与 hello 握手协商的音频参数一致（useAudioPlayer 同样按此硬编码）
const SAMPLE_RATE = 16000;
const CHANNELS = 1;
const RESPONSE_TIMEOUT = 20_000; // 首帧音频等待超时
const TOTAL_TIMEOUT = 180_000; // 整体合成超时兜底

// Float32 PCM → 16bit PCM WAV（44 字节标准头）
const encodeWav = (samples: Float32Array, sampleRate: number): Blob => {
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true); // fmt 块大小
  view.setUint16(20, 1, true); // PCM 编码
  view.setUint16(22, 1, true); // 单声道
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // 字节率
  view.setUint16(32, 2, true); // 块对齐
  view.setUint16(34, 16, true); // 位深
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
};

export function useTtsSynthesis(ws: Ws) {
  const status = ref<TtsSynthesisStatus>("idle");
  const errorMessage = ref("");
  const framesReceived = ref(0);
  const samplesReceived = ref(0);
  const wavBlob = shallowRef<Blob | null>(null);
  const fileName = ref("");

  const durationSec = computed(() => samplesReceived.value / SAMPLE_RATE);
  const synthesizing = computed(
    () => status.value === "waiting" || status.value === "receiving"
  );

  let decoder: OpusDecoder | null = null;
  let pcmChunks: Float32Array[] = [];
  let responseTimer: ReturnType<typeof setTimeout> | null = null;
  let totalTimer: ReturnType<typeof setTimeout> | null = null;

  const ensureDecoder = async () => {
    if (!decoder) {
      decoder = new OpusDecoder({ sampleRate: SAMPLE_RATE, channels: CHANNELS });
      await decoder.ready;
    }
  };

  const clearTimers = () => {
    if (responseTimer) {
      clearTimeout(responseTimer);
      responseTimer = null;
    }
    if (totalTimer) {
      clearTimeout(totalTimer);
      totalTimer = null;
    }
  };

  const fail = (message: string) => {
    clearTimers();
    pcmChunks = [];
    status.value = "error";
    errorMessage.value = message;
  };

  const makeFileName = () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    return `tts-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.wav`;
  };

  const download = () => {
    if (!wavBlob.value) return;
    const url = URL.createObjectURL(wavBlob.value);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName.value || "tts.wav";
    a.click();
    URL.revokeObjectURL(url);
  };

  // tts stop：拼接全部 PCM 块，编码 WAV 并自动触发下载
  const finalize = () => {
    clearTimers();
    if (samplesReceived.value === 0) {
      fail("未收到任何音频数据");
      return;
    }
    const samples = new Float32Array(samplesReceived.value);
    let offset = 0;
    for (const chunk of pcmChunks) {
      samples.set(chunk, offset);
      offset += chunk.length;
    }
    pcmChunks = [];
    wavBlob.value = encodeWav(samples, SAMPLE_RATE);
    fileName.value = makeFileName();
    status.value = "done";
    download();
  };

  const handleMessage = (msg: ServerMessage) => {
    if (!synthesizing.value || !decoder) return;

    if (msg.type === "audio") {
      status.value = "receiving";
      if (responseTimer) {
        clearTimeout(responseTimer);
        responseTimer = null;
      }
      try {
        const { channelData, samplesDecoded } = decoder.decodeFrame(
          new Uint8Array(msg.data)
        );
        if (samplesDecoded > 0 && channelData[0]) {
          pcmChunks.push(channelData[0]);
          framesReceived.value++;
          samplesReceived.value += samplesDecoded;
        }
      } catch {
        // 跳过无法解码的坏帧
      }
    } else if (msg.type === "tts" && msg.state === "stop") {
      finalize();
    } else if (msg.type === "error") {
      fail(msg.message || msg.error || "服务端错误");
    }
  };

  ws.onMessage(handleMessage);

  // 合成过程中连接断开则直接失败
  watch(ws.isReady, (ready) => {
    if (!ready && synthesizing.value) {
      fail("连接已断开");
    }
  });

  // 开始合成：session_id 留空时自动填充当前会话
  const start = async (payload: Record<string, unknown>) => {
    if (synthesizing.value) return;

    // 先同步置为 waiting：await 解码器初始化有耗时，
    // 期间再次点击必须被守卫挡住，否则 speak 会重复发送、音频流被录两遍
    status.value = "waiting";
    errorMessage.value = "";
    framesReceived.value = 0;
    samplesReceived.value = 0;
    wavBlob.value = null;
    fileName.value = "";
    pcmChunks = [];

    try {
      await ensureDecoder();
    } catch {
      fail("音频解码器初始化失败");
      return;
    }

    const body = { ...payload };
    if (!body.session_id) {
      body.session_id = ws.sessionId.value;
    }
    ws.send(JSON.stringify(body));
    console.log("[TTS] 已发送 speak 请求, request_id:", body.request_id);

    responseTimer = setTimeout(() => fail("等待服务端响应超时"), RESPONSE_TIMEOUT);
    totalTimer = setTimeout(() => fail("合成超时"), TOTAL_TIMEOUT);
  };

  // 停止合成：通知服务端中止，丢弃已累积音频
  const cancel = () => {
    if (!synthesizing.value) return;
    ws.send(
      JSON.stringify({
        session_id: ws.sessionId.value,
        type: "abort",
        reason: "user_request",
      })
    );
    clearTimers();
    pcmChunks = [];
    status.value = "idle";
  };

  tryOnScopeDispose(() => {
    clearTimers();
    decoder?.free();
    decoder = null;
  });

  return {
    status,
    synthesizing,
    errorMessage,
    framesReceived,
    durationSec,
    wavBlob,
    fileName,
    start,
    cancel,
    download,
  };
}
