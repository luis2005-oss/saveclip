import { createQueueScheduler } from './queueScheduler';

/**
 * Fachada pública del motor de descargas (singleton sin UI).
 * Delega planificación, transferencia, progreso, guardado e historial en módulos dedicados.
 */
export const downloadEngine = createQueueScheduler();
