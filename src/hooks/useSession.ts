import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../api/client';

export type Session = {
  id: string;
  name: string;
  email: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  roles: string[];
  permissions: string[];
};
export function useSession() {
  return useQuery({
    queryKey: ['session'],
    queryFn: () => apiClient.get<{ data: Session }>('/auth/me'),
    enabled: Boolean(localStorage.getItem('teamsphere.token')),
    retry: false,
  });
}
