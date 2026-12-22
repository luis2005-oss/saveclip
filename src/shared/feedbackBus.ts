type Listener = (label: string) => void;
let listener: Listener | null = null;

/** Dispara el modal compacto con check animado ("Guardado" / "Descargando") sin acoplar servicios a UI. */
export function showFeedbackModal(label: string) {
  listener?.(label);
}

export function subscribeFeedbackModal(next: Listener) {
  listener = next;
  return () => {
    if (listener === next) listener = null;
  };
}
