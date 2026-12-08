import { Alert, Platform } from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, FieldResponseDTO, FieldCreateDTO, FieldUpdateDTO, getAuthToken } from '@/services/api-client';
import { logger } from '@/services/logger';

export const FIELD_QUERY_KEYS = {
  all: ['fields'] as const,
  detail: (id: string) => ['field', id] as const,
};

/**
 * TanStack Query Hook: Fetch farm parcels (supports including community neighbor plots)
 */
export function useFieldsQuery(includeCommunity: boolean = false, authEnabled: boolean = true) {
  const token = getAuthToken();

  return useQuery<FieldResponseDTO[], Error>({
    queryKey: [...FIELD_QUERY_KEYS.all, token || 'unauthenticated', includeCommunity] as const,
    queryFn: async () => {
      logger.debug('Fetching farmer fields from backend, includeCommunity:', includeCommunity);
      return await api.getFields(includeCommunity);
    },
    enabled: !!token && token.trim() !== '' && authEnabled,
    staleTime: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 60 * 24 * 7, // 7 days persistent cache
    retry: 1,
  });
}

/**
 * TanStack Query Hook: Fetch single field by ID
 */
export function useFieldQuery(fieldId: string | null | undefined) {
  const token = getAuthToken();
  const isValid = !!fieldId && !fieldId.startsWith('field_0');

  return useQuery<FieldResponseDTO, Error>({
    queryKey: FIELD_QUERY_KEYS.detail(fieldId || ''),
    queryFn: async () => {
      if (!isValid) throw new Error('Field ID is required');
      return await api.getField(fieldId!);
    },
    enabled: isValid && !!token,
    staleTime: 1000 * 60 * 15,
    gcTime: 1000 * 60 * 60 * 24 * 7,
  });
}

/**
 * TanStack Mutation Hook: Create new demarcated field parcel
 */
export function useCreateFieldMutation() {
  const queryClient = useQueryClient();

  return useMutation<FieldResponseDTO, Error, FieldCreateDTO>({
    mutationFn: async (newField) => {
      logger.info('Creating field parcel:', newField.field_name);
      return await api.createField(newField);
    },
    onSuccess: (savedField) => {
      logger.info('Field created successfully:', savedField.field_id);
      const normalizedField: FieldResponseDTO = {
        ...savedField,
        is_mine: savedField.is_mine ?? true,
      };
      // Immediately update all cached field lists so the map & home UI reflect the new parcel with zero refetch delay
      queryClient.setQueriesData<FieldResponseDTO[]>(
        { queryKey: FIELD_QUERY_KEYS.all },
        (old) => {
          if (!old) return [normalizedField];
          if (old.some((f) => f.field_id === normalizedField.field_id)) {
            return old.map((f) =>
              f.field_id === normalizedField.field_id ? normalizedField : f
            );
          }
          return [normalizedField, ...old];
        }
      );
      queryClient.invalidateQueries({ queryKey: FIELD_QUERY_KEYS.all });
    },
    onError: (err) => {
      logger.warn('Failed to create field:', err.message);
    },
  });
}

/**
 * TanStack Mutation Hook: Update field parcel details or boundaries
 */
export function useUpdateFieldMutation() {
  const queryClient = useQueryClient();

  return useMutation<FieldResponseDTO, Error, { fieldId: string; data: FieldUpdateDTO }>({
    mutationFn: async ({ fieldId, data }) => {
      logger.info('Updating field:', fieldId);
      return await api.updateField(fieldId, data);
    },
    onSuccess: (updated) => {
      logger.info('Field updated successfully:', updated.field_id);
      queryClient.setQueriesData<FieldResponseDTO[]>(
        { queryKey: FIELD_QUERY_KEYS.all },
        (old) =>
          old
            ? old.map((f) => (f.field_id === updated.field_id ? { ...f, ...updated } : f))
            : old
      );
      queryClient.setQueryData(FIELD_QUERY_KEYS.detail(updated.field_id), updated);
      queryClient.invalidateQueries({ queryKey: FIELD_QUERY_KEYS.all });
      queryClient.invalidateQueries({ queryKey: FIELD_QUERY_KEYS.detail(updated.field_id) });
    },
    onError: (err) => {
      logger.warn('Failed to update field:', err.message);
    },
  });
}

/**
 * TanStack Mutation Hook: Delete field parcel (with instant optimistic removal + rollback on error)
 */
export function useDeleteFieldMutation() {
  const queryClient = useQueryClient();

  return useMutation<
    void,
    Error,
    string,
    { previousQueries: [readonly unknown[], FieldResponseDTO[] | undefined][] }
  >({
    mutationFn: async (fieldId) => {
      logger.info('Deleting field:', fieldId);
      return await api.deleteField(fieldId);
    },
    onMutate: async (fieldId) => {
      await queryClient.cancelQueries({ queryKey: FIELD_QUERY_KEYS.all });
      const previousQueries = queryClient.getQueriesData<FieldResponseDTO[]>({
        queryKey: FIELD_QUERY_KEYS.all,
      });

      // Optimistically remove the deleted field from all cached field lists immediately
      queryClient.setQueriesData<FieldResponseDTO[]>(
        { queryKey: FIELD_QUERY_KEYS.all },
        (old) => (old ? old.filter((f) => f.field_id !== fieldId) : old)
      );

      return { previousQueries };
    },
    onError: (err, _fieldId, context) => {
      logger.warn('Failed to delete field:', err.message);
      if (context?.previousQueries) {
        context.previousQueries.forEach(([queryKey, data]) => {
          queryClient.setQueryData(queryKey, data);
        });
      }
    },
    onSuccess: (_, fieldId) => {
      logger.info('Field deleted successfully:', fieldId);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: FIELD_QUERY_KEYS.all });
    },
  });
}

/**
 * Prompts the user to confirm permanent deletion of a field across Native and Web.
 */
export function confirmFieldDeletion(
  fieldName: string,
  isUrdu: boolean,
  onConfirm: () => void
) {
  const title = isUrdu ? 'کھیت حذف کریں؟' : 'Delete Field?';
  const message = isUrdu
    ? `کیا آپ واقعی "${fieldName}" اور اس کا تمام فصل و مشاہداتی ریکارڈ ہمیشہ کے لیے حذف کرنا چاہتے ہیں؟`
    : `Are you sure you want to permanently delete "${fieldName}" along with its crop cycles and observations?`;

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    if (window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }

  Alert.alert(title, message, [
    { text: isUrdu ? 'منسوخ' : 'Cancel', style: 'cancel' },
    {
      text: isUrdu ? 'حذف کریں' : 'Delete',
      style: 'destructive',
      onPress: onConfirm,
    },
  ]);
}

