<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import {
  Activity,
  ArrowLeftRight,
  ClipboardList,
  Landmark,
  LogOut,
  Scale,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Users,
} from '@lucide/vue';
import { useStaffAuthStore, type StaffRole } from '@/stores/staffAuth';

const auth = useStaffAuthStore();
const route = useRoute();
const router = useRouter();

interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  icon: unknown;
  roles?: StaffRole[];
}

const navItems = computed(() => {
  const all: NavItem[] = [
    { to: '/', label: 'Overview', shortLabel: 'Home', icon: Activity },
    {
      to: '/users',
      label: 'KYC & Users',
      shortLabel: 'KYC',
      icon: Users,
      roles: ['support_agent', 'compliance_officer', 'risk_officer', 'admin', 'super_admin'],
    },
    {
      to: '/escrow',
      label: 'Escrow & Disputes',
      shortLabel: 'Escrow',
      icon: Scale,
      roles: ['finance_operator', 'dispute_officer', 'compliance_officer', 'risk_officer', 'support_agent', 'admin', 'super_admin'],
    },
    {
      to: '/swaps',
      label: 'Swaps & Market',
      shortLabel: 'Swaps',
      icon: ArrowLeftRight,
      roles: ['finance_operator', 'risk_officer', 'compliance_officer', 'admin', 'super_admin'],
    },
    {
      to: '/store',
      label: 'Store Ops',
      shortLabel: 'Store',
      icon: ShoppingBag,
      roles: ['support_agent', 'finance_operator', 'dispute_officer', 'risk_officer', 'admin', 'super_admin'],
    },
    {
      to: '/lending',
      label: 'Earn & Loans',
      shortLabel: 'Lending',
      icon: Landmark,
      roles: ['finance_operator', 'risk_officer', 'admin', 'super_admin'],
    },
    {
      to: '/audit',
      label: 'Audit Logs',
      shortLabel: 'Audit',
      icon: ClipboardList,
      roles: ['compliance_officer', 'risk_officer', 'admin', 'super_admin'],
    },
    {
      to: '/settings',
      label: 'Settings',
      shortLabel: 'Settings',
      icon: Settings,
      roles: ['finance_operator', 'risk_officer', 'compliance_officer', 'admin', 'super_admin'],
    },
  ];
  return all.filter((item) => !item.roles || auth.hasRole(item.roles));
});

async function handleLogout(): Promise<void> {
  await auth.logout();
  await router.push('/login');
}
</script>

<template>
  <div v-if="route.meta.hideChrome" class="auth-only-shell">
    <slot />
  </div>

  <div v-else class="shell">
    <header class="top-header-wrap">
      <div class="top-header">
        <RouterLink to="/" class="brand">
          <svg class="brand-mark" viewBox="0 0 64 64" fill="none" aria-hidden="true">
            <rect width="64" height="64" rx="16" fill="#0B131B" />
            <rect x="2" y="2" width="60" height="60" rx="14" stroke="#1E3448" stroke-width="2" />
            <path
              d="M18 19L32 47L46 19"
              stroke="#10B981"
              stroke-width="5.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <circle cx="32" cy="19" r="3.5" fill="#F59E0B" />
          </svg>
          <div>
            <span class="brand-name">Venance Ops</span>
            <span class="brand-sub">Admin Console</span>
          </div>
        </RouterLink>

        <div class="header-right">
          <span v-if="auth.staff" class="pill pill-emerald ticker-pill">
            <ShieldCheck :size="13" />
            <span>{{ auth.staff.role }}</span>
          </span>
          <span v-if="auth.staff" class="pill pill-cyan hide-xs">
            {{ auth.staff.mfa_enabled ? 'MFA Active' : 'MFA Unset' }}
          </span>
          <button type="button" class="btn btn-secondary btn-sm" @click="handleLogout">
            <LogOut :size="14" />
            <span class="hide-xs">Sign Out</span>
          </button>
        </div>
      </div>
    </header>

    <div class="workspace">
      <aside class="side-rail">
        <nav class="rail-nav" aria-label="Staff navigation">
          <RouterLink
            v-for="item in navItems"
            :key="item.to"
            :to="item.to"
            class="rail-link"
            :class="{ active: item.to === '/' ? route.path === '/' : route.path.startsWith(item.to) }"
          >
            <component :is="item.icon" :size="18" />
            <span>{{ item.label }}</span>
          </RouterLink>
        </nav>

        <div class="rail-footer glass-card">
          <div class="small muted">{{ auth.staff?.name }}</div>
          <div class="small muted mono">{{ auth.staff?.email }}</div>
        </div>
      </aside>

      <main class="main-content">
        <slot />
      </main>
    </div>

    <nav class="mobile-dock" aria-label="Mobile navigation">
      <RouterLink
        v-for="item in navItems"
        :key="item.to"
        :to="item.to"
        class="dock-link"
        :class="{ active: item.to === '/' ? route.path === '/' : route.path.startsWith(item.to) }"
      >
        <component :is="item.icon" :size="19" />
        <span>{{ item.shortLabel }}</span>
      </RouterLink>
    </nav>
  </div>
</template>

<style scoped>
.auth-only-shell {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem 1rem;
}

.shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  padding-bottom: calc(5.5rem + env(safe-area-inset-bottom, 0px));
}

.top-header-wrap {
  position: sticky;
  top: 0.75rem;
  z-index: 40;
  padding: 0 1rem;
  max-width: 1360px;
  width: 100%;
  margin: 0.75rem auto 0;
}

.top-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.65rem 1rem;
  border-radius: 999px;
  background: var(--bg-glass-strong);
  backdrop-filter: blur(22px);
  -webkit-backdrop-filter: blur(22px);
  border: 1px solid var(--border-subtle);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45), inset 0 1px 0 var(--border-specular);
}

.brand {
  display: flex;
  align-items: center;
  gap: 0.65rem;
}

.brand-mark {
  width: 34px;
  height: 34px;
  transition: transform 0.25s var(--ease-spring);
}

.brand:hover .brand-mark {
  transform: scale(1.06) rotate(-3deg);
}

.brand-name {
  display: block;
  font-weight: 800;
  font-size: 0.98rem;
  line-height: 1.1;
}

.brand-sub {
  display: block;
  font-size: 0.68rem;
  color: var(--text-muted);
}

.header-right {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.workspace {
  max-width: 1360px;
  width: 100%;
  margin: 1.25rem auto 0;
  padding: 0 1rem;
  display: grid;
  grid-template-columns: 230px minmax(0, 1fr);
  gap: 1.25rem;
  align-items: start;
}

.side-rail {
  position: sticky;
  top: 5.5rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.rail-nav {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  background: var(--bg-glass);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  padding: 0.6rem;
}

.rail-link {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  padding: 0.68rem 0.85rem;
  border-radius: 12px;
  font-weight: 600;
  font-size: 0.88rem;
  color: var(--text-secondary);
  transition: background 0.2s, color 0.2s;
}

.rail-link:hover {
  color: var(--text-primary);
  background: rgba(148, 163, 184, 0.08);
}

.rail-link.active {
  background: var(--accent-emerald-soft);
  color: var(--accent-emerald-bright);
  border: 1px solid var(--accent-emerald-border);
}

.rail-footer {
  padding: 0.85rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  overflow-wrap: anywhere;
}

.main-content {
  min-width: 0;
}

.mobile-dock {
  display: none;
}

@media (max-width: 960px) {
  .workspace {
    grid-template-columns: 1fr;
  }

  .side-rail {
    display: none;
  }

  .mobile-dock {
    position: fixed;
    left: 0.6rem;
    right: 0.6rem;
    bottom: 0.6rem;
    z-index: 50;
    display: flex;
    overflow-x: auto;
    scrollbar-width: none;
    gap: 0.25rem;
    padding: 0.42rem 0.42rem calc(0.42rem + env(safe-area-inset-bottom, 0px));
    border-radius: 20px;
    background: var(--bg-glass-strong);
    backdrop-filter: blur(22px);
    -webkit-backdrop-filter: blur(22px);
    border: 1px solid var(--border-subtle);
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.55);
  }

  .mobile-dock::-webkit-scrollbar {
    display: none;
  }

  .dock-link {
    flex: 1 0 58px;
    min-width: 58px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.18rem;
    padding: 0.38rem 0.2rem;
    font-size: 0.65rem;
    font-weight: 600;
    color: var(--text-secondary);
    border-radius: 12px;
  }

  .dock-link span {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .dock-link.active {
    color: var(--accent-emerald-bright);
    background: var(--accent-emerald-soft);
  }
}

@media (max-width: 640px) {
  .top-header-wrap {
    top: 0.45rem;
    padding: 0 0.65rem;
    margin-top: 0.5rem;
  }

  .top-header {
    padding: 0.55rem 0.75rem;
    border-radius: 20px;
  }

  .workspace {
    margin-top: 0.85rem;
    padding: 0 0.65rem;
    gap: 0.85rem;
  }
}

@media (max-width: 560px) {
  .ticker-pill,
  .hide-xs {
    display: none;
  }
}
</style>
