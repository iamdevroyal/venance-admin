<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ShieldCheck, Users, AlertCircle } from '@lucide/vue';
import { ApiError, adminApi } from '@/lib/api';
import { formatIsoDate } from '@/lib/formatters';
import { useStaffAuthStore } from '@/stores/staffAuth';

interface CustomerRow {
  id: number;
  phone: string;
  recovery_email: string | null;
  status: string;
  kyc_tier: number;
  created_at: string;
  profile?: { first_name: string; middle_name: string | null; last_name: string; country_code: string } | null;
}

interface KycCaseRow {
  id: number;
  user_id: number;
  target_tier: number;
  status: 'pending' | 'approved' | 'rejected';
  review_notes: string | null;
  created_at: string;
  user?: {
    id: number;
    phone: string;
    kyc_tier: number;
    profile?: { first_name: string; last_name: string } | null;
  } | null;
}

interface RiskAlertRow {
  id: number;
  user_id: number | null;
  alert_type: string;
  severity: string;
  status: string;
  details: Record<string, unknown> | null;
  created_at: string;
}

interface Paginated<T> {
  data: T[];
  current_page: number;
  last_page: number;
  total: number;
}

const auth = useStaffAuthStore();
const tab = ref<'kyc' | 'users' | 'alerts'>('kyc');
const loading = ref(true);
const busy = ref(false);
const errorMsg = ref('');
const successMsg = ref('');

const kycStatusFilter = ref<'pending' | 'all'>('pending');
const kycCases = ref<KycCaseRow[]>([]);
const kycPage = ref(1);
const kycLastPage = ref(1);
const kycTotal = ref(0);
const kycNotes = ref<Record<number, string>>({});

const userSearch = ref('');
const userStatusFilter = ref('');
const users = ref<CustomerRow[]>([]);
const usersPage = ref(1);
const usersLastPage = ref(1);
const usersTotal = ref(0);
const userNextStatus = ref<Record<number, string>>({});
const userReason = ref<Record<number, string>>({});

const alertStatusFilter = ref<'open' | ''>('open');
const alerts = ref<RiskAlertRow[]>([]);
const alertsPage = ref(1);
const alertsLastPage = ref(1);
const alertsTotal = ref(0);
const alertNotes = ref<Record<number, string>>({});

const canAccessCompliance = computed(() => auth.hasRole(['compliance_officer', 'risk_officer', 'admin', 'super_admin']));
const canReviewKyc = computed(() => auth.hasRole(['compliance_officer', 'admin', 'super_admin']));
const canEditUserStatus = computed(() => auth.hasRole(['compliance_officer', 'risk_officer', 'admin', 'super_admin']));
const canResolveAlert = computed(() => auth.hasRole(['compliance_officer', 'risk_officer', 'admin', 'super_admin']));

async function loadKyc(): Promise<void> {
  if (!canAccessCompliance.value) return;
  const params = new URLSearchParams({ page: String(kycPage.value) });
  if (kycStatusFilter.value === 'pending') params.set('status', 'pending');
  const kRes = await adminApi<Paginated<KycCaseRow>>(`/admin/kyc/cases?${params.toString()}`);
  kycCases.value = kRes.data ?? [];
  kycPage.value = kRes.current_page ?? 1;
  kycLastPage.value = kRes.last_page ?? 1;
  kycTotal.value = kRes.total ?? kycCases.value.length;
}

async function loadUsers(): Promise<void> {
  const params = new URLSearchParams({ page: String(usersPage.value) });
  if (userSearch.value.trim()) params.set('q', userSearch.value.trim());
  if (userStatusFilter.value) params.set('status', userStatusFilter.value);
  const uRes = await adminApi<Paginated<CustomerRow>>(`/admin/users?${params.toString()}`);
  users.value = uRes.data ?? [];
  usersPage.value = uRes.current_page ?? 1;
  usersLastPage.value = uRes.last_page ?? 1;
  usersTotal.value = uRes.total ?? users.value.length;
  for (const u of users.value) {
    if (!userNextStatus.value[u.id]) userNextStatus.value[u.id] = u.status;
  }
}

async function loadAlerts(): Promise<void> {
  if (!canAccessCompliance.value) return;
  const params = new URLSearchParams({ page: String(alertsPage.value) });
  if (alertStatusFilter.value) params.set('status', alertStatusFilter.value);
  const aRes = await adminApi<Paginated<RiskAlertRow>>(`/admin/risk/alerts?${params.toString()}`);
  alerts.value = aRes.data ?? [];
  alertsPage.value = aRes.current_page ?? 1;
  alertsLastPage.value = aRes.last_page ?? 1;
  alertsTotal.value = aRes.total ?? alerts.value.length;
}

async function loadAll(): Promise<void> {
  errorMsg.value = '';
  try {
    await Promise.all([loadKyc(), loadUsers(), loadAlerts()]);
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Unable to load compliance records.';
  } finally {
    loading.value = false;
  }
}

async function reviewKyc(caseId: number, decision: 'approved' | 'rejected'): Promise<void> {
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/kyc/${caseId}/review`, {
      method: 'POST',
      body: {
        decision,
        notes: (kycNotes.value[caseId] || `${decision} by compliance officer`).trim(),
      },
    });
    successMsg.value = `KYC case #${caseId} marked ${decision}.`;
    await loadKyc();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'KYC review failed.';
  } finally {
    busy.value = false;
  }
}

async function updateUserStatus(userId: number): Promise<void> {
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/users/${userId}/status`, {
      method: 'PATCH',
      body: {
        status: userNextStatus.value[userId] || 'active',
        reason: (userReason.value[userId] || '').trim(),
      },
    });
    userReason.value[userId] = '';
    successMsg.value = `Customer #${userId} status updated.`;
    await loadUsers();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'User status update failed.';
  } finally {
    busy.value = false;
  }
}

async function resolveAlert(alertId: number): Promise<void> {
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/risk/alerts/${alertId}/resolve`, {
      method: 'POST',
      body: { notes: (alertNotes.value[alertId] || '').trim() },
    });
    alertNotes.value[alertId] = '';
    successMsg.value = `Risk alert #${alertId} resolved.`;
    await loadAlerts();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Unable to resolve risk alert.';
  } finally {
    busy.value = false;
  }
}

onMounted(async () => {
  if (!canAccessCompliance.value) tab.value = 'users';
  await loadAll();
});
</script>

<template>
  <div class="stack">
    <div v-if="errorMsg" class="alert alert-error">{{ errorMsg }}</div>
    <div v-if="successMsg" class="alert alert-success">{{ successMsg }}</div>

    <div class="glass-card row-between">
      <div>
        <h1 class="section-title">KYC Review, Customers &amp; Risk Alerts</h1>
        <p class="small muted" style="margin: 0;">Compliance verification decisions and customer account controls.</p>
      </div>
      <div class="tabs">
        <button v-if="canAccessCompliance" type="button" class="tab-btn" :class="{ active: tab === 'kyc' }" @click="tab = 'kyc'">
          KYC ({{ kycTotal }})
        </button>
        <button type="button" class="tab-btn" :class="{ active: tab === 'users' }" @click="tab = 'users'">
          Customers ({{ usersTotal }})
        </button>
        <button v-if="canAccessCompliance" type="button" class="tab-btn" :class="{ active: tab === 'alerts' }" @click="tab = 'alerts'">
          Alerts ({{ alertsTotal }})
        </button>
      </div>
    </div>

    <div v-if="loading" class="glass-card stack">
      <div class="skeleton skeleton-stat" />
      <div class="skeleton skeleton-line" />
    </div>

    <!-- KYC Queue -->
    <section v-else-if="tab === 'kyc'" class="glass-card stack">
      <div class="row-between">
        <h2 class="section-title" style="display: flex; align-items: center; gap: 0.45rem;">
          <ShieldCheck :size="18" color="#34d399" /> KYC Verification Cases
        </h2>
        <div class="tabs">
          <button
            type="button"
            class="tab-btn"
            :class="{ active: kycStatusFilter === 'pending' }"
            @click="kycStatusFilter = 'pending'; kycPage = 1; loadKyc()"
          >
            Pending
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ active: kycStatusFilter === 'all' }"
            @click="kycStatusFilter = 'all'; kycPage = 1; loadKyc()"
          >
            All
          </button>
        </div>
      </div>

      <div v-if="kycCases.length === 0" class="small muted">No KYC cases match this filter.</div>
      <div v-for="c in kycCases" :key="c.id" class="row-card stack" style="gap: 0.5rem;">
        <div class="row-between">
          <div>
            <strong>Case #{{ c.id }}</strong> • Tier {{ c.target_tier }}
            <span class="muted small">
              — {{ c.user?.profile?.first_name }} {{ c.user?.profile?.last_name }} ({{ c.user?.phone }})
            </span>
          </div>
          <span class="pill" :class="c.status === 'approved' ? 'pill-emerald' : c.status === 'rejected' ? 'pill-rose' : 'pill-amber'">
            {{ c.status }}
          </span>
        </div>
        <div v-if="c.status === 'pending' && canReviewKyc" style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
          <input v-model="kycNotes[c.id]" class="input" placeholder="Review note (min 3 chars)" style="flex: 1 1 200px;" />
          <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="reviewKyc(c.id, 'approved')">Approve</button>
          <button type="button" class="btn btn-danger btn-sm" :disabled="busy" @click="reviewKyc(c.id, 'rejected')">Reject</button>
        </div>
        <div v-else-if="c.review_notes" class="small muted">Notes: {{ c.review_notes }}</div>
      </div>

      <div v-if="kycLastPage > 1" class="row-between small muted">
        <span>Page {{ kycPage }} of {{ kycLastPage }}</span>
        <div style="display: flex; gap: 0.4rem;">
          <button type="button" class="btn btn-secondary btn-sm" :disabled="kycPage <= 1" @click="kycPage--; loadKyc()">Prev</button>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="kycPage >= kycLastPage" @click="kycPage++; loadKyc()">Next</button>
        </div>
      </div>
    </section>

    <!-- Users -->
    <section v-else-if="tab === 'users'" class="glass-card stack">
      <div class="row-between">
        <h2 class="section-title" style="display: flex; align-items: center; gap: 0.45rem;">
          <Users :size="18" color="#22d3ee" /> Customer Directory
        </h2>
        <form style="display: flex; gap: 0.4rem; flex-wrap: wrap; width: 100%; max-width: 460px;" @submit.prevent="usersPage = 1; loadUsers()">
          <input v-model="userSearch" class="input" placeholder="Search name, phone or email..." style="flex: 2 1 180px; min-width: 0;" />
          <select v-model="userStatusFilter" class="select" style="flex: 1 1 130px; min-width: 0;" @change="usersPage = 1; loadUsers()">
            <option value="">All statuses</option>
            <option value="active">active</option>
            <option value="pending_verification">pending_verification</option>
            <option value="restricted">restricted</option>
            <option value="suspended">suspended</option>
            <option value="closed">closed</option>
          </select>
          <button type="submit" class="btn btn-secondary btn-sm">Search</button>
        </form>
      </div>

      <div v-for="u in users" :key="u.id" class="row-card stack" style="gap: 0.5rem;">
        <div class="row-between">
          <div>
            <strong>#{{ u.id }} {{ u.profile?.first_name }} {{ u.profile?.last_name }}</strong>
            <div class="small muted mono">{{ u.phone }} • KYC Tier {{ u.kyc_tier }}</div>
          </div>
          <span class="pill" :class="u.status === 'active' ? 'pill-emerald' : 'pill-rose'">{{ u.status }}</span>
        </div>
        <div v-if="canEditUserStatus" style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
          <select v-model="userNextStatus[u.id]" class="select" style="flex: 1 1 150px;">
            <option value="active">active</option>
            <option value="pending_verification">pending_verification</option>
            <option value="restricted">restricted</option>
            <option value="suspended">suspended</option>
            <option value="closed">closed</option>
          </select>
          <input v-model="userReason[u.id]" class="input" placeholder="Audit reason (min 5 chars)" style="flex: 2 1 220px;" />
          <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="updateUserStatus(u.id)">Update Status</button>
        </div>
      </div>

      <div v-if="usersLastPage > 1" class="row-between small muted">
        <span>Page {{ usersPage }} of {{ usersLastPage }}</span>
        <div style="display: flex; gap: 0.4rem;">
          <button type="button" class="btn btn-secondary btn-sm" :disabled="usersPage <= 1" @click="usersPage--; loadUsers()">Prev</button>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="usersPage >= usersLastPage" @click="usersPage++; loadUsers()">Next</button>
        </div>
      </div>
    </section>

    <!-- Risk Alerts -->
    <section v-else class="glass-card stack">
      <div class="row-between">
        <h2 class="section-title" style="display: flex; align-items: center; gap: 0.45rem;">
          <AlertCircle :size="18" color="#fbbf24" /> Risk &amp; AML Alerts
        </h2>
        <div class="tabs">
          <button
            type="button"
            class="tab-btn"
            :class="{ active: alertStatusFilter === 'open' }"
            @click="alertStatusFilter = 'open'; alertsPage = 1; loadAlerts()"
          >
            Open
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ active: alertStatusFilter === '' }"
            @click="alertStatusFilter = ''; alertsPage = 1; loadAlerts()"
          >
            All
          </button>
        </div>
      </div>

      <div v-if="alerts.length === 0" class="small muted">No risk alerts match this filter.</div>
      <div v-else class="stack" style="gap: 0.55rem;">
        <div v-for="a in alerts" :key="a.id" class="row-card stack" style="gap: 0.45rem;">
          <div class="row-between">
            <div>
              <span class="mono" style="font-weight: 600;">#{{ a.id }} {{ a.alert_type }}</span>
              <span class="small muted"> • User #{{ a.user_id ?? '—' }} • {{ formatIsoDate(a.created_at) }}</span>
            </div>
            <div style="display: flex; gap: 0.35rem;">
              <span class="pill" :class="a.severity === 'high' ? 'pill-rose' : 'pill-amber'">{{ a.severity }}</span>
              <span class="pill" :class="a.status === 'resolved' ? 'pill-emerald' : 'pill-cyan'">{{ a.status }}</span>
            </div>
          </div>
          <div v-if="a.status !== 'resolved' && canResolveAlert" style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
            <input v-model="alertNotes[a.id]" class="input" placeholder="Resolution note (min 5 chars)" style="flex: 1 1 220px;" />
            <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="resolveAlert(a.id)">Resolve Alert</button>
          </div>
        </div>
      </div>

      <div v-if="alertsLastPage > 1" class="row-between small muted">
        <span>Page {{ alertsPage }} of {{ alertsLastPage }}</span>
        <div style="display: flex; gap: 0.4rem;">
          <button type="button" class="btn btn-secondary btn-sm" :disabled="alertsPage <= 1" @click="alertsPage--; loadAlerts()">Prev</button>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="alertsPage >= alertsLastPage" @click="alertsPage++; loadAlerts()">Next</button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.row-card {
  padding: 0.8rem;
  border-radius: 14px;
  border: 1px solid var(--border-subtle);
  background: rgba(7, 11, 18, 0.65);
}
</style>
