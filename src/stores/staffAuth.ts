import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { adminApi, configureAdminApi } from '@/lib/api';

export type StaffRole =
  | 'support_agent'
  | 'dispute_officer'
  | 'compliance_officer'
  | 'finance_operator'
  | 'risk_officer'
  | 'admin'
  | 'super_admin';

export interface StaffProfile {
  id: number;
  name: string;
  email: string;
  role: StaffRole;
  mfa_enabled: boolean;
  last_login_at?: string | null;
}

const TOKEN_KEY = 'venance_staff_token';
const STAFF_KEY = 'venance_staff_profile';

export const useStaffAuthStore = defineStore('staffAuth', () => {
  const token = ref<string | null>(localStorage.getItem(TOKEN_KEY));
  const saved = localStorage.getItem(STAFF_KEY);
  const staff = ref<StaffProfile | null>(saved ? (JSON.parse(saved) as StaffProfile) : null);
  const hydrated = ref(false);
  const loading = ref(false);

  const isAuthenticated = computed(() => Boolean(token.value && staff.value));

  function setSession(nextToken: string, nextStaff: StaffProfile): void {
    token.value = nextToken;
    staff.value = nextStaff;
    hydrated.value = true;
    localStorage.setItem(TOKEN_KEY, nextToken);
    localStorage.setItem(STAFF_KEY, JSON.stringify(nextStaff));
  }

  function clearSession(): void {
    token.value = null;
    staff.value = null;
    hydrated.value = true;
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(STAFF_KEY);
  }

  configureAdminApi(
    () => token.value,
    () => clearSession(),
  );

  function hasRole(allowed: StaffRole[]): boolean {
    if (!staff.value) return false;
    return allowed.includes(staff.value.role);
  }

  async function login(email: string, password: string, totpCode?: string): Promise<void> {
    loading.value = true;
    try {
      const res = await adminApi<{ token: string; staff: StaffProfile }>('/admin/auth/login', {
        method: 'POST',
        auth: false,
        body: {
          email: email.trim(),
          password,
          ...(totpCode?.trim() ? { totp_code: totpCode.trim() } : {}),
        },
      });
      setSession(res.token, res.staff);
    } finally {
      loading.value = false;
    }
  }

  async function fetchMe(): Promise<StaffProfile> {
    const res = await adminApi<{ staff: StaffProfile }>('/admin/auth/me');
    staff.value = res.staff;
    localStorage.setItem(STAFF_KEY, JSON.stringify(res.staff));
    return res.staff;
  }

  async function hydrateSession(): Promise<void> {
    if (hydrated.value) return;
    if (!token.value) {
      hydrated.value = true;
      return;
    }
    try {
      await fetchMe();
    } catch {
      clearSession();
    } finally {
      hydrated.value = true;
    }
  }

  async function setupMfa(): Promise<{ secret: string; otpauth_uri: string }> {
    return adminApi('/admin/auth/mfa/setup', { method: 'POST' });
  }

  async function confirmMfa(totpCode: string): Promise<{ mfa_enabled: boolean; totp_enabled_at: string }> {
    const res = await adminApi<{ mfa_enabled: boolean; totp_enabled_at: string }>('/admin/auth/mfa/confirm', {
      method: 'POST',
      body: { totp_code: totpCode.trim() },
    });
    if (staff.value) {
      staff.value = { ...staff.value, mfa_enabled: res.mfa_enabled };
      localStorage.setItem(STAFF_KEY, JSON.stringify(staff.value));
    }
    return res;
  }

  async function logout(): Promise<void> {
    try {
      if (token.value) {
        await adminApi('/admin/auth/logout', { method: 'POST' });
      }
    } catch {
      // Clear local session regardless of server revocation status
    } finally {
      clearSession();
    }
  }

  return {
    token,
    staff,
    hydrated,
    loading,
    isAuthenticated,
    hasRole,
    login,
    fetchMe,
    hydrateSession,
    setupMfa,
    confirmMfa,
    logout,
    clearSession,
  };
});
