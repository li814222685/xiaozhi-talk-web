// 音频录制 — Silero VAD 门控后的 PCM，通过 WebCodecs AudioEncoder 编码为 Opus 后输出
import { ref } from "vue";
import { tryOnScopeDispose } from "@vueuse/core";
import { MicVAD, type RealTimeVADOptions } from "@ricky0123/vad-web";

const VAD_THRESHOLD = 0.5;

const createOrtConfig = async () => {
  const response = await fetch("/ort/ort-wasm-simd-threaded.js");
  if (!response.ok) throw new Error("无法加载 VAD WebAssembly 运行时");
  const source = await response.text();
  const url = URL.createObjectURL(new Blob([source], { type: "application/javascript" }));
  const config: RealTimeVADOptions["ortConfig"] = (ort) => {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = {
      mjs: url,
      wasm: "/ort/ort-wasm-simd-threaded.wasm",
    };
  };
  return { url, config };
};

export function useAudioRecorder() {
  const isRecording = ref(false);

  let audioContext: AudioContext | null = null;
  let mediaStream: MediaStream | null = null;
  let encoder: AudioEncoder | null = null;
  let vad: MicVAD | null = null;
  let timestamp = 0;
  let speechActive = false;

  const start = async (
    onFrame: (buffer: ArrayBuffer) => void,
    onSpeechStart?: () => void,
    onSpeechEnd?: () => void
  ) => {
    if (isRecording.value) return;

    timestamp = 0;
    speechActive = false;
    audioContext = new AudioContext({ sampleRate: 16000 });

    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
        sampleRate: 16000,
        channelCount: 1,
      },
    });

    encoder = new AudioEncoder({
      output: (chunk) => {
        const buf = new ArrayBuffer(chunk.byteLength);
        chunk.copyTo(buf);
        onFrame(buf);
      },
      error: () => {},
    });

    encoder.configure({
      codec: "opus",
      sampleRate: 16000,
      numberOfChannels: 1,
      bitrate: 16000,
      opus: { frameDuration: 60000 },
    });

    const encodePcm = (pcmData: Float32Array) => {
      if (!isRecording.value || !encoder || encoder.state !== "configured") return;
      const audioData = new AudioData({
        format: "f32-planar",
        sampleRate: 16000,
        numberOfFrames: pcmData.length,
        numberOfChannels: 1,
        timestamp,
        data: pcmData.buffer.slice(0) as ArrayBuffer,
      });
      encoder.encode(audioData);
      audioData.close();
      timestamp += (pcmData.length / 16000) * 1_000_000;
    };

    let mjsUrl = "";
    try {
      const loaded = await createOrtConfig();
      mjsUrl = loaded.url;
      vad = await MicVAD.new({
        ortConfig: loaded.config,
        audioContext,
        getStream: async () => mediaStream!,
        pauseStream: async (stream) => {
          stream.getTracks().forEach((track) => track.stop());
        },
        resumeStream: async () => mediaStream!,
        startOnLoad: false,
        processorType: "auto",
        baseAssetPath: "/vad/",
        onnxWASMBasePath: "/ort/",
        model: "legacy",
        positiveSpeechThreshold: VAD_THRESHOLD,
        negativeSpeechThreshold: 0.35,
        redemptionMs: 450,
        preSpeechPadMs: 180,
        minSpeechMs: 200,
        submitUserSpeechOnPause: false,
        onSpeechStart: () => {
          speechActive = true;
          onSpeechStart?.();
        },
        onSpeechEnd: () => {
          speechActive = false;
          onSpeechEnd?.();
        },
        onSpeechRealStart: () => {},
        onVADMisfire: () => {
          speechActive = false;
        },
        onFrameProcessed: (probabilities, frame) => {
          if (!speechActive && probabilities.isSpeech < VAD_THRESHOLD) return;
          encodePcm(frame);
        },
      });
      await vad.start();
      isRecording.value = true;
    } catch (error) {
      stop();
      throw error;
    } finally {
      if (mjsUrl) URL.revokeObjectURL(mjsUrl);
    }
  };

  const stop = () => {
    const currentVad = vad;
    vad = null;
    if (currentVad) void currentVad.destroy().catch(() => {});

    if (encoder && encoder.state !== "closed") {
      encoder.close();
      encoder = null;
    }

    if (mediaStream) {
      mediaStream.getTracks().forEach((track) => track.stop());
      mediaStream = null;
    }

    if (audioContext) {
      void audioContext.close();
      audioContext = null;
    }

    timestamp = 0;
    speechActive = false;
    isRecording.value = false;
  };

  tryOnScopeDispose(stop);

  return { isRecording, start, stop };
}
