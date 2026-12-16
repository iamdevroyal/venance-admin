<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ShieldCheck, Users, AlertCircle } from '@lucide/vue';
import { ApiError, adminApi } from '@/lib/api';
import { formatIsoDate } from '@/lib/formatters';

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

const tab = ref<'kyc' | 'users' | 'alerts'>('kyc');
const loading = ref(true);
const busy = ref(false);
const errorMsg = ref('');
const successMsg = ref('');

const kycStatusFilter = ref<'pending' | 'all'>('pending');
const kycCases = ref<KycCaseRow[]>([]);
const kycNotes = ref<Record<number, string>>({});

const userSearch = ref('');
const users = ref<CustomerRow[]>([]);
const userNextStatus = ref<Record<number, string>>({});
const userReason = ref<Record<number, string>>({});

const alerts = ref<RiskAlertRow[]>([]);

async function loadAll(): Promise<void> {
  errorMsg.value = '';
  try {
    const kycQuery = kycStatusFilter.value === 'pending' ? '?status=pending' : '';
    const uQuery = userSearch.value.trim() ? `?q=${encodeURIComponent(userSearch.value.trim())}` : '';
    const [kRes, uRes, aRes] = await Promise.all([
      adminApi<{ data: KycCaseRow[] }>(`/admin/kyc/cases${kycQuery}`),
      adminApi<{ data: CustomerRow[] }>(`/admin/users${uQuery}`),
      adminApi<{ data: RiskAlertRow[] }>('/admin/risk/alerts'),
    ]);
    kycCases.value = kRes.data ?? [];
    users.value = uRes.data ?? [];
    for (const u of users.value) {
      if (!userNextStatus.value[u.id]) userNextStatus.value[u.id] = u.status;
    }
    alerts.value = aRes.data ?? [];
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
    await loadAll();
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
    await loadAll();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'User status update failed.';
  } finally {
    busy.value = false;
  }
}

onMounted(loadAll);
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
        <button type="button" class="tab-btn" :class="{ active: tab === 'kyc' }" @click="tab = 'kyc'">KYC Queue</button>
        <button type="button" class="tab-btn" :class="{ active: tab === 'users' }" @click="tab = 'users'">Customers</button>
        <button type="button" class="tab-btn" :class="{ active: tab === 'alerts' }" @click="tab = 'alerts'">Risk Alerts</button>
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
          <button type="button" class="tab-btn" :class="{ active: kycStatusFilter === 'pending' }" @click="kycStatusFilter = 'pending'; loadAll()">Pending</button>
          <button type="button" class="tab-btn" :class="{ active: kycStatusFilter === 'all' }" @click="kycStatusFilter = 'all'; loadAll()">All</button>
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
        <div v-if="c.status === 'pending'" style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
          <input v-model="kycNotes[c.id]" class="input" placeholder="Review note (min 3 chars)" style="flex: 1 1 200px;" />
          <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="reviewKyc(c.id, 'approved')">Approve</button>
          <button type="button" class="btn btn-danger btn-sm" :disabled="busy" @click="reviewKyc(c.id, 'rejected')">Reject</button>
        </div>
        <div v-else-if="c.review_notes" class="small muted">Notes: {{ c.review_notes }}</div>
      </div>
    </section>

    <!-- Users -->
    <section v-else-if="tab === 'users'" class="glass-card stack">
      <div class="row-between">
        <h2 class="section-title" style="display: flex; align-items: center; gap: 0.45rem;">
          <Users :size="18" color="#22d3ee" /> Customer Directory
        </h2>
        <form style="display: flex; gap: 0.4rem; flex-wrap: wrap; width: 100%; max-width: 340px;" @submit.prevent="loadAll">
          <input v-model="userSearch" class="input" placeholder="Search phone or email..." style="flex: 1 1 180px; min-width: 0;" />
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
        <div style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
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
    </section>

    <!-- Risk Alerts -->
    <section v-else class="glass-card stack">
      <h2 class="section-title" style="display: flex; align-items: center; gap: 0.45rem;">
        <AlertCircle :size="18" color="#fbbf24" /> Risk &amp; AML Alerts
      </h2>
      <div v-if="alerts.length === 0" class="small muted">No risk alerts recorded.</div>
      <div class="table-wrap" v-else>
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Type</th>
              <th>Severity</th>
              <th>User</th>
              <th>Status</th>
              <th>Created</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="a in alerts" :key="a.id">
              <td class="mono">#{{ a.id }}</td>
              <td class="mono small">{{ a.alert_type }}</td>
              <td><span class="pill" :class="a.severity === 'high' ? 'pill-rose' : 'pill-amber'">{{ a.severity }}</span></td>
              <td class="mono">{{ a.user_id ?? '—' }}</td>
              <td>{{ a.status }}</td>
              <td class="small muted">{{ formatIsoDate(a.created_at) }}</td>
            </tr>
          </tbody>
        </table>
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
