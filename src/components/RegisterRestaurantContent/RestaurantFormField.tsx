"use client";

import { Controller, Control, FieldValues, Path } from "react-hook-form";
import {
  Field,
  FieldControl,
  FieldError,
  FieldLabel,
} from "@/components/smoothui/field";
import { Input } from "@/components/ui/input";
import { formatCep } from "@/lib/cep";

interface RestaurantFormFieldProps<T extends FieldValues> {
  control: Control<T>;
  name: Path<T>;
  label: string;
  placeholder: string;
  type: string;
  errorMessage?: string;
  blurEvent?: () => void;
  changeEventType?: "phone" | "document" | "cep";
  onValueChange?: (value: string) => void;
}

export default function RestaurantFormField<T extends FieldValues>({
  control,
  name,
  label,
  placeholder,
  type,
  errorMessage,
  blurEvent,
  changeEventType,
  onValueChange,
}: RestaurantFormFieldProps<T>) {
  const changeEvent = (
    e: React.ChangeEvent<HTMLInputElement>,
    field: { onChange: (value: string) => void }
  ) => {
    const value = e.target.value.replace(/[^0-9]/g, "");
    let maskedValue = value;

    if (changeEventType === "cep") {
      maskedValue = formatCep(value);
    } else if (changeEventType === "phone") {
      maskedValue =
        value.length <= 10
          ? value.replace(/^(\d{2})(\d{4})(\d)/, "($1) $2-$3")
          : value.replace(/^(\d{2})(\d{5})(\d)/, "($1) $2-$3");
    } else if (changeEventType === "document") {
      if (value.length <= 11) {
        maskedValue = value.replace(
          /(\d{3})(\d{3})(\d{3})(\d{2})/,
          "$1.$2.$3-$4"
        );
      } else {
        maskedValue = value.replace(
          /(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/,
          "$1.$2.$3/$4-$5"
        );
      }
    }

    field.onChange(maskedValue);
    e.target.value = maskedValue;
    onValueChange?.(maskedValue);
  };

  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const displayError = errorMessage ?? fieldState.error?.message;
        return (
          <Field invalid={Boolean(displayError)} className="w-full items-start">
            <FieldLabel className="ml-2">{label}</FieldLabel>
            <FieldControl>
              <Input
                {...field}
                type={type}
                className={`border-[1.5px] ${
                  displayError ? "border-destructive" : "border-zinc-800"
                } h-14 w-full rounded-xl text-sm transition-all duration-800`}
                placeholder={placeholder}
                onBlur={() => {
                  field.onBlur();
                  blurEvent?.();
                }}
                onChange={(e) => {
                  if (changeEventType) {
                    changeEvent(e, field);
                  } else {
                    field.onChange(e);
                    onValueChange?.(e.target.value);
                  }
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
