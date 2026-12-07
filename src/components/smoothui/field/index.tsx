"use client";

import {
  cloneElement,
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  type HTMLAttributes,
  type LabelHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import {
  DURATION_INSTANT,
  SPRING_DEFAULT,
  SPRING_SNAPPY,
} from "@/components/smoothui/lib/animation";

export type FieldOrientation = "vertical" | "horizontal";

export interface FieldProps extends HTMLAttributes<HTMLDivElement> {
  /** Marks the field as invalid and propagates aria-invalid to FieldControl. */
  invalid?: boolean;
  /** Marks the field as disabled. */
  disabled?: boolean;
  /** Layout orientation of label and control. */
  orientation?: FieldOrientation;
  /** Optional explicit control id; defaults to a stable React useId(). */
  controlId?: string;
}

interface FieldContextValue {
  controlId: string;
  descriptionId: string;
  errorId: string;
  invalid: boolean;
  disabled: boolean;
  hasDescription: boolean;
  hasError: boolean;
  setHasDescription: (present: boolean) => void;
  setHasError: (present: boolean) => void;
}

const FieldContext = createContext<FieldContextValue | null>(null);

export function useFieldContext(): FieldContextValue {
  const ctx = useContext(FieldContext);
  if (!ctx) {
    throw new Error("Field subcomponents must be used inside <Field>");
  }
  return ctx;
}

export function FieldGroup({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex w-full flex-col gap-5", className)}
      data-slot="field-group"
      {...props}
    >
      {children}
    </div>
  );
}

export function Field({
  invalid = false,
  disabled = false,
  orientation = "vertical",
  controlId: explicitControlId,
  className,
  children,
  ...props
}: FieldProps) {
  const generatedId = useId();
  const controlId = explicitControlId ?? `${generatedId}-control`;
  const descriptionId = `${generatedId}-description`;
  const errorId = `${generatedId}-error`;
  const [hasDescription, setHasDescription] = useState(false);
  const [hasError, setHasError] = useState(false);

  const value = useMemo<FieldContextValue>(
    () => ({
      controlId,
      descriptionId,
      errorId,
      invalid,
      disabled,
      hasDescription,
      hasError,
      setHasDescription,
      setHasError,
    }),
    [controlId, descriptionId, errorId, invalid, disabled, hasDescription, hasError]
  );

  return (
    <FieldContext.Provider value={value}>
      <div
        role="group"
        data-slot="field"
        data-invalid={invalid ? "true" : undefined}
        data-disabled={disabled ? "true" : undefined}
        data-orientation={orientation}
        className={cn(
          "flex w-full gap-2",
          orientation === "horizontal" ? "flex-row items-center justify-between" : "flex-col",
          disabled && "opacity-60",
          className
        )}
        {...props}
      >
        {children}
      </div>
    </FieldContext.Provider>
  );
}

export type FieldLabelProps = LabelHTMLAttributes<HTMLLabelElement>;

export function FieldLabel({ className, children, htmlFor, ...props }: FieldLabelProps) {
  const { controlId, invalid } = useFieldContext();

  return (
    <label
      data-slot="field-label"
      htmlFor={htmlFor ?? controlId}
      className={cn(
        "font-inter text-sm font-medium leading-none text-foreground-default peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
        invalid && "text-destructive",
        className
      )}
      {...props}
    >
      {children}
    </label>
  );
}

export interface FieldControlProps {
  children: ReactNode;
  className?: string;
}

export function FieldControl({ children, className }: FieldControlProps) {
  const shouldReduceMotion = useReducedMotion();
  const { controlId, descriptionId, errorId, invalid, disabled, hasDescription, hasError } =
    useFieldContext();
  const [isFocused, setIsFocused] = useState(false);

  const describedBy = [
    hasDescription ? descriptionId : null,
    hasError || invalid ? errorId : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <motion.div
      animate={
        shouldReduceMotion
          ? {}
          : {
              boxShadow: isFocused
                ? "0 0 0 3px hsl(var(--ring) / 0.25)"
                : "0 0 0 0px hsl(var(--ring) / 0)",
            }
      }
      transition={shouldReduceMotion ? DURATION_INSTANT : SPRING_SNAPPY}
      className={cn("w-full rounded-md", className)}
      data-slot="field-control"
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
    >
      {injectControlProps(children, {
        id: controlId,
        disabled: disabled || undefined,
        "aria-invalid": invalid ? true : undefined,
        "aria-describedby": describedBy || undefined,
      })}
    </motion.div>
  );
}

function injectControlProps(
  children: ReactNode,
  a11yProps: Record<string, unknown>
): ReactNode {
  const child = Array.isArray(children) ? children[0] : children;
  if (child && typeof child === "object" && "type" in child) {
    const element = child as ReactElement<Record<string, unknown>>;
    const existingProps = element.props ?? {};
    const mergedProps: Record<string, unknown> = { ...a11yProps };
    if (existingProps.id !== undefined) mergedProps.id = existingProps.id;
    if (existingProps.disabled !== undefined) mergedProps.disabled = existingProps.disabled;
    if (existingProps["aria-describedby"] !== undefined) {
      mergedProps["aria-describedby"] = existingProps["aria-describedby"];
    }
    return cloneElement(element, mergedProps);
  }
  return children;
}

export function FieldDescription({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLParagraphElement>) {
  const { descriptionId, setHasDescription } = useFieldContext();

  useEffect(() => {
    setHasDescription(Boolean(children));
    return () => setHasDescription(false);
  }, [children, setHasDescription]);

  return (
    <p
      id={descriptionId}
      data-slot="field-description"
      className={cn("font-inter text-xs leading-relaxed text-foreground-default/70", className)}
      {...props}
    >
      {children}
    </p>
  );
}

export interface FieldErrorProps {
  children?: ReactNode;
  className?: string;
}

export function FieldError({ children, className }: FieldErrorProps) {
  const shouldReduceMotion = useReducedMotion();
  const { errorId, setHasError } = useFieldContext();

  useEffect(() => {
    setHasError(Boolean(children));
    return () => setHasError(false);
  }, [children, setHasError]);

  return (
    <AnimatePresence mode="wait">
      {children ? (
        <motion.p
          key={typeof children === "string" ? children : "field-error"}
          id={errorId}
          role="alert"
          data-slot="field-error"
          initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
          animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
          exit={shouldReduceMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -4 }}
          transition={shouldReduceMotion ? DURATION_INSTANT : SPRING_DEFAULT}
          className={cn(
            "rounded-md bg-destructive px-3 py-2 font-inter text-sm leading-snug text-destructive-foreground",
            className
          )}
        >
          {children}
        </motion.p>
      ) : null}
    </AnimatePresence>
  );
}
