// 语音对话编排层 — 组合 WebSocket、录音、播放、消息四个模块，处理业务流程
import { ref } from "vue";
import { tryOnScopeDispose } from "@vueuse/core";
import { useXiaozhiWebSocket } from "./useWebSocket";
import { useAudioRecorder } from "./useAudioRecorder";
import { useAudioPlayer } from "./useAudioPlayer";
import { useChatMessages } from "./useChatMessages";
import { useTtsSynthesis } from "./useTtsSynthesis";
import type { ServerMessage } from "@/types/messages";

export function useVoiceChat() {
  const isRecording = ref(false);
  const isPlaying = ref(false);
  const isThinking = ref(false);
  const isSpeaking = ref(false);
  let ttsFinished = false;
  let listening = false;
  let endedTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingTextSend = false; // 标记是否刚发送了文字消息，用于忽略服务端 stt 回显

  const ws = useXiaozhiWebSocket();
  const recorder = useAudioRecorder();
  const player = useAudioPlayer();
  const chat = useChatMessages();
  const tts = useTtsSynthesis(ws);

  const getWsUrl = () => {
    // 优先使用用户自定义地址（ws:// 或 wss:// 均可），留空走同源代理
    const saved = localStorage.getItem("xiaozhi_ws_url");
    if (saved) return saved;
    // 开发走 Vite 代理，生产走 nginx 反代：同源 wss 避免 HTTPS 页面
    // 发起明文 ws:// 被浏览器按混合内容（Mixed Content）拦截
    return "/xiaozhi/v1/";
  };

  // 服务端消息路由：根据 type 分发到对应处理逻辑
  const handleMessage = (msg: ServerMessage) => {
    switch (msg.type) {
      case "audio":
        // 收到音频帧，取消超时计时器
        if (endedTimer) {
          clearTimeout(endedTimer);
          endedTimer = null;
        }
        if (!isPlaying.value) {
          isPlaying.value = true;
          ttsFinished = false;
        }
        isThinking.value = false;
        player.play(msg.data);
        break;

      case "stt":
        // 语音识别结果：文字输入已在本地添加，跳过服务端回显
        if (isPlaying.value || isSpeaking.value) break;
        if (msg.text) {
          if (pendingTextSend) {
            pendingTextSend = false;
          } else {
            chat.addUserMessage(msg.text);
            chat.startWaiting();
          }
          isThinking.value = true;
          isSpeaking.value = false;
        }
        break;

      case "tts":
        if (msg.state === "start") {
          listening = false;
          player.resume();
          ttsFinished = false;
          isThinking.value = false;
          isSpeaking.value = true;
        } else if (msg.state === "stop") {
          ttsFinished = true;
          isThinking.value = false;
          isSpeaking.value = false;
          chat.finishAssistantMessage();
          // 音频链路不可用（如 HTTP IP 部署下 AudioWorklet 受限）时，
          // onEnded 回调永远不会触发，需超时兜底恢复闭嘴状态
          if (!player.isReady.value) {
            scheduleEndTimeout();
          }
        } else if (msg.state === "sentence_start" && msg.text) {
          if (chat.hasCurrentAssistant()) {
            chat.appendToAssistant(msg.text);
          } else {
            chat.startAssistantMessage(msg.text);
          }
        }
        break;

      case "error": {
        const errorText = msg.message || msg.error || "未知错误";
        chat.startAssistantMessage("[错误] " + errorText);
        chat.finishAssistantMessage();
        isPlaying.value = false;
        isThinking.value = false;
        isSpeaking.value = false;
        player.stop();
        break;
      }
    }
  };

  // 开始录音：启动麦克风，auto 模式持续发送音频帧，服务端 VAD 自动断句
  const startRecording = async () => {
    if (isRecording.value) return;

    isThinking.value = false;
    isSpeaking.value = false;
    try {
      await recorder.start(
        (buffer) => {
          if (!listening || isThinking.value || isPlaying.value || isSpeaking.value) return;
          ws.send(buffer);
        },
        () => {
          if (isThinking.value || isPlaying.value || isSpeaking.value) return;
          if (!listening) {
            ws.startListen("manual");
            listening = true;
          }
          isThinking.value = false;
        },
        () => {
          if (!listening || isPlaying.value || isSpeaking.value) return;
          isThinking.value = true;
          ws.stopListen();
          listening = false;
        }
      );
      if (!listening && !isThinking.value && !isPlaying.value && !isSpeaking.value) {
        ws.startListen("manual");
        listening = true;
      }
      isRecording.value = true;
    } catch (error) {
      console.error("[VoiceChat] 录音或 VAD 初始化失败:", error);
    }
  };

  // 停止录音：同时关闭本地采集与服务端监听，避免下轮对话时服务端仍等待旧会话音频
  const stopRecording = () => {
    if (!isRecording.value) return;
    recorder.stop();
    if (listening) {
      ws.stopListen();
      listening = false;
    }
    isRecording.value = false;
    isThinking.value = false;
    isSpeaking.value = false;
  };

  // 麦克风按钮点击：录音/停止录音
  const handleVoiceClick = () => {
    player.resume();
    if (isRecording.value) {
      stopRecording();
    } else {
      startRecording();
    }
  };

  // 发送文字消息（本地立即添加用户消息，不依赖服务端 stt 回显）
  const handleSendText = (text: string) => {
    if (!text.trim() || isRecording.value) return;

    // 如果正在播放，打断当前回复
    if (isPlaying.value) {
      ws.abort();
      player.stop();
      chat.finishAssistantMessage();
      isPlaying.value = false;
      isSpeaking.value = false;
      ttsFinished = false;
      if (endedTimer) {
        clearTimeout(endedTimer);
        endedTimer = null;
      }
    }

    player.resume();
    chat.addUserMessage(text.trim());
    chat.startWaiting();
    pendingTextSend = true;
    isThinking.value = true;
    isSpeaking.value = false;
    ws.sendText(text.trim());
  };

  // 播放结束超时兜底：tts stop 后无新音频，1.5s 内恢复闭嘴状态
  const scheduleEndTimeout = () => {
    if (endedTimer) {
      clearTimeout(endedTimer);
    }
    endedTimer = setTimeout(() => {
      isPlaying.value = false;
      endedTimer = null;
    }, 1500);
  };

  let initPromise: Promise<void> | null = null;

  // 只在需要对话时初始化：消息监听和播放器注册一次，WebSocket 连接可延后到首次唤醒
  const init = () => {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      ws.onMessage(handleMessage);
      // 音频初始化失败不能阻断 WebSocket 连接，否则没有音频帧流入，动画不会切换
      await player.init().catch((err) => {
        console.warn("[VoiceChat] 音频初始化失败，仅支持文字对话:", err);
      });
      player.onEnded(() => {
        if (ttsFinished) {
          isPlaying.value = false;
        } else {
          scheduleEndTimeout();
        }
      });
      ws.connect(getWsUrl());
    })();
    return initPromise;
  };

  const reconnect = () => {
    if (initPromise) {
      ws.reconnect();
      return;
    }
    return init();
  };

  // 组件卸载时清理所有资源
  tryOnScopeDispose(() => {
    recorder.stop();
    player.stop();
    ws.disconnect();
  });

  return {
    isConnected: ws.isConnected,
    isReady: ws.isReady,
    isRecording,
    isPlaying,
    isThinking,
    isSpeaking,
    isMuted: player.isMuted,
    setMuted: player.setMuted,
    isTyping: chat.isTyping,
    messages: chat.messages,
    init,
    reconnect,
    disconnect: ws.disconnect,
    handleVoiceClick,
    handleSendText,
    resumeAudio: player.resume,
    // 调试用：直接向 WS 发送原始字符串，不进对话列表
    sendRaw: ws.send,
    // 调试台 TTS 合成：发送 speak 请求并录制音频流为 WAV
    tts,
  };
}
