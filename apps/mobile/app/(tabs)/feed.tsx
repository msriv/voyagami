import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@/auth";
import { PostCard, type Post } from "@/feed/PostCard";
import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { Button, Card, Fab, FAB_SPACE, ListGroup, ListRow, Scene, Sheet, Text } from "@/ui";
import { Icon } from "@/ui/icons";

const reasons = ["nudity", "violence", "hate", "spam", "private", "other"] as const;

/** Travel logs shared by everyone who uses the app, newest first. */
export default function FeedScreen() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const { api } = useAuth();
  const { locale } = useProfile();
  const router = useRouter();
  const [posts, setPosts] = useState<Post[] | undefined>();
  const [cursor, setCursor] = useState<string | undefined>();
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState<Post | undefined>();
  const [step, setStep] = useState<"menu" | "report" | "delete">("menu");
  const [note, setNote] = useState<string | undefined>();
  const loadingMore = useRef(false);

  const load = useCallback(async () => {
    try {
      const page = await api.unwrap(api.GET("/v1/posts"));
      setPosts(page.posts);
      setCursor(page.nextCursor);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [api]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function loadMore() {
    if (!cursor || loadingMore.current) return;
    loadingMore.current = true;
    try {
      const page = await api.unwrap(api.GET("/v1/posts", { params: { query: { cursor } } }));
      setPosts((p = []) => [...p, ...page.posts.filter((n) => !p.some((o) => o.id === n.id))]);
      setCursor(page.nextCursor);
    } catch {
      // Scrolling again tries again.
    } finally {
      loadingMore.current = false;
    }
  }

  const close = () => setOpen(undefined);

  /** Does something to the open post, then takes what it affects off the screen. */
  async function act(run: () => Promise<unknown>, done: string, gone: (p: Post) => boolean) {
    try {
      await run();
      setPosts((p) => p?.filter((x) => !gone(x)));
      setNote(done);
    } catch {
      setNote(t("feed.actionError"));
    }
    close();
  }

  const path = open ? { params: { path: { postId: open.id } } } : undefined;
  const isOpen = (p: Post) => p.id === open?.id;

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: colors.washi }}
      accessibilityLabel={t("tabs.feed")}
    >
      <FlatList
        data={posts ?? []}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ padding: 20, paddingBottom: FAB_SPACE, gap: 16 }}
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              setNote(undefined);
              void load().finally(() => setRefreshing(false));
            }}
          />
        }
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            <Text variant="display" heading>
              {t("feed.title")}
            </Text>
            <Text color="muted">{t("feed.intro")}</Text>
            <View style={{ marginHorizontal: -20 }}>
              <Scene name="balloon" />
            </View>
            {note ? <Text accessibilityLiveRegion="polite">{note}</Text> : null}
            {failed ? (
              <Card style={{ gap: 8 }}>
                <Text accessibilityLiveRegion="polite">{t("feed.loadError")}</Text>
                <Button label={t("feed.retry")} variant="secondary" onPress={() => void load()} />
              </Card>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          posts ? (
            <View
              style={{
                borderRadius: radius.card,
                overflow: "hidden",
                backgroundColor: colors.surface,
              }}
            >
              <Scene name="memories" height={140} ground={colors.surface} />
              <View style={{ padding: 20, paddingTop: 8, gap: 6 }}>
                <Text variant="title" heading>
                  {t("feed.emptyTitle")}
                </Text>
                <Text color="muted">{t("feed.emptyBody")}</Text>
              </View>
            </View>
          ) : failed ? undefined : (
            <Text color="muted">{t("feed.loading")}</Text>
          )
        }
        renderItem={({ item }) => (
          <PostCard
            post={item}
            locale={locale}
            onMore={() => {
              setStep("menu");
              setNote(undefined);
              setOpen(item);
            }}
          />
        )}
      />
      <Fab label={t("feed.share")} icon="camera" onPress={() => router.push("/share")} />
      <Sheet
        visible={open !== undefined}
        onClose={close}
        title={t(step === "report" ? "feed.reportTitle" : "feed.menuTitle")}
        closeLabel={t("feed.close")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        {!open || !path ? null : open.mine ? (
          <>
            {step === "delete" ? <Text>{t("feed.deleteConfirm")}</Text> : null}
            <ListGroup>
              <ListRow
                label={t(step === "delete" ? "feed.deleteYes" : "feed.delete")}
                icon="trash"
                tint={colors.gold}
                onPress={() =>
                  step === "delete"
                    ? void act(
                        () => api.unwrap(api.DELETE("/v1/posts/{postId}", path)),
                        t("feed.deleted"),
                        isOpen,
                      )
                    : setStep("delete")
                }
              />
            </ListGroup>
          </>
        ) : step === "report" ? (
          <>
            <Text color="muted">{t("feed.reportBody")}</Text>
            <ListGroup>
              {reasons.map((reason) => (
                <ListRow
                  key={reason}
                  label={t(`feed.reasons.${reason}`)}
                  icon="flag"
                  tint={colors.gold}
                  onPress={() =>
                    void act(
                      () =>
                        api.unwrap(
                          api.POST("/v1/posts/{postId}/report", { ...path, body: { reason } }),
                        ),
                      t("feed.reported"),
                      isOpen,
                    )
                  }
                />
              ))}
            </ListGroup>
          </>
        ) : (
          <ListGroup>
            <ListRow
              label={t("feed.report")}
              icon="flag"
              tint={colors.gold}
              onPress={() => setStep("report")}
            />
            <ListRow
              label={t("feed.block", { name: open.authorName || t("feed.thisPerson") })}
              detail={t("feed.blockHint")}
              icon="block"
              accessibilityLabel={t("feed.block", {
                name: open.authorName || t("feed.thisPerson"),
              })}
              onPress={() =>
                void act(
                  () => api.unwrap(api.POST("/v1/posts/{postId}/block", path)),
                  t("feed.blocked"),
                  isOpen,
                ).then(load)
              }
            />
          </ListGroup>
        )}
      </Sheet>
    </SafeAreaView>
  );
}
