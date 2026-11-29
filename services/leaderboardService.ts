// services/leaderboardService.ts
import { getApp } from "firebase/app";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  setDoc,
  where,
} from "firebase/firestore";

export interface LeaderboardEntry {
  userId: string;
  displayName: string;
  steps: number;
  bonusPoints: number;
  totalScore: number;
  date: string;
  updatedAt: number;
}

function todayStr() {
  return new Date().toISOString().split("T")[0];
}

export async function saveLeaderboardEntry(
  userId: string,
  displayName: string,
  steps: number,
): Promise<void> {
  if (!userId || userId === "guest") return;

  const db = getFirestore(getApp());
  const today = todayStr();
  const docRef = doc(db, "leaderboard", `${userId}_${today}`);
  const snap = await getDoc(docRef);

  const prev = snap.exists() ? snap.data() : {};
  const bonusPoints = prev.bonusPoints ?? 0;
  const bestSteps = Math.max(prev.steps ?? 0, steps);
  const totalScore = bestSteps + bonusPoints;

  await setDoc(
    docRef,
    {
      userId,
      displayName,
      steps: bestSteps,
      bonusPoints,
      totalScore,
      date: today,
      updatedAt: Date.now(),
    },
    { merge: true },
  );
}

export async function getTodayLeaderboard(): Promise<LeaderboardEntry[]> {
  const db = getFirestore(getApp());
  const today = todayStr();

  // Chỉ dùng 1 điều kiện where() để không cần tạo Composite Index trên Firebase
  const q = query(collection(db, "leaderboard"), where("date", "==", today));
  const snap = await getDocs(q);

  const list: LeaderboardEntry[] = snap.docs.map((d) => {
    const data = d.data() as any;
    const steps = data.steps ?? 0;
    const bonusPoints = data.bonusPoints ?? 0;
    return {
      userId: data.userId ?? d.id,
      displayName: data.displayName ?? "Anonymous",
      steps,
      bonusPoints,
      totalScore: data.totalScore ?? steps + bonusPoints,
      date: data.date ?? today,
      updatedAt: data.updatedAt ?? 0,
    };
  });

  // Sắp xếp điểm cao nhất lên đầu
  return list.sort((a, b) => b.totalScore - a.totalScore);
}
