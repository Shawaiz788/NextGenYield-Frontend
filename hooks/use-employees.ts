import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  api,
  FarmEmployeeDTO,
  EmployeeCreateDTO,
  EmployeeLookupDTO,
  AssignFieldsDTO,
  FieldResponseDTO,
} from '@/services/api-client';
import { FIELD_QUERY_KEYS } from '@/hooks/use-fields';
import { logger } from '@/services/logger';

export const EMPLOYEE_QUERY_KEYS = {
  all: ['farm_employees'] as const,
  invitations: ['farm_employee_invitations'] as const,
  assignedToMe: ['fields_assigned_to_me'] as const,
};

export function useEmployeesQuery(enabled = true) {
  return useQuery<FarmEmployeeDTO[], Error>({
    queryKey: EMPLOYEE_QUERY_KEYS.all,
    queryFn: async () => {
      logger.debug('[NextGenYield:Team] Fetching farm employees list');
      return await api.getEmployees();
    },
    enabled,
    staleTime: 1000 * 60 * 2,
    retry: 1,
  });
}

export function useMyInvitationsQuery(enabled = true) {
  return useQuery<FarmEmployeeDTO[], Error>({
    queryKey: EMPLOYEE_QUERY_KEYS.invitations,
    queryFn: async () => {
      logger.debug('[NextGenYield:Team] Fetching incoming team invitations');
      return await api.getMyInvitations();
    },
    enabled,
    staleTime: 1000 * 30,
    retry: 1,
  });
}

export function useAssignedToMeFieldsQuery(enabled = true) {
  return useQuery<FieldResponseDTO[], Error>({
    queryKey: EMPLOYEE_QUERY_KEYS.assignedToMe,
    queryFn: async () => {
      logger.debug('[NextGenYield:Team] Fetching fields assigned to employee');
      return await api.getAssignedToMeFields();
    },
    enabled,
    staleTime: 1000 * 60 * 5,
  });
}

export function useEmployeeLookupMutation() {
  return useMutation<EmployeeLookupDTO, Error, string>({
    mutationFn: async (phone) => {
      logger.debug('[NextGenYield:Team] Looking up employee by phone');
      return await api.lookupEmployeeByPhone(phone);
    },
  });
}

export function useAddEmployeeMutation() {
  const queryClient = useQueryClient();
  return useMutation<FarmEmployeeDTO, Error, EmployeeCreateDTO>({
    mutationFn: async (dto) => {
      logger.info('[NextGenYield:Team] Sending farm employee invitation:', dto.employee_name, dto.employee_phone);
      return await api.addEmployee(dto);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: EMPLOYEE_QUERY_KEYS.all });
    },
  });
}

export function useResendInvitationMutation() {
  const queryClient = useQueryClient();
  return useMutation<FarmEmployeeDTO, Error, string>({
    mutationFn: async (employeeRecordId) => {
      logger.info('[NextGenYield:Team] Resending employee invitation:', employeeRecordId);
      return await api.resendEmployeeInvitation(employeeRecordId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: EMPLOYEE_QUERY_KEYS.all });
    },
  });
}

export function useAssignFieldsMutation() {
  const queryClient = useQueryClient();
  return useMutation<FarmEmployeeDTO, Error, { employeeRecordId: string; data: AssignFieldsDTO }>({
    mutationFn: async ({ employeeRecordId, data }) => {
      logger.info('[NextGenYield:Team] Assigning fields to employee:', employeeRecordId);
      return await api.assignFieldsToEmployee(employeeRecordId, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: EMPLOYEE_QUERY_KEYS.all });
      queryClient.invalidateQueries({ queryKey: FIELD_QUERY_KEYS.all });
    },
  });
}

export function useDeleteEmployeeMutation() {
  const queryClient = useQueryClient();
  return useMutation<void, Error, string>({
    mutationFn: async (employeeRecordId) => {
      logger.info('[NextGenYield:Team] Removing employee / cancelling invitation:', employeeRecordId);
      return await api.deleteEmployee(employeeRecordId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: EMPLOYEE_QUERY_KEYS.all });
    },
  });
}

export function useAcceptInvitationMutation() {
  const queryClient = useQueryClient();
  return useMutation<FarmEmployeeDTO, Error, string>({
    mutationFn: async (employeeRecordId) => {
      logger.info('[NextGenYield:Team] Accepting farm team invitation:', employeeRecordId);
      return await api.acceptInvitation(employeeRecordId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: EMPLOYEE_QUERY_KEYS.invitations });
      queryClient.invalidateQueries({ queryKey: EMPLOYEE_QUERY_KEYS.assignedToMe });
      queryClient.invalidateQueries({ queryKey: FIELD_QUERY_KEYS.all });
      queryClient.invalidateQueries({ queryKey: ['crop-cycles'] });
      queryClient.invalidateQueries({ queryKey: ['observations'] });
      queryClient.invalidateQueries({ queryKey: ['fieldDecision'] });
    },
  });
}

export function useRejectInvitationMutation() {
  const queryClient = useQueryClient();
  return useMutation<FarmEmployeeDTO, Error, string>({
    mutationFn: async (employeeRecordId) => {
      logger.info('[NextGenYield:Team] Rejecting farm team invitation:', employeeRecordId);
      return await api.rejectInvitation(employeeRecordId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: EMPLOYEE_QUERY_KEYS.invitations });
    },
  });
}

export function useLeaveFarmTeamMutation() {
  const queryClient = useQueryClient();
  return useMutation<void, Error, string>({
    mutationFn: async (employeeRecordId) => {
      logger.info('[NextGenYield:Team] Leaving farm team:', employeeRecordId);
      return await api.leaveFarmTeam(employeeRecordId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: EMPLOYEE_QUERY_KEYS.invitations });
      queryClient.invalidateQueries({ queryKey: EMPLOYEE_QUERY_KEYS.assignedToMe });
      queryClient.invalidateQueries({ queryKey: FIELD_QUERY_KEYS.all });
      queryClient.invalidateQueries({ queryKey: ['crop-cycles'] });
      queryClient.invalidateQueries({ queryKey: ['observations'] });
      queryClient.invalidateQueries({ queryKey: ['fieldDecision'] });
    },
  });
}
