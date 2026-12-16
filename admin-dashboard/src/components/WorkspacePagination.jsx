export function WorkspacePagination({ page, totalPages, onChange, disabled = false }) {
  if (!totalPages || totalPages <= 1) return null;
  return (
    <nav className="ws-pagination" aria-label="Pagination">
      <button type="button" className="btn btn--outline" disabled={disabled || page <= 1} onClick={() => onChange(page - 1)}>Previous</button>
      <span className="ws-pagination__label">Page {page} of {totalPages}</span>
      <button type="button" className="btn btn--outline" disabled={disabled || page >= totalPages} onClick={() => onChange(page + 1)}>Next</button>
    </nav>
  );
}

export default WorkspacePagination;
