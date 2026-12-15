// Runtime-neutral location types shared by the browser app and the Cloudflare
// Worker (workers/rooms), which type-checks store modules that need these
// shapes. Keep this module free of browser/Vite globals and runtime imports.

/** A resolved place: human label + optional structured parts. Coordinates are
 *  absent when the user only typed an address — a saved location may have no
 *  pin (imported/typed rows), and saving must not invent one. */
export interface PickedLocation {
  /** Production name typed in the picker's naming field (never the map label). */
  name?: string;
  lat?: number;
  lng?: number;
  place?: string;
  address?: string;
  city?: string;
  postcode?: string;
  country?: string;
}
