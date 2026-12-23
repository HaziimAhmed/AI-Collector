import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import type { PlanOptions, ResearchInput, TaskName } from '@/api/types';

// One hook per API call. Screens never call the API object directly, so the
// mock and the future engine client are interchangeable.

export const useSystemStatus = () => useQuery({ queryKey: ['status'], queryFn: () => api.getSystemStatus() });
export const useDashboard = () => useQuery({ queryKey: ['dashboard'], queryFn: () => api.getDashboard() });
export const useLatestResearch = () => useQuery({ queryKey: ['research', 'latest'], queryFn: () => api.getLatestResearch() });
export const useRunResearch = () => useMutation({ mutationFn: (input: ResearchInput) => api.runResearch(input) });
export const useAudiencePlan = (options: PlanOptions) =>
  useQuery({ queryKey: ['plan', options], queryFn: () => api.proposeAudienceTests(options) });
export const useCompetitors = () => useQuery({ queryKey: ['competitors'], queryFn: () => api.getCompetitorAnalysis() });
export const useLeadQuality = () => useQuery({ queryKey: ['leads'], queryFn: () => api.getLeadQuality() });
export const useAdsPerformance = (rangeDays: number) =>
  useQuery({ queryKey: ['ads', rangeDays], queryFn: () => api.getAdsPerformance(rangeDays) });
export const useRecommendations = () => useQuery({ queryKey: ['recommendations'], queryFn: () => api.getRecommendations() });
export const useAgents = () => useQuery({ queryKey: ['agents'], queryFn: () => api.listAgents() });
export const useSimulateTask = () => useMutation({ mutationFn: (task: TaskName) => api.simulateTask(task) });
export const useSkills = () => useQuery({ queryKey: ['skills'], queryFn: () => api.listSkills() });
export const useRuns = () => useQuery({ queryKey: ['runs'], queryFn: () => api.listRuns() });
export const useRun = (id: string | undefined) =>
  useQuery({ queryKey: ['run', id], queryFn: () => api.getRun(id!), enabled: Boolean(id) });
export const useUsers = () => useQuery({ queryKey: ['users'], queryFn: () => api.listUsers() });
