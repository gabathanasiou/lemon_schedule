export function pinRibbonGeometry(source: HTMLElement, clone: HTMLElement): void {
  const targets = clone.querySelectorAll<HTMLElement>('[data-rm-scene]');
  source.querySelectorAll<HTMLElement>('[data-rm-scene]').forEach((el, i) => {
    // Resolved tracks are logical CSS px inside the scale wrapper — copy as-is.
    const tracks = getComputedStyle(el).gridTemplateRows;
    if (tracks && tracks !== 'none') targets[i].style.gridTemplateRows = tracks;
  });
}
