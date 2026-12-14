import { ChevronDown } from 'lucide-react';

/**
 * Collapsible card shell used by Settings, Legal Policies, Content, and any
 * page adopting the workspace pattern. Extracts the inline SectionCard /
 * WsCard / CardHeader blocks that used to live in each page.
 *
 * ── Contract ─────────────────────────────────────────────────────────────
 * Responsibility: presentation + collapse behaviour, nothing else. The card
 * does NOT:
 *   - own form state, baseline, or dirty flags (consumer passes `dirty` in)
 *   - call APIs (consumer wires onSubmit)
 *   - compute its own save button (consumer passes `footer` content)
 *   - synthesise its own id (consumer passes a stable `id`; two cards with
 *     the same id would collide on aria-controls — don't do that)
 *
 * The header button has `type="button"` so clicking the toggle in a card
 * rendered with `as="form"` never submits the form.
 *
 * `onToggle` is optional. Omit it to render a non-collapsible card — the
 * chevron stays hidden via CSS when `collapsed` is never toggled, so the
 * card simply reads as a titled section. Consumers that want a permanently
 * expanded card should pass `collapsed={false}` and omit `onToggle`.
 *
 * Mobile-first: the ws-* classes it renders are mobile-first in
 * workspace.css. This wrapper doesn't add width or padding of its own.
 *
 * Props
 * - id (required): stable, caller-owned. Used for aria-controls and the
 *                  body id (`${bodyIdPrefix}-${id}`). Must be unique
 *                  within the page.
 * - bodyIdPrefix: namespace for the body id so sibling pages don't clash.
 * - icon: lucide icon component rendered gold in the header.
 * - title: card title (h3).
 * - collapsed / onToggle: controlled collapse state.
 * - subtitle: optional ReactNode rendered beneath the h3 title in the
 *             header, in muted text. Use for at-a-glance metadata that
 *             should stay visible even when the card is collapsed (an
 *             email, a phone, a count). Keep it short — one line.
 * - headerRight: ReactNode slot BEFORE the chevron in the header cluster.
 *                Use for dirty pills, StatusBadge, etc. Keep it to
 *                read-only indicators — interactive controls inside the
 *                header button will fight the click-to-toggle behaviour.
 * - footer: ReactNode slot wrapped in .ws-card-footer. Omit to render no
 *           footer.
 * - footerClassName: appended to the footer wrapper — use for existing
 *                    modifiers like ws-card-footer--info / --split.
 * - as: HTML element tag for the card root. Common: 'div' (default),
 *       'form', 'section'. onSubmit is bound only when as='form'.
 * - onSubmit: handler bound when as='form'. Called with the SubmitEvent;
 *             consumer must call preventDefault() if it doesn't want the
 *             native form navigation.
 * - nested: adds ws-card--nested for sub-cards inside another ws-card.
 * - dirty: adds ws-card--dirty (purely visual — the Unsaved pill lives in
 *          headerRight).
 * - className: extra classes appended at the end.
 * - iconSize / chevronSize: pixel sizes. Defaults match Settings (20 / 18);
 *                           nested cards get 18 / 16 automatically.
 */
export function WorkspaceCard({
  id,
  bodyIdPrefix = 'workspace-body',
  icon: Icon,
  title,
  subtitle = null,
  collapsed = false,
  onToggle,
  headerRight = null,
  footer = null,
  footerClassName = '',
  as = 'div',
  onSubmit,
  nested = false,
  dirty = false,
  className = '',
  iconSize,
  chevronSize,
  iconColor = 'var(--y-base)',
  children,
}) {
  const bodyId = `${bodyIdPrefix}-${id}`;
  const resolvedIconSize = iconSize ?? (nested ? 18 : 20);
  const resolvedChevronSize = chevronSize ?? (nested ? 16 : 18);

  const classes = [
    'card',
    'ws-card',
    nested && 'ws-card--nested',
    collapsed && 'ws-card--collapsed',
    dirty && 'ws-card--dirty',
    className,
  ].filter(Boolean).join(' ');

  const footerClasses = ['ws-card-footer', footerClassName].filter(Boolean).join(' ');

  // Non-collapsible variant: when onToggle is omitted the card has no
  // chevron and the header is a plain div, not a button. Preserves
  // workflows like NewPolicyCard where the card is always expanded.
  // Headings wrap both title and the optional subtitle so they stack
  // vertically inside the header. No subtitle → plain h3 as before.
  const heading = subtitle ? (
    <div className="ws-card-heading">
      <h3>{title}</h3>
      <div className="ws-card-subtitle">{subtitle}</div>
    </div>
  ) : (
    <h3>{title}</h3>
  );

  const collapsible = typeof onToggle === 'function';
  const header = collapsible ? (
    <button
      type="button"
      className="ws-card-header"
      aria-expanded={!collapsed}
      aria-controls={bodyId}
      onClick={onToggle}
    >
      {Icon && <Icon size={resolvedIconSize} color={iconColor} aria-hidden="true" />}
      {heading}
      <span className="ws-card-header-right">
        {headerRight}
        <ChevronDown size={resolvedChevronSize} className="ws-card-chevron" aria-hidden="true" />
      </span>
    </button>
  ) : (
    <div className="ws-card-header">
      {Icon && <Icon size={resolvedIconSize} color={iconColor} aria-hidden="true" />}
      {heading}
      {headerRight && <span className="ws-card-header-right">{headerRight}</span>}
    </div>
  );

  const body = <div className="ws-card-body" id={bodyId}>{children}</div>;
  const footerNode = footer ? <div className={footerClasses}>{footer}</div> : null;

  const Element = as;
  const elementProps = { className: classes };
  if (as === 'form' && onSubmit) elementProps.onSubmit = onSubmit;

  return (
    <Element {...elementProps}>
      {header}
      {body}
      {footerNode}
    </Element>
  );
}

/**
 * Standard "Unsaved" pill used in a card's headerRight slot when the card
 * has pending changes. Lifted verbatim from Settings.jsx so every consumer
 * renders the same markup.
 */
export function WorkspaceDirtyBadge({ label = 'Unsaved' }) {
  return (
    <span className="ws-card-dirty" title="Unsaved changes">
      <span className="ws-card-dirty__dot" aria-hidden="true" />
      {label}
    </span>
  );
}
