// 头像套装只包含 idle（静止）、speaking（说话）和一张场景背景
import hlw1 from "@/assets/webp/hlw1.webp";
import hlw2 from "@/assets/webp/hlw2.webp";
import libraryBackground from "@/assets/library.webp";
import lindaIdle from "@/assets/webp/linda-idle.webp";
import lindaSpeaking from "@/assets/webp/linda-speaking.webp";

export interface AvatarSet {
  name: string;
  idle: string;
  speaking: string;
  background: string;
  custom?: boolean;
}

export const avatarSets: AvatarSet[] = [
  {
    name: "默认",
    idle: hlw1,
    speaking: hlw2,
    background: "",
  },
  {
    name: "Linda",
    idle: lindaIdle,
    speaking: lindaSpeaking,
    background: libraryBackground,
  },
  {
    name: "自定义套装",
    idle: "",
    speaking: "",
    background: "",
    custom: true,
  },
];

export const AVATAR_STORAGE_KEY = "xiaozhi_avatar_index";
