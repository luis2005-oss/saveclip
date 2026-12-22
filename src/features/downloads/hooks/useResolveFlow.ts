import { useCallback, useEffect, useRef, useState } from 'react';

import { toAppError } from '@/core/api/errors';
import type { AppError } from '@/core/api/errors';
import { resolverChain } from '@/core/resolvers';
import type {
  ResolverChain,
  ResolverContext,
  ResolverResult,
} from '@/core/resolvers/ResolverChain';

type ResolveStatus = 'idle' | 'loading' | 'ready' | 'error';
type ResolveState = {
  status: ResolveStatus;
  info: ResolverResult | null;
  error: AppError | null;
};

/**
 * Resuelve un enlace/página a un video con sus calidades.
 * Cancela peticiones HTTP obsoletas con AbortController e ignora respuestas tardías.
 */
export function useResolveFlow() {
  const [state, setState] = useState<ResolveState>({ status: 'idle', info: null, error: null });
  const requestId = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);

  const resolve = useCallback(
    async (ctx: ResolverContext, chain: ResolverChain = resolverChain) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;

      const id = ++requestId.current;
      setState({ status: 'loading', info: null, error: null });
      try {
        const info = await chain.resolve({ ...ctx, signal: controller.signal });
        if (id === requestId.current && !controller.signal.aborted) {
          setState({ status: 'ready', info, error: null });
        }
      } catch (error) {
        const appError = toAppError(error);
        if (appError.code === 'CANCELLED') return;
        if (id === requestId.current && !controller.signal.aborted) {
          setState({ status: 'error', info: null, error: appError });
        }
      }
    },
    [],
  );

  const reset = useCallback(() => {
    requestId.current += 1;
    controllerRef.current?.abort();
    controllerRef.current = null;
    setState({ status: 'idle', info: null, error: null });
  }, []);

  useEffect(() => () => controllerRef.current?.abort(), []);

  return { ...state, resolve, reset };
}
