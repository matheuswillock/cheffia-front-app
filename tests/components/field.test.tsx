import React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import {
  Field,
  FieldControl,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/smoothui/field"
import { Input } from "@/components/ui/input"

describe("SmoothUI Field primitive", () => {
  afterEach(() => {
    cleanup()
  })

  it("binds FieldLabel, FieldControl, FieldDescription, and FieldError with accessible attributes", () => {
    render(
      <FieldGroup>
        <Field invalid>
          <FieldLabel>Número</FieldLabel>
          <FieldControl>
            <Input placeholder="1000" />
          </FieldControl>
          <FieldDescription>Informe o número do imóvel.</FieldDescription>
          <FieldError>Informe o número do endereço</FieldError>
        </Field>
      </FieldGroup>
    )

    const group = screen.getByRole("group")
    expect(group).toHaveAttribute("data-slot", "field")
    expect(group).toHaveAttribute("data-invalid", "true")

    const input = screen.getByLabelText("Número")
    expect(input).toHaveAttribute("aria-invalid", "true")
    expect(input.getAttribute("aria-describedby")).toBeTruthy()

    const alert = screen.getByRole("alert")
    expect(alert).toHaveAttribute("data-slot", "field-error")
    expect(alert).toHaveTextContent("Informe o número do endereço")
    expect(input.getAttribute("aria-describedby")).toContain(alert.id)
  })

  it("omits FieldError when there is no error message", () => {
    render(
      <Field>
        <FieldLabel>CEP</FieldLabel>
        <FieldControl>
          <Input placeholder="00000-000" />
        </FieldControl>
        <FieldError>{undefined}</FieldError>
      </Field>
    )

    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    expect(screen.getByLabelText("CEP")).not.toHaveAttribute("aria-invalid")
  })
})
