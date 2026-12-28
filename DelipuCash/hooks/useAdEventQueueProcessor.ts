/**
 * useAdEventQueueProcessor
 *
 * Mount once in _layout.tsx to replay persisted ad tracking events after
 * hydration, on reconnect, and after a 500ms debounce on new enqueues. Prunes
 * events older than MAX_AD_EVENT_AGE_MS, drops non-retryable failures immediately,
 * halts mid-drain when offline without burning retries, and discards retryable
 * failures after MAX_RETRIES attempts.
 */
import { useEffect, useRef } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { adApi } from '@/services/adApi';
import { useAdEventQueueStore, type QueuedAdEvent } from '@/store/AdEventQueueStore';
import type { AdImpressionPayload, AdClickPayload } from '@/services/adApi';

const MAX_RETRIES = 3;
const ENQUEUE_FLUSH_DEBOUNCE_MS = 500;

interface SendOutcome {
  ok: boolean;
  retryable: boolean;
}

async function sendQueuedEvent(ev: QueuedAdEvent): Promise<SendOutcome> {
  const res =
    ev.kind === 'impression'
      ? await adApi.recordAdImpression(ev.payload as AdImpressionPayload)
      : await adApi.recordAdClick(ev.payload as AdClickPayload);
  return {
    ok: !!res?.success,
    retryable: res?.retryable !== false,
  };
}

export function useAdEventQueueProcessor() {
  const isProcessingRef = useRef(false);

  useEffect(() => {
    let disposed = false;
    let needsRerun = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const flush = async () => {
      if (disposed) return;
      if (isProcessingRef.current) {
        needsRerun = true;
        return;
      }
      if (!onlineManager.isOnline()) return;

      useAdEventQueueStore.getState().pruneExpired();
      const { pending: snapshot, generation: startGen } = useAdEventQueueStore.getState();
      const pending = [...snapshot];
      if (pending.length === 0) return;

      isProcessingRef.current = true;
      try {
        for (const ev of pending) {
          if (
            disposed ||
            !onlineManager.isOnline() ||
            useAdEventQueueStore.getState().generation !== startGen
          ) {
            break;
          }

          let outcome: SendOutcome = { ok: false, retryable: true };
          try {
            outcome = await sendQueuedEvent(ev);
          } catch {
            outcome = { ok: false, retryable: true };
          }

          const store = useAdEventQueueStore.getState();
          if (store.generation !== startGen) break;

          if (outcome.ok || !outcome.retryable) {
            store.remove(ev.eventId);
          } else if (!onlineManager.isOnline()) {
            break;
          } else if (ev.retries + 1 >= MAX_RETRIES) {
            store.remove(ev.eventId);
          } else {
            store.bumpRetry(ev.eventId);
          }
        }
      } finally {
        isProcessingRef.current = false;
        const shouldRerun =
          needsRerun &&
          !disposed &&
          onlineManager.isOnline() &&
          useAdEventQueueStore.getState().pending.length > 0;
        needsRerun = false;
        if (shouldRerun) {
          flush();
        }
      }
    };

    const startInitialFlush = () => {
      if (!disposed && onlineManager.isOnline()) {
        flush();
      }
    };

    const unsubHydration = useAdEventQueueStore.persist.hasHydrated()
      ? null
      : useAdEventQueueStore.persist.onFinishHydration(startInitialFlush);

    if (useAdEventQueueStore.persist.hasHydrated()) {
      startInitialFlush();
    }

    const unsubOnline = onlineManager.subscribe((isOnline) => {
      if (isOnline) flush();
    });

    const unsubQueue = useAdEventQueueStore.subscribe((state, prevState) => {
      const nextLast = state.pending[state.pending.length - 1]?.eventId;
      const prevLast = prevState.pending[prevState.pending.length - 1]?.eventId;
      if (!nextLast || nextLast === prevLast) return;
      if (!onlineManager.isOnline()) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        flush();
      }, ENQUEUE_FLUSH_DEBOUNCE_MS);
    });

    return () => {
      disposed = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      if (unsubHydration) unsubHydration();
      unsubOnline();
      unsubQueue();
    };
  }, []);
}
