import { useEffect, useState } from "react";
import { Animated, View } from "react-native";
import { colors } from "../theme";

const BARS = [0.55, 0.85, 1, 0.85, 0.55];
const STEP_MS = 120;

/**
 * Who has the floor. It pulses while the tutor speaks; otherwise it follows
 * `heard`, the service's own score that it is hearing a voice, so moving bars
 * mean the learner's words are arriving. (The SDK's native volume events do
 * not reach JavaScript in this build.)
 */
export function VoiceMeter({
  speaking,
  heard,
}: {
  speaking: boolean;
  heard: () => number;
}) {
  const [value] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let step = 0;
    const timer = setInterval(() => {
      step += 1;
      const toValue = speaking
        ? 0.5 + 0.35 * Math.sin(step * 1.1) * Math.sin(step * 0.37)
        : Math.min(1, Math.max(0, heard()));
      Animated.timing(value, {
        toValue,
        duration: STEP_MS,
        useNativeDriver: true,
      }).start();
    }, STEP_MS);
    return () => clearInterval(timer);
  }, [speaking, heard, value]);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: "row", alignItems: "center", gap: 3, height: 20 }}
    >
      {BARS.map((peak, index) => (
        <Animated.View
          key={index}
          style={{
            width: 3,
            height: 20,
            borderRadius: 2,
            backgroundColor: speaking ? colors.accent : colors.text,
            transform: [
              {
                scaleY: value.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.18, peak],
                }),
              },
            ],
          }}
        />
      ))}
    </View>
  );
}
