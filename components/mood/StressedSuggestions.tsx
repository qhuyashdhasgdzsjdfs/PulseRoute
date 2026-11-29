// components/mood/StressedSuggestions.tsx

import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef } from "react";
import {
  Animated,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

interface Suggestion {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
  color: string;
}

const SUGGESTIONS: Suggestion[] = [
  {
    icon: "leaf-outline",
    title: "Deep breathing",
    description:
      "4-7-8 Practice: Inhale for 4 seconds, hold for 7 seconds, exhale for 8 seconds..",
    color: "#22C55E",
  },
  {
    icon: "walk-outline",
    title: "Light walking",
    description:
      "Just 10 minutes of outdoor walking can significantly reduce cortisol levels.",
    color: "#3B82F6",
  },
  {
    icon: "musical-notes-outline",
    title: "Listen to relaxing music",
    description:
      "Relaxing music with a slow tempo (~60 BPM) can help calm the mind quickly.",
    color: "#A855F7",
  },
  {
    icon: "journal-outline",
    title: "Write down your feelings",
    description:
      "Write down 3 things you're worried about — review and assess their realism.",
    color: "#F59E0B",
  },
  {
    icon: "water-outline",
    title: "Drink water",
    description:
      "Dehydration can increase feelings of anxiety. Drink a glass of water right now.",
    color: "#06B6D4",
  },
];

interface Props {
  onDismiss?: () => void;
}

export default function StressedSuggestions({ onDismiss }: Props) {
  const slideAnim = useRef(new Animated.Value(40)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 380,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 380,
        useNativeDriver: true,
      }),
    ]).start();
  }, []);

  return (
    <Animated.View
      style={[
        styles.container,
        { transform: [{ translateY: slideAnim }], opacity: opacityAnim },
      ]}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.headerEmoji}>💛</Text>
          <View>
            <Text style={styles.headerTitle}>Are you feeling stressed?</Text>
            <Text style={styles.headerSubtitle}>
              Try one of the suggestions below
            </Text>
          </View>
        </View>
        {onDismiss && (
          <TouchableOpacity onPress={onDismiss} style={styles.dismissBtn}>
            <Ionicons name="close" size={18} color="#9CA3AF" />
          </TouchableOpacity>
        )}
      </View>

      {/* Suggestion cards */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {SUGGESTIONS.map((s, idx) => (
          <View key={idx} style={styles.card}>
            <View
              style={[styles.iconWrap, { backgroundColor: s.color + "20" }]}
            >
              <Ionicons name={s.icon} size={22} color={s.color} />
            </View>
            <Text style={styles.cardTitle}>{s.title}</Text>
            <Text style={styles.cardDesc}>{s.description}</Text>
          </View>
        ))}
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "#FFF7ED",
    borderRadius: 16,
    padding: 16,
    marginTop: 16,
    borderWidth: 1,
    borderColor: "#FED7AA",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 14,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  headerEmoji: {
    fontSize: 28,
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#92400E",
  },
  headerSubtitle: {
    fontSize: 12,
    color: "#B45309",
    marginTop: 2,
  },
  dismissBtn: {
    padding: 4,
  },
  scrollContent: {
    gap: 10,
    paddingRight: 8,
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 14,
    width: 160,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 10,
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#1F2937",
    marginBottom: 4,
  },
  cardDesc: {
    fontSize: 11,
    color: "#6B7280",
    lineHeight: 16,
  },
});
