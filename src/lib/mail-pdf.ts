// Print-ready US Letter PDF, one page per letter, for a #10 double-window
// envelope (4 1/8 x 9 1/2 in). Same pdfkit approach as src/lib/math-pdf.ts.
// buildLettersPdf with many letters is the batch for home printing.
//
// ENVELOPE. There is no single #10 double-window standard: makers differ by
// up to 3/8 in. These numbers are for the common layout sold as
//   top window    1 x 3 1/2 in,     1/2 in from left, 2 1/2 in from bottom
//   lower window  1 1/8 x 4 in,     1/2 in from left, 3/4 in from bottom
// (Staples #10 security double window, checked 2026-12-15). Measured from
// the top of the envelope that is 0.625 to 1.625 in and 2.25 to 3.375 in.
// The page is folded in thirds (3.667 in panels), address panel up, so the
// insert can slide about 0.46 in down and 1 in sideways inside the envelope.
//   return block     starts 0.6875 in down, 0.625 in from the left
//   recipient block  starts 2.375 in down,  0.75 in from the left, at most
//                    2.75 in wide; three 11 pt lines stay in the window
//                    through the whole slide, with the 1/8 in clearance
//                    USPS asks for when the insert sits at the top
//   letter body      starts 3.75 in down, below the fold, so nothing but the
//                    two address blocks can show through either window
// Print at 100 percent (no "fit to page") and test one sheet in the actual
// envelope before a batch. A different envelope means new numbers here.

import PDFDocument from "pdfkit"
import type { Letter } from "@/lib/mail-letters"

const IN = 72
const RETURN = { x: 0.625 * IN, y: 0.6875 * IN, size: 9, lead: 11, width: 2.375 * IN }
const RECIPIENT = { x: 0.75 * IN, y: 2.375 * IN, size: 11, lead: 13, width: 2.75 * IN }
const BODY = { x: 1 * IN, y: 3.75 * IN, width: 6.5 * IN }
const FOOTER = { size: 8, bottom: 10.5 * IN }
const INK = "#111111"

// The built-in Helvetica has Latin-1 glyphs only.
const latin = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[^\x20-\xFF]/g, "")

export async function buildLettersPdf(letters: Letter[]): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "LETTER",
    margin: 0,
    autoFirstPage: false,
    info: { Title: letters.length === 1 ? "Letter" : `Letters (${letters.length})`, Author: letters[0]?.returnLines[0] ?? "" },
  })
  const chunks: Buffer[] = []
  doc.on("data", (c: Buffer) => chunks.push(c))
  const done = new Promise<Buffer>((resolve) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)))
  })
  for (const letter of letters) {
    doc.addPage()
    drawLetter(doc, letter)
  }
  doc.end()
  return done
}

/** One line that never wraps: shrink it until it fits the window. */
function fitLine(doc: PDFKit.PDFDocument, text: string, x: number, y: number, size: number, width: number): void {
  let s = size
  doc.fontSize(s)
  while (s > 7 && doc.widthOfString(text) > width) { s -= 0.5; doc.fontSize(s) }
  doc.text(text, x, y, { lineBreak: false })
}

function drawLetter(doc: PDFKit.PDFDocument, letter: Letter): void {
  doc.fillColor(INK).font("Helvetica")
  // Sender and firm share one size: the firm name may not be smaller.
  letter.returnLines.forEach((line, i) => fitLine(doc, latin(line), RETURN.x, RETURN.y + i * RETURN.lead, RETURN.size, RETURN.width))
  letter.recipientLines.forEach((line, i) => fitLine(doc, latin(line), RECIPIENT.x, RECIPIENT.y + i * RECIPIENT.lead, RECIPIENT.size, RECIPIENT.width))

  const footer = latin(letter.footer)
  doc.fontSize(FOOTER.size)
  const footerTop = FOOTER.bottom - doc.heightOfString(footer, { width: BODY.width, lineGap: 1.5 })

  // Body: date, greeting, paragraphs, signature. Step the type down until
  // the page holds it; a letter is never allowed onto a second sheet.
  const blocks: { text: string; gap: number; bold?: boolean }[] = [
    { text: letter.date, gap: 1.2 },
    { text: letter.salutation, gap: 0.8 },
    ...letter.paragraphs.map((text) => ({ text, gap: 0.8 })),
    { text: letter.closing, gap: 1.6 },
    ...letter.signatureLines.map((text, i) => ({ text, gap: 0.15, bold: i === 0 || i === 2 })),
  ]
  for (const size of [11, 10.5, 10, 9.5, 9]) {
    const lineGap = size * 0.3
    const fontOf = (bold?: boolean) => doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size)
    let height = 0
    for (const b of blocks) height += fontOf(b.bold).heightOfString(latin(b.text), { width: BODY.width, lineGap }) + b.gap * size
    if (BODY.y + height > footerTop - 12) continue
    let y = BODY.y
    for (const b of blocks) {
      const text = latin(b.text)
      fontOf(b.bold).text(text, BODY.x, y, { width: BODY.width, lineGap })
      y += doc.heightOfString(text, { width: BODY.width, lineGap }) + b.gap * size
    }
    doc.font("Helvetica").fontSize(FOOTER.size).fillColor("#444444").text(footer, BODY.x, footerTop, { width: BODY.width, lineGap: 1.5 })
    return
  }
  throw new Error("Letter does not fit on one page.")
}
