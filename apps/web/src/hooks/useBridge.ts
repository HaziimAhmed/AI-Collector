import { useMutation, useQuery } from '@tanstack/react-query';
import { bridge, type ValidateType } from '@/api/bridge/bridgeClient';

// Hooks for the local engine bridge. The status is checked every 15 seconds
// (owner decision Q10). Agents, tasks and skills are read only once the bridge
// answers, and a failed bridge call is never retried silently with other data.

export const BRIDGE_REFRESH_MS = 15_000;

export const useBridgeStatus = () =>
  useQuery({ queryKey: ['bridge', 'status'], queryFn: () => bridge.getStatus(), refetchInterval: BRIDGE_REFRESH_MS, retry: false, staleTime: 0 });

const after = (connected: boolean) => ({ enabled: connected, retry: false, staleTime: 60_000 });

export const useBridgeAgents = (connected: boolean) => useQuery({ queryKey: ['bridge', 'agents'], queryFn: () => bridge.getAgents(), ...after(connected) });
export const useBridgeTasks = (connected: boolean) => useQuery({ queryKey: ['bridge', 'tasks'], queryFn: () => bridge.getTasks(), ...after(connected) });
export const useBridgeSkills = (connected: boolean) => useQuery({ queryKey: ['bridge', 'skills'], queryFn: () => bridge.getSkills(), ...after(connected) });

export const useBridgeValidate = () =>
  useMutation({ mutationFn: ({ type, item }: { type: ValidateType; item: unknown }) => bridge.validate(type, item) });
