<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Landmark, RefreshCw } from '@lucide/vue';
import { ApiError, adminApi } from '@/lib/api';
import { formatKoboToNgn, newIdempotencyKey } from '@/lib/formatters';

interface LendingConfig {
  earn_enabled: boolean;
  loans_enabled: boolean;
  min_kyc_tier: number;
  initial_ltv_bps: number;
  margin_call_ltv_bps: number;
  liquidation_ltv_bps: number;
  base_apr_bps: number;
  origination_fee_bps: number;
  liquidation_penalty_bps: number;
  cure_period_hours: number;
  stale_price_ttl_minutes: number;
  earn_platform_fee_bps: number;
}

interface LiquidationRow {
  id: number;
  loan_id: number;
  status: string;
  ltv_bps: number;
  loan?: { reference: string; user?: { phone: string } | null } | null;
}

const loading = ref(true);
const busy = ref(false);
const errorMsg = ref('');
const successMsg = ref('');

const config = ref<LendingConfig | null>(null);
const configReason = ref('');
const capOp = ref<'deposit' | 'withdraw'>('deposit');
const capKobo = ref('10000000');
const capReason = ref('');
const liquidations = ref<LiquidationRow[]>([]);
const liqReason = ref<Record<number, string>>({});
const actionResult = ref<Record<string, unknown> | null>(null);

async function loadAll(): Promise<void> {
  errorMsg.value = '';
  try {
    const [cfgRes, liqRes] = await Promise.all([
      adminApi<{ config: LendingConfig }>('/admin/lending/config'),
      adminApi<{ data: LiquidationRow[] }>('/admin/lending/liquidations'),
    ]);
    config.value = cfgRes.config;
    liquidations.value = liqRes.data ?? [];
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Unable to load lending operations.';
  } finally {
    loading.value = false;
  }
}

async function saveConfig(): Promise<void> {
  if (!config.value) return;
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    const res = await adminApi<{ config: LendingConfig }>('/admin/lending/config', {
      method: 'PATCH',
      body: { ...config.value, reason: configReason.value.trim() },
    });
    config.value = res.config;
    configReason.value = '';
    successMsg.value = 'Lending & Earn parameters updated.';
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Config update failed.';
  } finally {
    busy.value = false;
  }
}

async function adjustCapital(): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    actionResult.value = await adminApi('/admin/lending/capital/adjust', {
      method: 'POST',
      idempotencyKey: newIdempotencyKey('lnd_cap'),
      body: {
        operation: capOp.value,
        amount_kobo: Number(capKobo.value),
        reason: capReason.value.trim(),
      },
    });
    capReason.value = '';
    successMsg.value = 'Lending NGN capital adjusted.';
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Capital adjustment failed.';
  } finally {
    busy.value = false;
  }
}

async function approveLiquidation(id: number): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/lending/liquidations/${id}/approve`, {
      method: 'POST',
      idempotencyKey: newIdempotencyKey('liq_app'),
      body: { reason: (liqReason.value[id] || '').trim() },
    });
    successMsg.value = `Liquidation #${id} approved and executed.`;
    await loadAll();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Liquidation approval failed.';
  } finally {
    busy.value = false;
  }
}

async function runOpsAction(path: string, label: string): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    actionResult.value = await adminApi(path, { method: 'POST' });
    successMsg.value = `${label} completed.`;
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : `${label} failed.`;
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
      <h1 class="section-title" style="display: flex; align-items: center; gap: 0.45rem;">
        <Landmark :size="19" color="#fbbf24" /> Earn Pools &amp; Collateral Lending Ops
      </h1>
      <div style="display: flex; gap: 0.4rem; flex-wrap: wrap;">
        <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="runOpsAction('/admin/lending/evaluate-health', 'Collateral health evaluation')">
          Evaluate LTV Health
        </button>
        <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="runOpsAction('/admin/lending/reconcile', 'Lending ledger reconciliation')">
          <RefreshCw :size="14" /> Reconcile Ledger
        </button>
        <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="runOpsAction('/admin/lending/reconcile-onchain', 'On-chain custody check')">
          Reconcile Custody
        </button>
      </div>
    </div>

    <pre v-if="actionResult" class="glass-card mono small" style="overflow-x: auto;">{{ JSON.stringify(actionResult, null, 2) }}</pre>

    <div v-if="loading" class="glass-card stack">
      <div class="skeleton skeleton-stat" />
      <div class="skeleton skeleton-line" />
    </div>

    <template v-else>
      <div class="grid-2">
        <section v-if="config" class="glass-card stack">
          <h2 class="section-title">Earn &amp; Borrowing Policy Parameters</h2>
          <form class="stack" @submit.prevent="saveConfig">
            <div style="display: flex; gap: 1rem; flex-wrap: wrap;">
              <label class="small muted" style="display: flex; align-items: center; gap: 0.45rem;">
                <input v-model="config.earn_enabled" type="checkbox" /> Enable Earn Pools
              </label>
              <label class="small muted" style="display: flex; align-items: center; gap: 0.45rem;">
                <input v-model="config.loans_enabled" type="checkbox" /> Enable Loans
              </label>
            </div>
            <div class="grid-3">
              <div class="field">
                <label>Initial LTV (bps)</label>
                <input v-model.number="config.initial_ltv_bps" type="number" class="input mono" required />
              </div>
              <div class="field">
                <label>Margin Call (bps)</label>
                <input v-model.number="config.margin_call_ltv_bps" type="number" class="input mono" required />
              </div>
              <div class="field">
                <label>Liquidation (bps)</label>
                <input v-model.number="config.liquidation_ltv_bps" type="number" class="input mono" required />
              </div>
            </div>
            <div class="grid-2">
              <div class="field">
                <label>Base APR (bps)</label>
                <input v-model.number="config.base_apr_bps" type="number" class="input mono" required />
              </div>
              <div class="field">
                <label>Min KYC Tier</label>
                <input v-model.number="config.min_kyc_tier" type="number" class="input mono" required />
              </div>
            </div>
            <div class="field">
              <label>Audit Reason (min 5 chars)</label>
              <input v-model="configReason" class="input" required minlength="5" />
            </div>
            <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">Update Policy</button>
          </form>
        </section>

        <section class="glass-card stack">
          <h2 class="section-title">Lending Capital Pool (kobo)</h2>
          <form class="stack" @submit.prevent="adjustCapital">
            <div class="grid-2">
              <select v-model="capOp" class="select">
                <option value="deposit">deposit</option>
                <option value="withdraw">withdraw</option>
              </select>
              <input v-model="capKobo" class="input mono" required />
            </div>
            <div class="small muted">Equivalent: {{ formatKoboToNgn(capKobo) }}</div>
            <input v-model="capReason" class="input" placeholder="Audit reason (min 5 chars)" required minlength="5" />
            <button type="submit" class="btn btn-secondary btn-sm" :disabled="busy">Adjust Lending Capital</button>
          </form>
        </section>
      </div>

      <section class="glass-card stack">
        <h2 class="section-title">Liquidation Events ({{ liquidations.length }})</h2>
        <div v-if="liquidations.length === 0" class="small muted">No liquidation events recorded.</div>
        <div v-for="l in liquidations" :key="l.id" class="row-card stack" style="gap: 0.45rem;">
          <div class="row-between">
            <span class="mono">Liquidation #{{ l.id }} • {{ l.loan?.reference ?? `Loan #${l.loan_id}` }} • LTV {{ (l.ltv_bps / 100).toFixed(2) }}%</span>
            <span class="pill pill-rose">{{ l.status }}</span>
          </div>
          <div v-if="l.status === 'pending_approval'" style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
            <input v-model="liqReason[l.id]" class="input" placeholder="Approval reason (min 5 chars)" style="flex: 1 1 220px;" />
            <button type="button" class="btn btn-danger btn-sm" :disabled="busy" @click="approveLiquidation(l.id)">Approve &amp; Execute</button>
          </div>
        </div>
      </section>
    </template>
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
