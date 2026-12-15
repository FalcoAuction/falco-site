"use client"

export function PrintButton() {
  return <button className="primary" type="button" onClick={() => window.print()}>Print or save as PDF</button>
}
