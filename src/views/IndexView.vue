<template>
  <AppLoader :assets-ready="assetsReady" />
  <div class="talker" :class="`layout-${layout}`">
    <div class="scene" :class="[{ 'scene--no-background': !avatarBackground }, isDark ? 'theme-dark' : 'theme-light']" :style="sceneStyle">
      <SceneWave v-if="waveBackgroundEnabled" :speaking="isSpeaking || isPlaying" />
      <header class="scene-header">
        <div class="agent-identity">
          <div class="agent-avatar">
            <img :src="idleAvatar" :alt="agentName" />
          </div>
          <div class="agent-copy">
            <strong>{{ agentName }}</strong>
            <span>
              <i :class="['status-dot', isConnected ? 'online' : 'offline']"></i>
              {{ connectionText }}
            </span>
          </div>
        </div>

        <div class="scene-controls">
          <button
            class="settings-trigger"
            :class="{ 'is-muted': isMuted }"
            :title="isMuted ? '取消静音' : '静音'"
            :aria-label="isMuted ? '取消静音' : '静音'"
            :aria-pressed="isMuted"
            @click="toggleMute"
          >
            <i :class="isMuted ? 'mdi mdi-volume-off' : 'mdi mdi-volume-high'"></i>
          </button>
          <div ref="settingsMenuRef" class="settings-menu">
            <button
              class="settings-trigger"
              title="设置"
              aria-label="设置"
              :aria-expanded="showSettingsMenu"
              @click="showSettingsMenu = !showSettingsMenu"
            >
              <i class="mdi mdi-cog-outline"></i>
            </button>
            <div v-if="showSettingsMenu" class="settings-dropdown">
              <button @click="runMenuAction('settings')"><i class="mdi mdi-tune"></i>系统设置</button>
              <button @click="runMenuAction('theme')"><i :class="isDark ? 'mdi mdi-white-balance-sunny' : 'mdi mdi-weather-night'"></i>{{ isDark ? "切换为浅色" : "切换为暗色" }}</button>
              <button @click="runMenuAction('mute')"><i :class="isMuted ? 'mdi mdi-volume-off' : 'mdi mdi-volume-high'"></i>{{ isMuted ? "取消静音" : "静音" }}</button>
              <button @click="runMenuAction('fullscreen')"><i :class="isFullscreen ? 'mdi mdi-fullscreen-exit' : 'mdi mdi-fullscreen'"></i>{{ isFullscreen ? "退出全屏" : "全屏" }}</button>
              <button @click="runMenuAction('share')"><i class="mdi mdi-share-variant"></i>分享链接</button>
              <button :disabled="isConnected" @click="runMenuAction('reconnect')"><i class="mdi mdi-refresh"></i>重新连接</button>
              <button @click="runMenuAction('debug')"><i class="mdi mdi-code-json"></i>打开调试台</button>
            </div>
          </div>
        </div>
      </header>

      <main class="scene-main">
        <section class="avatar-stage" aria-label="数字人">
          <div class="avatar-container">
            <!-- 双图常驻：v-show 只切 display，避免大 webp 切换 src 时的解码延迟 -->
            <img
              v-show="!isAvatarSpeaking"
              :src="idleAvatar"
              class="avatar-image"
              :alt="agentName"
            />
            <img
              v-show="isAvatarSpeaking"
              :src="speakingAvatar"
              class="avatar-image"
              :alt="`${agentName}正在说话`"
            />
          </div>
        </section>

        <section v-if="layout === 'chat'" class="conversation-panel">
          <div class="chat-messages">
            <div v-if="messages.length === 0" class="empty-state">
              <div class="empty-title">有什么可以帮你？</div>
              <div class="empty-subtitle">点击麦克风直接说，或在下方输入文字</div>
            </div>
            <div
              v-for="message in messages"
              :key="message.id"
              :class="['message-wrapper', message.role]"
            >
              <div class="message-bubble">
                <MarkdownContent class="message-content" :content="message.content" />
              </div>
            </div>
          </div>
        </section>

        <section v-else class="wake-panel" aria-live="polite">
          <div class="wake-status" :data-state="wakeState">
            <span class="wake-symbol" aria-hidden="true">
              <i></i><i></i><i></i><i></i>
            </span>
            <span>{{ wakeStatusText }}</span>
          </div>
          <p v-if="wakeError" class="wake-error">{{ wakeError }}</p>
        </section>

        <section v-if="layout === 'chat'" class="input-area">
          <div class="input-container">
            <button
              class="voice-btn"
              :class="{ recording: isRecording }"
              :disabled="!isConnected || isPlaying"
              :title="isRecording ? '停止录音' : '开始语音对话'"
              @click="handleVoiceClick"
            >
              <i v-if="isRecording" class="mdi mdi-stop voice-icon"></i>
              <i v-else class="mdi mdi-microphone voice-icon"></i>
            </button>
            <textarea
              v-model="inputText"
              class="text-input"
              :placeholder="isConnected ? '输入您想问的问题…' : '连接已断开，请刷新页面重新连接'"
              rows="1"
              @keydown.enter.exact="onEnterText"
              :disabled="!isConnected || isRecording"
            ></textarea>
            <button
              class="send-btn"
              :disabled="!isConnected || !inputText.trim() || isRecording"
              title="发送"
              aria-label="发送"
              @click="onSendText"
            >
              <i class="mdi mdi-send send-icon"></i>
            </button>
          </div>
        </section>
      </main>
    </div>

    <ElDialog
      v-model="showSettings"
      title="设置"
      width="420px"
      :close-on-click-modal="true"
      class="settings-dialog"
    >
      <div class="settings-form">
        <section class="settings-section">
          <h3>连接</h3>
          <div class="settings-field">
            <label>服务器地址</label>
            <ElInput v-model="settingsForm.wsUrl" placeholder="ws://192.168.112.254:8989/xiaozhi/v1/" />
            <span class="settings-hint">留空走内置代理；支持 ws:// 或 wss://，HTTPS 页面请使用 wss://</span>
          </div>
          <div class="settings-grid">
            <div class="settings-field">
              <label>客户端 ID</label>
              <ElInput v-model="settingsForm.clientId" placeholder="Client ID" />
            </div>
            <div class="settings-field">
              <label>设备 ID</label>
              <ElInput v-model="settingsForm.deviceId" placeholder="Device ID" />
            </div>
          </div>
        </section>

        <section class="settings-section">
          <h3>外观与布局</h3>
          <div class="settings-grid">
            <div class="settings-field">
              <label>头像套装</label>
              <ElSelect v-model="settingsForm.avatarIdx" style="width: 100%" @change="handleAvatarSetChange">
                <ElOption v-for="(s, i) in avatarSets" :key="i" :label="s.name" :value="i" />
              </ElSelect>
            </div>
            <div class="settings-field">
              <label>默认布局</label>
              <ElSelect v-model="settingsForm.layout" style="width: 100%">
                <ElOption label="A · 自动唤醒" value="auto" />
                <ElOption label="B · 手动对话" value="chat" />
              </ElSelect>
            </div>
          </div>
          <div class="settings-inline">
            <span>涟漪背景</span>
            <ElSwitch v-model="settingsForm.waveBackgroundEnabled" />
          </div>
          <template v-if="avatarSets[settingsForm.avatarIdx]?.custom">
            <div class="settings-field">
              <label>智能体名称</label>
              <ElInput v-model="settingsForm.agentName" placeholder="Linda" @change="handleAvatarSetChange" />
              <span class="settings-hint">留空时默认显示 Linda。</span>
            </div>
            <div class="settings-field">
              <label>静态形象 URL</label>
              <ElInput v-model="settingsForm.avatarIdleUrl" placeholder="https://example.com/idle.webp" />
            </div>
            <div class="settings-field">
              <label>说话形象 URL</label>
              <ElInput v-model="settingsForm.avatarSpeakingUrl" placeholder="https://example.com/speaking.webp" />
            </div>
            <div class="settings-field">
              <label>背景 URL（可选）</label>
              <ElInput v-model="settingsForm.avatarBackgroundUrl" placeholder="留空则跟随主题使用黑色或白色" />
              <span class="settings-hint">支持 http(s) 和站内相对路径；背景留空时跟随主题。套装选择和三个 URL 保存后均存储在当前浏览器。</span>
            </div>
          </template>
        </section>

        <section class="settings-section">
          <div class="settings-section-heading">
            <h3>唤醒与语音</h3>
            <ElSwitch v-model="settingsForm.wakeEnabled" />
          </div>
          <div class="settings-field">
            <label>唤醒词预设</label>
            <ElSelect v-model="settingsForm.wakePreset" style="width: 100%">
              <ElOption
                v-for="preset in wakePresets"
                :key="preset.name"
                :label="preset.name"
                :value="preset.name"
              />
            </ElSelect>
          </div>
          <span class="settings-hint">默认唤醒词为“你好 Linda”，唤醒后自动开始对话。也支持“你好小智”。</span>
        </section>

        <section class="settings-section">
          <h3>高级</h3>
          <div class="settings-inline">
            <span>MCP 模拟服务</span>
            <ElSwitch v-model="settingsForm.mcpEnabled" />
          </div>
          <span class="settings-hint">开启后前端模拟 MCP 设备端，响应后台工具调用</span>
        </section>
      </div>
      <template #footer>
        <ElButton @click="showSettings = false">取消</ElButton>
        <ElButton type="primary" @click="saveSettings">保存</ElButton>
      </template>
    </ElDialog>

    <ElDialog
      v-model="showDebug"
      title="调试台"
      width="560px"
      :fullscreen="debugFullscreen"
      :close-on-click-modal="false"
      class="debug-dialog"
      custom-class="debug-dialog-inner"
    >
      <div class="debug-form" :class="{ 'debug-form--fullscreen': debugFullscreen }">
        <div class="debug-toolbar">
          <ElSelect v-model="debugMode" size="small" style="width: 130px" @change="onDebugModeChange">
            <ElOption label="发送 WS" value="ws" />
            <ElOption label="Mock POI" value="poi" />
            <ElOption label="TTS 合成" value="tts" />
          </ElSelect>
          <ElButton v-if="debugMode !== 'tts'" size="small" @click="formatDebugJson">格式化</ElButton>
          <span v-if="debugError" class="debug-error">{{ debugError }}</span>
          <span v-else-if="debugMode === 'ws'" class="settings-hint">合法 JSON，直接通过 WS 发出</span>
          <span v-else-if="debugMode === 'poi'" class="settings-hint">编辑后保存，MCP query_poi 将返回此数据</span>
          <span v-else class="settings-hint">组装为 speak 请求发送，合成的音频自动下载为 WAV</span>
          <button class="debug-fullscreen-btn" @click="debugFullscreen = !debugFullscreen" :title="debugFullscreen ? '退出全屏' : '全屏'">
            <i class="mdi" :class="debugFullscreen ? 'mdi-fullscreen-exit' : 'mdi-fullscreen'"></i>
          </button>
        </div>
        <div v-if="debugMode === 'tts' && ttsStatus !== 'idle'" class="tts-progress-text">
          <template v-if="ttsStatus === 'waiting'">已发送 speak 请求，等待服务端音频流…</template>
          <template v-else-if="ttsStatus === 'receiving'">合成中：已接收 {{ ttsDurationText }} 音频 · {{ ttsFrames }} 帧</template>
          <template v-else-if="ttsStatus === 'done'">完成：共 {{ ttsDurationText }}，已自动下载 {{ ttsFileName }}</template>
          <template v-else-if="ttsStatus === 'error'">失败：{{ ttsError }}</template>
        </div>
        <ElInput
          v-if="debugMode === 'tts'"
          v-model="ttsText"
          type="textarea"
          :rows="10"
          :maxlength="TTS_MAX_LENGTH"
          show-word-limit
          resize="vertical"
          placeholder="输入要合成的文本，200 字以内"
        />
        <div v-show="debugMode !== 'tts'" ref="editorEl" class="debug-editor"></div>
      </div>
      <template #footer>
        <ElButton @click="showDebug = false">取消</ElButton>
        <template v-if="debugMode === 'ws'">
          <ElButton type="primary" :disabled="!isConnected" @click="sendDebugJson"
            >发送</ElButton
          >
        </template>
        <template v-else-if="debugMode === 'poi'">
          <ElButton type="success" @click="saveMockPoi"
            >保存</ElButton
          >
        </template>
        <template v-else>
          <ElButton v-if="ttsSynthesizing" type="danger" @click="ttsCancel"
            >停止</ElButton
          >
          <ElButton v-if="ttsWavBlob && !ttsSynthesizing" type="success" @click="ttsDownload"
            >下载 WAV</ElButton
          >
          <ElButton type="primary" :disabled="!isConnected || ttsSynthesizing" @click="startTts"
            >开始合成</ElButton
          >
        </template>
      </template>
    </ElDialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, nextTick, reactive, watch } from "vue";
import {
  useDark,
  useFullscreen,
  useClipboard,
  useLocalStorage,
  onClickOutside,
} from "@vueuse/core";
import { EditorView, basicSetup } from "codemirror";
import { json } from "@codemirror/lang-json";
import { oneDark } from "@codemirror/theme-one-dark";
import { Compartment } from "@codemirror/state";
import { useVoiceChat } from "@/composables/useVoiceChat";
import { createWakeWordSDK, type WakeWordSDK } from "@weixionghuang/wake-word-sdk";
import { MOCK_POI_KEY, DEFAULT_MOCK_POI } from "@/composables/useWebSocket";
import MarkdownContent from "@/components/MarkdownContent.vue";
import { avatarSets, AVATAR_STORAGE_KEY } from "@/config/avatars";
import AppLoader from "@/components/AppLoader.vue";
import SceneWave from "@/components/SceneWave.vue";
import { ElDialog, ElInput, ElSelect, ElOption, ElButton, ElSwitch, ElMessage } from "element-plus";
import "element-plus/es/components/dialog/style/css";
import "element-plus/es/components/input/style/css";
import "element-plus/es/components/select/style/css";
import "element-plus/es/components/option/style/css";
import "element-plus/es/components/button/style/css";
import "element-plus/es/components/switch/style/css";
import "element-plus/es/components/message/style/css";
import "element-plus/theme-chalk/dark/css-vars.css";

// 暗色模式
const isDark = useDark({
  selector: "html",
  attribute: "data-theme",
  valueDark: "dark",
  valueLight: "light",
  storageKey: "xiaozhi-theme",
});
watch(isDark, (dark) => {
  document.documentElement.classList.toggle("dark", dark);
}, { immediate: true });
// 全屏 & 剪贴板
const { isFullscreen, toggle } = useFullscreen();
const { copy } = useClipboard();

// 语音对话核心逻辑
const {
  isConnected,
  isReady,
  isRecording,
  isPlaying,
  isThinking,
  isSpeaking,
  isMuted,
  setMuted,
  messages,
  init,
  reconnect,
  handleVoiceClick,
  handleSendText,
  resumeAudio,
  sendRaw,
  tts,
} = useVoiceChat();

// 调试台 TTS 合成
const {
  status: ttsStatus,
  synthesizing: ttsSynthesizing,
  errorMessage: ttsError,
  framesReceived: ttsFrames,
  durationSec: ttsDuration,
  wavBlob: ttsWavBlob,
  fileName: ttsFileName,
  start: ttsStart,
  cancel: ttsCancel,
  download: ttsDownload,
} = tts;
const ttsDurationText = computed(() => ttsDuration.value.toFixed(1) + "s");

const toggleMute = () => setMuted(!isMuted.value);

const avatarIndex = useLocalStorage(AVATAR_STORAGE_KEY, 0);
const customAvatar = useLocalStorage("xiaozhi_custom_avatar", {
  idle: "",
  speaking: "",
  background: "",
});
const customAgentName = useLocalStorage("xiaozhi_custom_agent_name", "");
const isCustomAvatar = computed(() => Boolean(avatarSets[avatarIndex.value]?.custom));
const idleAvatar = computed(() =>
  isCustomAvatar.value
    ? customAvatar.value.idle || avatarSets[0].idle
    : avatarSets[avatarIndex.value]?.idle ?? avatarSets[0].idle
);
const speakingAvatar = computed(() =>
  isCustomAvatar.value
    ? customAvatar.value.speaking || avatarSets[0].speaking
    : avatarSets[avatarIndex.value]?.speaking ?? avatarSets[0].speaking
);
const avatarBackground = computed(() =>
  isCustomAvatar.value
    ? customAvatar.value.background
    : avatarSets[avatarIndex.value]?.background ?? ""
);
const agentName = computed(() =>
  (isCustomAvatar.value ? customAgentName.value.trim() : "") || "Linda"
);
watch(agentName, (name) => {
  document.title = `${name} - 沉浸式语音对话`;
}, { immediate: true });
const sceneStyle = computed(() =>
  avatarBackground.value
    ? { backgroundImage: `url(${JSON.stringify(avatarBackground.value)})` }
    : {}
);

type LayoutMode = "auto" | "chat";
const layout = useLocalStorage<LayoutMode>("xiaozhi_layout", "chat");
const waveBackgroundEnabled = useLocalStorage("xiaozhi_ripple_background", false);
// 输入框
const inputText = ref("");
const assetsReady = ref(false);

// 发送文字消息
const onSendText = () => {
  handleSendText(inputText.value);
  inputText.value = "";
};
const onEnterText = (event: KeyboardEvent) => {
  if (event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  onSendText();
};

// 设置弹窗
const showSettings = ref(false);
const wakePresets = [
  { name: "你好小智", tokens: "n ǐ h ǎo x iǎo zh ì" },
  { name: "你好 Linda", tokens: "n ǐ h ǎo l ín d á" },
];
const defaultWakePreset = wakePresets[1];
const wakePresetVersionKey = "xiaozhi_wake_preset_version";
const wakePresetVersion = "linda-default";
const storedWakeWord = localStorage.getItem("xiaozhi_wake_word");
const shouldMigrateWakePreset = localStorage.getItem(wakePresetVersionKey) !== wakePresetVersion;
const legacyWakePreset =
  storedWakeWord === "小智"
    ? wakePresets[0]
    : storedWakeWord === "Linda"
      ? defaultWakePreset
      : undefined;
const initialWakePreset = shouldMigrateWakePreset
  ? legacyWakePreset ?? defaultWakePreset
  : wakePresets.find((preset) => preset.name === storedWakeWord) ?? defaultWakePreset;
const wakeEnabled = useLocalStorage("xiaozhi_wake_enabled", true);
const wakeWordName = useLocalStorage("xiaozhi_wake_word", initialWakePreset.name);
const wakeWordTokens = useLocalStorage("xiaozhi_wake_tokens", initialWakePreset.tokens);
wakeWordName.value = initialWakePreset.name;
wakeWordTokens.value = initialWakePreset.tokens;
localStorage.setItem(wakePresetVersionKey, wakePresetVersion);
const settingsForm = reactive({
  clientId: "",
  deviceId: "",
  avatarIdx: 0,
  agentName: "",
  avatarIdleUrl: "",
  avatarSpeakingUrl: "",
  avatarBackgroundUrl: "",
  wsUrl: "",
  mcpEnabled: false,
  layout: "chat" as LayoutMode,
  waveBackgroundEnabled: false,
  wakeEnabled: true,
  wakePreset: defaultWakePreset.name,
});

const handleAvatarSetChange = () => {
  const nextAgentName = avatarSets[settingsForm.avatarIdx]?.custom
    ? settingsForm.agentName.trim() || "Linda"
    : "Linda";
  settingsForm.wakePreset = nextAgentName === "小智" ? wakePresets[0].name : defaultWakePreset.name;
};

const openSettings = () => {
  settingsForm.clientId = localStorage.getItem("xiaozhi_client_id") ?? "";
  settingsForm.deviceId = localStorage.getItem("xiaozhi_device_id") ?? "";
  settingsForm.avatarIdx = avatarIndex.value;
  settingsForm.agentName = customAgentName.value;
  settingsForm.avatarIdleUrl = customAvatar.value.idle;
  settingsForm.avatarSpeakingUrl = customAvatar.value.speaking;
  settingsForm.avatarBackgroundUrl = customAvatar.value.background;
  settingsForm.wsUrl = localStorage.getItem("xiaozhi_ws_url") ?? "";
  settingsForm.mcpEnabled = localStorage.getItem("xiaozhi_mcp_enabled") === "true";
  settingsForm.layout = layout.value;
  settingsForm.waveBackgroundEnabled = waveBackgroundEnabled.value;
  settingsForm.wakeEnabled = wakeEnabled.value;
  settingsForm.wakePreset = wakeWordName.value;
  showSettings.value = true;
};

const isValidAvatarUrl = (value: string, required: boolean) => {
  const url = value.trim();
  if (!url) return !required;
  try {
    const parsed = new URL(url, window.location.href);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
};

const saveSettings = () => {
  const preset = wakePresets.find((item) => item.name === settingsForm.wakePreset) ?? defaultWakePreset;
  const customSelected = Boolean(avatarSets[settingsForm.avatarIdx]?.custom);
  const avatarIdle = settingsForm.avatarIdleUrl.trim();
  const avatarSpeaking = settingsForm.avatarSpeakingUrl.trim();
  const avatarBackground = settingsForm.avatarBackgroundUrl.trim();
  if (customSelected && (!avatarIdle || !avatarSpeaking)) {
    ElMessage.warning("请填写静态形象 URL 和说话形象 URL");
    return;
  }
  if (
    !isValidAvatarUrl(avatarIdle, customSelected) ||
    !isValidAvatarUrl(avatarSpeaking, customSelected) ||
    !isValidAvatarUrl(avatarBackground, false)
  ) {
    ElMessage.warning("头像或背景 URL 格式不正确");
    return;
  }
  customAgentName.value = settingsForm.agentName.trim();
  customAvatar.value = { idle: avatarIdle, speaking: avatarSpeaking, background: avatarBackground };
  if (settingsForm.clientId.trim())
    localStorage.setItem("xiaozhi_client_id", settingsForm.clientId.trim());
  if (settingsForm.deviceId.trim())
    localStorage.setItem("xiaozhi_device_id", settingsForm.deviceId.trim());
  const trimmedUrl = settingsForm.wsUrl.trim();
  if (trimmedUrl) {
    localStorage.setItem("xiaozhi_ws_url", trimmedUrl);
  } else {
    localStorage.removeItem("xiaozhi_ws_url");
  }
  localStorage.setItem("xiaozhi_mcp_enabled", String(settingsForm.mcpEnabled));
  avatarIndex.value = settingsForm.avatarIdx;
  layout.value = settingsForm.layout;
  waveBackgroundEnabled.value = settingsForm.waveBackgroundEnabled;
  wakeEnabled.value = settingsForm.wakeEnabled;
  wakeWordName.value = preset.name;
  wakeWordTokens.value = preset.tokens;
  showSettings.value = false;
  window.location.reload();
};

const settingsMenuRef = ref<HTMLElement | null>(null);
const showSettingsMenu = ref(false);
onClickOutside(settingsMenuRef, () => {
  showSettingsMenu.value = false;
});
const runMenuAction = (action: "settings" | "theme" | "mute" | "fullscreen" | "share" | "reconnect" | "debug") => {
  showSettingsMenu.value = false;
  if (action === "settings") openSettings();
  if (action === "theme") isDark.value = !isDark.value;
  if (action === "mute") toggleMute();
  if (action === "fullscreen") void toggle();
  if (action === "share") void shareApp();
  if (action === "reconnect") reconnect();
  if (action === "debug") openDebug();
};

const isAvatarSpeaking = ref(false);
let avatarSpeakingTimer: ReturnType<typeof setTimeout> | null = null;
watch([isPlaying, isSpeaking], ([playing, speaking]) => {
  if (avatarSpeakingTimer) {
    clearTimeout(avatarSpeakingTimer);
    avatarSpeakingTimer = null;
  }
  if (playing || speaking) {
    isAvatarSpeaking.value = true;
    return;
  }
  avatarSpeakingTimer = setTimeout(() => {
    isAvatarSpeaking.value = false;
    avatarSpeakingTimer = null;
  }, 600);
}, { immediate: true });

// 布局 A：本地唤醒监听与 ASR / TTS 轮流占用麦克风
const wakeState = ref<"idle" | "preparing" | "listening" | "paused" | "error">("idle");
const wakeModelLoaded = ref(false);
const wakeError = ref("");
const wakeConnecting = ref(false);
const connectionText = computed(() => {
  if (isConnected.value) return "在线";
  if (isReady.value) return "重新连接中";
  if (wakeConnecting.value) return "连接中";
  return layout.value === "auto" ? "待唤醒" : "连接中";
});
let wakeSdk: WakeWordSDK | null = null;
let wakeBusy = false;

const waitForSocketReady = () =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      stop();
      reject(new Error("智能体连接超时，请重试"));
    }, 12000);
    const stop = watch(isReady, (ready) => {
      if (!ready) return;
      clearTimeout(timer);
      stop();
      resolve();
    });
    if (isReady.value) {
      clearTimeout(timer);
      stop();
      resolve();
    }
  });

const startWakeConversation = async () => {
  if (wakeConnecting.value || isRecording.value || isPlaying.value) return;
  wakeConnecting.value = true;
  wakeError.value = "";
  wakeSdk?.pause({ releaseMic: true });
  wakeState.value = "preparing";
  try {
    await init();
    await waitForSocketReady();
    if (layout.value === "auto" && wakeEnabled.value) handleVoiceClick();
  } catch (error) {
    wakeError.value = error instanceof Error ? error.message : "智能体连接失败，请重试";
    wakeState.value = "error";
  } finally {
    wakeConnecting.value = false;
  }
};

const wakeStatusText = computed(() => {
  if (!wakeEnabled.value) return "唤醒已关闭，可切换布局 B 手动对话";
  if (isThinking.value) return "正在思考…";
  if (isSpeaking.value || isPlaying.value) return "正在播报…";
  if (isRecording.value) return "正在听你说…";
  if (wakeConnecting.value) return "正在连接智能体…";
  if (wakeState.value === "preparing")
    return wakeModelLoaded.value ? "正在恢复唤醒监听…" : "正在加载本地唤醒模型…";
  if (wakeState.value === "listening") return `说“${wakeWordName.value}”唤醒我`;
  if (wakeState.value === "paused") return "唤醒已暂停";
  if (wakeState.value === "error") return "唤醒暂不可用，可切换布局 B";
  return "等待开启唤醒";
});

const ensureWakeListening = async () => {
  if (
    wakeBusy ||
    layout.value !== "auto" ||
    !wakeEnabled.value ||
    showSettings.value ||
    isRecording.value ||
    isPlaying.value ||
    isThinking.value ||
    isSpeaking.value
  ) {
    return;
  }
  wakeBusy = true;
  wakeError.value = "";
  try {
    if (!wakeSdk) {
      wakeState.value = "preparing";
      const keywordLabel = wakeWordName.value.replace(/\s+/g, "");
      wakeSdk = createWakeWordSDK({
        assetBase: new URL("wake-word/", document.baseURI).href,
        engine: "sherpa-kws",
        fallback: "none",
        keywords: `${wakeWordTokens.value} @${keywordLabel}\n`,
        wakeWord: wakeWordName.value,
        sensitivity: 0.5,
        cooldownMs: 2500,
      });
      wakeSdk.on("detected", () => {
        if (layout.value !== "auto" || isRecording.value || isPlaying.value) return;
        void startWakeConversation();
      });
      wakeSdk.on("error", (error) => {
        wakeError.value = error.message || "本地唤醒模型加载失败";
        wakeState.value = "error";
      });
      await wakeSdk.prepare();
      wakeModelLoaded.value = true;
    }
    if (layout.value !== "auto" || !wakeEnabled.value || showSettings.value || isRecording.value || isPlaying.value || isThinking.value || isSpeaking.value) {
      return;
    }
    await wakeSdk.start();
    wakeModelLoaded.value = true;
    wakeState.value = "listening";
  } catch (error) {
    wakeError.value = error instanceof Error ? error.message : "无法开启麦克风或唤醒模型";
    wakeState.value = "error";
  } finally {
    wakeBusy = false;
  }
};

const syncWakeState = () => {
  if (layout.value !== "auto" || !wakeEnabled.value || showSettings.value || isRecording.value || isPlaying.value || isThinking.value || isSpeaking.value) {
    wakeSdk?.pause({ releaseMic: true });
    if (wakeState.value !== "preparing") wakeState.value = "paused";
    return;
  }
  void ensureWakeListening();
};

watch([layout, wakeEnabled, showSettings, isRecording, isPlaying, isThinking, isSpeaking], syncWakeState);

// 调试弹窗：直接向 WS 发送原始 JSON
const DEBUG_JSON_KEY = "xiaozhi_debug_json";
const DEFAULT_DEBUG_JSON = JSON.stringify(
  {
    type: "iot",
    session_id: "",
    payload: {
      type: "face_detected",
      person_name: "",
      title: "未知",
      status: "success",
    },
  },
  null,
  2
);
const showDebug = ref(false);
const debugError = ref("");
const debugMode = ref<"ws" | "poi" | "tts">("ws");
const debugFullscreen = ref(false);
const editorEl = ref<HTMLElement | null>(null);

// TTS 合成：纯文本输入，发送时组装为 speak 请求
const TTS_TEXT_KEY = "xiaozhi_debug_tts_text";
const TTS_MAX_LENGTH = 200;
const DEFAULT_TTS_TEXT =
  "关于我们：Bilakhia 集团为您带来世界畅销的医疗解决方案。Meril 成立于 2006 年，是一家总部位于印度的全球医疗器械公司，致力于创新、设计和开发新颖、临床相关且先进的医疗器械。作为一家导向标的医疗保健解决方案公司，我们的根本目标是致力于减轻人类痛苦并改善生活质量。为了实现这一目标，我们致力于研发、医疗技术制造创新、科学交流和现代化的分销渠道。";
const ttsText = ref(localStorage.getItem(TTS_TEXT_KEY) || DEFAULT_TTS_TEXT);

// CodeMirror 实例（非响应式，Vue 不需要追踪其内部状态）
let editorView: EditorView | null = null;
// Compartment：让主题（明/暗）可在运行时热切换，无需重建整个编辑器
const themeCompartment = new Compartment();

const getEditorText = () => editorView?.state.doc.toString() ?? "";
const setEditorText = (text: string) => {
  editorView?.dispatch({
    changes: { from: 0, to: editorView.state.doc.length, insert: text },
  });
};

// 格式化 + 顺带校验 JSON 合法性
const formatDebugJson = () => {
  try {
    setEditorText(JSON.stringify(JSON.parse(getEditorText()), null, 2));
    debugError.value = "";
  } catch (e) {
    debugError.value = "JSON 格式错误：" + (e as Error).message;
  }
};

const createEditor = () => {
  if (!editorEl.value) return;
  editorView = new EditorView({
    doc: localStorage.getItem(DEBUG_JSON_KEY) || DEFAULT_DEBUG_JSON,
    parent: editorEl.value,
    extensions: [
      basicSetup,
      json(),
      EditorView.lineWrapping,
      themeCompartment.of(isDark.value ? oneDark : []),
      EditorView.theme({ "&": { height: "300px", fontSize: "13px" } }),
      // 粘贴后下一帧自动格式化（先让默认粘贴生效，再重排）
      EditorView.domEventHandlers({
        paste: () => {
          setTimeout(formatDebugJson, 0);
        },
      }),
    ],
  });
};

// 明暗主题切换时，热替换编辑器主题
watch(isDark, (dark) => {
  editorView?.dispatch({
    effects: themeCompartment.reconfigure(dark ? oneDark : []),
  });
});

const openDebug = () => {
  debugError.value = "";
  debugMode.value = "ws";
  showDebug.value = true;
  nextTick(() => {
    if (!editorView) {
      createEditor();
    } else {
      setEditorText(localStorage.getItem(DEBUG_JSON_KEY) || DEFAULT_DEBUG_JSON);
    }
  });
};

const getPoiText = () => {
  const stored = localStorage.getItem(MOCK_POI_KEY);
  if (stored) {
    try {
      return JSON.stringify(JSON.parse(stored), null, 2);
    } catch {
      localStorage.removeItem(MOCK_POI_KEY);
    }
  }
  return JSON.stringify(DEFAULT_MOCK_POI, null, 2);
};

const onDebugModeChange = (mode: "ws" | "poi" | "tts") => {
  debugError.value = "";
  if (mode === "poi") {
    setEditorText(getPoiText());
  } else if (mode === "ws") {
    setEditorText(localStorage.getItem(DEBUG_JSON_KEY) || DEFAULT_DEBUG_JSON);
  }
};

const saveMockPoi = () => {
  const text = getEditorText();
  try {
    JSON.parse(text);
  } catch (e) {
    debugError.value = "JSON 格式错误：" + (e as Error).message;
    return;
  }
  localStorage.setItem(MOCK_POI_KEY, text);
  debugError.value = "";
  showDebug.value = false;
};

const sendDebugJson = () => {
  let payload: unknown;
  const text = getEditorText();
  try {
    payload = JSON.parse(text);
  } catch (e) {
    debugError.value = "JSON 格式错误：" + (e as Error).message;
    return;
  }
  // 压缩成单行发送，同时记住本次内容方便下次调试
  sendRaw(JSON.stringify(payload));
  localStorage.setItem(DEBUG_JSON_KEY, text);
  showDebug.value = false;
};

// TTS 合成：校验文本后组装 speak 请求发送，弹窗保持打开以展示合成进度
const startTts = () => {
  const text = ttsText.value.trim();
  if (!text) {
    debugError.value = "请输入要合成的文本";
    return;
  }
  if (text.length > TTS_MAX_LENGTH) {
    debugError.value = `文本超过 ${TTS_MAX_LENGTH} 字上限`;
    return;
  }
  localStorage.setItem(TTS_TEXT_KEY, ttsText.value);
  debugError.value = "";
  ttsStart({
    session_id: "",
    type: "speak",
    text: ttsText.value,
    request_id: "abc123",
    auto_listen: false,
  });
};

onBeforeUnmount(() => {
  if (avatarSpeakingTimer) clearTimeout(avatarSpeakingTimer);
  editorView?.destroy();
  editorView = null;
  wakeSdk?.destroy();
  wakeSdk = null;
});

// 分享：复制当前页面链接
const shareApp = async () => {
  await copy(window.location.href);
  ElMessage.success("链接已复制");
};

// 组件挂载：初始化 WebSocket 连接，后台预加载头像图片
onMounted(async () => {
  const permission = await navigator.permissions
    .query({ name: "microphone" as PermissionName })
    .catch(() => null);
  if (permission?.state === "denied") {
    setMuted(true);
  }

  assetsReady.value = true;
  if (layout.value === "chat") void init();
  syncWakeState();

  const unlockAudio = () => {
    void resumeAudio();
  };
  document.addEventListener("pointerdown", unlockAudio, { once: true });

  const preload = [idleAvatar.value, speakingAvatar.value, avatarBackground.value].filter(Boolean);
  preload.forEach((src) => {
    const img = new Image();
    img.src = src;
  });
});
</script>

<style lang="scss" scoped>
@use "@/views/IndexView.scss";
</style>

<style lang="scss">
.debug-dialog-inner.is-fullscreen {
  overflow: hidden;

  > .el-dialog__body {
    overflow: hidden;
  }
}
</style>
