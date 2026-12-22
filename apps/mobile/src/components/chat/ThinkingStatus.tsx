import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, Animated, StyleSheet, Text, View } from "react-native";
import Svg, { Defs, G, Path, RadialGradient, Stop } from "react-native-svg";
import {
  BLOB_VIEW_BOX,
  SETTLED_THINKING_STAR,
  blobFrame,
  decodeText,
  thinkingStarAt,
  thinkingVerbAt,
  type BlobMotion,
} from "@overtchat/shared/thinking-style";
import { useTheme } from "@/lib/theme";

/**
 * Building blocks of the thinking styles. Each one keeps its own clock, so
 * only the glyph or label redraws on a frame, never the reply around it.
 */

/** Whether the system asks for less motion; styles then hold still. */
export function useReduceMotion(): boolean {
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    if (!AccessibilityInfo?.isReduceMotionEnabled) return;
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduceMotion(Boolean(enabled));
      })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener?.(
      "reduceMotionChanged",
      (enabled) => setReduceMotion(Boolean(enabled)),
    );
    return () => {
      mounted = false;
      subscription?.remove();
    };
  }, []);
  return reduceMotion;
}

/**
 * Milliseconds since `since`, refreshed every `intervalMs` while `running`.
 * Stops at its last value when `running` turns false.
 */
function useClock(since: number, intervalMs: number, running: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs, running]);
  return Math.max(0, now - since);
}

/** The star in front of the wordplay verbs; it grows and shrinks while live. */
export function ThinkingStar({ active }: { active: boolean }) {
  const { colors } = useTheme();
  const reduceMotion = useReduceMotion();
  const [startedAt] = useState(Date.now);
  const live = active && !reduceMotion;
  const elapsed = useClock(startedAt, 125, live);
  return (
    <View style={styles.icon}>
      <Text
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.star, { color: colors.ring }]}
      >
        {live ? thinkingStarAt(elapsed) : SETTLED_THINKING_STAR}
      </Text>
    </View>
  );
}

/** A verb that takes turns with the next every couple of seconds. */
export function ThinkingVerb({ seed, style }: { seed: number; style: object }) {
  const { t } = useTranslation();
  const reduceMotion = useReduceMotion();
  const [startedAt] = useState(Date.now);
  const elapsed = useClock(startedAt, 250, true);
  const verb = thinkingVerbAt(elapsed, seed);
  const [opacity] = useState(() => new Animated.Value(1));
  const first = useRef(true);
  useEffect(() => {
    if (first.current || reduceMotion) {
      first.current = false;
      return;
    }
    opacity.setValue(0);
    Animated.timing(opacity, { toValue: 1, duration: 250, useNativeDriver: true }).start();
  }, [verb, opacity, reduceMotion]);
  return (
    <Animated.View style={[styles.labelWrap, { opacity }]}>
      <Text numberOfLines={1} style={style}>
        {t(`chat.activity.verbs.${verb}.active`)}
      </Text>
    </Animated.View>
  );
}

/** A soft shape in the accent colour that keeps changing form. */
export function ThinkingBlob({ motion }: { motion: BlobMotion }) {
  const { colors } = useTheme();
  const reduceMotion = useReduceMotion();
  const [startedAt] = useState(Date.now);
  const [id] = useState(() => `blob-${Math.random().toString(36).slice(2)}`);
  const elapsed = useClock(startedAt, 33, !reduceMotion);
  const frame = blobFrame(reduceMotion ? 0 : elapsed / 1000, motion);
  return (
    <View
      style={styles.blob}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={18} height={18} viewBox={BLOB_VIEW_BOX}>
        <Defs>
          <RadialGradient id={id} cx="35%" cy="30%" r="90%">
            <Stop offset="0" stopColor={colors.ring} stopOpacity={0.55} />
            <Stop offset="1" stopColor={colors.ring} stopOpacity={1} />
          </RadialGradient>
        </Defs>
        <G rotation={frame.rotate} scale={frame.scale}>
          <Path d={frame.path} fill={`url(#${id})`} />
        </G>
      </Svg>
    </View>
  );
}

/**
 * A live label as random characters that lock into place, from the left. It
 * starts over whenever the text changes, and a character flickers now and
 * then while the run goes on.
 */
export function DecodedLabel({ text, style }: { text: string; style: object }) {
  return <Decoding key={text} text={text} style={style} />;
}

function Decoding({ text, style }: { text: string; style: object }) {
  const { colors, fonts } = useTheme();
  const reduceMotion = useReduceMotion();
  const [since] = useState(Date.now);
  const elapsed = useClock(since, 45, !reduceMotion);
  const runs = reduceMotion
    ? [{ text, scrambled: false }]
    : decodeText(text, elapsed);
  return (
    <View style={styles.labelWrap}>
      <Text
        numberOfLines={1}
        accessibilityLabel={text}
        style={[style, styles.decoded, { fontFamily: fonts.mono }]}
      >
        {runs.map((run, index) =>
          run.scrambled ? (
            <Text key={index} style={{ color: colors.ring }}>
              {run.text}
            </Text>
          ) : (
            run.text
          ),
        )}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { width: 16, height: 16, alignItems: "center", justifyContent: "center" },
  star: { fontSize: 15, lineHeight: 16 },
  blob: { width: 16, height: 16, alignItems: "center", justifyContent: "center" },
  labelWrap: { flexShrink: 1 },
  decoded: { fontSize: 12.5, letterSpacing: 0.2 },
});
