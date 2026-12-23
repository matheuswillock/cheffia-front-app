"use client";

import { Controller, Control, FieldValues, Path } from "react-hook-form";
import {
  Field,
  FieldControl,
  FieldError,
  FieldLabel,
} from "@/components/smoothui/field";
import { Input } from "../ui/input";

interface SignUpFormFieldProps<T extends FieldValues> {
  control: Control<T>;
  name: Path<T>;
  label: string;
  placeholder: string;
  type: string;
  errorMessage?: string;
  blurEvent?: () => void;
}

export default function SignUpFormField<T extends FieldValues>({
  control,
  name,
  label,
  placeholder,
  type,
  errorMessage,
  blurEvent,
}: SignUpFormFieldProps<T>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const displayError = errorMessage ?? fieldState.error?.message;
        return (
          <Field invalid={Boolean(displayError)}>
            <FieldLabel>{label}</FieldLabel>
            <FieldControl>
              <Input
                {...field}
                type={type}
                className={`w-full rounded-xl font-medium transition-all duration-800 ${
                  displayError &&
                  "border-destructive focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-destructive"
                }`}
                placeholder={placeholder}
                onBlur={() => {
                  field.onBlur();
                  blurEvent?.();
                }}
              />
            </FieldControl>
            <FieldError>{displayError}</FieldError>
          </Field>
        );
      }}
    />
  );
}
