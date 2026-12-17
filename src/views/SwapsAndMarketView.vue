<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ArrowLeftRight, RefreshCw } from '@lucide/vue';
import { ApiError, adminApi } from '@/lib/api';
import { formatKoboToNgn, formatWeiToVery, newIdempotencyKey } from '@/lib/formatters';
import { useStaffAuthStore } from '@/stores/staffAuth';

interface SwapConfig {
  enabled: boolean;
  quote_ttl_seconds: number;
  fee_bps: number;
  min_kyc_tier: number;
  min_very_wei: string;
  max_very_wei: string;
  max_deviation_bps: number;
}

interface LiquiditySourceRow {
  id: number;
  code: string;
  name: string;
  asset_code: string;
  available_balance_base_units: string;
  reserved_balance_base_units: string;
  indicative_rate_kobo_per_very: number | null;
  is_active: boolean;
}

interface MarketTradeRow {
  id: number;
  order_id: number | null;
  price_kobo_per_very: number;
  volume_wei: string;
  is_valid_for_index: boolean;
  executed_at: string;
}

interface GlobalPriceReference {
  very_usd_micros: number;
  usd_ngn_kobo: number;
  reference_kobo_per_very: number;
  band_mode: 'collar' | 'fixed_peg' | 'off';
  collar_bps: number;
  min_allowed_kobo: number | null;
  max_allowed_kobo: number | null;
  very_source: 'veryscan_live' | 'admin_usd_peg';
  fx_source: 'admin_manual_fx' | 'open_er_api' | 'cached_fx';
  fx_updated_at: string | null;
}

const auth = useStaffAuthStore();
const loading = ref(true);
const busy = ref(false);
const errorMsg = ref('');
const successMsg = ref('');

const config = ref<SwapConfig | null>(null);
const configReason = ref('');
const sources = ref<LiquiditySourceRow[]>([]);
const reconcileSummary = ref<Record<string, unknown> | null>(null);
const oracleRef = ref<GlobalPriceReference | null>(null);

const trades = ref<MarketTradeRow[]>([]);
const tradeFilter = ref<'all' | 'true' | 'false'>('all');
const tradesPage = ref(1);
const tradesLastPage = ref(1);

const liqOp = ref<Record<number, 'deposit' | 'withdraw' | 'set_rate'>>({});
const liqAmt = ref<Record<number, string>>({});
const liqRate = ref<Record<number, string>>({});
const liqReason = ref<Record<number, string>>({});
const tradeReason = ref<Record<number, string>>({});

const canViewSwaps = computed(() => auth.hasRole(['finance_operator', 'risk_officer', 'admin', 'super_admin']));
const canEditConfig = computed(() => auth.hasRole(['admin', 'super_admin']));
const canAdjustLiquidity = computed(() => auth.hasRole(['finance_operator', 'admin', 'super_admin']));
const canInvalidateTrade = computed(() => auth.hasRole(['risk_officer', 'compliance_officer', 'admin', 'super_admin']));

async function loadTrades(): Promise<void> {
  if (!canInvalidateTrade.value) return;
  const params = new URLSearchParams({ page: String(tradesPage.value) });
  if (tradeFilter.value !== 'all') params.set('valid', tradeFilter.value);
  const trRes = await adminApi<{ data: MarketTradeRow[]; current_page: number; last_page: number }>(
    `/admin/market/trades?${params.toString()}`,
  );
  trades.value = trRes.data ?? [];
  tradesPage.value = trRes.current_page ?? 1;
  tradesLastPage.value = trRes.last_page ?? 1;
}

async function loadAll(): Promise<void> {
  errorMsg.value = '';
  try {
    const [cfgRes, liqRes, indRes] = await Promise.all([
      canViewSwaps.value ? adminApi<{ config: SwapConfig }>('/admin/swaps/config') : Promise.resolve(null),
      canViewSwaps.value
        ? adminApi<{ sources: LiquiditySourceRow[]; reconciliation: Record<string, unknown> }>('/admin/swaps/liquidity')
        : Promise.resolve(null),
      adminApi<{ global_reference?: GlobalPriceReference }>('/market/indicators?window=24h').catch(() => null),
      loadTrades(),
    ]);
    if (indRes?.global_reference) {
      oracleRef.value = indRes.global_reference;
    }
    if (cfgRes) config.value = cfgRes.config;
    if (liqRes) {
      sources.value = liqRes.sources ?? [];
      reconcileSummary.value = liqRes.reconciliation ?? null;
      for (const s of sources.value) {
        if (!liqOp.value[s.id]) liqOp.value[s.id] = 'deposit';
        if (!liqRate.value[s.id] && s.indicative_rate_kobo_per_very) {
          liqRate.value[s.id] = String(s.indicative_rate_kobo_per_very);
        }
      }
    }
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Unable to load swap & market operations.';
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
    const res = await adminApi<{ config: SwapConfig }>('/admin/swaps/config', {
      method: 'PATCH',
      body: {
        enabled: config.value.enabled,
        quote_ttl_seconds: config.value.quote_ttl_seconds,
        fee_bps: config.value.fee_bps,
        min_kyc_tier: config.value.min_kyc_tier,
        min_very_wei: String(config.value.min_very_wei).trim(),
        max_very_wei: String(config.value.max_very_wei).trim(),
        max_deviation_bps: config.value.max_deviation_bps,
        reason: configReason.value.trim(),
      },
    });
    config.value = res.config;
    configReason.value = '';
    successMsg.value = 'Swap settings saved.';
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Failed to update swap settings.';
  } finally {
    busy.value = false;
  }
}

async function adjustSource(sourceId: number): Promise<void> {
  errorMsg.value = '';
  successMsg.value = '';
  const op = liqOp.value[sourceId] || 'deposit';
  const rateVal = (liqRate.value[sourceId] || '').trim();
  if (op === 'set_rate' && (!rateVal || Number(rateVal) < 1)) {
    errorMsg.value = 'Indicative rate in kobo per VERY must be >= 1 when setting rate.';
    return;
  }

  busy.value = true;
  try {
    await adminApi(`/admin/swaps/liquidity/${sourceId}/adjust`, {
      method: 'POST',
      idempotencyKey: newIdempotencyKey('swp_adj'),
      body: {
        operation: op,
        amount_base_units: op === 'set_rate' ? '0' : (liqAmt.value[sourceId] || '0').trim(),
        indicative_rate_kobo_per_very: rateVal ? Number(rateVal) : undefined,
        reason: (liqReason.value[sourceId] || '').trim(),
      },
    });
    liqAmt.value[sourceId] = '';
    liqReason.value[sourceId] = '';
    successMsg.value = `Liquidity source #${sourceId} updated.`;
    await loadAll();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Liquidity adjustment failed.';
  } finally {
    busy.value = false;
  }
}

async function runReconcile(): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    reconcileSummary.value = await adminApi<Record<string, unknown>>('/admin/swaps/reconcile', { method: 'POST' });
    successMsg.value = 'Swap inventory reconciled.';
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Swap inventory reconciliation failed.';
  } finally {
    busy.value = false;
  }
}

async function invalidateTrade(tradeId: number): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/market/trades/${tradeId}/invalidate`, {
      method: 'POST',
      body: { reason: (tradeReason.value[tradeId] || '').trim() },
    });
    successMsg.value = `Market trade #${tradeId} invalidated.`;
    await loadTrades();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Failed to invalidate trade.';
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
        <ArrowLeftRight :size="19" color="#22d3ee" /> Swaps, Liquidity &amp; Market Integrity
      </h1>
      <button v-if="canAdjustLiquidity" type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="runReconcile">
        <RefreshCw :size="14" /> Reconcile Inventory
      </button>
    </div>

    <pre v-if="reconcileSummary" class="glass-card mono small" style="overflow-x: auto;">{{ JSON.stringify(reconcileSummary, null, 2) }}</pre>

    <div v-if="loading" class="glass-card stack">
      <div class="skeleton skeleton-stat" />
      <div class="skeleton skeleton-line" />
    </div>

    <template v-else>
      <section v-if="oracleRef" class="glass-card stack" style="gap: 0.5rem;">
        <div class="row-between" style="flex-wrap: wrap; gap: 0.5rem;">
          <h2 class="section-title">Global VERY/USD &amp; FX Price Oracle</h2>
          <span class="pill pill-cyan">
            Mode: {{ oracleRef.band_mode }} (±{{ (oracleRef.collar_bps / 100).toFixed(0) }}%)
          </span>
        </div>
        <div class="grid-3 small">
          <div class="row-card">
            <div class="muted">VERY / USD ({{ oracleRef.very_source }})</div>
            <strong class="mono">${{ (oracleRef.very_usd_micros / 1_000_000).toFixed(4) }}</strong>
          </div>
          <div class="row-card">
            <div class="muted">USD / NGN ({{ oracleRef.fx_source }})</div>
            <strong class="mono">{{ formatKoboToNgn(oracleRef.usd_ngn_kobo) }}</strong>
          </div>
          <div class="row-card">
            <div class="muted">Global NGN Ref &amp; P2P Band</div>
            <strong class="mono">{{ formatKoboToNgn(oracleRef.reference_kobo_per_very) }}</strong>
            <span v-if="oracleRef.min_allowed_kobo && oracleRef.max_allowed_kobo" class="muted">
              ({{ formatKoboToNgn(oracleRef.min_allowed_kobo) }} – {{ formatKoboToNgn(oracleRef.max_allowed_kobo) }})
            </span>
          </div>
        </div>
        <div class="small muted">Edit USD anchor, collar width, and VeryScan/FX overrides in Settings → P2P Marketplace.</div>
      </section>

      <section v-if="config" class="glass-card stack">
        <h2 class="section-title">Instant Swap Parameters</h2>
        <form class="stack" @submit.prevent="saveConfig">
          <div class="grid-3">
            <label class="small muted" style="display: flex; align-items: center; gap: 0.5rem;">
              <input v-model="config.enabled" type="checkbox" :disabled="!canEditConfig" />
              <span>Enable Instant Swaps</span>
            </label>
            <div class="field">
              <label>Quote TTL (seconds)</label>
              <input v-model.number="config.quote_ttl_seconds" type="number" class="input mono" :disabled="!canEditConfig" required />
            </div>
            <div class="field">
              <label>Fee (bps)</label>
              <input v-model.number="config.fee_bps" type="number" class="input mono" :disabled="!canEditConfig" required />
            </div>
          </div>
          <div class="grid-4">
            <div class="field">
              <label>Min KYC Tier</label>
              <input v-model.number="config.min_kyc_tier" type="number" class="input mono" :disabled="!canEditConfig" required />
            </div>
            <div class="field">
              <label>Max Deviation (bps)</label>
              <input v-model.number="config.max_deviation_bps" type="number" class="input mono" :disabled="!canEditConfig" required />
            </div>
            <div class="field">
              <label>Min VERY (wei)</label>
              <input v-model="config.min_very_wei" class="input mono" pattern="\d+" :disabled="!canEditConfig" required />
            </div>
            <div class="field">
              <label>Max VERY (wei)</label>
              <input v-model="config.max_very_wei" class="input mono" pattern="\d+" :disabled="!canEditConfig" required />
            </div>
          </div>
          <template v-if="canEditConfig">
            <div class="field">
              <label>Audit Reason (min 5 chars)</label>
              <input v-model="configReason" class="input" required minlength="5" />
            </div>
            <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">Update Swap Config</button>
          </template>
        </form>
      </section>

      <section v-if="sources.length > 0" class="glass-card stack">
        <h2 class="section-title">Platform Inventory Sources</h2>
        <div v-for="s in sources" :key="s.id" class="row-card stack" style="gap: 0.5rem;">
          <div class="row-between">
            <strong>{{ s.name }} ({{ s.asset_code }})</strong>
            <span class="mono small">
              Avail: {{ s.asset_code === 'VERY' ? `${formatWeiToVery(s.available_balance_base_units)} VERY` : formatKoboToNgn(s.available_balance_base_units) }}
              • Rate: {{ s.indicative_rate_kobo_per_very ? formatKoboToNgn(s.indicative_rate_kobo_per_very) : '—' }}
            </span>
          </div>
          <template v-if="canAdjustLiquidity">
            <div class="grid-4">
              <select v-model="liqOp[s.id]" class="select">
                <option value="deposit">deposit</option>
                <option value="withdraw">withdraw</option>
                <option value="set_rate">set_rate</option>
              </select>
              <input
                v-model="liqAmt[s.id]"
                class="input mono"
                :disabled="liqOp[s.id] === 'set_rate'"
                :placeholder="liqOp[s.id] === 'set_rate' ? 'Not used for set_rate' : 'Base units (wei/kobo)'"
              />
              <input v-model="liqRate[s.id]" class="input mono" placeholder="Rate (kobo/VERY)" />
              <input v-model="liqReason[s.id]" class="input" placeholder="Audit reason (min 5 chars)" />
            </div>
            <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="adjustSource(s.id)">Apply Adjustment</button>
          </template>
        </div>
      </section>

      <section v-if="canInvalidateTrade" class="glass-card stack">
        <div class="row-between">
          <h2 class="section-title">Market Index Trades</h2>
          <div class="tabs">
            <button type="button" class="tab-btn" :class="{ active: tradeFilter === 'all' }" @click="tradeFilter = 'all'; tradesPage = 1; loadTrades()">All</button>
            <button type="button" class="tab-btn" :class="{ active: tradeFilter === 'true' }" @click="tradeFilter = 'true'; tradesPage = 1; loadTrades()">Included</button>
            <button type="button" class="tab-btn" :class="{ active: tradeFilter === 'false' }" @click="tradeFilter = 'false'; tradesPage = 1; loadTrades()">Excluded</button>
          </div>
        </div>
        <div v-if="trades.length === 0" class="small muted">No trades recorded.</div>
        <div v-for="t in trades" :key="t.id" class="row-card stack" style="gap: 0.45rem;">
          <div class="row-between">
            <span class="mono">Trade #{{ t.id }} • {{ formatKoboToNgn(t.price_kobo_per_very) }}/VERY • {{ formatWeiToVery(t.volume_wei) }} VERY</span>
            <span class="pill" :class="t.is_valid_for_index ? 'pill-emerald' : 'pill-rose'">
              {{ t.is_valid_for_index ? 'Included' : 'Excluded' }}
            </span>
          </div>
          <div v-if="t.is_valid_for_index" style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
            <input v-model="tradeReason[t.id]" class="input" placeholder="Invalidation reason (min 5 chars)" style="flex: 1 1 220px;" />
            <button type="button" class="btn btn-danger btn-sm" :disabled="busy" @click="invalidateTrade(t.id)">Invalidate</button>
          </div>
        </div>
        <div v-if="tradesLastPage > 1" class="row-between small muted">
          <span>Page {{ tradesPage }} of {{ tradesLastPage }}</span>
          <div style="display: flex; gap: 0.4rem;">
            <button type="button" class="btn btn-secondary btn-sm" :disabled="tradesPage <= 1" @click="tradesPage--; loadTrades()">Prev</button>
            <button type="button" class="btn btn-secondary btn-sm" :disabled="tradesPage >= tradesLastPage" @click="tradesPage++; loadTrades()">Next</button>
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
