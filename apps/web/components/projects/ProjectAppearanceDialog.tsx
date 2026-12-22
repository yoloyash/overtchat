"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useTranslation } from "react-i18next";
import { resolveProjectAppearance } from "@overtchat/shared";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/errors";
import { motionClasses } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { type ProjectListItem, useUpdateProject } from "@/lib/queries/projects";
import {
  ProjectAppearancePicker,
  useProjectAppearanceDraft,
} from "./ProjectAppearancePicker";
import { ProjectIcon } from "./ProjectIcon";

/** Changes a project's icon and color. */
export function ProjectAppearanceDialog({
  project,
  open,
  onOpenChange,
}: {
  project: ProjectListItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop
          className={cn("fixed inset-0 z-40 bg-black/40", motionClasses.overlay)}
        />
        <Dialog.Popup
          className={cn(
            "fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border bg-card p-6 text-card-foreground shadow-lg outline-none",
            motionClasses.dialog,
          )}
        >
          <Dialog.Title className="text-lg font-semibold tracking-tight">
            {t("projects.appearance.editTitle")}
          </Dialog.Title>
          {/* Mounted while open, so each opening starts from the saved look. */}
          <AppearanceForm project={project} onClose={() => onOpenChange(false)} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function AppearanceForm({
  project,
  onClose,
}: {
  project: ProjectListItem;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const updateMut = useUpdateProject(project.id);
  const appearance = useProjectAppearanceDraft(
    project.name,
    resolveProjectAppearance(project),
  );

  function save(e: React.FormEvent) {
    e.preventDefault();
    updateMut.mutate(
      { icon: appearance.value.icon, color: appearance.value.color },
      {
        onSuccess: onClose,
        onError: (err) => {
          toast.error({
            title: t("projects.appearance.saveError"),
            description: getErrorMessage(err, t("common.errors.requestFailed")),
          });
        },
      },
    );
  }

  return (
    <form onSubmit={save} className="mt-5 space-y-4">
      <div className="flex min-w-0 items-center gap-3">
        <ProjectIcon project={{ id: project.id, ...appearance.value }} size="lg" />
        <span className="truncate font-medium">{project.name}</span>
      </div>
      <ProjectAppearancePicker
        name={project.name}
        value={appearance.value}
        onChange={appearance.pick}
        onAutomatic={appearance.custom ? appearance.reset : undefined}
      />
      <div className="flex items-center justify-end gap-2 border-t pt-4">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          {t("common.actions.cancel")}
        </Button>
        <Button type="submit" size="sm" disabled={updateMut.isPending}>
          {updateMut.isPending ? t("common.states.saving") : t("common.actions.save")}
        </Button>
      </div>
    </form>
  );
}
