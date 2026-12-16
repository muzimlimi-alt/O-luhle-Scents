import { useState, useEffect, useCallback, useRef } from 'react';
import { newsletterApi } from '../services/api';
import { Drawer } from '../components/Drawer';
import { StatusBadge } from '../components/StatusBadge';
import { FormField } from '../components/FormField';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceFields } from '../components/WorkspaceFields';
import { WorkspacePagination } from '../components/WorkspacePagination';
import { useHashTab } from '../hooks/useHashTab';
import { FilterBar } from '../components/FilterBar';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { useMessaging } from '../context/MessagingContext';
import { 
  Users, Mail, Plus, Trash2,
  RefreshCw, XCircle, Send, Paperclip, Edit2, UserMinus, UserPlus
 } from 'lucide-react';
import Quill from 'quill';
import 'quill/dist/quill.snow.css';

const quillModules = {
  toolbar: [
    [{ 'header': [1, 2, 3, false] }],
    ['bold', 'italic', 'underline', 'strike', 'blockquote'],
    [{'list': 'ordered'}, {'list': 'bullet'}, {'indent': '-1'}, {'indent': '+1'}],
    ['link', 'image'],
    ['clean']
  ],
};

const TABS = [
  { id: 'subscribers', label: 'Subscribers', icon: Users },
  { id: 'campaigns', label: 'Campaigns', icon: Send },
];

const SUB_STATUS_TONE = { active: 'success', unsubscribed: 'neutral' };
const CAMP_STATUS_TONE = { sent: 'success', sending: 'info', draft: 'neutral' };

export function Newsletters() {
  const { showMessage } = useMessaging();
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS);
  const [open, setOpen] = useState({});
  const toggle = (id) => setOpen(prev => ({ ...prev, [id]: !prev[id] }));
  const [bulkTarget, setBulkTarget] = useState(null);
  const [broadcastTarget, setBroadcastTarget] = useState(null);
  const [working, setWorking] = useState(false);

  // SUBSCRIBERS STATE
  const [subscribers, setSubscribers] = useState([]);
  const [subLoading, setSubLoading] = useState(true);
  const [subSearch, setSubSearch] = useState('');
  const [subStatus, setSubStatus] = useState('all');
  const [subPage, setSubPage] = useState(1);
  const [subTotalPages, setSubTotalPages] = useState(1);
  const [subStartDate, setSubStartDate] = useState('');
  const [subEndDate, setSubEndDate] = useState('');

  // CAMPAIGNS STATE
  const [campaigns, setCampaigns] = useState([]);
  const [campLoading, setCampLoading] = useState(true);
  const [campPage, setCampPage] = useState(1);
  const [campTotalPages, setCampTotalPages] = useState(1);
  const [campStartDate, setCampStartDate] = useState('');
  const [campEndDate, setCampEndDate] = useState('');

  // MODALS STATE
  const [isSubModalOpen, setIsSubModalOpen] = useState(false);
  const [newSubEmail, setNewSubEmail] = useState('');
  const [subError, setSubError] = useState(null);
  const [selectedSubscribers, setSelectedSubscribers] = useState(new Set());
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState(null);

  const [isCampModalOpen, setIsCampModalOpen] = useState(false);
  const [editorReady, setEditorReady] = useState(false);
  const [campForm, setCampForm] = useState({ id: null, subject: '', contentHtml: '', attachments: [] });
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const quillRef = useRef(null);
  const quillInstance = useRef(null);

  /* --- SUBSCRIBERS LOGIC --- */
  const fetchSubscribers = useCallback(async () => {
    setSubLoading(true);
    try {
      const response = await newsletterApi.subscribers.list({
        page: subPage,
        limit: 15,
        status: subStatus !== 'all' ? subStatus : undefined,
        startDate: subStartDate || undefined,
        endDate: subEndDate || undefined,
      });
      // Basic Frontend filtering for search since backend doesn't have search query built in
      let filtered = response.subscribers || [];
      if (subSearch) {
        filtered = filtered.filter(s => s.email.toLowerCase().includes(subSearch.toLowerCase()));
      }
      setSubscribers(filtered);
      setSubTotalPages(Math.ceil((response.total || 0) / 15) || 1);
    } catch (err) {
      console.error('Failed to load subscribers:', String(err));
      showMessage('error', 'Load Failed', 'Failed to load subscriber list. Please refresh.');
    } finally {
      setSubLoading(false);
    }
  }, [subPage, subStatus, subSearch, subStartDate, subEndDate]);

  useEffect(() => {
    if (activeTab === 'subscribers') {
      const timer = setTimeout(() => fetchSubscribers(), 300);
      return () => clearTimeout(timer);
    }
  }, [activeTab, fetchSubscribers]);

  const handleAddSubscriber = async (e) => {
    e.preventDefault();
    setSubError(null);
    try {
      const resp = await newsletterApi.subscribers.create({ email: newSubEmail, source: 'admin', addedBy: 'Dashboard Admin' });
      if (resp && (resp.type === 'warning' || resp.type === 'error')) {
        setSubError(resp.message);
        return;
      }
      setIsSubModalOpen(false);
      setNewSubEmail('');
      fetchSubscribers();
    } catch (error) {
      setSubError(error.message || 'Failed to add subscriber');
    }
  };

  const handleToggleSubStatus = async (sub) => {
    try {
      const newStatus = sub.status === 'active' ? 'unsubscribed' : 'active';
      await newsletterApi.subscribers.updateStatus(sub.id, newStatus);
      showMessage('success', 'Status Updated', `${sub.email} is now ${newStatus}.`);
      fetchSubscribers();
    } catch (err) {
      showMessage('error', 'Update Failed', err.message || 'Unable to update subscriber status.');
    }
  };

  const confirmDelete = async () => {
    if (!deleteConfirmTarget) return;
    const { id, type } = deleteConfirmTarget;
    setWorking(true);
    try {
      if (type === 'subscriber') {
        await newsletterApi.subscribers.delete(id);
        showMessage('success', 'Subscriber Deleted', 'The entry has been permanently removed.');
        fetchSubscribers();
      } else if (type === 'campaign') {
        await newsletterApi.campaigns.delete(id);
        showMessage('success', 'Campaign Deleted', 'The draft has been cleared.');
        fetchCampaigns();
      }
      setDeleteConfirmTarget(null);
    } catch (err) {
      showMessage('error', 'Deletion Error', err.message || 'Something went wrong during deletion.');
    } finally {
      setWorking(false);
    }
  };

  const handleToggleSelectAll = (e) => {
    if (e.target.checked) setSelectedSubscribers(new Set(subscribers.map(s => s.id)));
    else setSelectedSubscribers(new Set());
  };

  const handleToggleSelect = (id) => {
    const nextState = new Set(selectedSubscribers);
    if (nextState.has(id)) nextState.delete(id);
    else nextState.add(id);
    setSelectedSubscribers(nextState);
  };

  const handleBulkAction = async (action) => {
    if (selectedSubscribers.size === 0) return;
    setWorking(true);
    try {
      await newsletterApi.subscribers.bulkAction({ ids: Array.from(selectedSubscribers), action });
      showMessage('success', 'Bulk Action Complete', `Successfully ${action}d ${selectedSubscribers.size} subscribers.`);
      setSelectedSubscribers(new Set());
      setBulkTarget(null);
      fetchSubscribers();
    } catch (err) {
      showMessage('error', 'Bulk Action Failed', err.message);
    } finally {
      setWorking(false);
    }
  };

  /* --- CAMPAIGNS LOGIC --- */
  const fetchCampaigns = useCallback(async () => {
    setCampLoading(true);
    try {
      const response = await newsletterApi.campaigns.list({
        page: campPage,
        limit: 15,
        startDate: campStartDate || undefined,
        endDate: campEndDate || undefined,
      });
      setCampaigns(response.campaigns || []);
      setCampTotalPages(Math.ceil((response.total || 0) / 15) || 1);
    } catch (err) {
      console.error('Failed to load campaigns:', String(err));
      showMessage('error', 'Load Failed', 'Failed to load newsletter campaigns. Please refresh.');
    } finally {
      setCampLoading(false);
    }
  }, [campPage, campStartDate, campEndDate]);

  useEffect(() => {
    if (activeTab === 'campaigns') {
      fetchCampaigns();
    }
  }, [activeTab, fetchCampaigns]);

  useEffect(() => {
    if (isCampModalOpen) {
      const timer = setTimeout(() => setEditorReady(true), 200);
      return () => clearTimeout(timer);
    } else {
      setEditorReady(false);
      quillInstance.current = null; // Reset instance on close
    }
  }, [isCampModalOpen]);

  useEffect(() => {
    if (editorReady && quillRef.current && !quillInstance.current) {
      quillInstance.current = new Quill(quillRef.current, {
        theme: 'snow',
        modules: quillModules
      });

      if (campForm.contentHtml) {
        quillInstance.current.root.innerHTML = campForm.contentHtml;
      }

      quillInstance.current.getModule('toolbar').addHandler('image', () => {
        const input = document.createElement('input');
        input.setAttribute('type', 'file');
        input.setAttribute('accept', 'image/*');
        input.click();

        input.onchange = async () => {
          const file = input.files[0];
          if (!file) return;

          try {
            const res = await newsletterApi.campaigns.uploadImage(file);
            const range = quillInstance.current.getSelection();
            quillInstance.current.insertEmbed(range.index, 'image', res.url);
            showMessage('success', 'Image Uploaded', 'Embedded image has been optimized and added.');
          } catch (error) {
            console.error('Image upload failed:', error);
            showMessage('error', 'Image Failed', 'Could not upload the embedded image.');
          }
        };
      });

      quillInstance.current.on('text-change', () => {
        const html = quillInstance.current.root.innerHTML;
        setCampForm(prev => {
          if (prev.contentHtml === html) return prev;
          return { ...prev, contentHtml: html };
        });
      });
    }
  }, [editorReady, campForm.contentHtml, showMessage]);

  const handleOpenCampModal = (camp = null) => {
    if (camp) {
      setCampForm({ id: camp.id, subject: camp.subject, contentHtml: camp.contentHtml || '', attachments: camp.attachments || [] });
    } else {
      setCampForm({ id: null, subject: '', contentHtml: '', attachments: [] });
    }
    setIsCampModalOpen(true);
  };

  const validateCampaignForm = () => {
    if (!campForm.subject || campForm.subject.trim().length < 3) {
      showMessage('warning', 'Subject Required', 'Please provide a descriptive subject line (min 3 chars).');
      return false;
    }
    const cleanContent = campForm.contentHtml.replace(/<[^>]*>/g, '').trim();
    if (!cleanContent || cleanContent.length < 10) {
      if (!campForm.contentHtml.includes('<img')) {
        showMessage('warning', 'Content Too Short', 'Email content must contain at least some meaningful text.');
        return false;
      }
    }
    return true;
  };

  const handleSaveCampaign = async () => {
    if (!validateCampaignForm()) return;
    setIsSaving(true);
    try {
      // Auto-format plain text to HTML if no markup is found
      let finalHtml = campForm.contentHtml;
      if (finalHtml && !finalHtml.includes('<') && !finalHtml.includes('>')) {
        finalHtml = finalHtml.split(/\n\n+/).map(p => `<p style="margin-bottom:1em;">${p.replace(/\n/g, '<br/>')}</p>`).join('\n');
      }

      const payload = { ...campForm, contentHtml: finalHtml };

      if (campForm.id) {
        await newsletterApi.campaigns.update(campForm.id, payload);
        showMessage('success', 'Campaign Updated', 'Your changes have been saved to the draft.');
      } else {
        const resp = await newsletterApi.campaigns.create(payload);
        setCampForm(prev => ({ ...prev, id: resp.campaign.id }));
        showMessage('success', 'Campaign Created', 'New draft has been successfully initiated.');
      }
      fetchCampaigns();
    } catch (err) {
      showMessage('error', 'Save Failed', err.message || 'The server rejected the campaign payload.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSendCampaign = async (id) => {
    // If id is not provided, we are sending the currently open campModal
    const targetId = id || campForm.id;
    if (!targetId) {
      // If no ID yet (new campaign), we must save it first
      await handleSaveCampaign();
      return;
    }

    // Secondary validation for open modal
    if (!id && !validateCampaignForm()) return;

    setBroadcastTarget(targetId);
  };

  const confirmBroadcast = async () => {
    setIsSending(true);
    try {
      const res = await newsletterApi.campaigns.send(broadcastTarget);
      showMessage('success', 'Broadcast Initiated', `${res.message} Targeted recipients: ${res.targetCount}`);
      setBroadcastTarget(null);
      setIsCampModalOpen(false);
      fetchCampaigns();
    } catch (err) {
      showMessage('error', 'Broadcast Failed', err.message || 'Unable to queue the campaign for sending.');
    } finally {
      setIsSending(false);
    }
  };

  const handleDeleteCampaign = async (id) => {
    setDeleteConfirmTarget({ id, type: 'campaign' });
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setUploadingFiles(true);
    try {
      const res = await newsletterApi.campaigns.uploadAttachment(file);
      setCampForm(prev => ({
        ...prev,
        attachments: [...prev.attachments, res]
      }));
    } catch (err) {
      showMessage('error', 'Upload Failed', err.message);
    } finally {
      setUploadingFiles(false);
      e.target.value = '';
    }
  };

  const removeAttachment = (index) => {
    setCampForm(prev => {
      const atts = [...prev.attachments];
      atts.splice(index, 1);
      return { ...prev, attachments: atts };
    });
  };

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={Mail}
        eyebrow="Marketing"
        title="Newsletters"
        sub="Manage your audience and send email broadcasts."
        note="Broadcasts go to active subscribers only."
      />

      <div className="ws-list-actions">
        {activeTab === 'subscribers' ? (
          <button type="button" className="btn btn--primary" onClick={() => setIsSubModalOpen(true)}><Plus size={16} /> Add Subscriber</button>
        ) : (
          <button type="button" className="btn btn--primary" onClick={() => handleOpenCampModal()}><Plus size={16} /> Compose New Campaign</button>
        )}
      </div>

      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Newsletters" />

      {activeTab === 'subscribers' && (
        <>
          <FilterBar
            search={subSearch}
            onSearchChange={setSubSearch}
            placeholder="Search by email…"
            selects={[{
              value: subStatus,
              onChange: (v) => { setSubStatus(v); setSubPage(1); },
              ariaLabel: 'Subscriber status filter',
              options: [
                { value: 'all', label: 'All statuses' },
                { value: 'active', label: 'Active' },
                { value: 'unsubscribed', label: 'Unsubscribed' },
              ],
            }]}
            rightSlot={
              <button type="button" className="btn btn--outline" onClick={fetchSubscribers} aria-label="Refresh"><RefreshCw size={14} /></button>
            }
          />
          <div className="ws-toolbar">
            <FormField label="Added from"><input type="date" value={subStartDate} onChange={e => { setSubStartDate(e.target.value); setSubPage(1); }} /></FormField>
            <FormField label="Added to"><input type="date" value={subEndDate} onChange={e => { setSubEndDate(e.target.value); setSubPage(1); }} /></FormField>
          </div>

          {subscribers.length > 0 && (
            <div className="nl-bulk">
              <label className="ws-select-row">
                <input type="checkbox" onChange={handleToggleSelectAll} checked={selectedSubscribers.size === subscribers.length} />
                {selectedSubscribers.size > 0 ? `${selectedSubscribers.size} selected` : 'Select all on this page'}
              </label>
              {selectedSubscribers.size > 0 && (
                <div className="nl-bulk__actions">
                  <button type="button" className="btn btn--outline btn--sm" onClick={() => setBulkTarget('unsubscribe')}>Unsubscribe selected</button>
                  <button type="button" className="btn btn--danger btn--sm" onClick={() => setBulkTarget('delete')}>Delete selected</button>
                </div>
              )}
            </div>
          )}

          <div className="ws-stack">
            {subLoading && subscribers.length === 0 ? (
              <LoadingState label="Loading subscribers…" />
            ) : subscribers.length === 0 ? (
              <EmptyState icon={<Users size={40} />} title="No subscribers found" description="Adjust your search or filters." />
            ) : subscribers.map(sub => (
              <div className="ws-selectable" key={sub.id}>
                <label className="ws-selectable__check">
                  <input type="checkbox" aria-label={`Select ${sub.email}`} checked={selectedSubscribers.has(sub.id)} onChange={() => handleToggleSelect(sub.id)} />
                </label>
                <WorkspaceCard
                  id={`sub-${sub.id}`}
                  icon={Mail}
                  title={sub.email}
                  subtitle={`Added ${new Date(sub.createdAt).toLocaleDateString('en-ZA')}`}
                  collapsed={!open[sub.id]}
                  onToggle={() => toggle(sub.id)}
                  headerRight={<StatusBadge tone={SUB_STATUS_TONE[sub.status] || 'neutral'} label={sub.status.toUpperCase()} />}
                  footer={
                    <>
                      <button type="button" className="btn btn--danger" onClick={() => setDeleteConfirmTarget({ id: sub.id, type: 'subscriber' })}><Trash2 size={14} /> Delete</button>
                      <button type="button" className="btn btn--outline" onClick={() => handleToggleSubStatus(sub)}>
                        {sub.status === 'active' ? <><UserMinus size={14} /> Unsubscribe</> : <><UserPlus size={14} /> Reactivate</>}
                      </button>
                    </>
                  }
                >
                  <WorkspaceFields items={[
                    { label: 'Email', value: sub.email },
                    { label: 'Source', value: `${sub.source.toUpperCase()}${sub.addedBy ? ` (${sub.addedBy})` : ''}` },
                    { label: 'Added', value: new Date(sub.createdAt).toLocaleDateString('en-ZA') },
                  ]} />
                </WorkspaceCard>
              </div>
            ))}
          </div>
          <WorkspacePagination page={subPage} totalPages={subTotalPages} onChange={setSubPage} disabled={subLoading} />
        </>
      )}

      {activeTab === 'campaigns' && (
        <>
          <div className="ws-toolbar">
            <FormField label="From"><input type="date" value={campStartDate} onChange={e => { setCampStartDate(e.target.value); setCampPage(1); }} /></FormField>
            <FormField label="To"><input type="date" value={campEndDate} onChange={e => { setCampEndDate(e.target.value); setCampPage(1); }} /></FormField>
          </div>
          <div className="ws-stack">
            {campLoading ? (
              <LoadingState label="Loading campaigns…" />
            ) : campaigns.length === 0 ? (
              <EmptyState icon={<Send size={40} />} title="No campaigns yet" description="Compose your first newsletter to get started." />
            ) : campaigns.map(camp => (
              <WorkspaceCard
                key={camp.id}
                id={`camp-${camp.id}`}
                icon={Send}
                title={camp.subject}
                subtitle={camp.sentAt ? `Sent ${new Date(camp.sentAt).toLocaleString('en-ZA')}` : 'Not sent yet'}
                collapsed={!open[camp.id]}
                onToggle={() => toggle(camp.id)}
                headerRight={<StatusBadge tone={CAMP_STATUS_TONE[camp.status] || 'neutral'} label={camp.status.toUpperCase()} />}
                footer={camp.status !== 'sent' && (
                  <>
                    <button type="button" className="btn btn--danger" onClick={() => handleDeleteCampaign(camp.id)}><Trash2 size={14} /> Delete</button>
                    <button type="button" className="btn btn--outline" onClick={() => handleOpenCampModal(camp)}><Edit2 size={14} /> Edit</button>
                    {camp.status !== 'sending' && (
                      <button type="button" className="btn btn--primary" onClick={() => handleSendCampaign(camp.id)}><Send size={14} /> Broadcast now</button>
                    )}
                  </>
                )}
              >
                <WorkspaceFields items={[
                  { label: 'Sent count', value: camp.sentCount, mono: true },
                  { label: 'Sent at', value: camp.sentAt ? new Date(camp.sentAt).toLocaleString('en-ZA') : '—' },
                  { label: 'Attachments', value: camp.attachments?.length || 0 },
                ]} />
              </WorkspaceCard>
            ))}
          </div>
          <WorkspacePagination page={campPage} totalPages={campTotalPages} onChange={setCampPage} disabled={campLoading} />
        </>
      )}

      {/* SUBSCRIBER DRAWER */}
      <Drawer isOpen={isSubModalOpen} onClose={() => setIsSubModalOpen(false)} title="Add Subscriber" width={440}>
        <form onSubmit={handleAddSubscriber} className="newsletter-form">
          <FormField label="Email Address" required error={subError}>
            <input
              type="email"
              required
              value={newSubEmail}
              onChange={e => setNewSubEmail(e.target.value)}
            />
          </FormField>
          <div className="drawer-actions">
            <button type="button" className="btn btn--outline" onClick={() => setIsSubModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn--primary">Add Subscriber</button>
          </div>
        </form>
      </Drawer>

      {/* CAMPAIGN DRAWER — raw mode: Quill's own layout/toolbar don't fit the generic title/body chrome */}
      <Drawer isOpen={isCampModalOpen} onClose={() => setIsCampModalOpen(false)} raw>
        <div className="campaign-drawer-panel">
          <h2 className="campaign-drawer-title">
            {campForm.id ? 'Edit Campaign' : 'Compose Newsletter'}
          </h2>
          <div className="newsletter-form">
            <FormField label="Subject Line">
              <input
                type="text"
                value={campForm.subject}
                onChange={e => setCampForm({...campForm, subject: e.target.value})}
                placeholder="e.g. The Spring Collection is Here"
              />
            </FormField>
            <FormField label="Email Content (Rich Text)">
              <div className="quill-container-override">
                {!editorReady && (
                  <div className="quill-loading">
                    <RefreshCw className="spin" size={24} />
                    <span>Loading editor...</span>
                  </div>
                )}
                <div
                  ref={quillRef}
                  style={{ display: editorReady ? 'block' : 'none', height: '300px', color: 'var(--color-text)' }}
                />
              </div>
            </FormField>
            <p className="campaign-hint">
              Click the image icon inside the toolbar above to embed images directly into the text layout. Attachments can still be appended silently below.
            </p>
            <FormField label="Attachments">
              <div>
                <div className="attachment-list">
                  {campForm.attachments.map((att, i) => (
                    <div key={i} className="attachment-chip">
                      <Paperclip size={12}/>
                      <span>{att.filename}</span>
                      <button
                        type="button"
                        onClick={() => removeAttachment(i)}
                        aria-label={`Remove attachment ${att.filename}`}
                      >
                        <XCircle size={12} />
                      </button>
                    </div>
                  ))}
                </div>
                <label className="btn btn--outline btn--sm attachment-upload-label">
                  {uploadingFiles ? 'Uploading...' : 'Add Attachment'}
                  <input type="file" style={{ display: 'none' }} onChange={handleFileUpload} disabled={uploadingFiles} />
                </label>
              </div>
            </FormField>
          </div>

          <div className="drawer-actions campaign-drawer-actions">
            <button type="button" className="btn btn--outline" onClick={() => setIsCampModalOpen(false)}>Close</button>
            <button type="button" className="btn btn--outline" onClick={handleSaveCampaign} disabled={isSaving || isSending}>
              {isSaving ? 'Saving...' : 'Save Draft'}
            </button>
            <button type="button" className="btn btn--primary" onClick={() => handleSendCampaign()} disabled={isSaving || isSending}>
              {isSending ? 'Sending...' : 'Send Campaign'}
            </button>
          </div>
        </div>
      </Drawer>

      <ConfirmDelete
        isOpen={!!deleteConfirmTarget}
        title={`Delete ${deleteConfirmTarget?.type || 'entry'}?`}
        body={<p>This cannot be undone. This {deleteConfirmTarget?.type} will be permanently deleted.</p>}
        busy={working}
        onCancel={() => setDeleteConfirmTarget(null)}
        onConfirm={confirmDelete}
      />
      <ConfirmDelete
        isOpen={!!bulkTarget}
        title={`${bulkTarget === 'delete' ? 'Delete' : 'Unsubscribe'} ${selectedSubscribers.size} subscriber${selectedSubscribers.size === 1 ? '' : 's'}?`}
        body={<p>{bulkTarget === 'delete' ? 'These entries will be permanently deleted.' : 'They will stop receiving newsletters.'}</p>}
        confirmLabel={bulkTarget === 'delete' ? 'Delete' : 'Unsubscribe'}
        busy={working}
        onCancel={() => setBulkTarget(null)}
        onConfirm={() => handleBulkAction(bulkTarget)}
      />
      <ConfirmDelete
        isOpen={!!broadcastTarget}
        title="Broadcast this campaign?"
        body={<p>It will be emailed to all active subscribers now.</p>}
        confirmLabel="Broadcast now"
        destructive={false}
        busy={isSending}
        onCancel={() => setBroadcastTarget(null)}
        onConfirm={confirmBroadcast}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .nl-bulk { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); margin-bottom: var(--sp-3); padding-left: 7px; }
        .nl-bulk__actions { display: flex; flex-wrap: wrap; gap: var(--sp-2); }

        .newsletter-form { display: flex; flex-direction: column; gap: var(--sp-5); }
        .drawer-actions { display: flex; gap: var(--sp-3); justify-content: flex-end; flex-wrap: wrap; margin-top: var(--sp-2); }

        .campaign-drawer-panel { padding: var(--sp-7); width: 800px; max-width: 90vw; height: 100%; overflow-y: auto; background: var(--bg-surface); display: flex; flex-direction: column; gap: var(--sp-5); }
        .campaign-drawer-title { font-family: var(--f-display); font-size: 1.8rem; font-weight: 400; color: var(--text-primary); margin: 0; }
        .campaign-drawer-actions { border-top: 1px solid var(--border-default); padding-top: var(--sp-5); }

        .quill-container-override { background: var(--bg-surface); border: 1px solid var(--border-default); border-radius: var(--r); overflow: hidden; min-height: 340px; }
        .quill-loading { height: 300px; display: flex; align-items: center; justify-content: center; gap: var(--sp-2); color: var(--text-muted); }
        @keyframes spin { to { transform: rotate(360deg); } }
        .spin { animation: spin 1s linear infinite; }

        .campaign-hint { font-size: 0.75rem; color: var(--text-muted); margin: -8px 0 0 0; }

        .attachment-list { display: flex; gap: var(--sp-2); flex-wrap: wrap; margin-bottom: var(--sp-2); }
        .attachment-chip { display: flex; align-items: center; gap: 6px; background: var(--bg-section); border: 1px solid var(--border-default); border-radius: var(--r); padding: 6px 10px; font-size: 0.75rem; }
        .attachment-chip span { max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .attachment-chip button { background: none; border: none; padding: 0; display: inline-flex; cursor: pointer; color: var(--error); }
        .attachment-upload-label { display: inline-flex; cursor: pointer; }

        @media (max-width: 768px) {
          .campaign-drawer-panel { padding: var(--sp-5); width: 100vw; max-width: 100vw; }
        }
      `}} />
    </div>
  );
}
