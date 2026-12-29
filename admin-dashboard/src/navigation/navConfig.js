import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Landmark,
  Megaphone,
  Boxes,
  ShieldCheck,
} from 'lucide-react';

/**
 * Single source of truth for admin navigation.
 *
 * The sidebar shows one entry per group. The page area shows the group's
 * tabs as a row of links (SectionTabs). Every tab is an existing route —
 * this file only decides where a route appears, never what it renders.
 *
 * - roles on a tab hide it for other roles. A group with no visible tabs
 *   is hidden. Same role lists the old sidebar used.
 * - match: extra path prefixes that belong to a tab without being tabs
 *   themselves (e.g. a detail page), so the right tab stays highlighted.
 *
 * Adding a page: add one { path, label } to the right group's tabs.
 */
export const NAV_GROUPS = [
  {
    id: 'overview',
    label: 'Overview',
    icon: LayoutDashboard,
    tabs: [
      { path: '/', label: 'Dashboard' },
      { path: '/reports', label: 'Reports' },
    ],
  },
  {
    id: 'catalog',
    label: 'Catalog',
    icon: Package,
    tabs: [
      { path: '/products', label: 'Products' },
      { path: '/categories', label: 'Categories' },
      { path: '/collections', label: 'Collections' },
      { path: '/attributes', label: 'Attributes' },
      { path: '/catalogue-imports', label: 'Imports' },
      { path: '/gift-sets', label: 'Gift Sets' },
      { path: '/bestsellers', label: 'Bestsellers & Featured' },
      { path: '/scent-discovery', label: 'Scent Discovery' },
    ],
  },
  {
    id: 'sales',
    label: 'Sales & Customers',
    icon: ShoppingCart,
    tabs: [
      { path: '/orders', label: 'Orders' },
      { path: '/payments', label: 'Payments' },
      { path: '/invoices', label: 'Invoices' },
      { path: '/quotes', label: 'Quotes' },
      { path: '/customers', label: 'Customers' },
      { path: '/social-proof', label: 'Social Proof' },
      { path: '/wishlists', label: 'Wishlists' },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    icon: Landmark,
    tabs: [
      { path: '/finance/ledger', label: 'General Ledger', roles: ['admin'] },
      { path: '/finance/journals', label: 'Journals', roles: ['admin'] },
      { path: '/finance/statements', label: 'Statements', roles: ['admin'] },
      { path: '/finance/banking', label: 'Banking', roles: ['admin'], match: ['/finance/reconciliation/'] },
      { path: '/finance/expenses', label: 'Expenses', roles: ['admin'] },
      { path: '/finance/aged', label: 'Aged Reports', roles: ['admin'] },
      { path: '/sars', label: 'SARS', roles: ['admin', 'auditor'] },
      { path: '/sars/vat', label: 'VAT Reports', roles: ['admin', 'auditor'] },
    ],
  },
  {
    id: 'content',
    label: 'Content & Marketing',
    icon: Megaphone,
    tabs: [
      { path: '/content', label: 'Site Content' },
      { path: '/homepage-builder', label: 'Homepage Builder' },
      { path: '/scent-journal', label: 'The Scent Journal' },
      { path: '/marketing', label: 'Marketing' },
      { path: '/newsletters', label: 'Newsletters' },
    ],
  },
  {
    id: 'operations',
    label: 'Operations',
    icon: Boxes,
    tabs: [
      { path: '/inventory', label: 'Inventory' },
      { path: '/suppliers', label: 'Suppliers' },
      { path: '/purchases', label: 'Purchases' },
      { path: '/shipping-methods', label: 'Shipping Methods' },
      { path: '/shipment-exceptions', label: 'Shipment Exceptions' },
      { path: '/tax-rates', label: 'Tax Rates' },
    ],
  },
  {
    id: 'admin',
    label: 'Administration',
    icon: ShieldCheck,
    tabs: [
      { path: '/admin-users', label: 'Admin Users', roles: ['admin', 'auditor'] },
      { path: '/audit-logs', label: 'Audit Logs', roles: ['admin', 'auditor'] },
      { path: '/privacy', label: 'Privacy & POPIA', roles: ['admin', 'auditor'] },
      { path: '/legal-policies', label: 'Legal Policies' },
      { path: '/notifications', label: 'Notifications' },
      { path: '/settings', label: 'Settings', roles: ['admin'] },
    ],
  },
];

const canSee = (item, role) => !item.roles || item.roles.includes(role);

/** Groups the role can see, each with only its visible tabs. */
export function visibleGroups(role) {
  return NAV_GROUPS
    .map((g) => ({ ...g, tabs: g.tabs.filter((t) => canSee(t, role)) }))
    .filter((g) => g.tabs.length > 0);
}

/** { group, tab } for a pathname, or null when it isn't in the nav. */
export function findLocation(pathname, groups = NAV_GROUPS) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  for (const group of groups) {
    const tab = group.tabs.find((t) => t.path === path)
      || group.tabs.find((t) => t.match?.some((prefix) => path.startsWith(prefix)));
    if (tab) return { group, tab };
  }
  return null;
}

// Last page visited in each group, so returning to a group lands where the
// admin left off (including the page's own #tab).
const LAST_KEY = 'toca_admin_nav_last';

function readLast() {
  try { return JSON.parse(localStorage.getItem(LAST_KEY)) || {}; } catch { return {}; }
}

export function rememberVisit(groupId, url) {
  try {
    const last = readLast();
    if (last[groupId] === url) return;
    localStorage.setItem(LAST_KEY, JSON.stringify({ ...last, [groupId]: url }));
  } catch { /* storage unavailable */ }
}

/** Where a sidebar group link goes: last visited tab if still visible, else the first tab. */
export function groupTarget(group) {
  const last = readLast()[group.id];
  if (last) {
    const lastPath = last.split('#')[0];
    if (group.tabs.some((t) => t.path === lastPath)) return last;
  }
  return group.tabs[0].path;
}
