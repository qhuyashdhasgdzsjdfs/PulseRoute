// services/questService.ts
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { getApp } from "firebase/app";
import { doc, getDoc, getFirestore, setDoc } from "firebase/firestore";

export const SEDENTARY_TASK_NAME = "FITBUDDY_SEDENTARY_TRACKER";

const ACTIVE_UID_KEY = "quest_active_uid";
const QUEST_STATE_PREFIX = "quest_state_";
const QUEST_ENABLED_KEY = "quest_tracker_enabled";

const SEDENTARY_THRESHOLD_MS = 90 * 60 * 1000;
export const MOVE_RADIUS_METERS = 40;
export const SUB_CHECKPOINT_RADIUS = 15; // Chạm trong bán kính 15m quanh Trạm phụ
export const MAIN_CHECKPOINT_RADIUS = 18; // Chạm trong bán kính 18m quanh Đích chính
const QUEST_DURATION_MS = 30 * 60 * 1000;

export type QuestType =
  | "relay_100"
  | "campus_scout"
  | "breezy_two_step"
  | "mindful_relay"
  | "sprint_gateway"
  | "stretch_expedition"
  | "zen_horizon"
  | "endurance_trail";

export type ChecklistKind =
  | "sub_gps"
  | "main_gps"
  | "steps"
  | "mood"
  | "manual";

export interface QuestChecklistItem {
  id: string;
  label: string;
  kind: ChecklistKind;
  completed: boolean;
}

export interface ActiveQuest {
  id: string;
  type: QuestType;
  title: string;
  description: string;
  subDistanceM: number;
  targetDistanceM: number;
  targetSteps: number;
  requireMoodCheck: boolean;
  rewardPoints: number;
  startLat: number;
  startLng: number;
  subCheckpointLat: number;
  subCheckpointLng: number;
  subCheckpointReached: boolean;
  checkpointLat: number;
  checkpointLng: number;
  mainCheckpointReached: boolean;
  startSteps: number;
  createdAt: number;
  expiresAt: number;
  checklist: QuestChecklistItem[];
}

export interface TrackerState {
  anchorLat: number;
  anchorLng: number;
  anchorSteps: number;
  stationarySince: number;
  lastLat: number;
  lastLng: number;
  lastQuestType?: QuestType | null;
  activeQuest: ActiveQuest | null;
}

export interface QuestTemplate {
  type: QuestType;
  title: string;
  description: string;
  subDistanceM: number; // Khoảng cách tới Trạm phụ (Waypoint)
  targetDistanceM: number; // Khoảng cách tới Đích chính (Main Checkpoint)
  targetSteps: number;
  requireMoodCheck: boolean;
  rewardPoints: number;
  checklistTemplates: { label: string; kind: ChecklistKind }[];
}

// 8 Nhiệm vụ lớn đa chặng (Mỗi nhiệm vụ gồm Trạm phụ gần + Đích chính xa + 2-3 checklist nhỏ)
export const QUEST_TEMPLATES: QuestTemplate[] = [
  {
    type: "relay_100",
    title: "100m Checkpoint Relay",
    description:
      "Pass the 20m Waypoint first, then push forward to the 100m Flag!",
    subDistanceM: 20,
    targetDistanceM: 100,
    targetSteps: 0,
    requireMoodCheck: false,
    rewardPoints: 350,
    checklistTemplates: [
      { label: "Pass Sub-Checkpoint at 20m", kind: "sub_gps" },
      { label: "Reach Main Checkpoint at 100m", kind: "main_gps" },
    ],
  },
  {
    type: "breezy_two_step",
    title: "Two-Stage Fresh Air Walk",
    description:
      "Clear the 15m checkpoint and complete 80 steps to the 60m goal.",
    subDistanceM: 15,
    targetDistanceM: 60,
    targetSteps: 80,
    requireMoodCheck: false,
    rewardPoints: 300,
    checklistTemplates: [
      { label: "Pass Sub-Checkpoint at 15m", kind: "sub_gps" },
      { label: "Walk 80 extra steps", kind: "steps" },
      { label: "Reach Main Checkpoint at 60m", kind: "main_gps" },
    ],
  },
  {
    type: "stretch_expedition",
    title: "Warm-up & 80m Beacon",
    description: "Stretch at your spot, hit the 20m marker, then reach 80m.",
    subDistanceM: 20,
    targetDistanceM: 80,
    targetSteps: 0,
    requireMoodCheck: false,
    rewardPoints: 320,
    checklistTemplates: [
      { label: "Stand up & stretch shoulders (10s)", kind: "manual" },
      { label: "Pass Sub-Checkpoint at 20m", kind: "sub_gps" },
      { label: "Reach Main Checkpoint at 80m", kind: "main_gps" },
    ],
  },
  {
    type: "mindful_relay",
    title: "Mindful Two-Point Stroll",
    description:
      "Walk past the 20m gate to the 90m flag and check in your Mood.",
    subDistanceM: 20,
    targetDistanceM: 90,
    targetSteps: 0,
    requireMoodCheck: true,
    rewardPoints: 420,
    checklistTemplates: [
      { label: "Pass Sub-Checkpoint at 20m", kind: "sub_gps" },
      { label: "Reach Main Checkpoint at 90m", kind: "main_gps" },
      { label: "Log your Mood in the Mood tab", kind: "mood" },
    ],
  },
  {
    type: "sprint_gateway",
    title: "Gateway Step Sprint",
    description:
      "Cross the 25m Gateway and log 150 steps to reach the 120m Flag.",
    subDistanceM: 25,
    targetDistanceM: 120,
    targetSteps: 150,
    requireMoodCheck: false,
    rewardPoints: 450,
    checklistTemplates: [
      { label: "Pass Gateway Sub-Checkpoint (25m)", kind: "sub_gps" },
      { label: "Complete 150 brisk steps", kind: "steps" },
      { label: "Reach Main Checkpoint (120m)", kind: "main_gps" },
    ],
  },
  {
    type: "campus_scout",
    title: "Campus Scout Expedition",
    description: "Explore a 150m route with a 30m checkpoint along the way.",
    subDistanceM: 30,
    targetDistanceM: 150,
    targetSteps: 200,
    requireMoodCheck: false,
    rewardPoints: 500,
    checklistTemplates: [
      { label: "Pass Sub-Checkpoint at 30m", kind: "sub_gps" },
      { label: "Walk 200 active steps", kind: "steps" },
      { label: "Reach Main Checkpoint at 150m", kind: "main_gps" },
    ],
  },
  {
    type: "zen_horizon",
    title: "Zen Horizon Trail",
    description:
      "Clear the 30m waypoint, reach the 140m lookout, and log Mood.",
    subDistanceM: 30,
    targetDistanceM: 140,
    targetSteps: 0,
    requireMoodCheck: true,
    rewardPoints: 480,
    checklistTemplates: [
      { label: "Pass Sub-Checkpoint at 30m", kind: "sub_gps" },
      { label: "Reach Main Checkpoint at 140m", kind: "main_gps" },
      { label: "Update your Mood in Mood tab", kind: "mood" },
    ],
  },
  {
    type: "endurance_trail",
    title: "200m Endurance Trail",
    description: "Long break challenge: 40m Sub-Checkpoint -> 200m Final Flag.",
    subDistanceM: 40,
    targetDistanceM: 200,
    targetSteps: 260,
    requireMoodCheck: false,
    rewardPoints: 600,
    checklistTemplates: [
      { label: "Pass Sub-Checkpoint at 40m", kind: "sub_gps" },
      { label: "Complete 260 walking steps", kind: "steps" },
      { label: "Reach Main Checkpoint at 200m", kind: "main_gps" },
    ],
  },
];

// Tính tọa độ điểm đích theo góc phương vị (bearing radian) và khoảng cách (mét)
function computePointAtBearing(
  lat: number,
  lng: number,
  distanceM: number,
  bearingRad: number,
): { latitude: number; longitude: number } {
  const R = 6371e3;
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lng * Math.PI) / 180;
  const dByR = distanceM / R;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(dByR) +
      Math.cos(lat1) * Math.sin(dByR) * Math.cos(bearingRad),
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(bearingRad) * Math.sin(dByR) * Math.cos(lat1),
      Math.cos(dByR) - Math.sin(lat1) * Math.sin(lat2),
    );

  return {
    latitude: (lat2 * 180) / Math.PI,
    longitude: (lon2 * 180) / Math.PI,
  };
}

export function generateRandomQuest(
  lat: number,
  lng: number,
  currentSteps: number,
  excludeType?: QuestType | null,
): ActiveQuest {
  const pool = excludeType
    ? QUEST_TEMPLATES.filter((q) => q.type !== excludeType)
    : QUEST_TEMPLATES;
  const tpl = pool[Math.floor(Math.random() * pool.length)];
  const now = Date.now();

  // Chọn 1 hướng ngẫu nhiên; đặt Trạm phụ nằm trên chính lộ trình hướng tới Đích chính
  const mainBearing = Math.random() * 2 * Math.PI;
  const subBearing = mainBearing + (Math.random() - 0.5) * 0.25; // lệch nhẹ tối đa ~7 độ cho tự nhiên

  const subPoint = computePointAtBearing(
    lat,
    lng,
    tpl.subDistanceM,
    subBearing,
  );
  const mainPoint = computePointAtBearing(
    lat,
    lng,
    tpl.targetDistanceM,
    mainBearing,
  );

  const checklist: QuestChecklistItem[] = tpl.checklistTemplates.map(
    (item, index) => ({
      id: `chk_${now}_${index}`,
      label: item.label,
      kind: item.kind,
      completed: false,
    }),
  );

  return {
    id: `quest_${now}`,
    type: tpl.type,
    title: tpl.title,
    description: tpl.description,
    subDistanceM: tpl.subDistanceM,
    targetDistanceM: tpl.targetDistanceM,
    targetSteps: tpl.targetSteps,
    requireMoodCheck: tpl.requireMoodCheck,
    rewardPoints: tpl.rewardPoints,
    startLat: lat,
    startLng: lng,
    subCheckpointLat: subPoint.latitude,
    subCheckpointLng: subPoint.longitude,
    subCheckpointReached: false,
    checkpointLat: mainPoint.latitude,
    checkpointLng: mainPoint.longitude,
    mainCheckpointReached: false,
    startSteps: currentSteps,
    createdAt: now,
    expiresAt: now + QUEST_DURATION_MS,
    checklist,
  };
}

export function getDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371e3;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export async function processLocationUpdate(
  latitude: number,
  longitude: number,
  currentSteps?: number,
): Promise<TrackerState | null> {
  const userId = await AsyncStorage.getItem(ACTIVE_UID_KEY);
  if (!userId || userId === "guest") return null;

  const key = `${QUEST_STATE_PREFIX}${userId}`;
  const raw = await AsyncStorage.getItem(key);
  const now = Date.now();
  let state: TrackerState | null = raw ? JSON.parse(raw) : null;

  if (!state) {
    state = {
      anchorLat: latitude,
      anchorLng: longitude,
      anchorSteps: currentSteps ?? 0,
      stationarySince: now,
      lastLat: latitude,
      lastLng: longitude,
      lastQuestType: null,
      activeQuest: null,
    };
    await AsyncStorage.setItem(key, JSON.stringify(state));
    return state;
  }

  state.lastLat = latitude;
  state.lastLng = longitude;

  if (state.activeQuest) {
    if (now > state.activeQuest.expiresAt) {
      state.lastQuestType = state.activeQuest.type;
      state.activeQuest = null;
      state.anchorLat = latitude;
      state.anchorLng = longitude;
      state.anchorSteps = currentSteps ?? state.anchorSteps;
      state.stationarySince = now;
    } else {
      // Kiểm tra & chốt (latch) khi người dùng đi qua Trạm phụ (Sub-Checkpoint)
      const distToSub = getDistanceMeters(
        latitude,
        longitude,
        state.activeQuest.subCheckpointLat,
        state.activeQuest.subCheckpointLng,
      );
      if (distToSub <= SUB_CHECKPOINT_RADIUS) {
        state.activeQuest.subCheckpointReached = true;
      }

      // Kiểm tra & chốt khi người dùng chạm Đích chính (Main Checkpoint)
      // Yêu cầu phải qua Trạm phụ trước (hoặc chạm Đích chính sau khi đã qua Trạm phụ)
      const distToMain = getDistanceMeters(
        latitude,
        longitude,
        state.activeQuest.checkpointLat,
        state.activeQuest.checkpointLng,
      );
      if (
        state.activeQuest.subCheckpointReached &&
        distToMain <= MAIN_CHECKPOINT_RADIUS
      ) {
        state.activeQuest.mainCheckpointReached = true;
      }
    }
    await AsyncStorage.setItem(key, JSON.stringify(state));
    return state;
  }

  const movedDist = getDistanceMeters(
    state.anchorLat,
    state.anchorLng,
    latitude,
    longitude,
  );
  const deltaSteps =
    currentSteps !== undefined ? currentSteps - state.anchorSteps : 0;

  if (movedDist > MOVE_RADIUS_METERS || deltaSteps > 80) {
    state.anchorLat = latitude;
    state.anchorLng = longitude;
    if (currentSteps !== undefined) state.anchorSteps = currentSteps;
    state.stationarySince = now;
    await AsyncStorage.setItem(key, JSON.stringify(state));
    return state;
  }

  if (now - state.stationarySince >= SEDENTARY_THRESHOLD_MS) {
    const quest = generateRandomQuest(
      latitude,
      longitude,
      currentSteps ?? 0,
      state.lastQuestType,
    );

    state.activeQuest = quest;
    state.lastQuestType = quest.type;
    await AsyncStorage.setItem(key, JSON.stringify(state));

    try {
      if (typeof Notifications?.scheduleNotificationAsync === "function") {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: `⚡ New Multi-Stage Quest: ${quest.title}`,
            body: `${quest.description} (+${quest.rewardPoints} pts)`,
            sound: true,
          },
          trigger: null,
        });
      }
    } catch (e) {
      console.warn("Quest notification error:", e);
    }
  }

  return state;
}

export async function forceTriggerQuestNow(
  userId: string,
  latitude: number,
  longitude: number,
  currentSteps: number,
): Promise<TrackerState> {
  await AsyncStorage.setItem(ACTIVE_UID_KEY, userId);
  const key = `${QUEST_STATE_PREFIX}${userId}`;
  const raw = await AsyncStorage.getItem(key);
  const prevState: TrackerState | null = raw ? JSON.parse(raw) : null;
  const prevType =
    prevState?.activeQuest?.type ?? prevState?.lastQuestType ?? null;

  const quest = generateRandomQuest(
    latitude,
    longitude,
    currentSteps,
    prevType,
  );
  const state: TrackerState = {
    anchorLat: latitude,
    anchorLng: longitude,
    anchorSteps: currentSteps,
    stationarySince: Date.now(),
    lastLat: latitude,
    lastLng: longitude,
    lastQuestType: quest.type,
    activeQuest: quest,
  };
  await AsyncStorage.setItem(key, JSON.stringify(state));
  return state;
}

export async function toggleManualChecklistItem(
  userId: string,
  checklistId: string,
): Promise<ActiveQuest | null> {
  const key = `${QUEST_STATE_PREFIX}${userId}`;
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return null;

  const state: TrackerState = JSON.parse(raw);
  if (!state.activeQuest || !Array.isArray(state.activeQuest.checklist)) {
    return state.activeQuest;
  }

  state.activeQuest.checklist = state.activeQuest.checklist.map((item) =>
    item.id === checklistId ? { ...item, completed: !item.completed } : item,
  );

  await AsyncStorage.setItem(key, JSON.stringify(state));
  return state.activeQuest;
}

// ─── Background Task ─────────────────────────────────────────────────────────

try {
  if (
    typeof TaskManager?.defineTask === "function" &&
    !TaskManager.isTaskDefined?.(SEDENTARY_TASK_NAME)
  ) {
    TaskManager.defineTask(SEDENTARY_TASK_NAME, async ({ data, error }) => {
      if (error) {
        console.warn("[SedentaryTask] error:", error.message);
        return;
      }
      if (data) {
        const { locations } = data as { locations: Location.LocationObject[] };
        const latest = locations?.[0];
        if (latest) {
          await processLocationUpdate(
            latest.coords.latitude,
            latest.coords.longitude,
          );
        }
      }
    });
  }
} catch (e) {
  console.warn("TaskManager defineTask skipped:", e);
}

// ─── Điều khiển bật / tắt & Kiểm tra Mood ───────────────────────────────────

export async function startSedentaryTracking(userId: string): Promise<boolean> {
  try {
    if (!userId || userId === "guest") return false;
    await AsyncStorage.setItem(ACTIVE_UID_KEY, userId);

    if (typeof Location?.requestForegroundPermissionsAsync !== "function") {
      return false;
    }

    const fg = await Location.requestForegroundPermissionsAsync();
    if (fg.status !== "granted") return false;

    let bgGranted = false;
    try {
      if (typeof Location.requestBackgroundPermissionsAsync === "function") {
        const bg = await Location.requestBackgroundPermissionsAsync();
        bgGranted = bg.status === "granted";
      }
    } catch {
      bgGranted = false;
    }

    try {
      const loc = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      await processLocationUpdate(loc.coords.latitude, loc.coords.longitude);
    } catch {}

    if (bgGranted && typeof Location.startLocationUpdatesAsync === "function") {
      try {
        const isRunning =
          typeof Location.hasStartedLocationUpdatesAsync === "function"
            ? await Location.hasStartedLocationUpdatesAsync(SEDENTARY_TASK_NAME)
            : false;

        if (!isRunning) {
          await Location.startLocationUpdatesAsync(SEDENTARY_TASK_NAME, {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 5 * 60 * 1000,
            distanceInterval: 15,
            deferredUpdatesInterval: 5 * 60 * 1000,
            showsBackgroundLocationIndicator: true,
            foregroundService: {
              notificationTitle: "PulseRoute Activity Radar",
              notificationBody: "Monitoring stillness to keep you active 💪",
              notificationColor: "#22C55E",
            },
          });
        }
      } catch {}
    }

    await AsyncStorage.setItem(QUEST_ENABLED_KEY, "1");
    return true;
  } catch (err) {
    console.error("startSedentaryTracking error:", err);
    return false;
  }
}

export async function stopSedentaryTracking(): Promise<void> {
  try {
    if (
      typeof Location?.hasStartedLocationUpdatesAsync === "function" &&
      typeof Location?.stopLocationUpdatesAsync === "function"
    ) {
      const isRunning =
        await Location.hasStartedLocationUpdatesAsync(SEDENTARY_TASK_NAME);
      if (isRunning) {
        await Location.stopLocationUpdatesAsync(SEDENTARY_TASK_NAME);
      }
    }
  } catch {}
  await AsyncStorage.setItem(QUEST_ENABLED_KEY, "0");
}

export async function isSedentaryTrackingEnabled(): Promise<boolean> {
  const val = await AsyncStorage.getItem(QUEST_ENABLED_KEY);
  return val === "1";
}

export async function getTrackerState(
  userId: string,
): Promise<TrackerState | null> {
  const raw = await AsyncStorage.getItem(`${QUEST_STATE_PREFIX}${userId}`);
  return raw ? JSON.parse(raw) : null;
}

const LAST_MOOD_LOG_PREFIX = "quest_last_mood_";

// Gọi hàm này ở tab Mood ngay khi bấm lưu cảm xúc để đánh dấu tức thì
export async function markMoodLoggedForQuest(userId: string): Promise<void> {
  if (!userId || userId === "guest") return;
  await AsyncStorage.setItem(
    `${LAST_MOOD_LOG_PREFIX}${userId}`,
    String(Date.now()),
  );
}

function extractMillis(val: any): number {
  if (!val) return 0;
  if (typeof val === "number") return val;
  if (typeof val?.toMillis === "function") return val.toMillis();
  if (typeof val?.seconds === "number") return val.seconds * 1000;
  const parsed = Date.parse(String(val));
  return Number.isNaN(parsed) ? 0 : parsed;
}

export async function hasLoggedMoodSince(
  userId: string,
  sinceTimestamp: number,
): Promise<boolean> {
  try {
    // 1. Kiểm tra mốc thời gian lưu cục bộ (nhanh & chính xác tuyệt đối)
    const localRaw = await AsyncStorage.getItem(
      `${LAST_MOOD_LOG_PREFIX}${userId}`,
    );
    if (localRaw && Number(localRaw) >= sinceTimestamp) {
      return true;
    }

    // 2. Kiểm tra trên Firestore (hỗ trợ cả giờ địa phương lẫn UTC và nhiều tên trường)
    const db = getFirestore(getApp());
    const now = new Date();
    const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const utcDate = now.toISOString().split("T")[0];

    const docIds = Array.from(
      new Set([
        `${userId}_${localDate}_morning`,
        `${userId}_${localDate}_evening`,
        `${userId}_${utcDate}_morning`,
        `${userId}_${utcDate}_evening`,
        `${userId}_${localDate}`,
      ]),
    );

    const snaps = await Promise.all(
      docIds.map((id) => getDoc(doc(db, "moods", id))),
    );

    for (const snap of snaps) {
      if (!snap.exists()) continue;
      const d = snap.data();
      const t = Math.max(
        extractMillis(d.timestamp),
        extractMillis(d.updatedAt),
        extractMillis(d.createdAt),
      );
      if (t >= sinceTimestamp) return true;
    }

    return false;
  } catch {
    return false;
  }
}

export async function claimQuestReward(
  userId: string,
  displayName: string,
  currentSteps: number,
): Promise<number> {
  const key = `${QUEST_STATE_PREFIX}${userId}`;
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return 0;

  const state: TrackerState = JSON.parse(raw);
  const quest = state.activeQuest;
  if (!quest) return 0;

  const db = getFirestore(getApp());
  const today = new Date().toISOString().split("T")[0];
  const docRef = doc(db, "leaderboard", `${userId}_${today}`);
  const snap = await getDoc(docRef);

  const prev = snap.exists() ? snap.data() : {};
  const prevBonus = prev.bonusPoints ?? 0;
  const newBonus = prevBonus + quest.rewardPoints;
  const bestSteps = Math.max(prev.steps ?? 0, currentSteps);
  const totalScore = bestSteps + newBonus;

  await setDoc(
    docRef,
    {
      userId,
      displayName,
      steps: bestSteps,
      bonusPoints: newBonus,
      totalScore,
      date: today,
      updatedAt: Date.now(),
    },
    { merge: true },
  );

  state.lastQuestType = quest.type;
  state.activeQuest = null;
  state.anchorLat = state.lastLat;
  state.anchorLng = state.lastLng;
  state.anchorSteps = currentSteps;
  state.stationarySince = Date.now();
  await AsyncStorage.setItem(key, JSON.stringify(state));

  return quest.rewardPoints;
}
