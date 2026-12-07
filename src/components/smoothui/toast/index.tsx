"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"

// Adapted from SmoothUI Toast (MIT): https://smoothui.dev/docs/primitives/toast
// Colors, radius and typography come from Cheffia tokens (DESIGN.md), not the demo.
// Motion is disabled by the `prefers-reduced-motion` rule in globals.css (.cheffia-toaster).
export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      position="top-center"
      closeButton
      visibleToasts={3}
      className="cheffia-toaster"
      toastOptions={{
        duration: 6000,
        classNames: {
          toast:
            "group !rounded-md !border !border-border-default !bg-background-default !font-inter !text-sm !text-foreground-default !shadow-lg",
          title: "!font-medium",
          description: "!text-foreground-default/70",
          actionButton: "!bg-primary !text-primary-foreground !font-semibold",
          cancelButton: "!bg-background-card !text-foreground-default",
          closeButton: "!border-border-default !bg-background-default !text-foreground-default",
          error: "!border-destructive",
          success: "!border-primary",
        },
      }}
      {...props}
    />
  )
}

export default Toaster
