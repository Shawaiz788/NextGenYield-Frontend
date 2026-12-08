import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ObservationResponseDTO, UploadObservationParams, getAuthToken } from '@/services/api-client';
import { logger } from '@/services/logger';

export const OBSERVATION_QUERY_KEYS = {
  byCycle: (cycleId: string) => ['observations', cycleId] as const,
};

/**
 * TanStack Query Hook: Fetch timeline of canopy observations for a cycle
 */
export function useObservationsQuery(cycleId: string | null | undefined) {
  const token = getAuthToken();

  return useQuery<ObservationResponseDTO[], Error>({
    queryKey: OBSERVATION_QUERY_KEYS.byCycle(cycleId || ''),
    queryFn: async () => {
      if (!cycleId) return [];
      logger.debug('Fetching canopy observations for cycle:', cycleId);
      return await api.getObservations(cycleId);
    },
    enabled: !!cycleId && !!token,
    staleTime: 1000 * 60 * 15, // 15 minutes: serve immediately from cache
    gcTime: 1000 * 60 * 60 * 24 * 7,
    retry: 1,
  });
}

/**
 * TanStack Mutation Hook: Upload canopy scan observation to Supabase Storage and DB
 */
export function useUploadObservationMutation() {
  const queryClient = useQueryClient();

  return useMutation<ObservationResponseDTO, Error, UploadObservationParams>({
    mutationFn: async (params) => {
      logger.info('Uploading canopy observation for cycle:', params.cycleId, 'stage:', params.stageName);
      return await api.uploadObservation(params);
    },
    onSuccess: (savedObs) => {
      logger.info('Observation uploaded successfully:', savedObs.observation_id);
      queryClient.setQueryData<ObservationResponseDTO[]>(
        OBSERVATION_QUERY_KEYS.byCycle(savedObs.cycle_id),
        (old) => {
          if (!old) return [savedObs];
          if (old.some((o) => o.observation_id === savedObs.observation_id)) return old;
          return [...old, savedObs];
        }
      );
      queryClient.invalidateQueries({ queryKey: OBSERVATION_QUERY_KEYS.byCycle(savedObs.cycle_id) });
      queryClient.invalidateQueries({ queryKey: ['fieldDecision'] });
      queryClient.invalidateQueries({ queryKey: ['fields'] });
    },
    onError: (err) => {
      logger.warn('Failed to upload observation:', err.message);
    },
  });
}

