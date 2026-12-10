import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, AuthResponseDTO, UserProfileDTO, getAuthToken } from '@/services/api-client';
import { logger } from '@/services/logger';

export const AUTH_ME_QUERY_KEY = ['authMe'] as const;

export interface LoginParams {
  phoneNumber: string;
  pinOrPass: string;
}

export interface RegisterParams {
  fullName: string;
  phoneNumber: string;
  password: string;
  district?: string;
  role?: string;
  languagePref?: string;
}

export interface UpdateProfileParams {
  full_name?: string;
  district?: string;
  language_pref?: string;
  is_profile_public?: boolean;
}

/**
 * TanStack Query Hook: Fetch logged-in user's live profile (including privacy setting)
 */
export function useCurrentUserProfileQuery() {
  const token = getAuthToken();
  return useQuery<UserProfileDTO, Error>({
    queryKey: [...AUTH_ME_QUERY_KEY, token || 'unauthenticated'] as const,
    queryFn: () => api.getMe(),
    enabled: !!token && token.trim() !== '',
    staleTime: 1000 * 60 * 5,
    retry: 1,
  });
}

/**
 * TanStack Mutation Hook: Update user profile & account privacy visibility
 */
export function useUpdateProfileMutation() {
  const queryClient = useQueryClient();

  return useMutation<UserProfileDTO, Error, UpdateProfileParams>({
    mutationFn: async (params) => {
      logger.info('[NextGenYield:Auth] Updating user profile:', params);
      return await api.updateMe(params);
    },
    onSuccess: (updated) => {
      queryClient.setQueriesData<UserProfileDTO>({ queryKey: AUTH_ME_QUERY_KEY }, updated);
      queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['fields'] });
    },
    onError: (err) => {
      logger.warn('[NextGenYield:Auth] Failed to update profile:', err.message);
    },
  });
}

/**
 * TanStack Mutation Hook: Farmer / User Login
 */
export function useLoginMutation() {
  return useMutation<AuthResponseDTO, Error, LoginParams>({
    mutationFn: async ({ phoneNumber, pinOrPass }) => {
      logger.info('TanStack useLoginMutation triggered for:', phoneNumber);
      return await api.login(phoneNumber, pinOrPass);
    },
    onError: (error) => {
      logger.warn('Login mutation notice:', error.message);
    },
    onSuccess: (data) => {
      logger.info('Login mutation succeeded for user:', data.user.full_name);
    },
  });
}

/**
 * TanStack Mutation Hook: Farmer / User Registration
 */
export function useRegisterMutation() {
  return useMutation<AuthResponseDTO, Error, RegisterParams>({
    mutationFn: async (params) => {
      logger.info('TanStack useRegisterMutation triggered for:', params.phoneNumber);
      return await api.register(params);
    },
    onError: (error) => {
      logger.warn('Register mutation notice:', error.message);
    },
    onSuccess: (data) => {
      logger.info('Register mutation succeeded for user:', data.user.full_name);
    },
  });
}

