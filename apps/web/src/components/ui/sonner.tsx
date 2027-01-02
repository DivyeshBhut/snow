import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  InfoIcon,
  Loader2Icon,
  XCircleIcon,
  XIcon,
} from "lucide-react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="system"
      position="bottom-center"
      expand={false}
      visibleToasts={3}
      gap={8}
      offset={20}
      duration={3200}
      closeButton
      className="toaster group utility-toaster app-no-drag"
      icons={{
        success: (
          <CheckCircle2Icon className="size-4 text-emerald-600 dark:text-emerald-400" />
        ),
        info: (
          <InfoIcon className="size-4 text-[#4f72b5] dark:text-[#9eb7e5]" />
        ),
        warning: (
          <AlertTriangleIcon className="size-4 text-amber-600 dark:text-amber-400" />
        ),
        error: <XCircleIcon className="size-4 text-red-500 dark:text-red-400" />,
        loading: (
          <Loader2Icon className="size-4 animate-spin text-muted-foreground" />
        ),
        close: <XIcon className="size-3.5" />,
      }}
      toastOptions={{
        classNames: {
          toast: "utility-toast",
          title: "utility-toast-title",
          description: "utility-toast-description",
          actionButton: "utility-toast-action",
          cancelButton: "utility-toast-cancel",
          closeButton: "utility-toast-close",
        },
      }}
      style={
        {
          "--normal-bg": "color-mix(in srgb, var(--popover) 95%, transparent)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "12px",
        } as React.CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };
