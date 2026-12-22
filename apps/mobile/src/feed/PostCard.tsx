import { useRef, useState } from "react";
import { Animated, Image, View } from "react-native";

import type { components } from "@voyagami/api-client";
import { formatDate } from "@voyagami/locale";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Avatar, Card, IconButton, Text } from "@/ui";
import { Icon } from "@/ui/icons";

export type Post = components["schemas"]["Post"];

/** One shared travel log: photos to swipe through, the words, and who, where and when. */
export function PostCard({
  post,
  locale,
  onMore,
}: {
  post: Post;
  locale: string;
  onMore: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const scrolled = useRef(new Animated.Value(0)).current;
  const name = post.authorName || t("feed.someone");
  return (
    <Card style={{ padding: 0, overflow: "hidden" }}>
      <View
        style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14 }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        <Avatar seed={post.avatarSeed} />
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">{name}</Text>
          <Text variant="caption">
            {[post.place, formatDate(new Date(post.publishedAt), locale)]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </View>
        <IconButton accessibilityLabel={t("feed.more", { name })} onPress={onMore}>
          <Icon name="more" color={colors.ink} />
        </IconButton>
      </View>
      {post.photos.length > 0 ? (
        <Animated.ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrolled } } }], {
            useNativeDriver: true,
          })}
        >
          {post.photos.map((uri, i) => (
            <Image
              key={uri}
              source={{ uri }}
              accessible
              accessibilityRole="image"
              accessibilityLabel={t("feed.photo", { n: i + 1, total: post.photos.length, name })}
              accessibilityIgnoresInvertColors
              style={{ width, aspectRatio: 4 / 3, backgroundColor: colors.matcha }}
            />
          ))}
        </Animated.ScrollView>
      ) : null}
      {post.photos.length > 1 && width > 0 ? (
        <Dots count={post.photos.length} page={Animated.divide(scrolled, width)} />
      ) : null}
      {post.text ? <Text style={{ padding: 14 }}>{post.text}</Text> : null}
    </Card>
  );
}

/**
 * One dot per photo. The dot of the photo in view is bigger and indigo, and follows the finger.
 * Hidden from screen readers, because each photo already says "Photo 1 of 2".
 */
function Dots({ count, page }: { count: number; page: Animated.AnimatedInterpolation<number> }) {
  const { colors } = useTheme();
  return (
    <View
      testID="photo-dots"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: "row", justifyContent: "center", gap: 6, paddingTop: 12 }}
    >
      {Array.from({ length: count }, (_, i) => {
        const near = (from: number, to: number) =>
          page.interpolate({
            inputRange: [i - 1, i, i + 1],
            outputRange: [from, to, from],
            extrapolate: "clamp",
          });
        const dot = { width: 8, height: 8, borderRadius: 4 };
        return (
          <Animated.View key={i} style={{ transform: [{ scale: near(0.75, 1) }] }}>
            <View style={[dot, { backgroundColor: colors.muted, opacity: 0.7 }]} />
            <Animated.View
              style={[
                dot,
                { position: "absolute", backgroundColor: colors.indigo, opacity: near(0, 1) },
              ]}
            />
          </Animated.View>
        );
      })}
    </View>
  );
}
