# Client-side PDF engine (vendored)

`fulgur/` and `fonts/` are copied from the POC repo
(`lemon-pdf-poc/out/wasm-patched3/pkg` and the bundled Liberation Sans faces).

- Engine build: patched fulgur 0.41.0, 3 Dec 2026.
- `fulgur_wasm_bg.wasm` sha256
  `220a5810445bb0c4d98c4730e2fa883e801f1975c39312bd42eff26d2a24390f`.
- Licences: fulgur MIT/Apache-2.0; Liberation Sans OFL 1.1.
- Do not hand-edit the vendored files. Rebuild them from the POC engine and
  copy the wasm-pack output plus the four Liberation TTFs.
- Loaded lazily by `engine.ts`; the initial app bundle never includes the
  wasm. The print dialog's Export PDF downloads the result directly (no Web
  Share sheet); the report is rendered off-screen, never in a visible print
  view. The POC gate: 30-day Call Sheet 0.94%, corpus 218/218 pages, six
  designs byte-identical in WebKit and Chromium.
