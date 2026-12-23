"use client"

export function PrintButton({ className = "primary" }: { className?: string }) {
  return <button className={className} type="button" onClick={() => window.print()}>Print or save as PDF</button>
}
