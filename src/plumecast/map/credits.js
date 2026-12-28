import * as Cesium from 'cesium';

/** Add data credits to the map's "Data attribution" popover. */
export function registerDataCredits(viewer, credits) {
  const display = viewer?.creditDisplay;
  if (typeof display?.addStaticCredit !== 'function') return;
  // showOnScreen=false keeps them in the popover, off the one-line credit bar.
  for (const { html } of credits) display.addStaticCredit(new Cesium.Credit(html, false));
}
