import { createRouter, createWebHistory } from 'vue-router';
import { useStaffAuthStore, type StaffRole } from '@/stores/staffAuth';
import StaffLoginView from '@/views/StaffLoginView.vue';
import OverviewView from '@/views/OverviewView.vue';
import KycAndUsersView from '@/views/KycAndUsersView.vue';
import EscrowAndDisputesView from '@/views/EscrowAndDisputesView.vue';
import SwapsAndMarketView from '@/views/SwapsAndMarketView.vue';
import StoreOpsView from '@/views/StoreOpsView.vue';
import LendingOpsView from '@/views/LendingOpsView.vue';
import AuditLogsView from '@/views/AuditLogsView.vue';
import SettingsView from '@/views/SettingsView.vue';

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', name: 'login', component: StaffLoginView, meta: { hideChrome: true } },
    { path: '/', name: 'overview', component: OverviewView, meta: { requiresAuth: true } },
    {
      path: '/users',
      name: 'users',
      component: KycAndUsersView,
      meta: {
        requiresAuth: true,
        roles: ['support_agent', 'compliance_officer', 'risk_officer', 'admin', 'super_admin'] as StaffRole[],
      },
    },
    {
      path: '/escrow',
      name: 'escrow',
      component: EscrowAndDisputesView,
      meta: {
        requiresAuth: true,
        roles: ['finance_operator', 'dispute_officer', 'compliance_officer', 'risk_officer', 'support_agent', 'admin', 'super_admin'] as StaffRole[],
      },
    },
    {
      path: '/swaps',
      name: 'swaps',
      component: SwapsAndMarketView,
      meta: {
        requiresAuth: true,
        roles: ['finance_operator', 'risk_officer', 'compliance_officer', 'admin', 'super_admin'] as StaffRole[],
      },
    },
    {
      path: '/store',
      name: 'store',
      component: StoreOpsView,
      meta: {
        requiresAuth: true,
        roles: ['support_agent', 'finance_operator', 'dispute_officer', 'risk_officer', 'admin', 'super_admin'] as StaffRole[],
      },
    },
    {
      path: '/lending',
      name: 'lending',
      component: LendingOpsView,
      meta: {
        requiresAuth: true,
        roles: ['finance_operator', 'risk_officer', 'admin', 'super_admin'] as StaffRole[],
      },
    },
    {
      path: '/audit',
      name: 'audit',
      component: AuditLogsView,
      meta: {
        requiresAuth: true,
        roles: ['compliance_officer', 'risk_officer', 'admin', 'super_admin'] as StaffRole[],
      },
    },
    {
      path: '/settings',
      name: 'settings',
      component: SettingsView,
      meta: {
        requiresAuth: true,
        roles: ['finance_operator', 'risk_officer', 'compliance_officer', 'admin', 'super_admin'] as StaffRole[],
      },
    },
  ],
});

router.beforeEach(async (to) => {
  const auth = useStaffAuthStore();
  if (!auth.hydrated && auth.token) {
    await auth.hydrateSession();
  }
  if (to.meta.requiresAuth && !auth.isAuthenticated) {
    return {
      name: 'login',
      query: to.fullPath && to.fullPath !== '/' ? { redirect: to.fullPath } : undefined,
    };
  }
  if (to.name === 'login' && auth.isAuthenticated) {
    const raw = typeof to.query.redirect === 'string' ? to.query.redirect : '';
    if (raw.startsWith('/') && !raw.startsWith('//')) {
      return raw;
    }
    return { name: 'overview' };
  }
  const roles = to.meta.roles as StaffRole[] | undefined;
  if (roles && !auth.hasRole(roles)) {
    return { name: 'overview' };
  }
  return true;
});

export default router;
