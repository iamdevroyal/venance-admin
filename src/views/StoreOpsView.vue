<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ShoppingBag, RefreshCw } from '@lucide/vue';
import { ApiError, adminApi } from '@/lib/api';
import { formatKoboToNgn, newIdempotencyKey } from '@/lib/formatters';
import { useStaffAuthStore } from '@/stores/staffAuth';

interface StoreConfig {
  enabled: boolean;
  fee_bps: number;
  min_kyc_tier: number;
  payment_ttl_minutes: number;
  max_order_kobo: number;
}

interface StoreProductRow {
  id: number;
  code: string;
  provider_code: string;
  provider_product_code: string;
  category: 'airtime' | 'data' | 'gift_card' | 'digital';
  name: string;
  description: string | null;
  denomination_type: 'fixed' | 'range';
  min_amount_kobo: number;
  max_amount_kobo: number;
  fixed_amount_kobo: number | null;
  accepts_very: boolean;
  accepts_ngn: boolean;
  is_active: boolean;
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

const auth = useStaffAuthStore();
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

const products = ref<StoreProductRow[]>([]);
const prodCode = ref('');
const prodProvider = ref<'sandbox' | 'vtpass' | 'reloadly'>('sandbox');
const prodProviderCode = ref('');
const prodCategory = ref<'airtime' | 'data' | 'gift_card' | 'digital'>('airtime');
const prodName = ref('');
const prodDescription = ref('');
const prodDenomType = ref<'range' | 'fixed'>('range');
const prodMinKobo = ref(10000);
const prodMaxKobo = ref(5000000);
const prodFixedKobo = ref<number | null>(null);
const prodAcceptsVery = ref(true);
const prodAcceptsNgn = ref(true);
const prodIsActive = ref(true);

const orders = ref<StoreOrderRow[]>([]);
const ordersPage = ref(1);
const ordersLastPage = ref(1);
const orderStatusFilter = ref('');
const refundReason = ref<Record<number, string>>({});

const canViewConfig = computed(() => auth.hasRole(['finance_operator', 'risk_officer', 'admin', 'super_admin']));
const canEditConfig = computed(() => auth.hasRole(['admin', 'super_admin']));
const canAdjustFloat = computed(() => auth.hasRole(['finance_operator', 'admin', 'super_admin']));
const canRequery = computed(() => auth.hasRole(['support_agent', 'finance_operator', 'admin', 'super_admin']));
const canRefund = computed(() => auth.hasRole(['finance_operator', 'dispute_officer', 'admin', 'super_admin']));

async function loadOrders(): Promise<void> {
  const params = new URLSearchParams({ page: String(ordersPage.value) });
  if (orderStatusFilter.value) params.set('status', orderStatusFilter.value);
  const ordRes = await adminApi<{ data: StoreOrderRow[]; current_page: number; last_page: number }>(
    `/admin/store/orders?${params.toString()}`,
  );
  orders.value = ordRes.data ?? [];
  ordersPage.value = ordRes.current_page ?? 1;
  ordersLastPage.value = ordRes.last_page ?? 1;
}

async function loadAll(): Promise<void> {
  errorMsg.value = '';
  try {
    const [cfgRes, prodRes] = await Promise.all([
      canViewConfig.value ? adminApi<{ config: StoreConfig }>('/admin/store/config') : Promise.resolve(null),
      adminApi<{ products: StoreProductRow[] }>('/admin/store/products').catch(() => ({ products: [] as StoreProductRow[] })),
      loadOrders(),
    ]);
    if (cfgRes) config.value = cfgRes.config;
    products.value = prodRes.products ?? [];
  } catch (err) {
    errorMsg.value = err instanceof ApiError ? err.firstDetail() : 'Unable to load store operations.';
  } finally {
    loading.value = false;
  }
}

function editProduct(p: StoreProductRow): void {
  prodCode.value = p.code;
  prodProvider.value = (['vtpass', 'reloadly', 'sandbox'].includes(p.provider_code) ? p.provider_code : 'sandbox') as 'vtpass' | 'reloadly' | 'sandbox';
  prodProviderCode.value = p.provider_product_code;
  prodCategory.value = p.category;
  prodName.value = p.name;
  prodDescription.value = p.description ?? '';
  prodDenomType.value = p.denomination_type;
  prodMinKobo.value = p.min_amount_kobo;
  prodMaxKobo.value = p.max_amount_kobo;
  prodFixedKobo.value = p.fixed_amount_kobo;
  prodAcceptsVery.value = p.accepts_very;
  prodAcceptsNgn.value = p.accepts_ngn;
  prodIsActive.value = p.is_active;
}

async function saveConfig(): Promise<void> {
  if (!config.value) return;
  errorMsg.value = '';
  successMsg.value = '';
  busy.value = true;
  try {
    const res = await adminApi<{ config: StoreConfig }>('/admin/store/config', {
      method: 'PATCH',
      body: {
        enabled: config.value.enabled,
        fee_bps: config.value.fee_bps,
        min_kyc_tier: config.value.min_kyc_tier,
        payment_ttl_minutes: config.value.payment_ttl_minutes,
        max_order_kobo: config.value.max_order_kobo,
        reason: configReason.value.trim(),
      },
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
        description: prodDescription.value.trim() || null,
        denomination_type: prodDenomType.value,
        min_amount_kobo: prodMinKobo.value,
        max_amount_kobo: prodMaxKobo.value,
        fixed_amount_kobo: prodDenomType.value === 'fixed' ? (prodFixedKobo.value ?? prodMinKobo.value) : null,
        accepts_very: prodAcceptsVery.value,
        accepts_ngn: prodAcceptsNgn.value,
        is_active: prodIsActive.value,
      },
    });
    prodCode.value = '';
    prodName.value = '';
    prodProviderCode.value = '';
    prodDescription.value = '';
    prodDenomType.value = 'range';
    prodFixedKobo.value = null;
    prodAcceptsVery.value = true;
    prodAcceptsNgn.value = true;
    prodIsActive.value = true;
    successMsg.value = 'Store product saved.';
    await loadAll();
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
    await loadOrders();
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
    await loadOrders();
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
      <button v-if="canAdjustFloat" type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="reconcileStore">
        <RefreshCw :size="14" /> Reconcile Float
      </button>
    </div>

    <pre v-if="reconcileResult" class="glass-card mono small" style="overflow-x: auto;">{{ JSON.stringify(reconcileResult, null, 2) }}</pre>

    <div v-if="loading" class="glass-card stack">
      <div class="skeleton skeleton-stat" />
      <div class="skeleton skeleton-line" />
    </div>

    <template v-else>
      <div v-if="canViewConfig || canAdjustFloat" class="grid-2">
        <section v-if="config" class="glass-card stack">
          <h2 class="section-title">Store Settings</h2>
          <form class="stack" @submit.prevent="saveConfig">
            <label class="small muted" style="display: flex; align-items: center; gap: 0.5rem;">
              <input v-model="config.enabled" type="checkbox" :disabled="!canEditConfig" />
              <span>Enable VERY Store Checkout</span>
            </label>
            <div class="grid-2">
              <div class="field">
                <label>Fee (bps)</label>
                <input v-model.number="config.fee_bps" type="number" class="input mono" :disabled="!canEditConfig" required />
              </div>
              <div class="field">
                <label>Min KYC Tier</label>
                <input v-model.number="config.min_kyc_tier" type="number" class="input mono" :disabled="!canEditConfig" required />
              </div>
            </div>
            <div class="grid-2">
              <div class="field">
                <label>Payment TTL (min)</label>
                <input v-model.number="config.payment_ttl_minutes" type="number" class="input mono" :disabled="!canEditConfig" required />
              </div>
              <div class="field">
                <label>Max Order (kobo)</label>
                <input v-model.number="config.max_order_kobo" type="number" class="input mono" :disabled="!canEditConfig" required />
              </div>
            </div>
            <template v-if="canEditConfig">
              <input v-model="configReason" class="input" placeholder="Audit reason (min 5 chars)" required minlength="5" />
              <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">Save Store Config</button>
            </template>
          </form>
        </section>

        <section v-if="canAdjustFloat" class="glass-card stack">
          <h2 class="section-title">Adjust VAS Provider Float (kobo)</h2>
          <form class="stack" @submit.prevent="adjustFloat">
            <div class="grid-2">
              <select v-model="floatOp" class="select">
                <option value="deposit">deposit</option>
                <option value="withdraw">withdraw</option>
              </select>
              <input v-model="floatKobo" class="input mono" required />
            </div>
            <div class="small muted">Equivalent: {{ formatKoboToNgn(floatKobo) }}</div>
            <input v-model="floatReason" class="input" placeholder="Audit reason (min 5 chars)" required minlength="5" />
            <button type="submit" class="btn btn-secondary btn-sm" :disabled="busy">Apply Float Adjustment</button>
          </form>
        </section>
      </div>

      <section v-if="canEditConfig || products.length > 0" class="glass-card stack">
        <h2 class="section-title">Store Products ({{ products.length }})</h2>
        <div v-if="products.length > 0" class="grid-3 small">
          <div v-for="p in products" :key="p.id" class="row-card stack" style="gap: 0.35rem;">
            <div class="row-between">
              <strong>{{ p.name }}</strong>
              <span class="pill" :class="p.is_active ? 'pill-emerald' : 'pill-rose'">{{ p.category }}</span>
            </div>
            <div class="mono muted">{{ p.code }} ({{ p.provider_code }})</div>
            <div class="muted">{{ formatKoboToNgn(p.min_amount_kobo) }} – {{ formatKoboToNgn(p.max_amount_kobo) }}</div>
            <button v-if="canEditConfig" type="button" class="btn btn-secondary btn-sm" @click="editProduct(p)">Edit</button>
          </div>
        </div>
        <form v-if="canEditConfig" class="stack" @submit.prevent="upsertProduct">
          <div class="grid-3">
            <input v-model="prodCode" class="input mono" placeholder="Code (e.g. mtn-airtime-ng)" required />
            <input v-model="prodName" class="input" placeholder="Display name" required />
            <input v-model="prodProviderCode" class="input mono" placeholder="Provider SKU" required />
          </div>
          <div class="grid-4">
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
            <select v-model="prodDenomType" class="select">
              <option value="range">range</option>
              <option value="fixed">fixed</option>
            </select>
            <input v-model="prodDescription" class="input" placeholder="Short description (optional)" />
          </div>
          <div class="grid-3">
            <div class="field">
              <label>Min Amount (kobo)</label>
              <input v-model.number="prodMinKobo" type="number" min="100" class="input mono" required />
            </div>
            <div class="field">
              <label>Max Amount (kobo)</label>
              <input v-model.number="prodMaxKobo" type="number" min="100" class="input mono" required />
            </div>
            <div v-if="prodDenomType === 'fixed'" class="field">
              <label>Fixed Amount (kobo)</label>
              <input v-model.number="prodFixedKobo" type="number" min="100" class="input mono" required />
            </div>
          </div>
          <div style="display: flex; gap: 1rem; flex-wrap: wrap; align-items: center;">
            <label class="small muted" style="display: flex; gap: 0.4rem; align-items: center;">
              <input v-model="prodAcceptsNgn" type="checkbox" /> Accepts NGN
            </label>
            <label class="small muted" style="display: flex; gap: 0.4rem; align-items: center;">
              <input v-model="prodAcceptsVery" type="checkbox" /> Accepts VERY
            </label>
            <label class="small muted" style="display: flex; gap: 0.4rem; align-items: center;">
              <input v-model="prodIsActive" type="checkbox" /> Active in Store
            </label>
            <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">Save Product</button>
          </div>
        </form>
      </section>

      <section class="glass-card stack">
        <div class="row-between">
          <h2 class="section-title">Store Orders ({{ orders.length }})</h2>
          <select v-model="orderStatusFilter" class="select" style="max-width: 210px;" @change="ordersPage = 1; loadOrders()">
            <option value="">All statuses</option>
            <option value="payment_pending">payment_pending</option>
            <option value="paid">paid</option>
            <option value="processing">processing</option>
            <option value="fulfilled">fulfilled</option>
            <option value="failed">failed</option>
            <option value="refund_pending">refund_pending</option>
            <option value="refunded">refunded</option>
          </select>
        </div>
        <div v-if="orders.length === 0" class="small muted">No store orders recorded.</div>
        <div v-for="o in orders" :key="o.id" class="row-card stack" style="gap: 0.45rem;">
          <div class="row-between">
            <span class="mono">{{ o.reference }} • {{ o.product?.name ?? o.category }} • {{ formatKoboToNgn(o.total_ngn_kobo) }}</span>
            <span class="pill pill-cyan">{{ o.status }}</span>
          </div>
          <div v-if="canRequery || canRefund" style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
            <button v-if="canRequery" type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="requeryOrder(o.id)">Requery</button>
            <template v-if="canRefund">
              <input v-model="refundReason[o.id]" class="input" placeholder="Refund reason (min 5 chars)" style="flex: 1 1 180px;" />
              <button type="button" class="btn btn-danger btn-sm" :disabled="busy" @click="refundOrder(o.id)">Refund</button>
            </template>
          </div>
        </div>
        <div v-if="ordersLastPage > 1" class="row-between small muted">
          <span>Page {{ ordersPage }} of {{ ordersLastPage }}</span>
          <div style="display: flex; gap: 0.4rem;">
            <button type="button" class="btn btn-secondary btn-sm" :disabled="ordersPage <= 1" @click="ordersPage--; loadOrders()">Prev</button>
            <button type="button" class="btn btn-secondary btn-sm" :disabled="ordersPage >= ordersLastPage" @click="ordersPage++; loadOrders()">Next</button>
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
