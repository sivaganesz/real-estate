import { describe, expect, it } from 'vitest'
import { mapSpot, parseLatLng } from './geo'

describe('parseLatLng', () => {
  it('reads @lat,lng, q=, !3d!4d and plain pairs', () => {
    expect(parseLatLng('https://www.google.com/maps/place/X/@13.0569,80.2425,15z')).toEqual({ lat: 13.0569, lng: 80.2425 })
    expect(parseLatLng('https://maps.google.com/?q=12.97,77.75')).toEqual({ lat: 12.97, lng: 77.75 })
    expect(parseLatLng('https://www.google.com/maps/place/X/data=!3d12.5!4d77.1')).toEqual({ lat: 12.5, lng: 77.1 })
    expect(parseLatLng(' 9.9252, 78.1198 ')).toEqual({ lat: 9.9252, lng: 78.1198 })
  })
  it('rejects short links and nonsense', () => {
    expect(parseLatLng('https://maps.app.goo.gl/abc123')).toBeNull()
    expect(parseLatLng('hello')).toBeNull()
  })
})

describe('mapSpot', () => {
  it('prefers a saved pin, then the locality, then the city', () => {
    expect(mapSpot({ location: { city: 'Chennai', locality: 'OMR', lat: 1.5, lng: 2.5 } })?.precision).toBe('exact')
    expect(mapSpot({ location: { city: 'Chennai', locality: 'OMR' } })?.precision).toBe('locality')
    expect(mapSpot({ location: { city: 'Chennai', locality: 'Unknown' } })?.precision).toBe('city')
    expect(mapSpot({ location: { city: 'Nowhere', locality: 'Unknown' } })).toBeNull()
  })
})
