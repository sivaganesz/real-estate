/**
 * Where a property sits on the map. A saved pin (lat / lng) is exact; otherwise the centre of the locality (or the city)
 * stands in and the UI says it is approximate. The centres are rough public coordinates for the localities the CRM uses.
 */
import type { Property } from '@/domain/types'

type LatLng = { lat: number; lng: number }

const CITY: Record<string, LatLng> = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  ncr: { lat: 28.6139, lng: 77.209 },
  delhi: { lat: 28.6139, lng: 77.209 },
  pune: { lat: 18.5204, lng: 73.8567 },
  madurai: { lat: 9.9252, lng: 78.1198 },
  coimbatore: { lat: 11.0168, lng: 76.9558 },
}

const LOCALITY: Record<string, LatLng> = {
  'hsr layout': { lat: 12.9116, lng: 77.6474 },
  hebbal: { lat: 13.0358, lng: 77.597 },
  hoskote: { lat: 13.0707, lng: 77.7982 },
  'sarjapur road': { lat: 12.91, lng: 77.687 },
  whitefield: { lat: 12.9698, lng: 77.75 },
  yelahanka: { lat: 13.1007, lng: 77.5963 },
  'anna nagar': { lat: 13.085, lng: 80.2101 },
  omr: { lat: 12.9416, lng: 80.2337 },
  tambaram: { lat: 12.9249, lng: 80.1 },
  nungambakkam: { lat: 13.0569, lng: 80.2425 },
  velachery: { lat: 12.9815, lng: 80.218 },
  adyar: { lat: 13.0012, lng: 80.2565 },
  gachibowli: { lat: 17.4401, lng: 78.3489 },
  kokapet: { lat: 17.3964, lng: 78.3229 },
  kondapur: { lat: 17.46, lng: 78.3548 },
  tellapur: { lat: 17.463, lng: 78.283 },
  thane: { lat: 19.2183, lng: 72.9781 },
  'greater noida west': { lat: 28.596, lng: 77.44 },
  noida: { lat: 28.5355, lng: 77.391 },
  baner: { lat: 18.559, lng: 73.7868 },
  hinjewadi: { lat: 18.5913, lng: 73.7389 },
  kharadi: { lat: 18.5515, lng: 73.9348 },
  wakad: { lat: 18.5989, lng: 73.7651 },
}

export type MapSpot = LatLng & {
  /** exact = a saved pin; locality / city = the centre of that area stands in. */
  precision: 'exact' | 'locality' | 'city'
  /** The area whose centre is used, for "Pin is the centre of …". */
  area: string
}

const key = (s: string | undefined) => (s ?? '').trim().toLowerCase()

export function mapSpot(p: Pick<Property, 'location'>): MapSpot | null {
  const { lat, lng, locality, city } = p.location
  if (typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng, precision: 'exact', area: locality || city }
  }
  const loc = LOCALITY[key(locality)]
  if (loc) return { ...loc, precision: 'locality', area: locality }
  const c = CITY[key(city)]
  if (c) return { ...c, precision: 'city', area: city }
  return null
}

/** An OpenStreetMap embed centred on the spot; `span` is the half-width of the view in degrees. */
export function osmEmbedUrl(s: LatLng, span = 0.02): string {
  const f = (n: number) => n.toFixed(5)
  const bbox = [s.lng - span, s.lat - span * 0.75, s.lng + span, s.lat + span * 0.75].map(f).join(',')
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${f(s.lat)},${f(s.lng)}`
}

/** Google Maps directions to the spot (exact pin) or to the address text (approximate). */
export function directionsUrl(destination: string): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`
}

/** Google Maps search for a kind of place near the area, e.g. "schools near Whitefield, Bengaluru". */
export function nearbySearchUrl(what: string, near: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${what} near ${near}`)}`
}

/**
 * Reads a pin from a pasted Google Maps link, a WhatsApp location (a maps link) or plain "lat, lng".
 * Short links (maps.app.goo.gl) cannot be opened from the browser, so they return null and the UI asks for the full link.
 */
export function parseLatLng(text: string): LatLng | null {
  let s = text.trim()
  try { s = decodeURIComponent(s) } catch { /* a stray % — read the text as it is */ }
  const patterns = [/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, /[?&](?:q|query|ll|destination|center)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/, /^(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/]
  for (const re of patterns) {
    const m = s.match(re)
    if (!m) continue
    const lat = Number(m[1]); const lng = Number(m[2])
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng }
  }
  return null
}
