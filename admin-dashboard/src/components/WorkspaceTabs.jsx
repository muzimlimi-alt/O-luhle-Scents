import { useRef } from 'react';

/**
 * Horizontal tab strip used by workspace-pattern pages (Settings, Legal
 * Policies, Content, etc.).
 *
 * Responsibility: presentation + keyboard navigation of a tablist. Does
 * not own the active-tab state, hash sync, or the tab panels — those
 * stay with the consuming page (via useHashTab + its own rendering).
 *
 * ARIA Authoring Practices tab pattern is implemented in full:
 *   - role="tablist" on the container.
 *   - role="tab" on each button, with aria-selected + tabIndex roving
 *     focus (only the active tab is tabbable; arrows move focus between
 *     tabs; Home/End jump to first/last).
 *   - aria-controls points at the tabpanel the consumer renders when
 *     panelIdPrefix is provided.
 *
 * Mobile-first: workspace.css scrolls the strip horizontally on narrow
 * viewports and hides the webkit scrollbar. No horizontal page scroll is
 * introduced — the overflow is scoped to .ws-tabs__scroll.
 *
 * Props
 * - tabs: [{ id, label, icon?, dirty?, disabled? }]. Disabled tabs are
 *         announced to AT and skipped by keyboard navigation.
 * - activeId: id of the currently active tab.
 * - onChange(nextId): called when a tab is activated (click, Enter, Space,
 *                     or arrow-key navigation when a focused tab becomes
 *                     the roving-focus tab — "automatic activation",
 *                     matching the existing Settings behaviour).
 * - scrollRef: optional ref forwarded to the scroll container so a parent
 *              (e.g. useHashTab) can auto-scroll the active tab into view.
 * - ariaLabel: accessible label for the tablist.
 * - panelIdPrefix: if provided, aria-controls on each tab points at
 *                  `${panelIdPrefix}-${tab.id}`.
 * - idPrefix: namespace for tab button ids (default "ws-tab").
 */
export function WorkspaceTabs({
  tabs,
  activeId,
  onChange,
  scrollRef,
  ariaLabel = 'Workspace tabs',
  panelIdPrefix,
  idPrefix = 'ws-tab',
}) {
  const buttonsRef = useRef({});

  if (!tabs || tabs.length === 0) return null;

  // Automatic activation: arrow / Home / End move focus AND activate the
  // tab, matching what Settings has always done. If a consumer ever needs
  // manual activation (space/enter to activate, arrows just to move
  // focus), we'd add an `activation="manual"` prop — not needed today.
  const handleKeyDown = (e, currentIndex) => {
    const enabledIndexes = tabs
      .map((t, i) => (t.disabled ? null : i))
      .filter((i) => i !== null);
    if (enabledIndexes.length === 0) return;

    const relative = enabledIndexes.indexOf(currentIndex);
    let nextIndex = null;

    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        nextIndex = enabledIndexes[(relative + 1) % enabledIndexes.length];
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        nextIndex =
          enabledIndexes[(relative - 1 + enabledIndexes.length) % enabledIndexes.length];
        break;
      case 'Home':
        nextIndex = enabledIndexes[0];
        break;
      case 'End':
        nextIndex = enabledIndexes[enabledIndexes.length - 1];
        break;
      default:
        return;
    }

    e.preventDefault();
    const nextId = tabs[nextIndex].id;
    onChange(nextId);
    // Move DOM focus so arrow keys continue to work from the new tab.
    requestAnimationFrame(() => {
      buttonsRef.current[nextId]?.focus();
    });
  };

  return (
    <nav className="ws-tabs" role="tablist" aria-label={ariaLabel}>
      <div className="ws-tabs__scroll" ref={scrollRef}>
        {tabs.map((tab, index) => {
          const Icon = tab.icon;
          const isActive = tab.id === activeId;
          const className = [
            'ws-tab',
            isActive && 'ws-tab--active',
            tab.dirty && 'ws-tab--dirty',
            tab.disabled && 'ws-tab--disabled',
          ].filter(Boolean).join(' ');
          return (
            <button
              key={tab.id}
              ref={(el) => { if (el) buttonsRef.current[tab.id] = el; else delete buttonsRef.current[tab.id]; }}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={panelIdPrefix ? `${panelIdPrefix}-${tab.id}` : undefined}
              aria-disabled={tab.disabled || undefined}
              id={`${idPrefix}-${tab.id}`}
              tabIndex={isActive ? 0 : -1}
              className={className}
              disabled={tab.disabled}
              onClick={() => !tab.disabled && onChange(tab.id)}
              onKeyDown={(e) => handleKeyDown(e, index)}
            >
              {Icon && <Icon size={14} aria-hidden="true" />}
              <span className="ws-tab__label">{tab.label}</span>
              {tab.dirty && <span className="ws-tab__dot" aria-label="Unsaved changes" />}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
