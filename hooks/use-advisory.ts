import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  api,
  AdvisoryRuleDTO,
  AgronomicDecisionDTO,
  DecisionEvaluatePayloadDTO,
  getAuthToken,
} from '@/services/api-client';
import { decisionCache, CachedDecisionEntry } from '@/services/decision-cache';
import { logger } from '@/services/logger';

export const ADVISORY_QUERY_KEYS = {
  all: ['advisoryRules'] as const,
  stage: (index: number) => ['advisoryRule', index] as const,
  decision: (fieldId?: string) => ['fieldDecision', fieldId ?? null] as const,
};

/**
 * TanStack Query Hook: Fetch all static baseline agronomic advisory rules
 */
export function useAdvisoryRulesQuery() {
  const token = getAuthToken();

  return useQuery<AdvisoryRuleDTO[], Error>({
    queryKey: ADVISORY_QUERY_KEYS.all,
    queryFn: async () => {
      logger.debug('[NextGenYield:Advisory] Fetching baseline advisory rules');
      return await api.getAdvisoryRules();
    },
    enabled: !!token,
    staleTime: 1000 * 60 * 5,
    retry: 1,
  });
}

/**
 * TanStack Query Hook: Fetch specific baseline advisory rule for growth stage index
 */
export function useAdvisoryRuleQuery(stageIndex: number) {
  const token = getAuthToken();

  return useQuery<AdvisoryRuleDTO, Error>({
    queryKey: ADVISORY_QUERY_KEYS.stage(stageIndex),
    queryFn: async () => {
      logger.debug('[NextGenYield:Advisory] Fetching advisory rule for stage index:', stageIndex);
      return await api.getAdvisoryRule(stageIndex);
    },
    enabled: stageIndex >= 0 && !!token,
    staleTime: 1000 * 60 * 5,
  });
}

/**
 * TanStack Query Hook: Live context-aware deterministic decision for a field,
 * paired with persistent AsyncStorage offline cache (Report UC-6 Alt-Flow 2-A & §4.4.2).
 */
export function useFieldDecisionQuery(fieldId?: string, enabled: boolean = true) {
  const token = getAuthToken();
  const isValidField = Boolean(fieldId && !fieldId.startsWith('field_0'));
  const [cachedEntry, setCachedEntry] = useState<CachedDecisionEntry | null>(null);

  useEffect(() => {
    let active = true;
    if (!isValidField || !fieldId) {
      setCachedEntry(null);
      return;
    }
    decisionCache.load(fieldId).then((entry) => {
      if (active) setCachedEntry(entry);
    });
    return () => {
      active = false;
    };
  }, [fieldId, isValidField]);

  const query = useQuery<AgronomicDecisionDTO | null, Error>({
    queryKey: ADVISORY_QUERY_KEYS.decision(fieldId),
    queryFn: async () => {
      if (!fieldId) return null;
      try {
        logger.debug('[NextGenYield:Advisory] Evaluating live deterministic decision for field:', fieldId);
        const live = await api.getFieldDecision(fieldId);
        await decisionCache.save(fieldId, live);
        setCachedEntry({ decision: live, cachedAt: live.computed_at || new Date().toISOString() });
        return live;
      } catch (err: any) {
        if (err?.status === 404 || err?.message?.includes('No active crop cycle')) {
          return null;
        }
        throw err;
      }
    },
    enabled: Boolean(enabled && token && isValidField),
    staleTime: 1000 * 60 * 5,
    retry: 1,
  });

  const isServingCache = Boolean(!query.data && query.isError && cachedEntry?.decision);

  return {
    ...query,
    decision: query.data || (isServingCache ? cachedEntry?.decision ?? null : null),
    isServingCache,
    cachedAt: cachedEntry?.cachedAt ?? null,
  };
}

/**
 * TanStack Mutation Hook: Stateless What-If Scenario Simulator (POST /advisory/evaluate).
 */
export function useEvaluateDecisionMutation() {
  return useMutation<AgronomicDecisionDTO, Error, DecisionEvaluatePayloadDTO>({
    mutationFn: async (payload) => {
      logger.debug('[NextGenYield:Advisory] Running What-If scenario evaluation');
      return await api.evaluateDecision(payload);
    },
  });
}
