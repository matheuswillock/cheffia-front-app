import { toast } from "sonner"

export type NotifyAction = { label: string; onClick: () => void }
export type NotifyOptions = { id?: string | number; description?: string; action?: NotifyAction; duration?: number }
export type NotifyPromiseMessages<T> = {
  loading: string
  success: string | ((value: T) => string)
  error: string | ((reason: unknown) => string)
}

function toSonner({ action, ...rest }: NotifyOptions = {}) {
  return { ...rest, ...(action ? { action: { label: action.label, onClick: () => action.onClick() } } : {}) }
}

/** Single entry point for user feedback; components never import the toast primitive directly. */
export const notify = {
  success: (message: string, options?: NotifyOptions) => toast.success(message, toSonner(options)),
  error: (message: string, options?: NotifyOptions) => toast.error(message, toSonner(options)),
  info: (message: string, options?: NotifyOptions) => toast.info(message, toSonner(options)),
  dismiss: (id?: string | number) => toast.dismiss(id),
  /** Shows loading -> success/error and returns the original promise so callers keep their control flow. */
  promise<T>(promise: Promise<T>, messages: NotifyPromiseMessages<T>, options?: NotifyOptions): Promise<T> {
    toast.promise(promise, { ...messages, ...toSonner(options) })
    return promise
  },
}
