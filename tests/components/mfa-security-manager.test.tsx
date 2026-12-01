import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const listFactorsMock = vi.fn()
const enrollMock = vi.fn()
const challengeAndVerifyMock = vi.fn()
const unenrollMock = vi.fn()

vi.mock("@/utils/supabase/client", () => ({
  createClient: () => ({
    auth: {
      mfa: {
        listFactors: listFactorsMock,
        enroll: enrollMock,
        challengeAndVerify: challengeAndVerifyMock,
        unenroll: unenrollMock,
      },
    },
  }),
}))

import { MfaSecurityManager } from "@/components/Account/MfaSecurityManager"

describe("Lote 3 — MfaSecurityManager", () => {
  beforeEach(() => {
    listFactorsMock.mockReset()
    enrollMock.mockReset()
    challengeAndVerifyMock.mockReset()
    unenrollMock.mockReset()
  })

  it("enrolls and verifies a TOTP factor", async () => {
    const user = userEvent.setup()
    listFactorsMock
      .mockResolvedValueOnce({ data: { totp: [] }, error: null })
      .mockResolvedValueOnce({
        data: { totp: [{ id: "factor-1", friendly_name: "Cheffia Authenticator", status: "verified" }] },
        error: null,
      })

    enrollMock.mockResolvedValueOnce({
      data: {
        id: "factor-1",
        totp: {
          qr_code: "data:image/svg+xml;utf8,<svg></svg>",
          secret: "JBSWY3DPEHPK3PXP",
          uri: "otpauth://totp/Cheffia",
        },
      },
      error: null,
    })

    challengeAndVerifyMock.mockResolvedValueOnce({ data: {}, error: null })

    render(<MfaSecurityManager />)

    const enrollButton = await screen.findByRole("button", { name: /ativar mfa/i })
    await user.click(enrollButton)

    expect(await screen.findByText(/JBSWY3DPEHPK3PXP/)).toBeInTheDocument()

    const codeInput = screen.getByLabelText(/código de verificação/i)
    await user.type(codeInput, "123456")

    const confirmButton = screen.getByRole("button", { name: /confirmar código/i })
    await user.click(confirmButton)

    await waitFor(() => {
      expect(challengeAndVerifyMock).toHaveBeenCalledWith({
        factorId: "factor-1",
        code: "123456",
      })
    })
    expect(await screen.findByText(/Cheffia Authenticator/)).toBeInTheDocument()
  })

  it("allows removing an existing verified TOTP factor", async () => {
    const user = userEvent.setup()
    listFactorsMock
      .mockResolvedValueOnce({
        data: { totp: [{ id: "factor-1", friendly_name: "Cheffia Authenticator", status: "verified" }] },
        error: null,
      })
      .mockResolvedValueOnce({ data: { totp: [] }, error: null })
    unenrollMock.mockResolvedValueOnce({ data: {}, error: null })

    render(<MfaSecurityManager />)

    const removeButton = await screen.findByRole("button", { name: /remover mfa/i })
    await user.click(removeButton)

    await waitFor(() => {
      expect(unenrollMock).toHaveBeenCalledWith({ factorId: "factor-1" })
    })
  })
})
