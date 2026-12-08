import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  pendingScanQueue,
  PendingScanItem,
  EnqueuePendingScanInput,
  isConnectivityOrServerUnavailableError,
} from '@/services/pending-scan-queue';
import { predictGrowthStage } from '@/services/growth-stage-api';
import { logger } from '@/services/logger';

export const PENDING_SCANS_QUERY_KEY = ['pendingScans'] as const;

export function usePendingScansQuery() {
  return useQuery<PendingScanItem[], Error>({
    queryKey: PENDING_SCANS_QUERY_KEY,
    queryFn: () => pendingScanQueue.list(),
    staleTime: 0,
  });
}

export function useEnqueuePendingScanMutation() {
  const queryClient = useQueryClient();

  return useMutation<PendingScanItem, Error, EnqueuePendingScanInput>({
    mutationFn: (input) => pendingScanQueue.enqueue(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PENDING_SCANS_QUERY_KEY });
    },
  });
}

export function useRemovePendingScanMutation() {
  const queryClient = useQueryClient();

  return useMutation<void, Error, string>({
    mutationFn: (id) => pendingScanQueue.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PENDING_SCANS_QUERY_KEY });
    },
  });
}

export function useProcessPendingScanMutation(baseUrl: string) {
  const queryClient = useQueryClient();

  return useMutation<PendingScanItem | null, Error, PendingScanItem>({
    mutationFn: async (item) => {
      await pendingScanQueue.update(item.id, {
        status: 'processing',
        errorMessage: undefined,
      });
      queryClient.invalidateQueries({ queryKey: PENDING_SCANS_QUERY_KEY });

      try {
        const prediction = await predictGrowthStage({
          imageUri: item.imageUri,
          fieldId: item.fieldId,
          cropType: item.cropType || 'wheat',
          baseUrl,
        });

        const updated = await pendingScanQueue.update(item.id, {
          status: 'completed',
          prediction,
          errorMessage: undefined,
          processedAt: new Date().toISOString(),
        });
        logger.info('[NextGenYield:PendingScans] Synced queued scan:', {
          id: item.id,
          stage: prediction.stage_name,
          confidence: prediction.confidence,
        });
        return updated;
      } catch (err: any) {
        const message = err?.message || `Failed to connect to AI server at ${baseUrl}`;
        const stillRetryable = isConnectivityOrServerUnavailableError(err);
        await pendingScanQueue.update(item.id, {
          status: stillRetryable ? 'pending' : 'failed',
          errorMessage: message,
        });
        logger.warn('[NextGenYield:PendingScans] Queued scan sync attempt failed:', {
          id: item.id,
          retryable: stillRetryable,
          message,
        });
        throw new Error(message);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: PENDING_SCANS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['serverHealth', baseUrl] });
    },
  });
}
