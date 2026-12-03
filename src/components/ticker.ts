/**
 * A steady tick that keeps going in a background tab. Browsers stop requestAnimationFrame and slow
 * page timers to once a second (or a minute) when the tab is hidden, but a dedicated worker's timer
 * keeps its pace, so a recording can carry on while the user does something else.
 */
export function startTicker(fps: number, onTick: () => void): () => void {
  const src = `setInterval(() => postMessage(0), ${Math.round(1000 / fps)});`;
  const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
  const worker = new Worker(url);
  worker.onmessage = onTick;
  return () => {
    worker.terminate();
    URL.revokeObjectURL(url);
  };
}
