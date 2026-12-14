import { useState, useCallback, useEffect, useRef } from 'react';

/**
 * Wraps the CRUD state closure that 5 list pages (ShippingMethods,
 * TaxRates, Campaigns, Collections, Suppliers) re-roll identically:
 * `editing`, `form`, `submitting`, `openCreate`, `openEdit`,
 * `handleSubmit`, `handleDelete`, `reset`.
 *
 * Deliberately NOT included: Drawer / Modal visibility (the page owns
 * whether it uses Drawer or Modal), success / error toasts (the page owns
 * copy and surfaces via useMessaging), and refresh scheduling (the page
 * calls its own list fetcher inside `onAfterMutate`).
 *
 * Params
 * - api: { create, update, delete }. Any of these can be omitted; the
 *        corresponding handler then no-ops. `create(formPayload)` for a
 *        new row; `update(id, formPayload)` for an existing row;
 *        `delete(id)` for the delete flow.
 * - emptyForm: shape used when the drawer opens for Create.
 * - toForm?: optional (row) => formShape. Called on openEdit to derive
 *            the form state from the record (e.g. rate ÷ 100 for %).
 *            Defaults to passing the row through unchanged.
 * - toPayload?: optional (formShape, mode:'create'|'update') => payload.
 *               Called before create / update. Defaults to identity.
 * - onAfterMutate: fired after any successful create / update / delete.
 *                  Caller refreshes the list or bumps a key here.
 *
 * Returns
 * - editing: the row being edited (null for Create or when idle).
 * - form: current form values.
 * - setForm: for pages that want to drive field changes themselves.
 * - submitting: boolean while create/update is in flight.
 * - deleting: boolean while delete is in flight.
 * - deleteTarget: the row the delete modal is confirming (null when closed).
 * - openCreate(): reset form + mark editing=null.
 * - openEdit(row): seed form via `toForm` + mark editing=row.
 * - askDelete(row): open the delete confirmation for `row`.
 * - cancelDelete(): close the delete confirmation without acting.
 * - confirmDelete(): run api.delete(deleteTarget.id). Awaits settlement.
 * - handleSubmit(e?): run api.update or api.create and await settlement.
 * - reset(): wipe form + editing (use for Drawer close).
 */
export function useRowCrud({
  api,
  emptyForm,
  toForm,
  toPayload,
  onAfterMutate,
}) {
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  // Guard against stale callbacks keeping the effect-tree alive after
  // unmount. Flipped on unmount via useEffect cleanup.
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);
  const checkMounted = useCallback(() => mountedRef.current, []);

  const toFormFn = toForm || ((row) => row);
  const toPayloadFn = toPayload || ((f) => f);

  const openCreate = useCallback(() => {
    setEditing(null);
    setForm(emptyForm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emptyForm]);

  const openEdit = useCallback((row) => {
    setEditing(row);
    setForm(toFormFn(row));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reset = useCallback(() => {
    setEditing(null);
    setForm(emptyForm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emptyForm]);

  const askDelete = useCallback((row) => {
    setDeleteTarget(row);
  }, []);

  const cancelDelete = useCallback(() => {
    if (deleting) return; // don't dismiss while the call is in flight
    setDeleteTarget(null);
  }, [deleting]);

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget || !api?.delete) return;
    setDeleting(true);
    try {
      await api.delete(deleteTarget.id);
      if (!checkMounted()) return;
      setDeleteTarget(null);
      await onAfterMutate?.('delete', deleteTarget);
    } finally {
      if (checkMounted()) setDeleting(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleteTarget, api?.delete, onAfterMutate]);

  const handleSubmit = useCallback(async (e) => {
    if (e?.preventDefault) e.preventDefault();
    setSubmitting(true);
    try {
      let result;
      if (editing?.id && api?.update) {
        result = await api.update(editing.id, toPayloadFn(form, 'update'));
      } else if (api?.create) {
        result = await api.create(toPayloadFn(form, 'create'));
      }
      if (!checkMounted()) return;
      await onAfterMutate?.(editing?.id ? 'update' : 'create', result ?? form);
    } finally {
      if (checkMounted()) setSubmitting(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, form, api?.update, api?.create, onAfterMutate]);

  return {
    editing,
    form,
    setForm,
    submitting,
    deleting,
    deleteTarget,
    openCreate,
    openEdit,
    askDelete,
    cancelDelete,
    confirmDelete,
    handleSubmit,
    reset,
  };
}
