<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { Landmark, RefreshCw } from '@lucide/vue';
import { ApiError, adminApi } from '@/lib/api';
import { formatKoboToNgn, formatWeiToVery, newIdempotencyKey } from '@/lib/formatters';
import { useStaffAuthStore } from '@/stores/staffAuth';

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
  min_loan_ngn_kobo: number;
  max_loan_ngn_kobo: number;
  fallback_rate_kobo_per_very: number;
  custody_segregation?: {
    p2p_escrow_address: string;
    earn_pool_address: string;
    collateral_vault_address: string;
    strictly_segregated: boolean;
  };
}

interface PoolRow {
  id: number;
  code: string;
  name: string;
  base_apr_bps: number;
  utilization_multiplier_bps: number;
  current_indicative_apr_bps: number;
  platform_fee_bps: number;
  capacity_wei: string;
  total_supplied_wei: string;
  total_borrowed_wei: string;
  accrued_yield_wei?: string;
  min_deposit_wei: string;
  max_user_concentration_bps: number;
  lockup_days: number;
  is_active: boolean;
}

interface EarnWithdrawalRow {
  id: number;
  reference: string;
  sender_linked_address: string;
  principal_wei: string;
  accrued_yield_wei: string;
  withdrawn_wei: string;
  withdrawal_tx_hash: string | null;
  status: string;
  user?: { id: number; phone: string } | null;
}

interface DisbursementRow {
  id: number;
  reference: string;
  principal_ngn_kobo: number;
  fee_ngn_kobo: number;
  status: string;
  disbursement_status: string;
  disbursement_reference: string | null;
  user?: { id: number; phone: string } | null;
}

interface CollateralReleaseRow {
  id: number;
  reference: string;
  sender_linked_address: string;
  released_very_wei: string;
  release_tx_hash: string | null;
  status: string;
  loan?: { id: number; reference: string; status: string } | null;
  user?: { id: number; phone: string } | null;
}

interface LiquidationRow {
  id: number;
  reference: string;
  loan_id: number;
  status: string;
  liquidation_type: string;
  ltv_bps_at_trigger: number;
  debt_settled_kobo: number;
  penalty_kobo: number;
  reason: string | null;
  loan?: { reference: string; user?: { phone: string } | null } | null;
}

const auth = useStaffAuthStore();
const loading = ref(true);
const busy = ref(false);
const errorMsg = ref('');
const successMsg = ref('');

const config = ref<LendingConfig | null>(null);
const configReason = ref('');
const pools = ref<PoolRow[]>([]);
const poolReasons = ref<Record<number, string>>({});

const capOp = ref<'deposit' | 'withdraw'>('deposit');
const capKobo = ref('10000000');
const capReason = ref('');

const resOp = ref<'deposit' | 'withdraw'>('deposit');
const resWei = ref('10000000000000000000');
const resReason = ref('');

const earnWithdrawals = ref<EarnWithdrawalRow[]>([]);
const earnStatusFilter = ref('payout_pending');
const earnTxInputs = ref<Record<number, string>>({});
const earnSettleReasons = ref<Record<number, string>>({});

const disbursements = ref<DisbursementRow[]>([]);
const disbStatusFilter = ref('awaiting_manual_disbursement');
const disbRefInputs = ref<Record<number, string>>({});
const disbReasons = ref<Record<number, string>>({});

const collateralReleases = ref<CollateralReleaseRow[]>([]);
const colStatusFilter = ref('payout_pending');
const colTxInputs = ref<Record<number, string>>({});
const colReasons = ref<Record<number, string>>({});

const liquidations = ref<LiquidationRow[]>([]);
const liqPage = ref(1);
const liqLastPage = ref(1);
const liqStatusFilter = ref('');
const liqReason = ref<Record<number, string>>({});
const actionResult = ref<Record<string, unknown> | null>(null);

const canEditConfig = computed(() => auth.hasRole(['admin', 'super_admin']));
const canAdjustCapital = computed(() => auth.hasRole(['finance_operator', 'admin', 'super_admin']));
const canApproveLiquidation = computed(() => auth.hasRole(['risk_officer', 'finance_operator', 'admin', 'super_admin']));
const canEvaluateHealth = computed(() => auth.hasRole(['risk_officer', 'admin', 'super_admin']));

async function loadLiquidations(): Promise<void> {
  const params = new URLSearchParams({ page: String(liqPage.value) });
  if (liqStatusFilter.value) params.set('status', liqStatusFilter.value);
  const liqRes = await adminApi<{ data: LiquidationRow[]; current_page: number; last_page: number }>(
    `/admin/lending/liquidations?${params.toString()}`,
  );
  liquidations.value = liqRes.data ?? [];
  liqPage.value = liqRes.current_page ?? 1;
  liqLastPage.value = liqRes.last_page ?? 1;
}

async function loadEarnWithdrawals(): Promise<void> {
  const q = earnStatusFilter.value ? `?status=${earnStatusFilter.value}` : '';
  const res = await adminApi<{ data: EarnWithdrawalRow[] }>(`/admin/lending/earn-withdrawals${q}`);
  earnWithdrawals.value = res.data ?? [];
}

async function loadDisbursements(): Promise<void> {
  const q = disbStatusFilter.value ? `?disbursement_status=${disbStatusFilter.value}` : '';
  const res = await adminApi<{ data: DisbursementRow[] }>(`/admin/lending/disbursements${q}`);
  disbursements.value = res.data ?? [];
}

async function loadCollateralReleases(): Promise<void> {
  const q = colStatusFilter.value ? `?status=${colStatusFilter.value}` : '';
  const res = await adminApi<{ data: CollateralReleaseRow[] }>(`/admin/lending/collateral-releases${q}`);
  collateralReleases.value = res.data ?? [];
}

async function loadAll(): Promise<void> {
  errorMsg.value = '';
  try {
    const [cfgRes, poolsRes] = await Promise.all([
      adminApi<{ config: LendingConfig }>('/admin/lending/config'),
      adminApi<{ pools: PoolRow[] }>('/admin/lending/pools'),
      loadLiquidations(),
      loadEarnWithdrawals(),
      loadDisbursements(),
      loadCollateralReleases(),
    ]);
    config.value = cfgRes.config;
    pools.value = poolsRes.pools ?? [];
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
      body: {
        earn_enabled: config.value.earn_enabled,
        loans_enabled: config.value.loans_enabled,
        min_kyc_tier: config.value.min_kyc_tier,
        initial_ltv_bps: config.value.initial_ltv_bps,
        margin_call_ltv_bps: config.value.margin_call_ltv_bps,
        liquidation_ltv_bps: config.value.liquidation_ltv_bps,
        base_apr_bps: config.value.base_apr_bps,
        origination_fee_bps: config.value.origination_fee_bps,
        liquidation_penalty_bps: config.value.liquidation_penalty_bps,
        cure_period_hours: config.value.cure_period_hours,
        stale_price_ttl_minutes: config.value.stale_price_ttl_minutes,
        earn_platform_fee_bps: config.value.earn_platform_fee_bps,
        min_loan_ngn_kobo: config.value.min_loan_ngn_kobo,
        max_loan_ngn_kobo: config.value.max_loan_ngn_kobo,
        fallback_rate_kobo_per_very: config.value.fallback_rate_kobo_per_very,
        reason: configReason.value.trim(),
      },
    });
    config.value = res.config;
    configReason.value = '';
    successMsg.value = 'Lending & Earn policy parameters updated.';
    const poolsRes = await adminApi<{ pools: PoolRow[] }>('/admin/lending/pools');
    pools.value = poolsRes.pools ?? [];
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Config update failed.';
  } finally {
    busy.value = false;
  }
}

async function savePool(pool: PoolRow): Promise<void> {
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/lending/pools/${pool.id}`, {
      method: 'PATCH',
      body: {
        base_apr_bps: pool.base_apr_bps,
        utilization_multiplier_bps: pool.utilization_multiplier_bps,
        platform_fee_bps: pool.platform_fee_bps,
        capacity_wei: pool.capacity_wei,
        min_deposit_wei: pool.min_deposit_wei,
        max_user_concentration_bps: pool.max_user_concentration_bps,
        lockup_days: pool.lockup_days,
        is_active: pool.is_active,
        reason: (poolReasons.value[pool.id] || '').trim(),
      },
    });
    poolReasons.value[pool.id] = '';
    successMsg.value = `Pool "${pool.name}" updated.`;
    await loadAll();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Pool update failed.';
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

async function adjustEarnReserve(): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    actionResult.value = await adminApi('/admin/lending/earn/reserve/adjust', {
      method: 'POST',
      idempotencyKey: newIdempotencyKey('ern_res'),
      body: {
        operation: resOp.value,
        amount_wei: resWei.value.trim(),
        reason: resReason.value.trim(),
      },
    });
    resReason.value = '';
    successMsg.value = 'Earn Treasury yield reserve adjusted.';
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Earn reserve adjustment failed.';
  } finally {
    busy.value = false;
  }
}

async function settleEarnWithdrawal(posId: number): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/lending/earn-withdrawals/${posId}/manual-settle`, {
      method: 'POST',
      body: {
        tx_hash: (earnTxInputs.value[posId] || '').trim(),
        reason: (earnSettleReasons.value[posId] || '').trim(),
      },
    });
    successMsg.value = `Earn withdrawal #${posId} settled.`;
    await loadEarnWithdrawals();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Earn withdrawal settlement failed.';
  } finally {
    busy.value = false;
  }
}

async function confirmLoanDisbursement(loanId: number): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/lending/loans/${loanId}/confirm-disbursement`, {
      method: 'POST',
      body: {
        disbursement_reference: (disbRefInputs.value[loanId] || '').trim(),
        reason: (disbReasons.value[loanId] || '').trim(),
      },
    });
    successMsg.value = `Loan #${loanId} NGN disbursement confirmed.`;
    await loadDisbursements();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Disbursement confirmation failed.';
  } finally {
    busy.value = false;
  }
}

async function settleCollateralRelease(colId: number): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/lending/collateral/${colId}/manual-settle`, {
      method: 'POST',
      body: {
        tx_hash: (colTxInputs.value[colId] || '').trim(),
        reason: (colReasons.value[colId] || '').trim(),
      },
    });
    successMsg.value = `Collateral release #${colId} verified and marked released.`;
    await loadCollateralReleases();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Collateral release failed.';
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
    await loadLiquidations();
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
        <button
          v-if="canAdjustCapital"
          type="button"
          class="btn btn-secondary btn-sm"
          :disabled="busy"
          @click="runOpsAction('/admin/lending/earn/accrue', 'Daily Earn yield accrual')"
        >
          Accrue Daily Yield
        </button>
        <button
          v-if="canEvaluateHealth"
          type="button"
          class="btn btn-secondary btn-sm"
          :disabled="busy"
          @click="runOpsAction('/admin/lending/evaluate-health', 'Collateral health evaluation')"
        >
          Evaluate LTV Health
        </button>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          :disabled="busy"
          @click="runOpsAction('/admin/lending/reconcile', 'Lending ledger reconciliation')"
        >
          <RefreshCw :size="14" /> Reconcile Ledger
        </button>
        <button
          type="button"
          class="btn btn-primary btn-sm"
          :disabled="busy"
          @click="runOpsAction('/admin/lending/reconcile-onchain', 'On-chain custody check')"
        >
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
      <div v-if="config?.custody_segregation" class="glass-card stack" style="gap: 0.5rem;">
        <div class="row-between">
          <strong>Segregated Custody Verification</strong>
          <span class="pill" :class="config.custody_segregation.strictly_segregated ? 'pill-emerald' : 'pill-rose'">
            {{ config.custody_segregation.strictly_segregated ? 'Strictly Segregated' : 'Conflict Detected' }}
          </span>
        </div>
        <div class="grid-3 small muted mono" style="overflow-wrap: anywhere;">
          <div>Escrow: {{ config.custody_segregation.p2p_escrow_address }}</div>
          <div>Earn Pool: {{ config.custody_segregation.earn_pool_address }}</div>
          <div>Loan Vault: {{ config.custody_segregation.collateral_vault_address }}</div>
        </div>
      </div>

      <!-- Policy Parameters & Reserve Funding -->
      <div class="grid-2">
        <section v-if="config" class="glass-card stack">
          <h2 class="section-title">Earn &amp; Borrowing Policy &amp; Fees</h2>
          <form class="stack" @submit.prevent="saveConfig">
            <div style="display: flex; gap: 1rem; flex-wrap: wrap;">
              <label class="small muted" style="display: flex; align-items: center; gap: 0.45rem;">
                <input v-model="config.earn_enabled" type="checkbox" :disabled="!canEditConfig" /> Enable Earn Pools
              </label>
              <label class="small muted" style="display: flex; align-items: center; gap: 0.45rem;">
                <input v-model="config.loans_enabled" type="checkbox" :disabled="!canEditConfig" /> Enable Loans
              </label>
            </div>
            <div class="grid-3">
              <div class="field">
                <label>Initial LTV (bps)</label>
                <input v-model.number="config.initial_ltv_bps" type="number" class="input mono" :disabled="!canEditConfig" required />
              </div>
              <div class="field">
                <label>Margin Call (bps)</label>
                <input v-model.number="config.margin_call_ltv_bps" type="number" class="input mono" :disabled="!canEditConfig" required />
              </div>
              <div class="field">
                <label>Liquidation (bps)</label>
                <input v-model.number="config.liquidation_ltv_bps" type="number" class="input mono" :disabled="!canEditConfig" required />
              </div>
            </div>
            <div class="grid-3">
              <div class="field">
                <label>Loan APR (bps)</label>
                <input v-model.number="config.base_apr_bps" type="number" class="input mono" :disabled="!canEditConfig" required />
              </div>
              <div class="field">
                <label>Origination Fee (bps)</label>
                <input v-model.number="config.origination_fee_bps" type="number" class="input mono" :disabled="!canEditConfig" required />
              </div>
              <div class="field">
                <label>Liq. Penalty (bps)</label>
                <input v-model.number="config.liquidation_penalty_bps" type="number" class="input mono" :disabled="!canEditConfig" required />
              </div>
            </div>
            <div class="grid-4">
              <div class="field">
                <label>Min KYC Tier</label>
                <input v-model.number="config.min_kyc_tier" type="number" class="input mono" :disabled="!canEditConfig" required />
              </div>
              <div class="field">
                <label>Cure Window (hrs)</label>
                <input v-model.number="config.cure_period_hours" type="number" class="input mono" :disabled="!canEditConfig" required />
              </div>
              <div class="field">
                <label>Stale Price TTL (min)</label>
                <input v-model.number="config.stale_price_ttl_minutes" type="number" class="input mono" :disabled="!canEditConfig" required />
              </div>
              <div class="field">
                <label>Earn Yield Fee (bps)</label>
                <input v-model.number="config.earn_platform_fee_bps" type="number" class="input mono" :disabled="!canEditConfig" required />
              </div>
            </div>
            <div class="grid-3">
              <div class="field">
                <label>Min Loan (kobo)</label>
                <input v-model.number="config.min_loan_ngn_kobo" type="number" class="input mono" :disabled="!canEditConfig" required />
                <div class="small muted">{{ formatKoboToNgn(config.min_loan_ngn_kobo) }}</div>
              </div>
              <div class="field">
                <label>Max Loan (kobo)</label>
                <input v-model.number="config.max_loan_ngn_kobo" type="number" class="input mono" :disabled="!canEditConfig" required />
                <div class="small muted">{{ formatKoboToNgn(config.max_loan_ngn_kobo) }}</div>
              </div>
              <div class="field">
                <label>Fallback Rate (kobo/VERY)</label>
                <input v-model.number="config.fallback_rate_kobo_per_very" type="number" class="input mono" :disabled="!canEditConfig" required />
                <div class="small muted">{{ formatKoboToNgn(config.fallback_rate_kobo_per_very) }} (0=off)</div>
              </div>
            </div>
            <template v-if="canEditConfig">
              <input v-model="configReason" class="input" placeholder="Audit reason (min 5 chars)" required minlength="5" />
              <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">Update Policy &amp; Fees</button>
            </template>
          </form>
        </section>

        <div class="stack">
          <section v-if="canAdjustCapital" class="glass-card stack">
            <h2 class="section-title">Lending NGN Capital Pool (kobo)</h2>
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

          <section v-if="canAdjustCapital" class="glass-card stack">
            <h2 class="section-title">Earn Treasury Yield Reserve (wei)</h2>
            <form class="stack" @submit.prevent="adjustEarnReserve">
              <div class="grid-2">
                <select v-model="resOp" class="select">
                  <option value="deposit">deposit</option>
                  <option value="withdraw">withdraw</option>
                </select>
                <input v-model="resWei" class="input mono" required />
              </div>
              <div class="small muted">Equivalent: {{ formatWeiToVery(resWei) }} VERY (must back on-chain Earn wallet)</div>
              <input v-model="resReason" class="input" placeholder="Audit reason (min 5 chars)" required minlength="5" />
              <button type="submit" class="btn btn-secondary btn-sm" :disabled="busy">Adjust Yield Reserve</button>
            </form>
          </section>
        </div>
      </div>

      <!-- Earn Pools Configuration -->
      <section class="glass-card stack">
        <h2 class="section-title">Earn Pools Configuration</h2>
        <div v-for="pool in pools" :key="pool.id" class="row-card stack">
          <div class="row-between">
            <strong>{{ pool.name }} ({{ pool.code }})</strong>
            <span class="pill pill-cyan">Indicative APR: {{ (pool.current_indicative_apr_bps / 100).toFixed(2) }}%</span>
          </div>
          <div class="grid-4">
            <div class="field">
              <label>Base APR (bps)</label>
              <input v-model.number="pool.base_apr_bps" type="number" class="input mono" :disabled="!canEditConfig" />
            </div>
            <div class="field">
              <label>Util Mult (bps)</label>
              <input v-model.number="pool.utilization_multiplier_bps" type="number" class="input mono" :disabled="!canEditConfig" />
            </div>
            <div class="field">
              <label>Yield Fee (bps)</label>
              <input v-model.number="pool.platform_fee_bps" type="number" class="input mono" :disabled="!canEditConfig" />
            </div>
            <div class="field">
              <label>Lock-up (days)</label>
              <input v-model.number="pool.lockup_days" type="number" class="input mono" :disabled="!canEditConfig" />
            </div>
          </div>
          <div class="grid-3">
            <div class="field">
              <label>Min Deposit (wei)</label>
              <input v-model="pool.min_deposit_wei" class="input mono" :disabled="!canEditConfig" />
              <div class="small muted">{{ formatWeiToVery(pool.min_deposit_wei) }} VERY</div>
            </div>
            <div class="field">
              <label>Capacity (wei)</label>
              <input v-model="pool.capacity_wei" class="input mono" :disabled="!canEditConfig" />
              <div class="small muted">{{ formatWeiToVery(pool.capacity_wei) }} VERY</div>
            </div>
            <div class="field">
              <label>Max User Cap (bps)</label>
              <input v-model.number="pool.max_user_concentration_bps" type="number" class="input mono" :disabled="!canEditConfig" />
            </div>
          </div>
          <div v-if="canEditConfig" style="display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center;">
            <label class="small muted" style="display: flex; align-items: center; gap: 0.35rem;">
              <input v-model="pool.is_active" type="checkbox" /> Active
            </label>
            <input v-model="poolReasons[pool.id]" class="input" style="flex: 1 1 200px;" placeholder="Audit reason (min 5 chars)" />
            <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="savePool(pool)">Save Pool</button>
          </div>
        </div>
      </section>

      <!-- Earn Withdrawals Queue -->
      <section class="glass-card stack">
        <div class="row-between">
          <h2 class="section-title">Earn Withdrawals Queue ({{ earnWithdrawals.length }})</h2>
          <select v-model="earnStatusFilter" class="select" style="max-width: 220px;" @change="loadEarnWithdrawals">
            <option value="payout_pending">payout_pending</option>
            <option value="withdrawal_queued">withdrawal_queued</option>
            <option value="withdrawn">withdrawn</option>
            <option value="">All</option>
          </select>
        </div>
        <div v-if="earnWithdrawals.length === 0" class="small muted">No matching Earn withdrawals.</div>
        <div v-for="w in earnWithdrawals" :key="w.id" class="row-card stack">
          <div class="row-between">
            <strong class="mono">{{ w.reference }} • {{ w.user?.phone ?? 'User' }}</strong>
            <span class="pill" :class="w.status === 'withdrawn' ? 'pill-emerald' : 'pill-amber'">{{ w.status }}</span>
          </div>
          <div class="small muted">
            Payout Due: <strong class="mono">{{ formatWeiToVery(w.withdrawn_wei, 8) }} VERY</strong>
            ({{ w.withdrawn_wei }} wei) → To: <span class="mono">{{ w.sender_linked_address }}</span>
          </div>
          <div v-if="canAdjustCapital && w.status === 'payout_pending'" style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
            <input v-model="earnTxInputs[w.id]" class="input mono" placeholder="0x... RPC payout tx hash" style="flex: 1 1 220px;" />
            <input v-model="earnSettleReasons[w.id]" class="input" placeholder="Audit reason (min 5 chars)" style="flex: 1 1 180px;" />
            <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="settleEarnWithdrawal(w.id)">Settle Payout</button>
          </div>
        </div>
      </section>

      <!-- Loan NGN Disbursements & Collateral Releases -->
      <div class="grid-2">
        <section class="glass-card stack">
          <div class="row-between">
            <h2 class="section-title">Loan NGN Disbursements ({{ disbursements.length }})</h2>
            <select v-model="disbStatusFilter" class="select" style="max-width: 220px;" @change="loadDisbursements">
              <option value="awaiting_manual_disbursement">awaiting_manual_disbursement</option>
              <option value="paid">paid</option>
              <option value="">All</option>
            </select>
          </div>
          <div v-if="disbursements.length === 0" class="small muted">No matching loan disbursements.</div>
          <div v-for="d in disbursements" :key="d.id" class="row-card stack">
            <div class="row-between">
              <strong class="mono">{{ d.reference }} • {{ d.user?.phone ?? 'Borrower' }}</strong>
              <span class="pill" :class="d.disbursement_status === 'paid' ? 'pill-emerald' : 'pill-amber'">{{ d.disbursement_status }}</span>
            </div>
            <div class="small muted">
              Net Bank Transfer: <strong class="mono">{{ formatKoboToNgn(d.principal_ngn_kobo - d.fee_ngn_kobo) }}</strong>
              (Principal {{ formatKoboToNgn(d.principal_ngn_kobo) }} - Fee {{ formatKoboToNgn(d.fee_ngn_kobo) }})
            </div>
            <div v-if="canAdjustCapital && d.disbursement_status === 'awaiting_manual_disbursement'" class="stack" style="gap: 0.4rem;">
              <input v-model="disbRefInputs[d.id]" class="input mono" placeholder="NIP / Bank transfer reference" />
              <input v-model="disbReasons[d.id]" class="input" placeholder="Audit reason (min 5 chars)" />
              <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="confirmLoanDisbursement(d.id)">Confirm Bank Transfer</button>
            </div>
          </div>
        </section>

        <section class="glass-card stack">
          <div class="row-between">
            <h2 class="section-title">Collateral Releases ({{ collateralReleases.length }})</h2>
            <select v-model="colStatusFilter" class="select" style="max-width: 190px;" @change="loadCollateralReleases">
              <option value="payout_pending">payout_pending</option>
              <option value="released">released</option>
              <option value="">All</option>
            </select>
          </div>
          <div v-if="collateralReleases.length === 0" class="small muted">No matching collateral releases.</div>
          <div v-for="c in collateralReleases" :key="c.id" class="row-card stack">
            <div class="row-between">
              <strong class="mono">{{ c.reference }} • {{ c.loan?.reference ?? '' }}</strong>
              <span class="pill" :class="c.status === 'released' ? 'pill-emerald' : 'pill-amber'">{{ c.status }}</span>
            </div>
            <div class="small muted">
              Return: <strong class="mono">{{ formatWeiToVery(c.released_very_wei, 8) }} VERY</strong>
              ({{ c.released_very_wei }} wei) → <span class="mono">{{ c.sender_linked_address }}</span>
            </div>
            <div v-if="canAdjustCapital && c.status === 'payout_pending'" class="stack" style="gap: 0.4rem;">
              <input v-model="colTxInputs[c.id]" class="input mono" placeholder="0x... RPC release tx hash" />
              <input v-model="colReasons[c.id]" class="input" placeholder="Audit reason (min 5 chars)" />
              <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="settleCollateralRelease(c.id)">Verify &amp; Mark Released</button>
            </div>
          </div>
        </section>
      </div>

      <!-- Liquidations Queue -->
      <section class="glass-card stack">
        <div class="row-between">
          <h2 class="section-title">Liquidation Events ({{ liquidations.length }})</h2>
          <select v-model="liqStatusFilter" class="select" style="max-width: 210px;" @change="liqPage = 1; loadLiquidations()">
            <option value="">All statuses</option>
            <option value="pending_approval">pending_approval</option>
            <option value="executed">executed</option>
            <option value="cancelled">cancelled</option>
          </select>
        </div>
        <div v-if="liquidations.length === 0" class="small muted">No liquidation events recorded.</div>
        <div v-for="l in liquidations" :key="l.id" class="row-card stack" style="gap: 0.45rem;">
          <div class="row-between">
            <span class="mono">
              {{ l.reference }} • {{ l.loan?.reference ?? `Loan #${l.loan_id}` }} • LTV {{ (l.ltv_bps_at_trigger / 100).toFixed(2) }}%
            </span>
            <span class="pill pill-rose">{{ l.status }}</span>
          </div>
          <div class="small muted">
            Debt Settled: <strong class="mono">{{ formatKoboToNgn(l.debt_settled_kobo) }}</strong>
            • Penalty: <strong class="mono">{{ formatKoboToNgn(l.penalty_kobo) }}</strong>
            <span v-if="l.reason"> • {{ l.reason }}</span>
          </div>
          <div v-if="canApproveLiquidation && l.status === 'pending_approval'" style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
            <input v-model="liqReason[l.id]" class="input" placeholder="Approval reason (min 5 chars)" style="flex: 1 1 220px;" />
            <button type="button" class="btn btn-danger btn-sm" :disabled="busy" @click="approveLiquidation(l.id)">Approve &amp; Execute</button>
          </div>
        </div>
        <div v-if="liqLastPage > 1" class="row-between small muted">
          <span>Page {{ liqPage }} of {{ liqLastPage }}</span>
          <div style="display: flex; gap: 0.4rem;">
            <button type="button" class="btn btn-secondary btn-sm" :disabled="liqPage <= 1" @click="liqPage--; loadLiquidations()">Prev</button>
            <button type="button" class="btn btn-secondary btn-sm" :disabled="liqPage >= liqLastPage" @click="liqPage++; loadLiquidations()">Next</button>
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
