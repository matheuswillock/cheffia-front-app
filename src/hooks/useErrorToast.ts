"use client"

import { useEffect } from "react"
import { notify } from "@/lib/toast"

/** Surfaces a component-level error message as an error toast whenever it changes to a non-empty value. */
export function useErrorToast(error: string | null | undefined) {
  useEffect(() => {
    if (error) notify.error(error, { id: error })
  }, [error])
}
