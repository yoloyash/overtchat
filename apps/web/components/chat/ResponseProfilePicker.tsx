"use client";

import { Menu } from "@base-ui/react/menu";
import { useTranslation } from "react-i18next";
import {
  AlignLeft,
  Check,
  ChevronDown,
  Code2,
  LayoutDashboard,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CHAT_RESPONSE_PROFILES,
  type ChatResponseProfile,
} from "@/lib/chat/response-style";
import { motionClasses } from "@/lib/motion";
import { cn } from "@/lib/utils";

const PROFILE_ICONS = {
  auto: Sparkles,
  brief: AlignLeft,
  technical: Code2,
  visual: LayoutDashboard,
} as const;

export function ResponseProfilePicker({
  value,
  onChange,
  disabled = false,
}: {
  value: ChatResponseProfile;
  onChange: (profile: ChatResponseProfile) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const CurrentIcon = PROFILE_ICONS[value];

  return (
    <Menu.Root>
      <Menu.Trigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            className="h-8 shrink-0 gap-1.5 rounded-full px-2.5 text-muted-foreground hover:text-foreground max-md:size-10 max-md:justify-center max-md:px-0"
            aria-label={t("chat.composer.responseProfile.trigger", {
              profile: t(`chat.composer.responseProfile.profiles.${value}.label`),
            })}
            title={disabled ? t("chat.composer.responseProfile.voiceUnavailable") : undefined}
          />
        }
      >
        <CurrentIcon className="size-4 shrink-0" />
        <span className="text-xs font-medium text-foreground max-md:hidden">
          {t(`chat.composer.responseProfile.profiles.${value}.label`)}
        </span>
        <ChevronDown className="size-3.5 shrink-0 max-md:hidden" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="start" sideOffset={8}>
          <Menu.Popup
            aria-label={t("chat.composer.responseProfile.title")}
            className={cn(
              "z-50 w-[min(21rem,calc(100vw-2rem))] rounded-xl border bg-popover p-1.5 text-sm text-popover-foreground shadow-md outline-none",
              motionClasses.popup,
            )}
          >
            <Menu.RadioGroup
              value={value}
              onValueChange={(next) => onChange(next as ChatResponseProfile)}
            >
              {/* A group label reads its group's context; outside one it throws. */}
              <Menu.GroupLabel className="px-2.5 pt-1.5 pb-2 text-xs font-medium text-muted-foreground">
                {t("chat.composer.responseProfile.title")}
              </Menu.GroupLabel>
              {CHAT_RESPONSE_PROFILES.map((profile) => {
                const Icon = PROFILE_ICONS[profile];
                return (
                  <Menu.RadioItem
                    key={profile}
                    value={profile}
                    closeOnClick
                    className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 outline-none motion-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
                  >
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">
                        {t(`chat.composer.responseProfile.profiles.${profile}.label`)}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {t(`chat.composer.responseProfile.profiles.${profile}.description`)}
                      </span>
                    </span>
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      <Menu.RadioItemIndicator>
                        <Check className="size-3.5" />
                      </Menu.RadioItemIndicator>
                    </span>
                  </Menu.RadioItem>
                );
              })}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
