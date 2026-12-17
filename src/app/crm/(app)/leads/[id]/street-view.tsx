import { streetSpot } from "@/lib/street-view"

/** Live Google Street View of the lead's address. Google does not allow these images to be saved or printed. */
export async function StreetView({ address }: { address: string | null | undefined }) {
  const key = process.env.GOOGLE_MAPS_EMBED_KEY
  if (!key || !address) return null
  const spot = await streetSpot(address)
  // No guess when the address cannot be placed: hand over to a Google Maps search.
  if (!spot) return <a className="crm-faint" href={`https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: address })}`} target="_blank" rel="noreferrer">Find on Google Maps</a>
  const at = `${spot.lat},${spot.lng}`
  const heading: Record<string, string> = spot.heading === null ? {} : { heading: String(spot.heading) }
  const embed = `https://www.google.com/maps/embed/v1/streetview?${new URLSearchParams({ key, location: at, radius: "100", source: "outdoor", ...heading })}`
  const open = `https://www.google.com/maps/@?${new URLSearchParams({ api: "1", map_action: "pano", viewpoint: at, ...heading })}`
  return (
    <div className="crm-street-view">
      <iframe title="Google Street View" src={embed} loading="lazy" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
      <div className="crm-faint">Placed by street number, so it can be a few houses off. Check the house number. <a href={open} target="_blank" rel="noreferrer">Open in Google Maps</a></div>
    </div>
  )
}
