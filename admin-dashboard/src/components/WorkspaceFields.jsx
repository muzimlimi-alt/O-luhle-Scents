/** Read-only label/value grid for a card body. Falsy items are skipped, so callers can inline conditions. */
export function WorkspaceFields({ items }) {
  return (
    <dl className="ws-fields">
      {items.filter(Boolean).map(({ label, value, mono }) => (
        <div className="ws-fields__item" key={label}>
          <dt>{label}</dt>
          <dd className={mono ? 'ws-fields__mono' : undefined}>{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export default WorkspaceFields;
