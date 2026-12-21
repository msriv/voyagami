import { useState } from "react";
import { Image, ScrollView, View } from "react-native";

import type { components } from "@voyagami/api-client";
import { formatDate } from "@voyagami/locale";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Card, IconButton, Text } from "@/ui";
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
  const { colors, radius } = useTheme();
  const [width, setWidth] = useState(0);
  const name = post.authorName || t("feed.someone");
  return (
    <Card style={{ padding: 0, overflow: "hidden" }}>
      <View
        style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14 }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            width: 40,
            height: 40,
            borderRadius: radius.pill,
            backgroundColor: colors.indigo,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text variant="bodyStrong" color="white">
            {name.slice(0, 1).toUpperCase()}
          </Text>
        </View>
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
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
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
        </ScrollView>
      ) : null}
      {post.photos.length > 1 ? (
        <Text variant="caption" style={{ paddingHorizontal: 14, paddingTop: 8 }}>
          {t("feed.swipe", { count: post.photos.length })}
        </Text>
      ) : null}
      {post.text ? <Text style={{ padding: 14 }}>{post.text}</Text> : null}
    </Card>
  );
}
