// app/(tabs)/quests.tsx
import { MovementQuestCard } from "@/components/activity/MovementQuestCard";
import { usePedometer } from "@/hooks/usePedometer";
import {
  ActiveQuest,
  claimQuestReward,
  forceTriggerQuestNow,
  getDistanceMeters,
  getTrackerState,
  hasLoggedMoodSince,
  isSedentaryTrackingEnabled,
  MAIN_CHECKPOINT_RADIUS,
  MOVE_RADIUS_METERS,
  processLocationUpdate,
  QUEST_TEMPLATES,
  startSedentaryTracking,
  stopSedentaryTracking,
  SUB_CHECKPOINT_RADIUS,
  toggleManualChecklistItem,
  TrackerState,
} from "@/services/questService";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { useFocusEffect } from "expo-router";
import { getApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Animated,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import MapView, { Circle, Marker, Polyline } from "react-native-maps";

function uid() {
  try {
    return getAuth(getApp()).currentUser?.uid ?? "guest";
  } catch {
    return "guest";
  }
}

async function requestNotificationPermission(): Promise<boolean> {
  try {
    const N = require("expo-notifications");
    const { status } = await N.requestPermissionsAsync();
    return status === "granted";
  } catch {
    return false;
  }
}

async function sendSubTaskNotification(title: string, body: string) {
  try {
    const H = require("expo-haptics");
    await H.notificationAsync(H.NotificationFeedbackType.Success);
  } catch {}
  try {
    const N = require("expo-notifications");
    await N.scheduleNotificationAsync({
      content: { title, body, sound: true },
      trigger: null,
    });
  } catch {}
}

function getPreviewCheckpoints(lat: number, lng: number) {
  const R = 6371e3;
  return QUEST_TEMPLATES.map((tpl, idx) => {
    const angle = (idx * (360 / QUEST_TEMPLATES.length) * Math.PI) / 180;
    const dByR = tpl.targetDistanceM / R;
    const lat1 = (lat * Math.PI) / 180;
    const lon1 = (lng * Math.PI) / 180;
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(dByR) +
        Math.cos(lat1) * Math.sin(dByR) * Math.cos(angle),
    );
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(angle) * Math.sin(dByR) * Math.cos(lat1),
        Math.cos(dByR) - Math.sin(lat1) * Math.sin(lat2),
      );
    return {
      ...tpl,
      latitude: (lat2 * 180) / Math.PI,
      longitude: (lon2 * 180) / Math.PI,
    };
  });
}

export default function QuestsScreen() {
  const userId = uid();
  const { steps } = usePedometer();
  const mapRef = useRef<MapView | null>(null);

  // Lưu danh sách ID các điều kiện đã thông báo để không báo trùng
  const notifiedIdsRef = useRef<Set<string>>(new Set());
  const toastAnim = useRef(new Animated.Value(0)).current;
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [toastMsg, setToastMsg] = useState<{
    title: string;
    subtitle: string;
  } | null>(null);

  const [coords, setCoords] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [tracker, setTracker] = useState<TrackerState | null>(null);
  const [quest, setQuest] = useState<ActiveQuest | null>(null);
  const [trackingEnabled, setTrackingEnabled] = useState(false);
  const [stationaryMins, setStationaryMins] = useState(0);
  const [distToSub, setDistToSub] = useState(0);
  const [distToMain, setDistToMain] = useState(0);
  const [moodChecked, setMoodChecked] = useState(false);
  const [claiming, setClaiming] = useState(false);

  const showCompletionToast = useCallback(
    (title: string, subtitle: string) => {
      setToastMsg({ title, subtitle });
      sendSubTaskNotification(title, subtitle);

      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      Animated.spring(toastAnim, {
        toValue: 1,
        useNativeDriver: true,
        tension: 65,
        friction: 9,
      }).start();

      toastTimerRef.current = setTimeout(() => {
        Animated.timing(toastAnim, {
          toValue: 0,
          duration: 250,
          useNativeDriver: true,
        }).start(() => setToastMsg(null));
      }, 3500);
    },
    [toastAnim],
  );

  // Kiểm tra điều kiện nào vừa chuyển sang hoàn thành để báo ngay lập tức
  const checkAndNotifySubTasks = useCallback(
    (
      activeQ: ActiveQuest | null,
      currentSteps: number,
      isMoodDone: boolean,
    ) => {
      if (!activeQ) {
        notifiedIdsRef.current.clear();
        return;
      }

      const extraSteps = Math.max(0, currentSteps - activeQ.startSteps);
      const stepsDone =
        activeQ.targetSteps === 0 || extraSteps >= activeQ.targetSteps;
      const moodDone = !activeQ.requireMoodCheck || isMoodDone;

      const items = activeQ.checklist ?? [];
      let completedNow = 0;

      items.forEach((item) => {
        let isDone = false;
        if (item.kind === "sub_gps") isDone = activeQ.subCheckpointReached;
        else if (item.kind === "main_gps")
          isDone = activeQ.mainCheckpointReached;
        else if (item.kind === "steps") isDone = stepsDone;
        else if (item.kind === "mood") isDone = moodDone;
        else isDone = item.completed;

        if (isDone) {
          completedNow += 1;
          if (!notifiedIdsRef.current.has(item.id)) {
            notifiedIdsRef.current.add(item.id);
            const allDone = completedNow === items.length;
            showCompletionToast(
              allDone
                ? `🎉 Quest Ready: ${activeQ.title}`
                : `✅ Sub-Task Completed (${completedNow}/${items.length})`,
              allDone
                ? `All conditions cleared! Tap Claim +${activeQ.rewardPoints} pts.`
                : item.label,
            );
          }
        } else {
          notifiedIdsRef.current.delete(item.id);
        }
      });
    },
    [showCompletionToast],
  );

  const previewCheckpoints = useMemo(() => {
    if (!coords || quest) return [];
    return getPreviewCheckpoints(coords.latitude, coords.longitude);
  }, [coords?.latitude, coords?.longitude, quest]);

  const syncData = useCallback(async () => {
    if (!userId || userId === "guest") return;
    const enabled = await isSedentaryTrackingEnabled();
    setTrackingEnabled(enabled);

    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === "granted") {
        const loc = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        });
        const current = {
          latitude: loc.coords.latitude,
          longitude: loc.coords.longitude,
        };
        setCoords(current);

        const existing = await getTrackerState(userId);
        const state =
          enabled || existing?.activeQuest
            ? await processLocationUpdate(
                current.latitude,
                current.longitude,
                steps,
              )
            : existing;

        if (state) {
          setTracker(state);
          setQuest(state.activeQuest);
          setStationaryMins(
            Math.floor((Date.now() - state.stationarySince) / 60000),
          );

          if (state.activeQuest) {
            const subD = Math.round(
              getDistanceMeters(
                current.latitude,
                current.longitude,
                state.activeQuest.subCheckpointLat,
                state.activeQuest.subCheckpointLng,
              ),
            );
            const mainD = Math.round(
              getDistanceMeters(
                current.latitude,
                current.longitude,
                state.activeQuest.checkpointLat,
                state.activeQuest.checkpointLng,
              ),
            );
            setDistToSub(subD);
            setDistToMain(mainD);

            let checked = false;
            if (state.activeQuest.requireMoodCheck) {
              checked = await hasLoggedMoodSince(
                userId,
                state.activeQuest.createdAt,
              );
              setMoodChecked(checked);
            } else {
              setMoodChecked(false);
            }

            checkAndNotifySubTasks(state.activeQuest, steps, checked);
          } else {
            setMoodChecked(false);
            notifiedIdsRef.current.clear();
          }
        }
      }
    } catch (e) {
      console.warn("Quest map sync error:", e);
    }
  }, [userId, steps, checkAndNotifySubTasks]);

  useEffect(() => {
    syncData();
    const id = setInterval(syncData, 4000);
    return () => clearInterval(id);
  }, [syncData]);

  useFocusEffect(
    useCallback(() => {
      syncData();
    }, [syncData]),
  );

  // Kiểm tra ngay khi số bước chân thay đổi
  useEffect(() => {
    if (quest) {
      checkAndNotifySubTasks(quest, steps, moodChecked);
    }
  }, [steps, quest, moodChecked, checkAndNotifySubTasks]);

  useEffect(() => {
    if (!mapRef.current || !coords) return;
    if (quest?.checkpointLat && quest?.checkpointLng) {
      mapRef.current.fitToCoordinates(
        [
          coords,
          {
            latitude: quest.subCheckpointLat,
            longitude: quest.subCheckpointLng,
          },
          { latitude: quest.checkpointLat, longitude: quest.checkpointLng },
        ],
        {
          edgePadding: { top: 75, right: 75, bottom: 75, left: 75 },
          animated: true,
        },
      );
    } else {
      mapRef.current.animateToRegion(
        {
          latitude: coords.latitude,
          longitude: coords.longitude,
          latitudeDelta: 0.0035,
          longitudeDelta: 0.0035,
        },
        600,
      );
    }
  }, [coords, quest?.id]);

  async function handleToggleTracking(val: boolean) {
    if (val) {
      const notifOk = await requestNotificationPermission();
      const locOk = await startSedentaryTracking(userId);
      if (!locOk) {
        Alert.alert(
          "Location Required",
          "Please allow Location permission so PulseRoute can track checkpoints and detect inactivity.",
        );
        return;
      }
      setTrackingEnabled(true);
      await syncData();
      Alert.alert(
        "Sedentary Quest Radar ON ✅",
        notifOk
          ? "PulseRoute will automatically trigger a multi-stage checkpoint quest when you stay still for 1.5 hours."
          : "Radar is ON! Enable notifications in Settings to receive background quest alerts.",
      );
    } else {
      await stopSedentaryTracking();
      setTrackingEnabled(false);
      setQuest(null);
      setStationaryMins(0);
      setMoodChecked(false);
      notifiedIdsRef.current.clear();
    }
  }

  async function handleTriggerNow() {
    if (!coords) {
      Alert.alert("GPS Loading", "Waiting for your current GPS location...");
      return;
    }
    notifiedIdsRef.current.clear();
    const newState = await forceTriggerQuestNow(
      userId,
      coords.latitude,
      coords.longitude,
      steps,
    );
    setTracker(newState);
    setQuest(newState.activeQuest);
    if (newState.activeQuest) {
      setDistToSub(newState.activeQuest.subDistanceM);
      setDistToMain(newState.activeQuest.targetDistanceM);
    }
    setMoodChecked(false);
  }

  async function handleToggleChecklist(checklistId: string) {
    const updated = await toggleManualChecklistItem(userId, checklistId);
    if (updated) {
      const nextQuest = { ...updated };
      setQuest(nextQuest);
      checkAndNotifySubTasks(nextQuest, steps, moodChecked);
    }
  }

  async function handleClaim() {
    setClaiming(true);
    try {
      const user = getAuth(getApp()).currentUser;
      const name =
        user?.displayName ?? user?.email?.split("@")[0] ?? "Anonymous";
      const pts = await claimQuestReward(userId, name, steps);
      if (pts > 0) {
        setQuest(null);
        setStationaryMins(0);
        setMoodChecked(false);
        notifiedIdsRef.current.clear();
        Alert.alert(
          "Multi-Stage Quest Cleared! 🏆",
          `+${pts} bonus points added to your Leaderboard score!`,
        );
      }
    } catch {
      Alert.alert("Error", "Could not claim reward. Please try again.");
    } finally {
      setClaiming(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: "#F8FAFC" }}>
      {/* Thanh thông báo nổi ngay khi hoàn thành từng điều kiện nhỏ */}
      {toastMsg && (
        <Animated.View
          style={[
            s.toastBanner,
            {
              opacity: toastAnim,
              transform: [
                {
                  translateY: toastAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-30, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={s.toastIcon}>
            <Ionicons name="checkmark-circle" size={24} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.toastTitle}>{toastMsg.title}</Text>
            <Text style={s.toastSub} numberOfLines={2}>
              {toastMsg.subtitle}
            </Text>
          </View>
        </Animated.View>
      )}

      <ScrollView
        style={s.screen}
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={s.header}>
          <View>
            <Text style={s.title}>🗺️ Movement Quests</Text>
            <Text style={s.subtitle}>
              Pass sub-waypoints to unlock final checkpoints
            </Text>
          </View>
          <View style={s.radarToggle}>
            <Text style={s.radarLabel}>Radar</Text>
            <Switch
              value={trackingEnabled}
              onValueChange={handleToggleTracking}
              trackColor={{ false: "#E5E7EB", true: "#86EFAC" }}
              thumbColor={trackingEnabled ? "#22C55E" : "#9CA3AF"}
            />
          </View>
        </View>

        {/* Map Card */}
        <View style={s.mapCard}>
          {coords ? (
            <MapView
              ref={mapRef}
              style={s.map}
              showsUserLocation
              showsMyLocationButton
              initialRegion={{
                latitude: coords.latitude,
                longitude: coords.longitude,
                latitudeDelta: 0.0035,
                longitudeDelta: 0.0035,
              }}
            >
              <Circle
                center={{
                  latitude: tracker?.anchorLat ?? coords.latitude,
                  longitude: tracker?.anchorLng ?? coords.longitude,
                }}
                radius={MOVE_RADIUS_METERS}
                strokeColor="rgba(59, 130, 246, 0.5)"
                fillColor="rgba(59, 130, 246, 0.1)"
              />

              {!quest &&
                previewCheckpoints.map((cp) => (
                  <Marker
                    key={cp.type}
                    coordinate={{
                      latitude: cp.latitude,
                      longitude: cp.longitude,
                    }}
                    title={`🎯 ${cp.title} (+${cp.rewardPoints} pts)`}
                    description={`Sub: ${cp.subDistanceM}m → Main: ${cp.targetDistanceM}m`}
                    pinColor="#22C55E"
                  />
                ))}

              {quest && (
                <>
                  {/* 1. Trạm phụ (Sub-Checkpoint) */}
                  <Marker
                    coordinate={{
                      latitude: quest.subCheckpointLat,
                      longitude: quest.subCheckpointLng,
                    }}
                    title={`1️⃣ Sub-Checkpoint (${quest.subDistanceM}m)`}
                    description={
                      quest.subCheckpointReached
                        ? "Completed ✓ Proceed to Main Checkpoint"
                        : `Pass within ${SUB_CHECKPOINT_RADIUS}m first`
                    }
                    pinColor={
                      quest.subCheckpointReached ? "#22C55E" : "#8B5CF6"
                    }
                  />
                  <Circle
                    center={{
                      latitude: quest.subCheckpointLat,
                      longitude: quest.subCheckpointLng,
                    }}
                    radius={SUB_CHECKPOINT_RADIUS}
                    strokeColor={
                      quest.subCheckpointReached
                        ? "rgba(34, 197, 94, 0.9)"
                        : "rgba(139, 92, 246, 0.9)"
                    }
                    fillColor={
                      quest.subCheckpointReached
                        ? "rgba(34, 197, 94, 0.22)"
                        : "rgba(139, 92, 246, 0.22)"
                    }
                  />

                  {/* 2. Đích chính (Main Checkpoint) */}
                  <Marker
                    coordinate={{
                      latitude: quest.checkpointLat,
                      longitude: quest.checkpointLng,
                    }}
                    title={`2️⃣ Main Checkpoint (${quest.targetDistanceM}m)`}
                    description={
                      quest.mainCheckpointReached
                        ? "Completed ✓"
                        : `Final destination · +${quest.rewardPoints} pts`
                    }
                    pinColor={
                      quest.mainCheckpointReached ? "#22C55E" : "#F59E0B"
                    }
                  />
                  <Circle
                    center={{
                      latitude: quest.checkpointLat,
                      longitude: quest.checkpointLng,
                    }}
                    radius={MAIN_CHECKPOINT_RADIUS}
                    strokeColor={
                      quest.mainCheckpointReached
                        ? "rgba(34, 197, 94, 0.9)"
                        : "rgba(245, 158, 11, 0.9)"
                    }
                    fillColor={
                      quest.mainCheckpointReached
                        ? "rgba(34, 197, 94, 0.25)"
                        : "rgba(245, 158, 11, 0.25)"
                    }
                  />

                  <Polyline
                    coordinates={
                      quest.subCheckpointReached
                        ? [
                            coords,
                            {
                              latitude: quest.checkpointLat,
                              longitude: quest.checkpointLng,
                            },
                          ]
                        : [
                            coords,
                            {
                              latitude: quest.subCheckpointLat,
                              longitude: quest.subCheckpointLng,
                            },
                            {
                              latitude: quest.checkpointLat,
                              longitude: quest.checkpointLng,
                            },
                          ]
                    }
                    strokeColor={
                      quest.subCheckpointReached ? "#F59E0B" : "#8B5CF6"
                    }
                    strokeWidth={3}
                    lineDashPattern={[6, 6]}
                  />
                </>
              )}
            </MapView>
          ) : (
            <View style={s.mapLoading}>
              <Ionicons
                name="navigate-circle-outline"
                size={36}
                color="#9CA3AF"
              />
              <Text style={s.mapLoadingTxt}>Locating your GPS position...</Text>
            </View>
          )}

          <View style={s.mapFooter}>
            <View style={s.legendItem}>
              <View
                style={[
                  s.dot,
                  {
                    backgroundColor: quest?.subCheckpointReached
                      ? "#22C55E"
                      : "#8B5CF6",
                  },
                ]}
              />
              <Text style={s.legendTxt}>
                {quest
                  ? quest.subCheckpointReached
                    ? `Sub (${quest.subDistanceM}m): Done ✓`
                    : `Sub (${quest.subDistanceM}m): ${distToSub}m`
                  : "Sub-Waypoint"}
              </Text>
            </View>
            <View style={s.legendItem}>
              <View
                style={[
                  s.dot,
                  {
                    backgroundColor: quest?.mainCheckpointReached
                      ? "#22C55E"
                      : "#F59E0B",
                  },
                ]}
              />
              <Text style={s.legendTxt}>
                {quest
                  ? quest.mainCheckpointReached
                    ? `Main (${quest.targetDistanceM}m): Done ✓`
                    : `Main (${quest.targetDistanceM}m): ${distToMain}m`
                  : "Main Flag"}
              </Text>
            </View>
          </View>
        </View>

        {/* Thẻ nhiệm vụ hiện tại */}
        <MovementQuestCard
          quest={quest}
          stationaryMinutes={stationaryMins}
          distToSub={distToSub}
          distToMain={distToMain}
          extraSteps={quest ? Math.max(0, steps - quest.startSteps) : 0}
          moodChecked={moodChecked}
          trackingEnabled={trackingEnabled}
          claiming={claiming}
          onToggleChecklist={handleToggleChecklist}
          onClaim={handleClaim}
        />

        {/* Nút nhận / đổi nhiệm vụ */}
        <TouchableOpacity
          style={[
            s.triggerBtn,
            quest && { backgroundColor: "#3B82F6", shadowColor: "#3B82F6" },
          ]}
          onPress={handleTriggerNow}
          activeOpacity={0.85}
        >
          <Ionicons name={quest ? "refresh" : "flash"} size={18} color="#fff" />
          <Text style={s.triggerTxt}>
            {quest
              ? "New Random Route (Reroll)"
              : "Spawn Multi-Stage Quest Now"}
          </Text>
        </TouchableOpacity>

        {/* Danh sách 8 nhiệm vụ lớn đa chặng */}
        <Text style={s.sectionTitle}>
          🎯 Multi-Stage Quest Pool ({QUEST_TEMPLATES.length} Routes)
        </Text>
        {QUEST_TEMPLATES.map((item) => (
          <View key={item.type} style={s.poolCard}>
            <View style={s.poolTop}>
              <View style={s.poolIcon}>
                <Ionicons
                  name="git-network-outline"
                  size={20}
                  color="#22C55E"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.poolTitle}>{item.title}</Text>
                <Text style={s.poolDesc}>{item.description}</Text>
              </View>
              <View style={s.poolPts}>
                <Text style={s.poolPtsTxt}>+{item.rewardPoints}</Text>
              </View>
            </View>

            <View style={s.poolChecklist}>
              {item.checklistTemplates.map((chk, idx) => (
                <View key={idx} style={s.poolChkRow}>
                  <Ionicons
                    name={
                      chk.kind === "sub_gps"
                        ? "navigate-circle-outline"
                        : chk.kind === "main_gps"
                          ? "flag-outline"
                          : "checkmark-circle-outline"
                    }
                    size={14}
                    color={chk.kind === "sub_gps" ? "#7C3AED" : "#16A34A"}
                  />
                  <Text style={s.poolChkTxt}>{chk.label}</Text>
                </View>
              ))}
            </View>
          </View>
        ))}

        <View style={s.noteBox}>
          <Ionicons
            name="information-circle-outline"
            size={14}
            color="#6B7280"
          />
          <Text style={s.noteTxt}>
            {Platform.OS === "ios"
              ? "Background GPS & push alerts require a native build (EAS Build)"
              : "Allow 'All the time' location access for background quest alerts"}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F8FAFC" },
  content: { paddingHorizontal: 20, paddingTop: 60, paddingBottom: 40 },
  toastBanner: {
    position: "absolute",
    top: 52,
    left: 16,
    right: 16,
    zIndex: 999,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#15803D",
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    elevation: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
  },
  toastIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255,255,255,0.2)",
    justifyContent: "center",
    alignItems: "center",
  },
  toastTitle: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },
  toastSub: {
    color: "#DCFCE7",
    fontSize: 11.5,
    fontWeight: "500",
    marginTop: 1,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  title: { fontSize: 26, fontWeight: "900", color: "#111827" },
  subtitle: { fontSize: 12, color: "#6B7280", marginTop: 2 },
  radarToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#fff",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  radarLabel: { fontSize: 12, fontWeight: "700", color: "#374151" },
  mapCard: {
    backgroundColor: "#fff",
    borderRadius: 20,
    overflow: "hidden",
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    elevation: 3,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  map: {
    width: "100%",
    height: 260,
  },
  mapLoading: {
    height: 260,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F3F4F6",
    gap: 8,
  },
  mapLoadingTxt: { fontSize: 13, color: "#6B7280", fontWeight: "600" },
  mapFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: "#fff",
    borderTopWidth: 1,
    borderTopColor: "#F3F4F6",
  },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legendTxt: { fontSize: 11, fontWeight: "600", color: "#4B5563" },
  triggerBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#F59E0B",
    borderRadius: 16,
    paddingVertical: 14,
    marginBottom: 20,
    elevation: 2,
    shadowColor: "#F59E0B",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  triggerTxt: { color: "#fff", fontSize: 14, fontWeight: "800" },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: "#111827",
    marginBottom: 10,
  },
  poolCard: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  poolTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  poolIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "#DCFCE7",
    justifyContent: "center",
    alignItems: "center",
  },
  poolTitle: { fontSize: 14, fontWeight: "700", color: "#111827" },
  poolDesc: { fontSize: 12, color: "#6B7280", marginTop: 2, lineHeight: 16 },
  poolPts: {
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  poolPtsTxt: { fontSize: 12, fontWeight: "800", color: "#D97706" },
  poolChecklist: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#F3F4F6",
    gap: 5,
  },
  poolChkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  poolChkTxt: {
    fontSize: 11,
    color: "#374151",
    fontWeight: "500",
  },
  noteBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    backgroundColor: "#F9FAFB",
    borderRadius: 10,
    padding: 10,
    marginTop: 6,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  noteTxt: { fontSize: 11, color: "#6B7280", flex: 1, lineHeight: 16 },
});
