import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MapContainer, TileLayer, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPin, Crosshair } from 'lucide-react';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import { SelectDropdown } from '../SelectDropdown';
import type { CrewRole } from '../../types';
import {
  getPlacesProvider,
  type PickedLocation,
  type PlaceParts,
  type PlaceResult,
  DEFAULT_MAP_CENTER,
} from '../../lib/places';
import {
  MapResize,
  Recenter,
  teardropHTML,
  OSM_TILES,
  OSM_ATTRIBUTION,
} from '../map/MapPrimitives';
import { PickerField, TB_INPUT } from '@gabriel/ui-kit';
import type { PickerItem } from '@gabriel/ui-kit';
import { suggestedLocationName } from '../../lib/locations';
import Checkbox from '../Checkbox';

type PlaceHit = { key: string; label: string; result: PlaceResult };

// Location picker for map surfaces: ONE address field — typing searches places
// and picking fills the field; unpicked text commits as the manual address (the
// override for streets the geocoder can't match, e.g. "Mikras Asias 92" in a
// thinly-mapped area). When `locationName` is passed, an independent Location
// name field sits above it (production name, never overwritten by the map).
// Apple Maps–style static center pin (drag the map to
// place — the pin never moves) + a "center on my location" button. The picked
// location is the map's current center at confirm time; the place label settles
// via debounced reverse geocode after each move and shows under the map.

function CenterProbe({ onCenterMove }: { onCenterMove: (lat: number, lng: number) => void }) {
  const map = useMapEvents({
    moveend: () => {
      const c = map.getCenter();
      onCenterMove(c.lat, c.lng);
    },
  });
  return null;
}

const GEOCODE_DEBOUNCE_MS = 350;

export const LocationPickerModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onConfirm: (loc: PickedLocation, type?: string) => void;
  /** Existing location to edit — opens centered on its pin (when it has one)
   *  with its label/address written, instead of the default center. */
  initial?: Partial<PickedLocation> | null;
  /** Item 156: the Locations-DB types a NEW location can be created as.
   *  Omitted = no type selector (the caller keeps its own default). */
  locationTypes?: CrewRole[];
  /** The type key preselected in that selector (default: the first type). */
  defaultType?: string;
  /** Production name: `undefined` keeps the picker map-only (report map blocks);
   *  a string (even empty) shows the independent Location name field. */
  locationName?: string;
  /** Editing an EXISTING location (Locations manager address cell): changes the
   *  title/action and hides the type selector. Never inferred from `initial` —
   *  a prefilled address can also seed a NEW location (typed in the board). */
  editing?: boolean;
}> = ({ open, onClose, onConfirm, initial, locationTypes, defaultType, locationName, editing = false }) => {
  const typeOptions = locationTypes || [];
  const [typeLabel, setTypeLabel] = useState('');
  const [name, setName] = useState('');
  const [keepExistingPin, setKeepExistingPin] = useState(false);
  const [place, setPlace] = useState('');
  const [parts, setParts] = useState<PlaceParts | null>(null);
  // ONE field: the editable address is what gets saved AND what searches the
  // geocoder (autocomplete). There is no separate query box — typing looks up
  // places, picking fills the field, and unpicked text is the manual override.
  const [address, setAddress] = useState('');
  const [center, setCenter] = useState<[number, number]>(DEFAULT_MAP_CENTER);
  const geocodeSeq = useRef(0);
  const geocodeTimer = useRef<number | null>(null);
  // Last acknowledged map center — lets moveend-driven updates that settle on
  // the SAME coordinates be no-ops (Recenter's setView fires a moveend; without
  // this guard it would re-setCenter forever).
  const centerRef = useRef<[number, number]>(DEFAULT_MAP_CENTER);
  // A search pick centers the map programmatically — its own label is already
  // the right place name, so the moveend-driven reverse geocode is skipped.
  const skipNextGeocode = useRef(false);
  // The address input is a manual OVERRIDE: it follows geocoded parts until
  // the user edits it (e.g. to type a street number the geocoder can't match),
  // then it stops following and the typed text wins on confirm.
  const addressTouched = useRef(false);
  // Whether the map holds a REAL pin. A text-only location opens at the
  // default center without one — confirming must save the address, not stamp
  // the default coordinates onto it. Any user move/search/geolocate sets this;
  // an inherited pin is never kept automatically after a manual address change
  // in named mode unless the user explicitly opts in.
  const pinTouched = useRef(false);
  // True when the pin came from an explicit pick / map drag / geolocate in
  // this open session (retained through later manual address edits).
  const pinExplicit = useRef(false);
  // The address the picker opened with — unchanged keeps an inherited pin.
  const initialAddressRef = useRef('');

  // Reset on open — centered on the location being edited when there is one
  // (no geolocation auto-center — the locate-me button does it). `initial` is
  // only meaningful at open time: while open, the modal owns its own state.
  useEffect(() => {
    if (!open) return;
    const start: [number, number] =
      initial?.lat != null && initial.lng != null ? [initial.lat, initial.lng] : DEFAULT_MAP_CENTER;
    const initialPlace = initial?.place || '';
    const initialAddress = initial?.address || initialPlace;
    setName(locationName ?? initial?.name ?? '');
    setKeepExistingPin(false);
    setPlace(initialPlace);
    setParts(initial ? { address: initial.address, city: initial.city, postcode: initial.postcode, country: initial.country } : null);
    setAddress(initialAddress);
    initialAddressRef.current = initialAddress;
    addressTouched.current = false;
    pinTouched.current = initial?.lat != null && initial?.lng != null;
    pinExplicit.current = false;
    setCenter(start);
    centerRef.current = start;
    skipNextGeocode.current = false;
  }, [open]);

  // Item 156: the new-location type selector resets to the caller's default on
  // every open (editing hides it — the type is managed in the Locations tab).
  useEffect(() => {
    if (!open) return;
    setTypeLabel(typeOptions.find(t => t.key === defaultType)?.label || typeOptions[0]?.label || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    return () => {
      if (geocodeTimer.current !== null) window.clearTimeout(geocodeTimer.current);
    };
  }, []);

  const search = useCallback(async (q: string): Promise<PlaceHit[]> => {
    const found = await getPlacesProvider().forwardGeocode(q);
    return found.map(r => ({ key: `${r.lat}|${r.lng}|${r.label}`, label: r.label, result: r }));
  }, []);

  /** Picked results by the address they store (the field's value space) — a
   *  pick carries the coordinates/parts the async item can't. */
  const resultsByAddress = useRef(new Map<string, PlaceHit>());

  /** Async source for the shared picker (roadmap 322 — replaces the last
   *  bespoke async dropdown). Typing over the field is an explicit address
   *  edit, so it also stops the map's reverse geocode from overwriting it. */
  const loadPlaces = useCallback(async (query: string): Promise<PickerItem[]> => {
    addressTouched.current = true;
    const hits = await search(query);
    const byAddress = new Map<string, PlaceHit>();
    const items = hits.map(hit => {
      const value = hit.result.parts.address || hit.result.label;
      if (!byAddress.has(value)) byAddress.set(value, hit);
      return { id: value, label: hit.label, detail: value };
    });
    resultsByAddress.current = byAddress;
    return items;
  }, [search]);

  const pickResult = useCallback((hit: PlaceHit) => {
    const { result } = hit;
    const pickedAddress = result.parts.address || result.label;
    skipNextGeocode.current = true;
    pinTouched.current = true;
    pinExplicit.current = true;
    setCenter([result.lat, result.lng]);
    centerRef.current = [result.lat, result.lng];
    setPlace(result.label);
    setParts(result.parts);
    // The field is the saved ADDRESS: take the structured street when the
    // geocoder has one, else the label (a venue with no street line).
    setAddress(pickedAddress);
    // A pick is an explicit choice — let the map's reverse geocode take over
    // again until the user types over it.
    addressTouched.current = false;
  }, []);

  /** Field commit (close): a picked result re-centres the map; anything else
   *  is the manual address override (streets the geocoder can't match). The
   *  confirm step decides whether an inherited pin survives a changed address —
   *  no heuristic guessing here. */
  const commitAddress = useCallback((next: string[]) => {
    const value = (next[0] ?? '').trim();
    const hit = resultsByAddress.current.get(value);
    if (hit) {
      pickResult(hit);
      return;
    }
    addressTouched.current = true;
    setAddress(value);
  }, [pickResult]);

  const onCenterMove = (lat: number, lng: number) => {
    const [clat, clng] = centerRef.current;
    if (Math.abs(clat - lat) < 1e-7 && Math.abs(clng - lng) < 1e-7) {
      // Same spot (Recenter driven or a settled drag) — nothing to update.
      skipNextGeocode.current = false;
      return;
    }
    centerRef.current = [lat, lng];
    setCenter([lat, lng]);
    pinTouched.current = true;
    pinExplicit.current = true;
    if (skipNextGeocode.current) {
      skipNextGeocode.current = false;
      return;
    }
    const s = ++geocodeSeq.current;
    if (geocodeTimer.current !== null) window.clearTimeout(geocodeTimer.current);
    geocodeTimer.current = window.setTimeout(() => {
      getPlacesProvider()
        .reverseGeocode(lat, lng)
        .then(r => {
          if (geocodeSeq.current === s && r) {
            setPlace(r.label);
            setParts(r.parts);
            if (!addressTouched.current) setAddress(r.parts.address || r.label);
          }
        });
    }, GEOCODE_DEBOUNCE_MS);
  };

  const recenter = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      pos => setCenter([pos.coords.latitude, pos.coords.longitude]),
      () => {},
      { timeout: 8000, maximumAge: 60000 },
    );
  };

  // Under-map caption: the resolved place, unless it merely repeats the field
  // (a landmark with no street line resolves to the same text).
  const placeLine = place && place !== address.trim()
    ? place
    : !place && !address.trim() ? 'Search or drag the map to place the pin' : '';

  const namedMode = locationName !== undefined;
  const trimmedName = name.trim();
  const trimmedAddress = address.trim();
  // Named mode: a manually replaced address invalidates an inherited pin unless
  // the user explicitly ticks "Keep existing pin". Search picks / dragged pins
  // and an unchanged original address keep their pin.
  const changedManualAddress = namedMode && trimmedAddress !== initialAddressRef.current.trim();
  // Reserve the choice block's exact height from the first render of a named
  // edit with an inherited pin: blurring the address commits mid-click, so the
  // block must only change visibility — never move the footer under the pointer.
  const reservePinChoice = namedMode && pinTouched.current && !pinExplicit.current;
  const showKeepPinChoice = changedManualAddress && reservePinChoice;
  const dropExistingPin = showKeepPinChoice && !keepExistingPin;
  const keptPin = !dropExistingPin && pinTouched.current;
  const keptPlace = dropExistingPin ? '' : place.trim();

  // Suggested production name while the name field is blank — the same shared
  // suggestedLocationName fallback a blank name saves as.
  const suggestedName = suggestedLocationName(
    trimmedAddress || undefined,
    keptPlace || undefined,
    keptPin ? center[0] : undefined,
    keptPin ? center[1] : undefined,
  );
  const canConfirm = !namedMode || !!(trimmedName || trimmedAddress || keptPlace || keptPin);

  const confirmPick = () => {
    if (!canConfirm) return;
    const picked: PickedLocation = {
      ...(keptPin ? { lat: center[0], lng: center[1] } : {}),
      ...(keptPlace ? { place: keptPlace } : {}),
      ...(dropExistingPin ? {} : (parts || {})),
      address: trimmedAddress || undefined,
      ...(namedMode ? { name: trimmedName || suggestedName } : {}),
    };
    onConfirm(picked, editing ? undefined : (typeOptions.find(t => t.label === typeLabel)?.key ?? defaultType));
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit location' : 'Attach a location'}
      width="max-w-lg"
      icon={<MapPin className="w-3.5 h-3.5" />}
      footer={
        <ModalFooter>
          <ModalFooterButton variant="ghost" onClick={onClose}>Cancel</ModalFooterButton>
          <ModalFooterButton onClick={confirmPick} disabled={!canConfirm}>
            {editing || namedMode ? 'Save location' : 'Attach pin'}
          </ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className="p-6 space-y-4">
        {locationName !== undefined && (
          <div>
            <label htmlFor="location-picker-name" className="block text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-muted)] mb-1">Location name</label>
            <input
              id="location-picker-name"
              type="text"
              aria-label="Location name"
              data-location-name-input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder={suggestedName || 'Name this location'}
              autoComplete="off"
              className={`${TB_INPUT} w-full`}
            />
          </div>
        )}
        {!editing && typeOptions.length > 0 && (
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-muted)] mb-1">Location type</div>
            <SelectDropdown
              value={typeLabel}
              onChange={setTypeLabel}
              options={typeOptions.map(t => t.label)}
              standalone
              placeholder="Location type"
            />
          </div>
        )}
        <PickerField
          values={address ? [address] : []}
          onChange={commitAddress}
          items={[]}
          resolveBy="id"
          mode="single"
          appearance="chip"
          display="names"
          allowFreeText
          placeholder="Search or type an address…"
          loadItems={loadPlaces}
          emptyTitle="Search an address"
          emptyHint="Type a street, city or venue — or drag the map."
          theme="dark"
          panelMinWidth={320}
        />
        {reservePinChoice && (
          <div
            className="rounded-md border border-[color:var(--ui-card-border)] bg-[var(--ui-card-bg)] px-3 py-2"
            style={showKeepPinChoice ? undefined : { visibility: 'hidden' }}
            aria-hidden={!showKeepPinChoice}
          >
            <Checkbox
              variant="plain"
              theme="dark"
              checked={keepExistingPin}
              onChange={setKeepExistingPin}
              label={
                <span className="text-xs text-[color:var(--ui-text)]">
                  Keep existing pin
                  <span className="block text-[10px] text-[color:var(--ui-text-muted)]">
                    Keeps the existing coordinates and place label. Leave unchecked to clear them and use the new address.
                  </span>
                </span>
              }
            />
          </div>
        )}
        <div className="rounded-md overflow-hidden border border-[color:var(--ui-card-border)] relative">
          <MapContainer
            center={center}
            zoom={14}
            scrollWheelZoom={false}
            keyboard={false}
            className="h-full w-full"
            style={{ height: 288 }}
          >
            <TileLayer url={OSM_TILES} attribution={OSM_ATTRIBUTION} />
            <CenterProbe onCenterMove={onCenterMove} />
            <Recenter center={center} />
            <MapResize />
          </MapContainer>
          {/* Static pin at the map's center — never moves while dragging. */}
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-1/2 z-[1000]"
            style={{ transform: 'translate(-50%, -100%)' }}
            dangerouslySetInnerHTML={{ __html: teardropHTML }}
          />
          <button
            onClick={recenter}
            className="absolute right-2 top-2 z-[1000] bg-[var(--ui-panel-bg)]/90 border border-[color:var(--ui-card-border)] rounded p-1.5 text-[color:var(--ui-text)] hover:bg-[var(--ui-item-hover-bg)] transition-colors"
            title="Center on my location"
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="flex items-center justify-between gap-3 text-[11px] text-[color:var(--ui-text-muted)] min-h-4">
          <span className="truncate">{placeLine}</span>
          <span className="shrink-0 text-[color:var(--ui-text-faint)]">{center[0].toFixed(4)}, {center[1].toFixed(4)}</span>
        </div>
      </div>
    </Modal>
  );
};
