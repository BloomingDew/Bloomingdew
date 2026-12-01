'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { getSession, supabaseAuth } from '../../../lib/supabase-admin';
import { toast } from '../../../components/Toast';
import { useAdminCounts } from '../../../components/admin/AdminShell';
import { PageHeader, EmptyState, Notice, SkeletonRows } from '../../../components/admin/ui';
import SlideOver from '../../../components/admin/SlideOver';
import Icon from '../../../components/admin/icons';

type Enquiry = {
  id: string;
  type: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  occasion: string;
  budget: string;
  measurements: Record<string, string> | null;
  status: string;
  created_at: string;
};

// How each enquiry type is named. The unit is what the form that creates it
// asks for: the custom form collects centimetres, the made-to-order form
// collects inches. Anything unrecognised is treated as a plain message.
const TYPE_INFO: Record<string, { label: string; unit?: string }> = {
  contact: { label: 'Message' },
  custom: { label: 'Custom order', unit: 'cm' },
  'made-to-order': { label: 'Made to order', unit: 'in' },
};
const kindOf = (type: string) => (TYPE_INFO[type] ? type : 'contact');
const typeInfo = (type: string) => TYPE_INFO[kindOf(type)];

type Filter = 'all' | 'contact' | 'custom' | 'made-to-order' | 'archived';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'contact', label: 'Messages' },
  { key: 'custom', label: 'Custom' },
  { key: 'made-to-order', label: 'Made to order' },
  { key: 'archived', label: 'Archived' },
];

const STATUS: Record<string, { label: string; tone: string }> = {
  unread: { label: 'Unread', tone: 'attention' },
  read: { label: 'Read', tone: 'waiting' },
  replied: { label: 'Replied', tone: 'good' },
  accepted: { label: 'Accepted', tone: 'progress' },
  archived: { label: 'Archived', tone: 'waiting' },
};
const StatusPill = ({ status }: { status: string }) => (
  <span className="adm-pill" data-tone={STATUS[status]?.tone ?? 'waiting'}>{STATUS[status]?.label ?? status}</span>
);

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const nameOf = (e: Enquiry) => `${e.first_name || ''} ${e.last_name || ''}`.trim() || e.email || 'No name given';
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const longDate = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function EnquiriesPage() {
  // useSearchParams (?status=unread from Today, ?view=subscribers) needs a Suspense boundary.
  return (
    <Suspense fallback={<div className="adm-page"><PageHeader title="Enquiries" /></div>}>
      <EnquiriesScreen />
    </Suspense>
  );
}

function EnquiriesScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refresh: refreshCounts } = useAdminCounts();
  const view = searchParams.get('view') === 'subscribers' ? 'subscribers' : 'enquiries';
  const unreadOnly = searchParams.get('status') === 'unread';

  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replySubject, setReplySubject] = useState('');
  const [replyMessage, setReplyMessage] = useState('');
  const [replyError, setReplyError] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replySent, setReplySent] = useState<string | null>(null);
  // Detail panel. The id stays after closing so the panel keeps its content
  // while it slides away.
  const [panelId, setPanelId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelInstant, setPanelInstant] = useState(false);

  const openReply = (enquiry: Enquiry) => {
    setReplyingTo(enquiry.id);
    setReplySubject(enquiry.subject ? `Re: ${enquiry.subject}` : 'Re: Your enquiry — Bloomingdew');
    setReplyMessage('');
    setReplyError('');
    setReplySent(null);
  };

  const sendReply = async (enquiryId: string) => {
    if (!replySubject.trim() || !replyMessage.trim()) {
      setReplyError('Please fill in the subject and message.');
      return;
    }
    setSendingReply(true);
    setReplyError('');
    const res = await fetch('/api/admin/enquiries/reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enquiryId, subject: replySubject, message: replyMessage }),
    }).catch(() => null);
    setSendingReply(false);
    if (!res || !res.ok) {
      const { error } = res ? await res.json().catch(() => ({ error: 'Unknown error' })) : { error: 'Could not reach the server. The reply was not sent.' };
      setReplyError(error || 'Failed to send.');
      return;
    }
    const { warning } = await res.json().catch(() => ({ warning: undefined }));
    setReplyingTo(null);
    setReplySent(enquiryId);
    if (warning) {
      // The email went out but the status didn't save — don't show "replied".
      toast(warning, 'error');
      return;
    }
    setEnquiries(prev => prev.map(e => e.id === enquiryId ? { ...e, status: 'replied' } : e));
    refreshCounts();
  };

  const fetchEnquiries = useCallback(async () => {
    // Page through with .range(): a plain select stops at 1000 rows.
    const all: Enquiry[] = [];
    const PAGE = 1000;
    let failed = '';
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabaseAuth.from('enquiries').select('*')
        .order('created_at', { ascending: false }).order('id').range(from, from + PAGE - 1);
      if (error) { failed = error.message; break; }
      all.push(...((data || []) as Enquiry[]));
      if (!data || data.length < PAGE) break;
    }
    setEnquiries(all);
    setLoadError(failed ? `Could not load enquiries: ${failed}` : '');
    setLoading(false);
  }, []);

  useEffect(() => {
    getSession().then(s => {
      if (!s) { router.push('/admin/login'); return; }
      fetchEnquiries();
    });
  }, [router, fetchEnquiries]);

  // Every status button goes through here. The list only changes once the
  // database confirms a row was updated — an RLS refusal comes back as "no
  // rows" rather than an error, so check both.
  const setStatus = async (id: string, status: string): Promise<boolean> => {
    let failed = '';
    try {
      const { data, error } = await supabaseAuth.from('enquiries').update({ status }).eq('id', id).select('id');
      if (error) failed = error.message;
      else if (!data || data.length === 0) failed = 'the change was not accepted (you may have been signed out)';
    } catch {
      failed = 'could not reach the server';
    }
    if (failed) {
      toast(`Could not mark as ${status}: ${failed}`, 'error');
      return false;
    }
    setEnquiries(prev => prev.map(e => e.id === id ? { ...e, status } : e));
    // Keep the unread badge in the menu in step.
    refreshCounts();
    return true;
  };

  const openPanel = (id: string, viaKeyboard: boolean) => {
    if (id !== panelId) { setReplyingTo(null); setReplySent(null); }
    setPanelInstant(viaKeyboard);
    setPanelId(id);
    setPanelOpen(true);
  };
  const closePanel = (viaKeyboard: boolean) => {
    setPanelInstant(viaKeyboard);
    setPanelOpen(false);
  };

  const archiveEnquiry = async (id: string) => {
    if (await setStatus(id, 'archived')) closePanel(false);
  };

  // Newsletter sign-ups are not messages: they live under Subscribers.
  const messages = enquiries.filter(e => e.type !== 'newsletter');
  const signups = enquiries.filter(e => e.type === 'newsletter');
  // One row per address. Rows arrive newest first, so a repeat sign-up is
  // overwritten by the earlier one: the date shown is when they first joined.
  const subscribers = [...new Map(
    signups.map(e => [(e.email || '').trim().toLowerCase(), e] as const),
  ).values()].filter(e => (e.email || '').trim());

  const inFilter = (e: Enquiry, f: Filter) =>
    f === 'archived' ? e.status === 'archived'
      : e.status !== 'archived' && (f === 'all' || kindOf(e.type) === f);

  const searchLower = search.trim().toLowerCase();
  const filtered = messages.filter(e => {
    if (!inFilter(e, filter)) return false;
    if (unreadOnly && e.status !== 'unread') return false;
    if (searchLower) {
      const fullName = `${e.first_name} ${e.last_name}`.toLowerCase();
      if (!fullName.includes(searchLower) && !(e.email || '').toLowerCase().includes(searchLower)) return false;
    }
    return true;
  });

  const unread = messages.filter(e => e.status === 'unread').length;
  const accepted = messages.filter(e => e.status === 'accepted').length;

  const go = (params: { view?: string; status?: string }) => {
    const q = new URLSearchParams();
    if (params.view) q.set('view', params.view);
    if (params.status) q.set('status', params.status);
    const qs = q.toString();
    router.replace(qs ? `/admin/enquiries?${qs}` : '/admin/enquiries', { scroll: false });
  };

  const panelEnquiry = messages.find(e => e.id === panelId) ?? null;

  return (
    <div className="adm-page">
      <PageHeader
        title="Enquiries"
        subtitle={loading ? undefined : [
          unread > 0 ? `${unread} unread ${plural(unread, 'message', 'messages')}` : 'No unread messages',
          accepted > 0 ? `${accepted} accepted ${plural(accepted, 'order', 'orders')}` : '',
        ].filter(Boolean).join(' · ')}
      >
        {view === 'subscribers' && subscribers.length > 0 && (
          <a href="/api/admin/enquiries/subscribers-export" className="adm-btn adm-btn--secondary">
            <Icon name="download" size={18} />
            Export CSV
          </a>
        )}
      </PageHeader>

      <div className="adm-chips" role="group" aria-label="What to show">
        <button type="button" className="adm-chip" aria-pressed={view === 'enquiries'} onClick={() => go({})}>
          Enquiries
          {!loading && <span className="adm-chip-count">{messages.filter(e => e.status !== 'archived').length}</span>}
        </button>
        <button type="button" className="adm-chip" aria-pressed={view === 'subscribers'} onClick={() => go({ view: 'subscribers' })}>
          Subscribers
          {!loading && <span className="adm-chip-count">{subscribers.length}</span>}
        </button>
      </div>

      {loadError && <Notice tone="error">{loadError}</Notice>}

      {view === 'subscribers' ? (
        <div className="adm-table-wrap">
          {loading ? <SkeletonRows rows={6} /> : subscribers.length === 0 ? (
            <EmptyState title="No subscribers yet">People who sign up to the newsletter on the site appear here.</EmptyState>
          ) : (
            <table className="adm-table adm-table--static adm-table--stack">
              <thead>
                <tr><th>Email</th><th style={{ width: '200px' }}>Signed up</th></tr>
              </thead>
              <tbody>
                {subscribers.map(s => (
                  <tr key={s.id}>
                    <td className="adm-td-main"><span className="adm-wrap">{s.email}</span></td>
                    <td data-label="Signed up" className="adm-num">
                      {new Date(s.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <>
          <div className="adm-chips" role="group" aria-label="Filter enquiries">
            {FILTERS.map(f => (
              <button key={f.key} type="button" className="adm-chip" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                {f.label}
                {!loading && <span className="adm-chip-count">{messages.filter(e => inFilter(e, f.key)).length}</span>}
              </button>
            ))}
          </div>

          <div className="adm-toolbar">
            <div className="adm-search">
              <input
                type="search"
                className="adm-input"
                placeholder="Search by name or email"
                aria-label="Search enquiries by name or email"
                value={search}
                onChange={e => setSearch(e.target.value)}
                enterKeyHint="search"
              />
            </div>
            <button type="button" className="adm-chip" aria-pressed={unreadOnly} onClick={() => go(unreadOnly ? {} : { status: 'unread' })}>
              Unread only
              {!loading && <span className="adm-chip-count">{unread}</span>}
            </button>
          </div>

          <div className="adm-table-wrap">
            {loading ? <SkeletonRows rows={6} /> : filtered.length === 0 ? (
              messages.length === 0 ? (
                <EmptyState title="No enquiries yet">Messages from the contact and custom order forms will appear here.</EmptyState>
              ) : unreadOnly && !searchLower && filter === 'all' ? (
                <EmptyState
                  title="All caught up"
                  action={<button type="button" className="adm-btn adm-btn--secondary" onClick={() => go({})}>Show all enquiries</button>}
                >
                  There are no unread messages.
                </EmptyState>
              ) : (
                <EmptyState
                  title="No enquiries match"
                  action={<button type="button" className="adm-btn adm-btn--secondary" onClick={() => { setSearch(''); setFilter('all'); go({}); }}>Show all enquiries</button>}
                />
              )
            ) : (
              <table className="adm-table adm-enquiries">
                <thead>
                  <tr>
                    <th className="adm-col-from">From</th>
                    <th className="adm-col-subject">About</th>
                    <th className="adm-col-date">Date</th>
                    <th className="adm-col-status">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(enquiry => (
                    <tr
                      key={enquiry.id}
                      data-unread={enquiry.status === 'unread'}
                      data-open={panelOpen && panelId === enquiry.id}
                      data-dim={enquiry.status === 'archived'}
                      onClick={() => openPanel(enquiry.id, false)}
                    >
                      <td className="adm-col-from">
                        <button
                          type="button"
                          className="adm-rowlink adm-cell-main"
                          style={{ display: 'block', width: '100%' }}
                          title={nameOf(enquiry)}
                          aria-label={`Open enquiry from ${nameOf(enquiry)}`}
                          onClick={e => { e.stopPropagation(); openPanel(enquiry.id, e.detail === 0); }}
                        >
                          <bdi>{nameOf(enquiry)}</bdi>
                        </button>
                        <span className="adm-cell-sub" title={enquiry.email}>{enquiry.email}</span>
                      </td>
                      <td className="adm-col-subject">
                        <span className="adm-cell-sub">
                          <span className="adm-tag" style={{ marginRight: '0.5rem' }}>{typeInfo(enquiry.type).label}</span>
                          {enquiry.subject || enquiry.occasion || enquiry.message?.slice(0, 80)}
                        </span>
                      </td>
                      <td className="adm-col-date adm-num">{shortDate(enquiry.created_at)}</td>
                      <td className="adm-col-status"><StatusPill status={enquiry.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      <SlideOver
        open={panelOpen && !!panelEnquiry}
        instant={panelInstant}
        contentKey={panelId}
        onClose={closePanel}
        title={panelEnquiry ? nameOf(panelEnquiry) : 'Enquiry'}
        footer={panelEnquiry && replyingTo !== panelEnquiry.id && (
          <>
            <button type="button" className="adm-btn adm-btn--primary" style={{ flex: '1 1 160px' }} onClick={() => openReply(panelEnquiry)}>Reply</button>
            {panelEnquiry.status !== 'archived' && (
              <button type="button" className="adm-btn adm-btn--secondary" onClick={() => archiveEnquiry(panelEnquiry.id)}>Archive</button>
            )}
          </>
        )}
      >
        {panelEnquiry && (() => {
          const enquiry = panelEnquiry;
          // Shown for any enquiry that carries measurements (custom and
          // made-to-order), with the unit its form collects.
          const unit = typeInfo(enquiry.type).unit;
          const measurements = enquiry.measurements && typeof enquiry.measurements === 'object'
            ? Object.entries(enquiry.measurements).filter(([, v]) => typeof v === 'string' || typeof v === 'number').filter(([, v]) => String(v).trim())
            : [];
          const showMeasurements = !!unit && measurements.length > 0;
          return (
            <>
              <section className="adm-panel-section">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                  <StatusPill status={enquiry.status} />
                  <span className="adm-tag">{typeInfo(enquiry.type).label}</span>
                  <span className="adm-help" style={{ marginLeft: 'auto' }}>{longDate(enquiry.created_at)}</span>
                </div>
                {enquiry.email && (
                  <p className="adm-wrap"><a href={`mailto:${encodeURIComponent(enquiry.email)}`} className="adm-link">{enquiry.email}</a></p>
                )}
                {enquiry.phone && <p className="adm-wrap">Phone: {enquiry.phone}</p>}
              </section>

              <section className="adm-panel-section">
                {enquiry.subject && <div className="adm-kv"><span>Subject</span><span className="adm-wrap" style={{ flexShrink: 1 }}>{enquiry.subject}</span></div>}
                {enquiry.occasion && <div className="adm-kv"><span>{enquiry.type === 'made-to-order' ? 'Size' : 'Occasion'}</span><span className="adm-wrap" style={{ flexShrink: 1 }}>{enquiry.occasion}</span></div>}
                {enquiry.budget && <div className="adm-kv"><span>Budget</span><span className="adm-wrap" style={{ flexShrink: 1 }}>{enquiry.budget}</span></div>}
                <p className="adm-label" style={{ marginTop: '0.75rem' }}>Message</p>
                <p className="adm-message">{enquiry.message || 'No message was written.'}</p>
              </section>

              {showMeasurements && (
                <section className="adm-panel-section">
                  <p className="adm-label">Measurements ({unit === 'in' ? 'inches' : 'cm'})</p>
                  <dl className="adm-measures">
                    {measurements.map(([key, value]) => (
                      <div key={key}>
                        <dt>{key}</dt>
                        <dd>{String(value)} {unit}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}

              {/* In-admin reply */}
              {replyingTo === enquiry.id ? (
                <section className="adm-panel-section">
                  <p className="adm-label">Reply to {enquiry.email}</p>
                  <label className="adm-field" style={{ marginBottom: '0.5rem' }}>
                    <span className="sr-only">Subject</span>
                    <input className="adm-input" value={replySubject} onChange={e => setReplySubject(e.target.value)} placeholder="Subject" />
                  </label>
                  <label className="adm-field">
                    <span className="sr-only">Your reply</span>
                    <textarea className="adm-textarea" style={{ minHeight: '160px' }} value={replyMessage} onChange={e => setReplyMessage(e.target.value)} placeholder="Write your reply…" />
                  </label>
                  {replyError && <p role="alert" className="adm-bad" style={{ marginTop: '0.5rem' }}>{replyError}</p>}
                  <div className="adm-row-actions" style={{ marginTop: '0.75rem' }}>
                    <button type="button" className="adm-btn adm-btn--primary" onClick={() => sendReply(enquiry.id)} disabled={sendingReply}>
                      {sendingReply ? 'Sending…' : 'Send reply'}
                    </button>
                    <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setReplyingTo(null)}>Cancel</button>
                  </div>
                </section>
              ) : replySent === enquiry.id ? (
                <p role="status" className="adm-good" style={{ marginBottom: '1.5rem' }}>Reply sent.</p>
              ) : null}

              <section className="adm-panel-section">
                <p className="adm-label">Change status</p>
                <div className="adm-row-actions">
                  {/* Mark as read — only shown when status is unread */}
                  {enquiry.status === 'unread' && (
                    <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setStatus(enquiry.id, 'read')}>Mark as read</button>
                  )}
                  {/* Mark as unread — shown when read, replied, or accepted */}
                  {(enquiry.status === 'read' || enquiry.status === 'replied' || enquiry.status === 'accepted') && (
                    <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setStatus(enquiry.id, 'unread')}>Mark as unread</button>
                  )}
                  {enquiry.status !== 'accepted' && enquiry.status !== 'archived' && (
                    <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setStatus(enquiry.id, 'accepted')}>Accept</button>
                  )}
                  {enquiry.status !== 'replied' && enquiry.status !== 'accepted' && enquiry.status !== 'archived' && (
                    <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setStatus(enquiry.id, 'replied')}>Mark as replied</button>
                  )}
                  {enquiry.status === 'archived' && <p className="adm-help">This enquiry is archived.</p>}
                </div>
              </section>
            </>
          );
        })()}
      </SlideOver>
    </div>
  );
}
