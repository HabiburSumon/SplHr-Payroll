import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Business, Department, Designation, EmployeeRow, Grade, Page } from '../api/types';

export function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export const useDepartments = (enabled = true) =>
  useQuery({ queryKey: ['departments', 'flat'], enabled, queryFn: async () => (await api.get<Department[]>('/departments')).data, staleTime: 60_000 });

export const useGrades = (enabled = true) =>
  useQuery({ queryKey: ['grades'], enabled, queryFn: async () => (await api.get<Grade[]>('/grades')).data, staleTime: 60_000 });

export const useDesignations = (departmentId?: string, enabled = true) =>
  useQuery({
    queryKey: ['designations', departmentId ?? 'all'],
    enabled,
    queryFn: async () => (await api.get<Designation[]>('/designations', { params: { departmentId: departmentId || undefined } })).data,
    staleTime: 60_000,
  });

/** People pickers (manager, department head). Server-scoped, so people only see who they are allowed to. */
export const useEmployeeOptions = (enabled = true) =>
  useQuery({
    queryKey: ['employees', 'options'],
    enabled,
    queryFn: async () => (await api.get<Page<EmployeeRow>>('/employees', { params: { limit: 100, sortBy: 'name' } })).data.data,
    staleTime: 60_000,
  });

export const useBusinesses = (enabled = true) =>
  useQuery({ queryKey: ['businesses'], enabled, queryFn: async () => (await api.get<Business[]>('/businesses')).data, staleTime: 60_000 });
