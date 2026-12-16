<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ArrowLeftRight } from '@lucide/vue';
import { ApiError, adminApi } from '@/lib/api';
import { formatKoboToNgn, formatWeiToVery, newIdempotencyKey } from '@/lib/formatters';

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

const loading = ref(true);
const busy = ref(false);
const errorMsg = ref('');
const successMsg = ref('');

const config = ref<SwapConfig | null>(null);
const configReason = ref('');
const sources = ref<LiquiditySourceRow[]>([]);
const trades = ref<MarketTradeRow[]>([]);

const liqOp = ref<Record<number, 'deposit' | 'withdraw' | 'set_rate'>>({});
const liqAmt = ref<Record<number, string>>({});
const liqRate = ref<Record<number, string>>({});
const liqReason = ref<Record<number, string>>({});
const tradeReason = ref<Record<number, string>>({});

async function loadAll(): Promise<void> {
  errorMsg.value = '';
  try {
    const [cfgRes, liqRes, trRes] = await Promise.all([
      adminApi<{ config: SwapConfig }>('/admin/swaps/config'),
      adminApi<{ sources: LiquiditySourceRow[] }>('/admin/swaps/liquidity'),
      adminApi<{ data: MarketTradeRow[] }>('/admin/market/trades').catch(() => ({ data: [] as MarketTradeRow[] })),
    ]);
    config.value = cfgRes.config;
    sources.value = liqRes.sources ?? [];
    for (const s of sources.value) {
      if (!liqOp.value[s.id]) liqOp.value[s.id] = 'deposit';
      if (!liqRate.value[s.id] && s.indicative_rate_kobo_per_very) {
        liqRate.value[s.id] = String(s.indicative_rate_kobo_per_very);
      }
    }
    trades.value = trRes.data ?? [];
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
      body: { ...config.value, reason: configReason.value.trim() },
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
  busy.value = true;
  try {
    const op = liqOp.value[sourceId] || 'deposit';
    await adminApi(`/admin/swaps/liquidity/${sourceId}/adjust`, {
      method: 'POST',
      idempotencyKey: newIdempotencyKey('swp_adj'),
      body: {
        operation: op,
        amount_base_units: op === 'set_rate' ? '0' : (liqAmt.value[sourceId] || '0').trim(),
        indicative_rate_kobo_per_very: liqRate.value[sourceId] ? Number(liqRate.value[sourceId]) : undefined,
        reason: (liqReason.value[sourceId] || '').trim(),
      },
    });
    successMsg.value = `Liquidity source #${sourceId} updated.`;
    await loadAll();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Liquidity adjustment failed.';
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
    await loadAll();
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
    </div>

    <div v-if="loading" class="glass-card stack">
      <div class="skeleton skeleton-stat" />
      <div class="skeleton skeleton-line" />
    </div>

    <template v-else>
      <section v-if="config" class="glass-card stack">
        <h2 class="section-title">Instant Swap Parameters</h2>
        <form class="stack" @submit.prevent="saveConfig">
          <div class="grid-3">
            <label class="small muted" style="display: flex; align-items: center; gap: 0.5rem;">
              <input v-model="config.enabled" type="checkbox" />
              <span>Enable Instant Swaps</span>
            </label>
            <div class="field">
              <label>Quote TTL (seconds)</label>
              <input v-model.number="config.quote_ttl_seconds" type="number" class="input mono" required />
            </div>
            <div class="field">
              <label>Fee (bps)</label>
              <input v-model.number="config.fee_bps" type="number" class="input mono" required />
            </div>
          </div>
          <div class="grid-3">
            <div class="field">
              <label>Min KYC Tier</label>
              <input v-model.number="config.min_kyc_tier" type="number" class="input mono" required />
            </div>
            <div class="field">
              <label>Max Deviation (bps)</label>
              <input v-model.number="config.max_deviation_bps" type="number" class="input mono" required />
            </div>
            <div class="field">
              <label>Audit Reason (min 5 chars)</label>
              <input v-model="configReason" class="input" required minlength="5" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">Update Swap Config</button>
        </form>
      </section>

      <section class="glass-card stack">
        <h2 class="section-title">Platform Inventory Sources</h2>
        <div v-for="s in sources" :key="s.id" class="row-card stack" style="gap: 0.5rem;">
          <div class="row-between">
            <strong>{{ s.name }} ({{ s.asset_code }})</strong>
            <span class="mono small">
              Avail: {{ s.asset_code === 'VERY' ? `${formatWeiToVery(s.available_balance_base_units)} VERY` : formatKoboToNgn(s.available_balance_base_units) }}
              • Rate: {{ s.indicative_rate_kobo_per_very ? formatKoboToNgn(s.indicative_rate_kobo_per_very) : '—' }}
            </span>
          </div>
          <div class="grid-4">
            <select v-model="liqOp[s.id]" class="select">
              <option value="deposit">deposit</option>
              <option value="withdraw">withdraw</option>
              <option value="set_rate">set_rate</option>
            </select>
            <input v-model="liqAmt[s.id]" class="input mono" placeholder="Base units (wei/kobo)" />
            <input v-model="liqRate[s.id]" class="input mono" placeholder="Rate (kobo/VERY)" />
            <input v-model="liqReason[s.id]" class="input" placeholder="Audit reason" />
          </div>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="adjustSource(s.id)">Apply Adjustment</button>
        </div>
      </section>

      <section class="glass-card stack">
        <h2 class="section-title">Market Index Trades</h2>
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
