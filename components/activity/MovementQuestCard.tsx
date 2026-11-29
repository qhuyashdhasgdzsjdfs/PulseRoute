// components/activity/MovementQuestCard.tsx
import { ActiveQuest, QuestChecklistItem } from "@/services/questService";
import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

interface Props {
  quest: ActiveQuest | null;
  stationaryMinutes: number;
  distToSub: number;
  distToMain: number;
  extraSteps: number;
  moodChecked: boolean;
  trackingEnabled: boolean;
  claiming: boolean;
  onToggleChecklist?: (checklistId: string) => void;
  onClaim: () => void;
}

export function MovementQuestCard({
  quest,
  stationaryMinutes,
  distToSub,
  distToMain,
  extraSteps,
  moodChecked,
  trackingEnabled,
  claiming,
  onToggleChecklist,
  onClaim,
}: Props) {
  if (!trackingEnabled && !quest) {
    return (
      <View style={s.idleCard}>
        <View style={s.idleIcon}>
          <Ionicons name="compass-outline" size={22} color="#6B7280" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.idleTitle}>Sedentary Quest Radar is Off</Text>
          <Text style={s.idleSub}>
            Turn on Radar above or tap &ldquo;Spawn Multi-Stage Quest&rdquo; to start a
            2-checkpoint route.
          </Text>
        </View>
      </View>
    );
  }

  if (!quest) {
    const minsLeft = Math.max(0, 90 - stationaryMinutes);
    return (
      <View style={s.radarCard}>
        <View style={s.radarRow}>
          <View style={s.radarPulse}>
            <Ionicons name="radio" size={20} color="#22C55E" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.radarTitle}>Activity Radar Active</Text>
            <Text style={s.radarSub}>
              Still at spot: {stationaryMinutes}m · Quest triggers in {minsLeft}
              m (or spawn manually below)
            </Text>
          </View>
        </View>
      </View>
    );
  }

  const subDone = quest.subCheckpointReached;
  const mainDone = quest.mainCheckpointReached;
  const stepsDone = quest.targetSteps === 0 || extraSteps >= quest.targetSteps;
  const moodDone = !quest.requireMoodCheck || moodChecked;

  const evaluatedChecklist: (QuestChecklistItem & {
    isDone: boolean;
    locked?: boolean;
    progressLabel?: string;
  })[] = (quest.checklist ?? []).map((item) => {
    if (item.kind === "sub_gps") {
      return {
        ...item,
        isDone: subDone,
        progressLabel: subDone ? "Completed ✓" : `${distToSub}m left`,
      };
    }
    if (item.kind === "main_gps") {
      return {
        ...item,
        isDone: mainDone,
        locked: !subDone,
        progressLabel: !subDone
          ? `Pass ${quest.subDistanceM}m first`
          : mainDone
            ? "Completed ✓"
            : `${distToMain}m left`,
      };
    }
    if (item.kind === "steps") {
      return {
        ...item,
        isDone: stepsDone,
        progressLabel: stepsDone
          ? "Completed ✓"
          : `${Math.min(extraSteps, quest.targetSteps)}/${quest.targetSteps}`,
      };
    }
    if (item.kind === "mood") {
      return {
        ...item,
        isDone: moodDone,
        progressLabel: moodDone ? "Completed ✓" : "Go to Mood",
      };
    }
    return {
      ...item,
      isDone: item.completed,
      progressLabel: item.completed ? "Completed ✓" : "Tap to check",
    };
  });

  const completedCount = evaluatedChecklist.filter((c) => c.isDone).length;
  const totalCount = evaluatedChecklist.length;
  const isCompleted = totalCount > 0 && completedCount === totalCount;
  const overallPct =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const minsRemaining = Math.max(
    0,
    Math.ceil((quest.expiresAt - Date.now()) / 60000),
  );

  return (
    <View style={[s.questCard, isCompleted && s.questCardDone]}>
      <View style={s.topRow}>
        <View style={[s.badge, isCompleted && { backgroundColor: "#DCFCE7" }]}>
          <Ionicons
            name={isCompleted ? "checkmark-circle" : "git-branch-outline"}
            size={14}
            color={isCompleted ? "#15803D" : "#B45309"}
          />
          <Text style={[s.badgeTxt, isCompleted && { color: "#15803D" }]}>
            {isCompleted
              ? "ALL CONDITIONS COMPLETED"
              : `2-STAGE ROUTE (${quest.subDistanceM}m → ${quest.targetDistanceM}m)`}
          </Text>
        </View>
        <View style={s.rewardPill}>
          <Text style={s.rewardTxt}>+{quest.rewardPoints} pts</Text>
        </View>
      </View>

      <Text style={s.title}>{quest.title}</Text>
      <Text style={s.desc}>{quest.description}</Text>

      <View style={s.progressHeader}>
        <Text style={s.progressLabel}>
          Sub-Conditions ({completedCount}/{totalCount} Done)
        </Text>
        <Text style={[s.progressPct, isCompleted && { color: "#16A34A" }]}>
          {overallPct}%
        </Text>
      </View>
      <View style={s.barBg}>
        <View
          style={[
            s.barFill,
            {
              width: `${overallPct}%`,
              backgroundColor: isCompleted ? "#22C55E" : "#F59E0B",
            },
          ]}
        />
      </View>

      <View style={s.checklistWrap}>
        {evaluatedChecklist.map((item) => {
          const isManual = item.kind === "manual";
          return (
            <TouchableOpacity
              key={item.id}
              activeOpacity={isManual ? 0.65 : 1}
              onPress={() => {
                if (isManual && onToggleChecklist) {
                  onToggleChecklist(item.id);
                }
              }}
              style={[
                s.checkRow,
                item.isDone
                  ? s.checkRowDone
                  : item.locked
                    ? s.checkRowLocked
                    : s.checkRowPending,
              ]}
            >
              {/* Dấu tích xanh lớn hiện ngay khi hoàn thành */}
              <View
                style={[
                  s.checkIconBox,
                  item.isDone
                    ? s.checkIconDone
                    : item.locked
                      ? s.checkIconLocked
                      : s.checkIconPending,
                ]}
              >
                <Ionicons
                  name={
                    item.isDone
                      ? "checkmark"
                      : item.locked
                        ? "lock-closed"
                        : "ellipse-outline"
                  }
                  size={15}
                  color={
                    item.isDone
                      ? "#FFFFFF"
                      : item.locked
                        ? "#9CA3AF"
                        : "#D97706"
                  }
                />
              </View>

              <Text
                style={[
                  s.checkText,
                  item.isDone && s.checkTextDone,
                  item.locked && { color: "#6B7280" },
                ]}
              >
                {item.label}
              </Text>

              {item.progressLabel && (
                <View
                  style={[
                    s.tagPill,
                    item.isDone
                      ? s.tagPillDone
                      : item.locked
                        ? s.tagPillLocked
                        : s.tagPillPending,
                  ]}
                >
                  <Text
                    style={[
                      s.tagTxt,
                      item.isDone
                        ? s.tagTxtDone
                        : item.locked
                          ? s.tagTxtLocked
                          : s.tagTxtPending,
                    ]}
                  >
                    {item.progressLabel}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={s.metaRow}>
        <Text style={s.metaTxt}>⏳ {minsRemaining}m left</Text>
        <Text
          style={[
            s.metaTxt,
            isCompleted && { color: "#15803D", fontWeight: "700" },
          ]}
        >
          {isCompleted
            ? "✅ Ready to claim reward!"
            : !subDone
              ? `Step 1: Head to ${quest.subDistanceM}m purple flag`
              : `Step 2: Continue to ${quest.targetDistanceM}m orange flag`}
        </Text>
      </View>

      <TouchableOpacity
        style={[s.claimBtn, !isCompleted && s.claimBtnDisabled]}
        disabled={!isCompleted || claiming}
        onPress={onClaim}
      >
        <Ionicons
          name={isCompleted ? "trophy" : "lock-closed-outline"}
          size={17}
          color="#fff"
        />
        <Text style={s.claimTxt}>
          {claiming
            ? "Claiming..."
            : isCompleted
              ? `Complete Quest & Claim +${quest.rewardPoints} pts`
              : `Finish ${totalCount - completedCount} more condition(s)`}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  idleCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#F3F4F6",
    borderRadius: 18,
    padding: 14,
    marginBottom: 16,
  },
  idleIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "#E5E7EB",
    justifyContent: "center",
    alignItems: "center",
  },
  idleTitle: { fontSize: 13, fontWeight: "700", color: "#374151" },
  idleSub: { fontSize: 11, color: "#6B7280", marginTop: 2, lineHeight: 16 },
  radarCard: {
    backgroundColor: "#F0FDF4",
    borderRadius: 18,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  radarRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  radarPulse: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "#DCFCE7",
    justifyContent: "center",
    alignItems: "center",
  },
  radarTitle: { fontSize: 13, fontWeight: "800", color: "#15803D" },
  radarSub: { fontSize: 11, color: "#166534", marginTop: 2 },
  questCard: {
    backgroundColor: "#FFFBEB",
    borderRadius: 22,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1.5,
    borderColor: "#FCD34D",
    elevation: 3,
    shadowColor: "#F59E0B",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
  },
  questCardDone: {
    backgroundColor: "#F0FDF4",
    borderColor: "#22C55E",
    shadowColor: "#22C55E",
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  badgeTxt: { fontSize: 10, fontWeight: "800", color: "#B45309" },
  rewardPill: {
    backgroundColor: "#22C55E",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  rewardTxt: { fontSize: 12, fontWeight: "800", color: "#fff" },
  title: { fontSize: 18, fontWeight: "900", color: "#111827" },
  desc: { fontSize: 12, color: "#4B5563", marginTop: 3, lineHeight: 17 },
  progressHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 12,
    marginBottom: 6,
  },
  progressLabel: { fontSize: 12, fontWeight: "700", color: "#374151" },
  progressPct: { fontSize: 12, fontWeight: "800", color: "#D97706" },
  barBg: {
    height: 8,
    backgroundColor: "#E5E7EB",
    borderRadius: 8,
    overflow: "hidden",
  },
  barFill: { height: "100%", borderRadius: 8 },
  checklistWrap: {
    marginTop: 12,
    gap: 8,
  },
  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1.2,
  },
  checkRowPending: {
    backgroundColor: "#FFFFFF",
    borderColor: "#FDE68A",
  },
  checkRowLocked: {
    backgroundColor: "#F9FAFB",
    borderColor: "#E5E7EB",
  },
  checkRowDone: {
    backgroundColor: "#DCFCE7",
    borderColor: "#22C55E",
  },
  checkIconBox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  checkIconDone: {
    backgroundColor: "#16A34A",
  },
  checkIconPending: {
    backgroundColor: "#FEF3C7",
  },
  checkIconLocked: {
    backgroundColor: "#E5E7EB",
  },
  checkText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: "600",
    color: "#1F2937",
  },
  checkTextDone: {
    color: "#14532D",
    fontWeight: "700",
  },
  tagPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  tagPillPending: { backgroundColor: "#FEF3C7" },
  tagPillLocked: { backgroundColor: "#E5E7EB" },
  tagPillDone: { backgroundColor: "#16A34A" },
  tagTxt: { fontSize: 10, fontWeight: "800" },
  tagTxtPending: { color: "#B45309" },
  tagTxtLocked: { color: "#6B7280" },
  tagTxtDone: { color: "#FFFFFF" },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 10,
    marginBottom: 12,
  },
  metaTxt: { fontSize: 11, fontWeight: "600", color: "#6B7280" },
  claimBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#22C55E",
    paddingVertical: 13,
    borderRadius: 14,
  },
  claimBtnDisabled: { backgroundColor: "#9CA3AF" },
  claimTxt: { color: "#fff", fontSize: 13, fontWeight: "800" },
});
