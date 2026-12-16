<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { AlertTriangle, ShieldCheck, RefreshCw } from '@lucide/vue';
import { ApiError, adminApi } from '@/lib/api';
import { useStaffAuthStore } from '@/stores/staffAuth';

interface AdminOverview {
  emergency_pause: boolean;
  swaps_enabled: boolean;
  store_enabled: boolean;
  earn_enabled: boolean;
  loans_enabled: boolean;
  counts: {
    users: number;
    pending_kyc: number;
    escrow_exceptions: number;
    pending_releases: number;
    pending_refunds: number;
    open_disputes: number;
    open_risk_alerts: number;
  };
}

const auth = useStaffAuthStore();
const loading = ref(true);
const busy = ref(false);
const errorMsg = ref('');
const successMsg = ref('');
const overview = ref<AdminOverview | null>(null);
const pauseReason = ref('');

const mfaSecret = ref('');
const mfaUri = ref('');
const mfaCode = ref('');

const canTogglePause = computed(() => auth.hasRole(['risk_officer', 'admin', 'super_admin']));

async function loadOverview(): Promise<void> {
  errorMsg.value = '';
  try {
    overview.value = await adminApi<AdminOverview>('/admin/overview');
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Unable to load operations overview.';
  } finally {
    loading.value = false;
  }
}

async function toggleEmergencyPause(paused: boolean): Promise<void> {
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    const res = await adminApi<{ emergency_pause: boolean }>('/admin/system/emergency-pause', {
      method: 'POST',
      body: { paused, reason: pauseReason.value.trim() },
    });
    pauseReason.value = '';
    successMsg.value = res.emergency_pause
      ? 'Platform emergency pause activated.'
      : 'Platform emergency pause lifted.';
    await loadOverview();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Failed to update emergency pause.';
  } finally {
    busy.value = false;
  }
}

async function initMfaSetup(): Promise<void> {
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    const res = await auth.setupMfa();
    mfaSecret.value = res.secret;
    mfaUri.value = res.otpauth_uri;
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Unable to initialize TOTP MFA.';
  } finally {
    busy.value = false;
  }
}

async function confirmMfaEnrollment(): Promise<void> {
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    await auth.confirmMfa(mfaCode.value);
    mfaSecret.value = '';
    mfaUri.value = '';
    mfaCode.value = '';
    successMsg.value = 'TOTP authenticator MFA enabled for your staff account.';
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Invalid authenticator code.';
  } finally {
    busy.value = false;
  }
}

onMounted(loadOverview);
</script>

<template>
  <div class="stack">
    <div v-if="errorMsg" class="alert alert-error">{{ errorMsg }}</div>
    <div v-if="successMsg" class="alert alert-success">{{ successMsg }}</div>

    <div class="glass-card row-between">
      <div>
        <h1 class="section-title">Operations Overview</h1>
        <p class="small muted" style="margin: 0;">Signed in as {{ auth.staff?.name }} ({{ auth.staff?.role }})</p>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="loading" @click="loadOverview">
        <RefreshCw :size="14" /> Refresh
      </button>
    </div>

    <div v-if="loading" class="grid-4">
      <div v-for="n in 4" :key="n" class="glass-card stack">
        <div class="skeleton skeleton-line" />
        <div class="skeleton skeleton-stat" />
      </div>
    </div>

    <template v-else-if="overview">
      <!-- Platform Feature Gates -->
      <div class="grid-4">
        <div class="glass-card stack" style="gap: 0.4rem;">
          <span class="small muted">Emergency Pause</span>
          <span class="pill" :class="overview.emergency_pause ? 'pill-rose' : 'pill-emerald'">
            {{ overview.emergency_pause ? 'PAUSED' : 'Operational' }}
          </span>
        </div>
        <div class="glass-card stack" style="gap: 0.4rem;">
          <span class="small muted">Instant Swaps</span>
          <span class="pill" :class="overview.swaps_enabled ? 'pill-emerald' : 'pill-amber'">
            {{ overview.swaps_enabled ? 'Enabled' : 'Disabled' }}
          </span>
        </div>
        <div class="glass-card stack" style="gap: 0.4rem;">
          <span class="small muted">VERY Store</span>
          <span class="pill" :class="overview.store_enabled ? 'pill-emerald' : 'pill-amber'">
            {{ overview.store_enabled ? 'Enabled' : 'Disabled' }}
          </span>
        </div>
        <div class="glass-card stack" style="gap: 0.4rem;">
          <span class="small muted">Earn / Loans</span>
          <span class="pill" :class="overview.earn_enabled || overview.loans_enabled ? 'pill-emerald' : 'pill-amber'">
            {{ overview.earn_enabled ? 'Earn On' : 'Earn Off' }} / {{ overview.loans_enabled ? 'Loans On' : 'Loans Off' }}
          </span>
        </div>
      </div>

      <!-- Queue Counts -->
      <div class="grid-4">
        <RouterLink to="/users" class="glass-card stack" style="gap: 0.35rem;">
          <span class="small muted">Customers</span>
          <div class="stat-value mono">{{ overview.counts.users }}</div>
          <span class="small muted">{{ overview.counts.pending_kyc }} pending KYC</span>
        </RouterLink>
        <RouterLink to="/escrow" class="glass-card stack" style="gap: 0.35rem;">
          <span class="small muted">Escrow Exceptions</span>
          <div class="stat-value mono">{{ overview.counts.escrow_exceptions }}</div>
          <span class="small muted">Needs attribution review</span>
        </RouterLink>
        <RouterLink to="/escrow" class="glass-card stack" style="gap: 0.35rem;">
          <span class="small muted">Dual-Approval Queue</span>
          <div class="stat-value mono">{{ overview.counts.pending_releases + overview.counts.pending_refunds }}</div>
          <span class="small muted">{{ overview.counts.pending_releases }} releases • {{ overview.counts.pending_refunds }} refunds</span>
        </RouterLink>
        <RouterLink to="/escrow" class="glass-card stack" style="gap: 0.35rem;">
          <span class="small muted">Disputes &amp; Risk Alerts</span>
          <div class="stat-value mono">{{ overview.counts.open_disputes + overview.counts.open_risk_alerts }}</div>
          <span class="small muted">{{ overview.counts.open_disputes }} disputes • {{ overview.counts.open_risk_alerts }} alerts</span>
        </RouterLink>
      </div>

      <div class="grid-2">
        <!-- Emergency Pause Controls -->
        <section v-if="canTogglePause" class="glass-card stack">
          <h2 class="section-title" style="display: flex; align-items: center; gap: 0.45rem;">
            <AlertTriangle :size="18" color="#fbbf24" /> System Emergency Pause
          </h2>
          <p class="small muted" style="margin: 0;">
            Halts new financial writes and escrow settlements across customer endpoints. All changes are audited.
          </p>
          <form class="stack" @submit.prevent="toggleEmergencyPause(!overview.emergency_pause)">
            <div class="field">
              <label>Audit Reason (min 5 chars)</label>
              <input v-model="pauseReason" class="input" minlength="5" placeholder="e.g. Incident response or maintenance window" required />
            </div>
            <button
              type="submit"
              class="btn btn-sm"
              :class="overview.emergency_pause ? 'btn-primary' : 'btn-danger'"
              :disabled="busy"
            >
              {{ overview.emergency_pause ? 'Resume Platform Operations' : 'Activate Emergency Pause' }}
            </button>
          </form>
        </section>

        <!-- Staff TOTP MFA Enrollment -->
        <section class="glass-card stack">
          <div class="row-between">
            <h2 class="section-title" style="display: flex; align-items: center; gap: 0.45rem;">
              <ShieldCheck :size="18" color="#34d399" /> Staff TOTP MFA
            </h2>
            <span class="pill" :class="auth.staff?.mfa_enabled ? 'pill-emerald' : 'pill-amber'">
              {{ auth.staff?.mfa_enabled ? 'Enrolled' : 'Not Enrolled' }}
            </span>
          </div>

          <template v-if="auth.staff?.mfa_enabled">
            <p class="small muted" style="margin: 0;">
              Two-factor authenticator verification is active on this staff account.
            </p>
          </template>
          <template v-else-if="mfaSecret">
            <div class="small muted">Add this secret key to your authenticator app, then enter the 6-digit code:</div>
            <div class="mono" style="padding: 0.65rem; border-radius: 10px; background: rgba(7, 11, 18, 0.8); overflow-wrap: anywhere;">
              {{ mfaSecret }}
            </div>
            <div class="small muted" style="overflow-wrap: anywhere;">URI: <span class="mono">{{ mfaUri }}</span></div>
            <form style="display: flex; gap: 0.5rem; flex-wrap: wrap;" @submit.prevent="confirmMfaEnrollment">
              <input v-model="mfaCode" class="input mono" inputmode="numeric" maxlength="6" placeholder="6-digit code" required style="flex: 1 1 150px;" />
              <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">Confirm MFA</button>
            </form>
          </template>
          <template v-else>
            <p class="small muted" style="margin: 0;">Required before signing in under production environment.</p>
            <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="initMfaSetup">
              Generate MFA Secret
            </button>
          </template>
        </section>
      </div>
    </template>
  </div>
</template>
