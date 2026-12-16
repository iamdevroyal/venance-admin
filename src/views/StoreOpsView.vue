<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ShoppingBag, RefreshCw } from '@lucide/vue';
import { ApiError, adminApi } from '@/lib/api';
import { formatKoboToNgn, newIdempotencyKey } from '@/lib/formatters';

interface StoreConfig {
  enabled: boolean;
  fee_bps: number;
  min_kyc_tier: number;
  payment_ttl_minutes: number;
  max_order_kobo: number;
}

interface StoreOrderRow {
  id: number;
  reference: string;
  category: string;
  provider_code: string;
  recipient_identifier: string;
  total_ngn_kobo: number;
  status: string;
  product?: { name: string } | null;
}

const loading = ref(true);
const busy = ref(false);
const errorMsg = ref('');
const successMsg = ref('');

const config = ref<StoreConfig | null>(null);
const configReason = ref('');
const floatOp = ref<'deposit' | 'withdraw'>('deposit');
const floatKobo = ref('5000000');
const floatReason = ref('');
const reconcileResult = ref<Record<string, unknown> | null>(null);

const prodCode = ref('');
const prodProvider = ref<'sandbox' | 'vtpass' | 'reloadly'>('sandbox');
const prodProviderCode = ref('');
const prodCategory = ref<'airtime' | 'data' | 'gift_card' | 'digital'>('airtime');
const prodName = ref('');
const prodMinKobo = ref(10000);
const prodMaxKobo = ref(5000000);

const orders = ref<StoreOrderRow[]>([]);
const refundReason = ref<Record<number, string>>({});

async function loadAll(): Promise<void> {
  errorMsg.value = '';
  try {
    const [cfgRes, ordRes] = await Promise.all([
      adminApi<{ config: StoreConfig }>('/admin/store/config'),
      adminApi<{ data: StoreOrderRow[] }>('/admin/store/orders').catch(() => ({ data: [] as StoreOrderRow[] })),
    ]);
    config.value = cfgRes.config;
    orders.value = ordRes.data ?? [];
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Unable to load store operations.';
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
    const res = await adminApi<{ config: StoreConfig }>('/admin/store/config', {
      method: 'PATCH',
      body: { ...config.value, reason: configReason.value.trim() },
    });
    config.value = res.config;
    configReason.value = '';
    successMsg.value = 'Store settings updated.';
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Failed to save store config.';
  } finally {
    busy.value = false;
  }
}

async function adjustFloat(): Promise<void> {
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    await adminApi('/admin/store/float/adjust', {
      method: 'POST',
      idempotencyKey: newIdempotencyKey('str_flt'),
      body: {
        operation: floatOp.value,
        amount_kobo: Number(floatKobo.value),
        reason: floatReason.value.trim(),
      },
    });
    floatReason.value = '';
    successMsg.value = 'Store VAS provider float adjusted.';
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Float adjustment failed.';
  } finally {
    busy.value = false;
  }
}

async function upsertProduct(): Promise<void> {
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    await adminApi('/admin/store/products', {
      method: 'POST',
      body: {
        code: prodCode.value.trim(),
        provider_code: prodProvider.value,
        provider_product_code: prodProviderCode.value.trim(),
        category: prodCategory.value,
        name: prodName.value.trim(),
        denomination_type: 'range',
        min_amount_kobo: prodMinKobo.value,
        max_amount_kobo: prodMaxKobo.value,
        accepts_very: true,
        accepts_ngn: true,
        is_active: true,
      },
    });
    prodCode.value = '';
    prodName.value = '';
    prodProviderCode.value = '';
    successMsg.value = 'Store product saved.';
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Product save failed.';
  } finally {
    busy.value = false;
  }
}

async function requeryOrder(id: number): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/store/orders/${id}/requery`, { method: 'POST' });
    successMsg.value = `Order #${id} queried against provider.`;
    await loadAll();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Requery failed.';
  } finally {
    busy.value = false;
  }
}

async function refundOrder(id: number): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    await adminApi(`/admin/store/orders/${id}/refund`, {
      method: 'POST',
      idempotencyKey: newIdempotencyKey('str_ref'),
      body: { reason: (refundReason.value[id] || '').trim() },
    });
    successMsg.value = `Order #${id} refunded.`;
    await loadAll();
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Refund failed.';
  } finally {
    busy.value = false;
  }
}

async function reconcileStore(): Promise<void> {
  errorMsg.value = '';
  busy.value = true;
  try {
    reconcileResult.value = await adminApi('/admin/store/reconcile', { method: 'POST' });
    successMsg.value = 'Store ledger reconciled.';
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Store reconciliation failed.';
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
        <ShoppingBag :size="19" color="#34d399" /> VERY Store Operations
      </h1>
      <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="reconcileStore">
        <RefreshCw :size="14" /> Reconcile Float
      </button>
    </div>

    <pre v-if="reconcileResult" class="glass-card mono small" style="overflow-x: auto;">{{ JSON.stringify(reconcileResult, null, 2) }}</pre>

    <div v-if="loading" class="glass-card stack">
      <div class="skeleton skeleton-stat" />
      <div class="skeleton skeleton-line" />
    </div>

    <template v-else>
      <div class="grid-2">
        <section v-if="config" class="glass-card stack">
          <h2 class="section-title">Store Settings</h2>
          <form class="stack" @submit.prevent="saveConfig">
            <label class="small muted" style="display: flex; align-items: center; gap: 0.5rem;">
              <input v-model="config.enabled" type="checkbox" />
              <span>Enable VERY Store Checkout</span>
            </label>
            <div class="grid-2">
              <div class="field">
                <label>Fee (bps)</label>
                <input v-model.number="config.fee_bps" type="number" class="input mono" required />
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
            <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">Save Store Config</button>
          </form>
        </section>

        <section class="glass-card stack">
          <h2 class="section-title">Adjust VAS Provider Float (kobo)</h2>
          <form class="stack" @submit.prevent="adjustFloat">
            <div class="grid-2">
              <select v-model="floatOp" class="select">
                <option value="deposit">deposit</option>
                <option value="withdraw">withdraw</option>
              </select>
              <input v-model="floatKobo" class="input mono" required />
            </div>
            <input v-model="floatReason" class="input" placeholder="Audit reason (min 5 chars)" required minlength="5" />
            <button type="submit" class="btn btn-secondary btn-sm" :disabled="busy">Apply Float Adjustment</button>
          </form>
        </section>
      </div>

      <section class="glass-card stack">
        <h2 class="section-title">Upsert Store Product</h2>
        <form class="grid-3" @submit.prevent="upsertProduct">
          <input v-model="prodCode" class="input mono" placeholder="Code (e.g. mtn-airtime-ng)" required />
          <input v-model="prodName" class="input" placeholder="Display name" required />
          <input v-model="prodProviderCode" class="input mono" placeholder="Provider SKU" required />
          <select v-model="prodProvider" class="select">
            <option value="sandbox">sandbox</option>
            <option value="vtpass">vtpass</option>
            <option value="reloadly">reloadly</option>
          </select>
          <select v-model="prodCategory" class="select">
            <option value="airtime">airtime</option>
            <option value="data">data</option>
            <option value="gift_card">gift_card</option>
            <option value="digital">digital</option>
          </select>
          <button type="submit" class="btn btn-secondary btn-sm" :disabled="busy">Save Product</button>
        </form>
      </section>

      <section class="glass-card stack">
        <h2 class="section-title">Recent Store Orders ({{ orders.length }})</h2>
        <div v-if="orders.length === 0" class="small muted">No store orders recorded.</div>
        <div v-for="o in orders" :key="o.id" class="row-card stack" style="gap: 0.45rem;">
          <div class="row-between">
            <span class="mono">{{ o.reference }} • {{ o.product?.name ?? o.category }} • {{ formatKoboToNgn(o.total_ngn_kobo) }}</span>
            <span class="pill pill-cyan">{{ o.status }}</span>
          </div>
          <div style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
            <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="requeryOrder(o.id)">Requery</button>
            <input v-model="refundReason[o.id]" class="input" placeholder="Refund reason (min 5 chars)" style="flex: 1 1 180px;" />
            <button type="button" class="btn btn-danger btn-sm" :disabled="busy" @click="refundOrder(o.id)">Refund</button>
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
