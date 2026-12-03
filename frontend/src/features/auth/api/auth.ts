'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import type { CurrentUser } from '@/entities/user';
import { apiFetch } from '@/shared/api';

type AuthResponse = {
  user: CurrentUser;
};

type MessageResponse = {
  message: string;
};

export type { AuthResponse, MessageResponse };

export function useGetSettings() {
  return useQuery({
    queryKey: ['auth-settings'],
    queryFn: () => apiFetch<{ emailEnabled: boolean }>('/auth/settings'),
    staleTime: Infinity,
  });
}

export function useResendVerification() {
  return useMutation({
    mutationFn: (data: { email: string }) =>
      apiFetch<MessageResponse>('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  });
}

export function useVerifyEmail() {
  return useMutation({
    mutationFn: (data: { email: string; code: string; password: string }) =>
      apiFetch<MessageResponse>('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: (data: { email: string }) =>
      apiFetch<MessageResponse>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: (data: { email: string; code: string; newPassword: string }) =>
      apiFetch<MessageResponse>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  });
}

export function useUpdateName() {
  return useMutation({
    mutationFn: (data: { name: string }) =>
      apiFetch<AuthResponse>('/auth/name', {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
  });
}

export function useUpdateEmail() {
  return useMutation({
    mutationFn: (data: { email: string }) =>
      apiFetch<MessageResponse>('/auth/email', {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
  });
}

export function useUpdatePassword() {
  return useMutation({
    mutationFn: (data: { currentPassword: string; newPassword: string }) =>
      apiFetch<MessageResponse>('/auth/password', {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
  });
}

export function useConfirmEmailChange() {
  return useMutation({
    mutationFn: (data: { code: string } | { password: string }) =>
      apiFetch<AuthResponse>('/auth/confirm-email', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  });
}
