// Where a print-and-mail service plugs in later. Today every letter is
// printed at home from /crm/mail, so the only implementation refuses. No
// vendor is chosen here: add one as another MailVendor and return it from
// mailVendor() once an account exists. Pure, so the gate can be tested.

export type Env = Record<string, string | undefined>

export type MailPiece = {
  /** Our reference for the piece: lead slug plus template. */
  reference: string
  /** One US Letter page, as built by src/lib/mail-pdf.ts. */
  pdf: Uint8Array
  to: { name: string; street: string; cityLine: string }
  from: { name: string; firmName: string; postalAddress: string }
}

export type MailVendorResult = { ok: true; vendorId: string } | { ok: false; reason: string }

export interface MailVendor {
  readonly name: string
  send(piece: MailPiece): Promise<MailVendorResult>
}

export const MAIL_SEND_DISABLED = "Vendor mailing is off. Print the letter and mail it by hand."

export const disabledMailVendor: MailVendor = {
  name: "disabled",
  async send() {
    return { ok: false, reason: MAIL_SEND_DISABLED }
  },
}

/** Whether a vendor may be called at all. Off unless FALCO_MAIL_SEND_ENABLED=1. */
export function mailSendGate(env: Env): { send: boolean; reasons: string[] } {
  const reasons: string[] = []
  if (env.FALCO_MAIL_SEND_ENABLED?.trim() !== "1") reasons.push("FALCO_MAIL_SEND_ENABLED is not 1")
  reasons.push("no print-and-mail vendor is connected")
  return { send: false, reasons }
}

/** The vendor to use. Always the disabled one until a real adapter exists. */
export function mailVendor(env: Env): MailVendor {
  void mailSendGate(env)
  return disabledMailVendor
}
