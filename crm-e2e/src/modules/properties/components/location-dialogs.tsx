/**
 * The three dialogs of the expanded Location popup:
 * - Change location: set the pin from this device's GPS, a pasted Google Maps / WhatsApp link, or a search on Google Maps
 *   (then paste the link back), and update the address, landmark and pincode.
 * - Find more places: suggested places around the property (simulated, marked "sample"); the team keeps the ones that matter.
 * - Add place: one place by hand, including one that is only planned (never advertised as existing).
 * Every save goes through updateProperty, so it shows in History and can be undone.
 */
import { useState, type FormEvent } from 'react'
import { Crosshair, ExternalLink, Link2, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toastError, toastUndo } from '@/components/shared/undo-toast'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { ID, NearbyCategory, NearbyPlace, Property } from '@/domain/types'
import { mapsLink, propertyAddress } from '@/lib/whatsapp'
import { parseLatLng } from '@/lib/geo'
import { updateProperty } from '@/services/properties'

export const NEARBY_CATEGORIES: NearbyCategory[] = ['school', 'college', 'hospital', 'market', 'busStop', 'railway', 'metro', 'highway', 'airport', 'other']
const STATUSES: NearbyPlace['status'][] = ['existing', 'underConstruction', 'planned']

const saveLocation = (p: Property, patch: Partial<Property['location']>, message: string, onDone: () => void) => {
  try {
    const { undoToken } = updateProperty(p.id, { location: { ...p.location, ...patch } })
    toastUndo(message, undoToken)
    onDone()
  } catch (e) { toastError(e) }
}

type Mode = 'choose' | 'link' | 'search' | 'confirm'

export function ChangeLocationDialog({ p, onClose }: { p: Property; onClose: () => void }) {
  const { t } = useTranslation('properties')
  const [mode, setMode] = useState<Mode>('choose')
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(
    typeof p.location.lat === 'number' && typeof p.location.lng === 'number' ? { lat: p.location.lat, lng: p.location.lng } : null)
  const [link, setLink] = useState('')
  const [query, setQuery] = useState(propertyAddress(p))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [addr, setAddr] = useState({ address: p.location.address ?? '', landmark: p.location.landmark ?? '', pincode: p.location.pincode ?? '' })

  const useGps = () => {
    setError('')
    if (!('geolocation' in navigator)) { setError(t('location.change.gpsUnavailable')); return }
    setBusy(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => { setBusy(false); setPin({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) }); setMode('confirm') },
      () => { setBusy(false); setError(t('location.change.gpsDenied')) },
      { enableHighAccuracy: true, timeout: 15_000 },
    )
  }
  const readLink = (e: FormEvent) => {
    e.preventDefault()
    const ll = parseLatLng(link)
    if (!ll) { setError(t('location.change.linkInvalid')); return }
    setError(''); setPin(ll); setMode('confirm')
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    saveLocation(p, { ...(pin ?? {}), address: addr.address.trim() || undefined, landmark: addr.landmark.trim() || undefined, pincode: addr.pincode.trim() || undefined },
      t('location.change.saved'), onClose)
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="change-location-dialog">
        <DialogHeader>
          <DialogTitle>{t('location.change.title')}</DialogTitle>
          <DialogDescription>{mode === 'confirm' ? t('location.change.confirmHint') : t('location.change.hint')}</DialogDescription>
        </DialogHeader>

        {mode === 'choose' && (
          <div className="flex flex-col gap-2">
            <Button size="lg" variant="secondary" className="justify-start" onClick={useGps} disabled={busy}><Crosshair />{busy ? t('location.change.locating') : t('location.change.gps')}</Button>
            <Button size="lg" variant="secondary" className="justify-start" onClick={() => { setError(''); setMode('link') }}><Link2 />{t('location.change.link')}</Button>
            <Button size="lg" variant="secondary" className="justify-start" onClick={() => { setError(''); setMode('search') }}><Search />{t('location.change.search')}</Button>
            <Button variant="ghost" size="sm" className="self-start" onClick={() => setMode('confirm')}>{t('location.change.addressOnly')}</Button>
          </div>
        )}

        {mode === 'search' && (
          <div className="flex flex-col gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="loc-q">{t('location.change.searchLabel')}</Label>
              <div className="flex gap-2">
                <Input id="loc-q" value={query} onChange={(e) => setQuery(e.target.value)} />
                <Button asChild variant="secondary"><a href={mapsLink(query)} target="_blank" rel="noreferrer">{t('location.change.searchOpen')}<ExternalLink /></a></Button>
              </div>
              <p className="text-meta text-muted-foreground">{t('location.change.searchSteps')}</p>
            </div>
          </div>
        )}

        {(mode === 'link' || mode === 'search') && (
          <form onSubmit={readLink} className="flex flex-col gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="loc-link">{t('location.change.linkLabel')}</Label>
              <Input id="loc-link" autoFocus={mode === 'link'} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.google.com/maps/…/@13.0569,80.2425,17z" />
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setMode('choose')}>{t('common:actions.back')}</Button>
              <Button type="submit" disabled={!link.trim()}>{t('location.change.usePin')}</Button>
            </DialogFooter>
          </form>
        )}

        {mode === 'confirm' && (
          <form onSubmit={save} className="flex flex-col gap-3">
            <p className="rounded-md bg-muted px-3 py-2 text-meta tabular-nums">
              {pin ? t('location.change.pinAt', { latitude: pin.lat, longitude: pin.lng }) : t('location.change.noPin')}
            </p>
            <div className="grid gap-1.5"><Label htmlFor="loc-addr">{t('location.address')}</Label><Input id="loc-addr" value={addr.address} onChange={(e) => setAddr({ ...addr, address: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label htmlFor="loc-lm">{t('location.landmark')}</Label><Input id="loc-lm" value={addr.landmark} onChange={(e) => setAddr({ ...addr, landmark: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="loc-pin">{t('location.pincode')}</Label><Input id="loc-pin" inputMode="numeric" maxLength={6} value={addr.pincode} onChange={(e) => setAddr({ ...addr, pincode: e.target.value.replace(/\D/g, '') })} /></div>
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setMode('choose')}>{t('common:actions.back')}</Button>
              <Button type="submit">{t('common:actions.save')}</Button>
            </DialogFooter>
          </form>
        )}

        {error && <p role="alert" className="text-meta text-danger">{error}</p>}
      </DialogContent>
    </Dialog>
  )
}

/** A stable number from text, so the sample suggestions don't change between openings. */
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7)

export function FindMorePlacesDialog({ p, userId, onClose }: { p: Property; userId: ID; onClose: () => void }) {
  const { t } = useTranslation('properties')
  const have = new Set((p.location.nearby ?? []).map((n) => n.category))
  const now = new Date().toISOString()
  const suggestions: NearbyPlace[] = NEARBY_CATEGORIES.filter((c) => c !== 'other' && c !== 'airport' && !have.has(c)).slice(0, 6).map((c) => {
    const km = Math.round((0.4 + (hash(p.id + c) % 60) / 10) * 10) / 10
    return {
      id: `nb-${p.id}-${c}`, category: c, distanceKm: km, status: 'existing', source: 'suggested', addedBy: userId, addedAt: now,
      name: t('location.places.sampleName', { area: p.location.locality, kind: t(`location.category.${c}`).toLowerCase() }),
    }
  })
  const [keep, setKeep] = useState<Set<string>>(() => new Set(suggestions.map((s) => s.id)))
  const save = () => {
    const chosen = suggestions.filter((s) => keep.has(s.id))
    saveLocation(p, { nearby: [...(p.location.nearby ?? []), ...chosen] }, t('location.places.kept', { count: chosen.length }), onClose)
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="find-places-dialog">
        <DialogHeader><DialogTitle>{t('location.places.findMore')}</DialogTitle><DialogDescription>{t('location.places.findMoreHint')}</DialogDescription></DialogHeader>
        {suggestions.length ? (
          <ul className="flex flex-col gap-1">
            {suggestions.map((s) => (
              <li key={s.id}>
                <label className="flex cursor-pointer items-center gap-3 rounded-lg p-2 hover:bg-muted">
                  <Checkbox checked={keep.has(s.id)} onCheckedChange={(v) => setKeep((prev) => { const n = new Set(prev); if (v) n.add(s.id); else n.delete(s.id); return n })} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{s.name}</span><span className="text-meta text-muted-foreground">{t(`location.category.${s.category}`)}</span></span>
                  <span className="text-sm text-muted-foreground tabular-nums">~{s.distanceKm} km</span>
                </label>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">{t('location.places.nothingMore')}</p>}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>{t('common:actions.cancel')}</Button>
          <Button onClick={save} disabled={!keep.size}>{t('location.places.keep', { count: keep.size })}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function AddPlaceDialog({ p, userId, onClose }: { p: Property; userId: ID; onClose: () => void }) {
  const { t } = useTranslation('properties')
  const [name, setName] = useState('')
  const [category, setCategory] = useState<NearbyCategory>('school')
  const [km, setKm] = useState('')
  const [status, setStatus] = useState<NearbyPlace['status']>('existing')
  const valid = name.trim() !== '' && Number(km) > 0
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!valid) return
    const place: NearbyPlace = { id: `nb-${Date.now()}`, name: name.trim(), category, distanceKm: Number(km), status, source: 'user', addedBy: userId, addedAt: new Date().toISOString() }
    saveLocation(p, { nearby: [...(p.location.nearby ?? []), place] }, t('location.places.added', { place: place.name }), onClose)
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="add-place-dialog">
        <form onSubmit={save} className="flex flex-col gap-4">
          <DialogHeader><DialogTitle>{t('location.places.add')}</DialogTitle><DialogDescription>{t('location.places.addHint')}</DialogDescription></DialogHeader>
          <div className="grid gap-1.5"><Label htmlFor="pl-name">{t('location.places.name')}</Label><Input id="pl-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t('location.places.namePlaceholder')} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5"><Label htmlFor="pl-cat">{t('location.places.category')}</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as NearbyCategory)}>
                <SelectTrigger id="pl-cat" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{NEARBY_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{t(`location.category.${c}`)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5"><Label htmlFor="pl-km">{t('location.places.distance')}</Label><Input id="pl-km" type="number" min={0} step="0.1" value={km} onChange={(e) => setKm(e.target.value)} /></div>
          </div>
          <div className="grid gap-1.5"><Label htmlFor="pl-status">{t('location.places.status')}</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as NearbyPlace['status'])}>
              <SelectTrigger id="pl-status" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{STATUSES.map((s) => <SelectItem key={s} value={s}>{t(`location.placeStatus.${s}`)}</SelectItem>)}</SelectContent>
            </Select>
            {status !== 'existing' && <p className="text-meta text-warning">{t('location.places.plannedRule')}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>{t('common:actions.cancel')}</Button>
            <Button type="submit" disabled={!valid}>{t('location.places.add')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
