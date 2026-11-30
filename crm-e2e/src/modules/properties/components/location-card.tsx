/**
 * Location: a live OpenStreetMap preview of where the property is, with "Approximate" when no exact pin is saved
 * (the pin is then the centre of the locality). The expand button opens a larger map in a popup with the full address
 * and quick searches for what is nearby. Directions and nearby searches open Google Maps in a new tab.
 */
import { useState } from 'react'
import {
  ArrowUpRight, Banknote, Bus, ExternalLink, GraduationCap, Hospital, MapPin, Maximize2, Navigation, Pencil, Plus, RefreshCw, ShoppingBasket, TrainFront, Trash2, Utensils, type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ToneBadge } from '@/components/shared/badges'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { NearbyPlace, Property } from '@/domain/types'
import { useCurrentUser } from '@/hooks/use-current-user'
import { directionsUrl, mapSpot, nearbySearchUrl, osmEmbedUrl, type MapSpot } from '@/lib/geo'
import { mapsLink, propertyAddress } from '@/lib/whatsapp'
import { toastError, toastUndo } from '@/components/shared/undo-toast'
import { updateProperty } from '@/services/properties'
import { AddPlaceDialog, ChangeLocationDialog, FindMorePlacesDialog } from './location-dialogs'

const NEARBY: { key: string; icon: LucideIcon }[] = [
  { key: 'schools', icon: GraduationCap },
  { key: 'hospitals', icon: Hospital },
  { key: 'shops', icon: ShoppingBasket },
  { key: 'transport', icon: TrainFront },
  { key: 'bus', icon: Bus },
  { key: 'banks', icon: Banknote },
  { key: 'restaurants', icon: Utensils },
]

export function LocationCard({ p, editable = false }: { p: Property; editable?: boolean }) {
  const { t } = useTranslation('properties')
  const user = useCurrentUser()
  const [open, setOpen] = useState(false)
  const [sub, setSub] = useState<null | 'change' | 'more' | 'add'>(null)
  const places = [...(p.location.nearby ?? [])].sort((a, b) => a.distanceKm - b.distanceKm)
  const removePlace = (x: NearbyPlace) => {
    try {
      const { undoToken } = updateProperty(p.id, { location: { ...p.location, nearby: (p.location.nearby ?? []).filter((n) => n.id !== x.id) } })
      toastUndo(t('location.places.removed', { place: x.name }), undoToken)
    } catch (e) { toastError(e) }
  }
  const spot = mapSpot(p)
  const area = [p.location.locality, p.location.city].filter(Boolean).join(', ')
  const address = propertyAddress(p)
  const exact = spot?.precision === 'exact'
  const destination = exact && spot ? `${spot.lat},${spot.lng}` : address

  return (
    <section id="location" aria-labelledby="location-title" data-testid="property-location"
      className="scroll-mt-24 overflow-hidden rounded-lg border bg-card text-card-foreground shadow-card">
      <header className="flex items-start gap-3 px-4 pt-4 pb-3 md:px-5">
        <div className="min-w-0 flex-1">
          <h2 id="location-title" className="flex flex-wrap items-center gap-2 text-base font-semibold">
            <MapPin className="size-5 text-primary" strokeWidth={1.75} aria-hidden="true" />
            {t('location.title')}
            {spot && !exact && <ToneBadge tone="warning">{t('location.approximate')}</ToneBadge>}
          </h2>
          <p className="mt-0.5 truncate text-meta text-muted-foreground">{area || address}</p>
          {spot && !exact && <p className="text-meta text-warning">{t('location.pinCentre', { area: spot.area })}</p>}
        </div>
        <Button variant="outline" size="icon-sm" className="shrink-0 rounded-full" onClick={() => setOpen(true)}
          aria-label={t('location.expand')} title={t('location.expand')} data-testid="location-expand">
          <Maximize2 />
        </Button>
      </header>

      {spot ? <MapFrame spot={spot} title={t('location.mapTitle', { area: area || address })} className="h-56" />
        : <p className="mx-4 mb-3 rounded-md bg-muted px-3 py-6 text-center text-sm text-muted-foreground md:mx-5">{t('location.noMap')}</p>}

      <a href={nearbySearchUrl(t('location.nearbyQuery'), area || address)} target="_blank" rel="noreferrer"
        className="flex items-center gap-3 border-b px-4 py-3 text-meta text-muted-foreground hover:bg-muted/50 md:px-5">
        <span className="min-w-0 flex-1">{t('location.nearbyHint')}</span>
        <span className="inline-flex shrink-0 items-center gap-1 font-medium text-primary">{t('location.explore')}<ArrowUpRight className="size-3.5" aria-hidden="true" /></span>
      </a>

      <div className="grid grid-cols-2 gap-2 p-4 md:px-5">
        <Button asChild variant="outline" className="rounded-full"><a href={mapsLink(address)} target="_blank" rel="noreferrer">{t('location.openInMaps')}<ArrowUpRight className="opacity-70" /></a></Button>
        <Button asChild className="rounded-full"><a href={directionsUrl(destination)} target="_blank" rel="noreferrer"><Navigation />{t('location.directions')}</a></Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[92vh] flex-col gap-4 overflow-y-auto sm:max-w-5xl" data-testid="location-dialog">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <MapPin className="size-5 text-primary" aria-hidden="true" />{t('location.title')} · {p.title}
              {spot && !exact && <ToneBadge tone="warning">{t('location.approximate')}</ToneBadge>}
            </DialogTitle>
            <DialogDescription>{spot && !exact ? t('location.pinCentre', { area: spot.area }) : address}</DialogDescription>
          </DialogHeader>

          {editable && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" data-testid="location-toolbar">
              <span className="inline-flex min-w-0 items-center gap-1"><MapPin className="size-4 shrink-0 text-danger" aria-hidden="true" /><b className="truncate">{address}</b></span>
              <button type="button" onClick={() => setSub('change')} className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><Pencil className="size-3.5" aria-hidden="true" />{t('location.change.title')}</button>
              <span className="flex gap-2 sm:ml-auto">
                <Button size="sm" variant="secondary" onClick={() => setSub('more')}><RefreshCw />{t('location.places.findMore')}</Button>
                <Button size="sm" variant="secondary" onClick={() => setSub('add')}><Plus />{t('location.places.add')}</Button>
              </span>
            </div>
          )}

          {/* one fixed-height row on desktop: the map fills it and the side column scrolls, so neither leaves a gap */}
          <div className="grid gap-4 lg:h-[min(64vh,620px)] lg:grid-cols-[minmax(0,1fr)_280px]">
            {spot ? <MapFrame spot={spot} span={0.035} title={t('location.mapTitle', { area: area || address })} className="h-72 rounded-lg border sm:h-96 lg:h-full" />
              : <p className="flex items-center justify-center rounded-lg bg-muted px-3 py-16 text-center text-sm text-muted-foreground lg:h-full">{t('location.noMap')}</p>}

            <div className="flex min-h-0 flex-col gap-4">
              <div className="flex min-h-0 flex-1 flex-col gap-4 lg:-mr-2 lg:overflow-y-auto lg:pr-2" data-testid="location-side">
              <dl className="grid gap-2 text-sm">
                <Fact label={t('location.address')} value={p.location.address} />
                <Fact label={t('location.locality')} value={area} />
                <Fact label={t('location.landmark')} value={p.location.landmark} />
                <Fact label={t('location.pincode')} value={p.location.pincode} />
              </dl>
              {places.length > 0 && (
                <div data-testid="saved-places">
                  <p className="mb-2 text-meta font-medium text-muted-foreground">{t('location.places.saved', { count: places.length })}</p>
                  <ul className="flex flex-col gap-1">
                    {places.map((x) => (
                      <li key={x.id} className="flex items-center gap-2 rounded-md px-1 py-1 text-sm">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{x.name}</span>
                          <span className={x.status === 'existing' ? 'block text-micro text-muted-foreground' : 'block text-micro text-warning'}>
                            {x.distanceKm} km · {t(`location.category.${x.category}`)}{x.status !== 'existing' ? ` · ${t(`location.placeStatus.${x.status}`)}` : ''}
                          </span>
                        </span>
                        {editable && <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-danger" aria-label={t('location.places.remove', { place: x.name })} onClick={() => removePlace(x)}><Trash2 /></Button>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div>
                <p className="mb-2 text-meta font-medium text-muted-foreground">{t('location.exploreNearby')}</p>
                <ul className="grid grid-cols-2 gap-1.5 lg:grid-cols-1">
                  {NEARBY.map(({ key, icon: Icon }) => (
                    <li key={key}>
                      <a href={nearbySearchUrl(t(`location.nearby.${key}`), area || address)} target="_blank" rel="noreferrer"
                        className="flex items-center gap-2 rounded-md border px-2.5 py-2 text-sm hover:bg-muted/60">
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted"><Icon className="size-3.5" aria-hidden="true" /></span>
                        <span className="min-w-0 flex-1 truncate">{t(`location.nearby.${key}`)}</span>
                        <ExternalLink className="size-3.5 text-muted-foreground" aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-micro text-muted-foreground">{t('location.nearbyNote')}</p>
              </div>
              </div>
              <div className="grid shrink-0 gap-2">
                <Button asChild variant="outline" className="rounded-full"><a href={mapsLink(address)} target="_blank" rel="noreferrer">{t('location.openInMaps')}<ArrowUpRight className="opacity-70" /></a></Button>
                <Button asChild className="rounded-full"><a href={directionsUrl(destination)} target="_blank" rel="noreferrer"><Navigation />{t('location.directions')}</a></Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {sub === 'change' && <ChangeLocationDialog p={p} onClose={() => setSub(null)} />}
      {sub === 'more' && <FindMorePlacesDialog p={p} userId={user.id} onClose={() => setSub(null)} />}
      {sub === 'add' && <AddPlaceDialog p={p} userId={user.id} onClose={() => setSub(null)} />}
    </section>
  )
}

function MapFrame({ spot, span, title, className }: { spot: MapSpot; span?: number; title: string; className?: string }) {
  return (
    <iframe title={title} src={osmEmbedUrl(spot, span)} loading="lazy" referrerPolicy="no-referrer"
      className={`block w-full border-0 bg-muted ${className ?? ''}`} />
  )
}

function Fact({ label, value }: { label: string; value?: string }) {
  if (!value) return null
  return (
    <div>
      <dt className="text-micro text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  )
}
