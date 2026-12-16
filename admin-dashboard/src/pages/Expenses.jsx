import { useState, useEffect, useCallback } from 'react';
import { expensesApi, financeApi } from '../services/api';
import { Drawer } from '../components/Drawer';
import { FormField } from '../components/FormField';
import { EmptyState } from '../components/EmptyState';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceFields } from '../components/WorkspaceFields';
import { useHashTab } from '../hooks/useHashTab';
import { FilterBar } from '../components/FilterBar';
import { LoadingState } from '../components/LoadingState';
import { useMessaging } from '../context/MessagingContext';
import { Receipt, Plus, RefreshCw } from 'lucide-react';

const EMPTY_FORM = { accountCode: '', amount: '', description: '', date: '', paymentMethod: '' };

const TABS = [{ id: 'all', label: 'All expenses', icon: Receipt }];
const METHODS = { eft: 'EFT', cash: 'Cash', card: 'Card', other: 'Other' };
const money = (v) => `R${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;

export function Expenses() {
  const { showMessage } = useMessaging();
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [chartOptions, setChartOptions] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');
  const [method, setMethod] = useState('');
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS);
  const [open, setOpen] = useState({});
  const toggle = (id) => setOpen(prev => ({ ...prev, [id]: !prev[id] }));

  const fetchExpenses = useCallback(async () => {
    setLoading(true);
    try {
      const data = await expensesApi.list();
      setExpenses(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Expenses fetch failed:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load expenses. Please refresh.');
      setExpenses([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchExpenses();
    financeApi.chartOfAccounts().then(setChartOptions).catch(() => setChartOptions([]));
  }, [fetchExpenses]);

  const expenseAccounts = chartOptions.filter(a => a.type === 'EXPENSE');

  const openModal = () => {
    setForm(EMPTY_FORM);
    setShowModal(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const amount = parseFloat(form.amount);
    if (!form.accountCode || !form.description || !Number.isFinite(amount) || amount <= 0) {
      return showMessage('warning', 'Missing Fields', 'Account, description, and a positive amount are required.');
    }
    setSubmitting(true);
    try {
      await expensesApi.create({ ...form, amount });
      showMessage('success', 'Expense Recorded', `R${amount.toLocaleString(undefined, { minimumFractionDigits: 2 })} posted to the ledger.`);
      setShowModal(false);
      fetchExpenses();
    } catch (err) {
      showMessage('error', 'Create Failed', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const accountLabel = (code) => {
    const account = chartOptions.find(a => a.code === code);
    return account ? `${code} — ${account.name}` : code;
  };
  const q = search.trim().toLowerCase();
  const visible = expenses.filter(x =>
    (!method || x.paymentMethod === method) &&
    (!q || x.description?.toLowerCase().includes(q) || accountLabel(x.accountCode)?.toLowerCase().includes(q))
  );

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={Receipt}
        eyebrow="Finance"
        title="Expenses"
        sub="Business expenses posted to the General Ledger."
        note="Each entry debits the expense account and credits Bank."
      />

      <div className="ws-list-actions">
        <button type="button" className="btn btn--primary" onClick={openModal}><Plus size={16} /> Add Expense</button>
      </div>

      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Expenses" />

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search by description or account…"
        selects={[{
          value: method,
          onChange: setMethod,
          ariaLabel: 'Payment method filter',
          options: [{ value: '', label: 'All methods' }, ...Object.entries(METHODS).map(([value, label]) => ({ value, label }))],
        }]}
        rightSlot={
          <button type="button" className="btn btn--outline" onClick={fetchExpenses} aria-label="Refresh"><RefreshCw size={14} /></button>
        }
      />

      <div className="ws-stack">
        {loading && expenses.length === 0 ? (
          <LoadingState label="Loading expenses…" />
        ) : visible.length === 0 ? (
          <EmptyState icon={<Receipt size={40} />} title={expenses.length ? 'No expenses match your filters' : 'No expenses recorded yet'} description={expenses.length ? 'Try a different search or payment method.' : 'Record courier, marketing, packaging, or other business spend here.'} />
        ) : visible.map(x => (
          <WorkspaceCard
            key={x.id}
            id={`exp-${x.id}`}
            icon={Receipt}
            title={x.description}
            subtitle={`${money(x.amount)} · ${new Date(x.date).toLocaleDateString('en-ZA')}`}
            collapsed={!open[x.id]}
            onToggle={() => toggle(x.id)}
          >
            <WorkspaceFields items={[
              { label: 'Account', value: accountLabel(x.accountCode) },
              { label: 'Amount', value: money(x.amount), mono: true },
              { label: 'Date', value: new Date(x.date).toLocaleDateString('en-ZA') },
              { label: 'Payment method', value: METHODS[x.paymentMethod] || x.paymentMethod || '—' },
            ]} />
          </WorkspaceCard>
        ))}
      </div>

      <Drawer isOpen={showModal} onClose={() => setShowModal(false)} title="Add Expense" width={440}>
        <form onSubmit={handleSubmit} className="admin-form">
          <FormField label="Account" required>
            <select value={form.accountCode} onChange={e => setForm(f => ({ ...f, accountCode: e.target.value }))} required>
              <option value="">Select account...</option>
              {expenseAccounts.map(a => <option key={a.code} value={a.code}>{a.code} — {a.name}</option>)}
            </select>
          </FormField>
          <FormField label="Amount (R)" required>
            <input type="number" step="0.01" min="0.01" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} required />
          </FormField>
          <FormField label="Description" required>
            <input type="text" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} required placeholder="e.g. Courier run — bulk delivery" />
          </FormField>
          <FormField label="Date" hint="Defaults to today if left blank.">
            <input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
          </FormField>
          <FormField label="Payment Method">
            <select value={form.paymentMethod} onChange={e => setForm(f => ({ ...f, paymentMethod: e.target.value }))}>
              <option value="">Select...</option>
              <option value="eft">EFT</option>
              <option value="cash">Cash</option>
              <option value="card">Card</option>
              <option value="other">Other</option>
            </select>
          </FormField>
          <div className="ws-form-actions">
            <button type="button" className="btn" onClick={() => setShowModal(false)}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={submitting}>
              {submitting ? 'Saving...' : 'Add Expense'}
            </button>
          </div>
        </form>
      </Drawer>

    </div>
  );
}

export default Expenses;
