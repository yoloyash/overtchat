import {
  IMAGE_SIZES,
  IMAGE_QUALITIES,
  type ImageGenerationOptions,
  type ImageModelOption,
} from "@overtchat/shared";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import { useTheme } from "@/lib/theme";

export function ImageOptions({
  value,
  models = [],
  model,
  onModel,
  onChange,
  onClose,
}: {
  value: ImageGenerationOptions;
  /** The image models to pick between; they are offered when there are several. */
  models?: readonly ImageModelOption[];
  /** The model this chat creates with, whose size and quality apply. */
  model?: ImageModelOption;
  onModel?: (modelId: string) => void;
  onChange: (value: ImageGenerationOptions) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const configuredSize = model?.configuredSize;
  const supportsQuality = model?.supportsQuality !== false;
  const pickModel = models.length > 1 && model && onModel ? onModel : undefined;
  return (
    <View
      style={{
        gap: 8,
        padding: 10,
        backgroundColor: colors.muted,
        borderRadius: 12,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          gap: 8,
          justifyContent: "space-between",
        }}
      >
        <Text style={{ color: colors.foreground, flex: 1 }}>
          {model?.label && !pickModel
            ? t("chat.image.createTitleWithModel", { model: model.label })
            : t("chat.composer.createImage")}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("chat.image.removeRequest")}
          onPress={onClose}
          hitSlop={12}
        >
          <Text style={{ color: colors.primary }}>{t("common.actions.close")}</Text>
        </Pressable>
      </View>
      {pickModel && (
        <>
          <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>
            {t("chat.image.modelAria")}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {models.map((option) => (
              <Pressable
                key={option.id}
                accessibilityRole="button"
                accessibilityLabel={t("chat.mobile.image.modelOption", { model: option.label })}
                accessibilityState={{ selected: option.id === model?.id }}
                onPress={() => pickModel(option.id)}
                style={{
                  padding: 8,
                  borderRadius: 8,
                  backgroundColor:
                    option.id === model?.id ? colors.accent : colors.background,
                }}
              >
                <Text style={{ color: colors.foreground }}>{option.label}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      {configuredSize ? (
        <Text style={{ color: colors.mutedForeground }}>
          {t("chat.image.sizeConfigured", {
            size:
              configuredSize === "auto"
                ? t("chat.image.backendDefault")
                : configuredSize,
          })}
        </Text>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {IMAGE_SIZES.map((size) => (
            <Pressable
              key={size}
              accessibilityRole="button"
              accessibilityLabel={t("chat.mobile.image.sizeOption", { size: t(`chat.image.sizes.${size}`) })}
              accessibilityState={{ selected: value.size === size }}
              onPress={() => onChange({ ...value, size })}
              style={{
                padding: 8,
                borderRadius: 8,
                backgroundColor:
                  value.size === size ? colors.accent : colors.background,
              }}
            >
              <Text style={{ color: colors.foreground }}>
                {t(`chat.image.sizes.${size}`)}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      {supportsQuality && (
        <>
          <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>
            {t("chat.image.qualityLabel")}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {IMAGE_QUALITIES.map((quality) => (
              <Pressable
                key={quality}
                accessibilityRole="button"
                accessibilityLabel={t("chat.mobile.image.qualityOption", { quality: t(`chat.image.qualities.${quality}`) })}
                accessibilityState={{ selected: value.quality === quality }}
                onPress={() => onChange({ ...value, quality })}
                style={{
                  padding: 8,
                  borderRadius: 8,
                  backgroundColor:
                    value.quality === quality
                      ? colors.accent
                      : colors.background,
                }}
              >
                <Text style={{ color: colors.foreground }}>{t(`chat.image.qualities.${quality}`)}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
    </View>
  );
}
