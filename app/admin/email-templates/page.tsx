'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { getSession } from '../../../lib/supabase-admin';
import { PageHeader, EmptyState, Notice, SkeletonRows } from '../../../components/admin/ui';
import Icon from '../../../components/admin/icons';

type Template = {
  id: string;
  name: string;
  subject: string;
  body: string;
  variables: string[];
  updated_at: string;
};

export default function EmailTemplatesPage() {
  const router = useRouter();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [selected, setSelected] = useState<Template | null>(null);
  const [form, setForm] = useState({ subject: '', body: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState('');
  const [showNewForm, setShowNewForm] = useState(false);
  const [newTemplate, setNewTemplate] = useState({ id: '', name: '', subject: '', body: '', variables: [] as string[] });
  const [newVariable, setNewVariable] = useState('');
  const [creating, setCreating] = useState(false);
  const [newError, setNewError] = useState('');
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const [systemTemplates, setSystemTemplates] = useState<string[]>([]);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [deleteError, setDeleteError] = useState('');

  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);

  // On a phone the editor sits below the list: bring it into view when a
  // template is opened. No smooth scroll; this is navigation.
  const showEditor = () => {
    requestAnimationFrame(() => {
      if (window.matchMedia('(max-width: 899.98px)').matches) {
        editorRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    });
  };

  const fetchTemplates = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/email-templates');
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not load templates.');
      setTemplates(json.templates || []);
      setSystemTemplates(json.systemTemplates || []);
      setLoadError('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load templates.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    getSession().then(s => {
      if (!s) { router.push('/admin/login'); return; }
      fetchTemplates();
    });
  }, [router, fetchTemplates]);

  const confirmLeave = () => {
    if (hasUnsaved) {
      return window.confirm('You have unsaved changes. Leave anyway?');
    }
    return true;
  };

  const selectTemplate = (t: Template) => {
    if (!confirmLeave()) return;
    setSelected(t);
    setForm({ subject: t.subject, body: t.body });
    if (bodyRef.current) bodyRef.current.value = t.body;
    setSuccess('');
    setSaveError('');
    setHasUnsaved(false);
    showEditor();
  };

  const handleCreate = async () => {
    if (!newTemplate.id || !newTemplate.name || !newTemplate.subject || !newTemplate.body) {
      setNewError('All fields are required.');
      return;
    }
    setCreating(true);
    setNewError('');
    const res = await fetch('/api/admin/email-templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: newTemplate.id.toLowerCase().replace(/\s+/g, '-'),
        name: newTemplate.name,
        subject: newTemplate.subject,
        body: newTemplate.body,
        variables: newTemplate.variables,
      }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const json = res ? await res.json().catch(() => ({})) : {};
      setNewError(json.error || 'Could not create the template. Please try again.');
      setCreating(false);
      return;
    }
    await fetchTemplates();
    setShowNewForm(false);
    setNewTemplate({ id: '', name: '', subject: '', body: '', variables: [] });
    setNewVariable('');
    setCreating(false);
  };

  const handleSave = async () => {
    if (!selected) return;
    const currentBody = bodyRef.current ? bodyRef.current.value : form.body;
    setSaving(true);
    setSaveError('');
    const res = await fetch('/api/admin/email-templates', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: selected.id, subject: form.subject, body: currentBody }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const json = res ? await res.json().catch(() => ({})) : {};
      setSaveError(json.error || 'Could not save the template. Your changes are still here; please try again.');
      setSaving(false);
      return;
    }
    setTemplates(prev => prev.map(t => t.id === selected.id ? { ...t, subject: form.subject, body: currentBody } : t));
    setSelected(prev => prev ? { ...prev, subject: form.subject, body: currentBody } : null);
    setSaving(false);
    setSuccess('Template saved successfully.');
    setHasUnsaved(false);
    setTimeout(() => setSuccess(''), 3000);
  };

  const deleteTemplate = async (id: string) => {
    if (!window.confirm('Are you sure you want to delete this template? This cannot be undone.')) return;
    setDeleteError('');
    const res = await fetch('/api/admin/email-templates', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const json = res ? await res.json().catch(() => ({})) : {};
      setDeleteError(json.error || 'Could not delete the template.');
      return;
    }
    setTemplates(prev => prev.filter(t => t.id !== id));
    if (selected?.id === id) {
      setSelected(null);
      setForm({ subject: '', body: '' });
      setHasUnsaved(false);
    }
  };

  const addNewVariable = () => {
    const v = newVariable.trim();
    if (!v || newTemplate.variables.includes(v)) return;
    setNewTemplate(p => ({ ...p, variables: [...p.variables, v] }));
    setNewVariable('');
  };

  const removeNewVariable = (v: string) => {
    setNewTemplate(p => ({ ...p, variables: p.variables.filter(x => x !== v) }));
  };

  const editing = (t: Template) => selected?.id === t.id && !showNewForm;

  return (
    <div className="adm-page">
      <PageHeader
        title="Email templates"
        subtitle="Edit the emails sent to customers. Use the available variables to personalise each message."
      />

      {deleteError && (
        <Notice tone="error" action={<button type="button" className="adm-btn adm-btn--secondary" onClick={() => setDeleteError('')}>Dismiss</button>}>
          {deleteError}
        </Notice>
      )}

      {loading ? (
        <div className="adm-table-wrap"><SkeletonRows rows={4} /></div>
      ) : loadError ? (
        <Notice tone="error">{loadError}</Notice>
      ) : (
        <div className="adm-split">
          {/* Template list */}
          <div className="adm-side-list">
            {templates.map(t => (
              <div key={t.id} className="adm-side-item" data-current={editing(t)}>
                <button type="button" aria-current={editing(t) ? 'true' : undefined} onClick={() => { selectTemplate(t); setShowNewForm(false); }}>
                  <span className="adm-wrap" style={{ display: 'block' }}>{t.name}</span>
                  <span className="adm-help" style={{ display: 'block' }}>
                    {editing(t) ? 'Editing' : systemTemplates.includes(t.id) ? 'Sent by the shop automatically' : 'Your own template'}
                  </span>
                </button>
                {/* System templates run the shop's own emails and cannot be deleted. */}
                {!systemTemplates.includes(t.id) && (
                  <button type="button" className="adm-btn adm-btn--quiet adm-btn--icon44" aria-label={`Delete the template ${t.name}`} title="Delete template" onClick={() => deleteTemplate(t.id)}>
                    <span className="adm-bad" style={{ display: 'flex' }}><Icon name="close" /></span>
                  </button>
                )}
              </div>
            ))}

            <button
              type="button"
              className="adm-btn adm-btn--secondary adm-btn--block"
              aria-pressed={showNewForm}
              onClick={() => {
                if (!confirmLeave()) return;
                setShowNewForm(true);
                setSelected(null);
                setNewError('');
                setHasUnsaved(false);
                showEditor();
              }}
            >
              New template
            </button>
          </div>

          <div ref={editorRef} style={{ minWidth: 0, scrollMarginTop: '1rem' }}>
            {/* New template form */}
            {showNewForm ? (
              <section className="adm-card adm-card--pad" aria-labelledby="et-new">
                <h2 id="et-new" className="adm-section-title">New template</h2>

                <div style={{ display: 'grid', gap: '1rem', marginBottom: '1rem' }}>
                  <div>
                    <label className="adm-label" htmlFor="et-id">Template ID (no spaces, e.g. welcome-email)</label>
                    <input id="et-id" className="adm-input" autoCapitalize="none" autoCorrect="off" value={newTemplate.id} onChange={e => setNewTemplate(p => ({ ...p, id: e.target.value }))} placeholder="e.g. welcome-email" />
                  </div>
                  <div>
                    <label className="adm-label" htmlFor="et-name">Template name</label>
                    <input id="et-name" className="adm-input" value={newTemplate.name} onChange={e => setNewTemplate(p => ({ ...p, name: e.target.value }))} placeholder="e.g. Welcome Email" />
                  </div>
                  <div>
                    <label className="adm-label" htmlFor="et-new-subject">Subject line</label>
                    <input id="et-new-subject" className="adm-input" value={newTemplate.subject} onChange={e => setNewTemplate(p => ({ ...p, subject: e.target.value }))} placeholder="Email subject…" />
                  </div>
                  <div>
                    <label className="adm-label" htmlFor="et-new-body">Email body</label>
                    <textarea
                      id="et-new-body"
                      className="adm-textarea"
                      value={newTemplate.body}
                      onChange={e => setNewTemplate(p => ({ ...p, body: e.target.value }))}
                      rows={12}
                      style={{ lineHeight: 1.7 }}
                      placeholder="Write your email body here…"
                    />
                  </div>

                  {/* Variables */}
                  <div>
                    <label className="adm-label" htmlFor="et-var">Variables</label>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <input
                        id="et-var"
                        className="adm-input"
                        style={{ flex: 1, minWidth: 0 }}
                        autoCapitalize="none" autoCorrect="off"
                        value={newVariable}
                        onChange={e => setNewVariable(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addNewVariable(); } }}
                        placeholder="e.g. {{customer_name}}"
                      />
                      <button type="button" className="adm-btn adm-btn--secondary" onClick={addNewVariable}>Add</button>
                    </div>
                    {newTemplate.variables.length > 0 && (
                      <div className="adm-row-actions" style={{ marginTop: '0.5rem' }}>
                        {newTemplate.variables.map(v => (
                          <button key={v} type="button" className="adm-chip" onClick={() => removeNewVariable(v)} aria-label={`Remove the variable ${v}`}>
                            {v}
                            <Icon name="close" size={14} />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {newError && <p role="alert" className="adm-bad" style={{ marginBottom: '0.75rem' }}>{newError}</p>}

                <div className="adm-row-actions">
                  <button type="button" className="adm-btn adm-btn--primary" onClick={handleCreate} disabled={creating}>
                    {creating ? 'Creating…' : 'Create template'}
                  </button>
                  <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setShowNewForm(false)}>Cancel</button>
                </div>
              </section>
            ) : null}

            {/* Editor */}
            {!showNewForm && selected ? (
              <section className="adm-card adm-card--pad" aria-labelledby="et-edit">
                <h2 id="et-edit" className="adm-section-title adm-wrap">{selected.name}</h2>

                {/* Available variables */}
                <div style={{ marginBottom: '1rem', padding: '0.75rem', backgroundColor: 'var(--adm-bg)', border: '1px solid var(--adm-line)' }}>
                  <p className="adm-label">Available variables</p>
                  <div className="adm-row-actions">
                    {selected.variables.map(v => (
                      <button
                        key={v}
                        type="button"
                        className="adm-chip"
                        title="Insert at the cursor"
                        onClick={() => {
                          const el = bodyRef.current;
                          if (el) {
                            const start = el.selectionStart;
                            const end = el.selectionEnd;
                            const current = el.value;
                            const newBody = current.substring(0, start) + v + current.substring(end);
                            el.value = newBody;
                            el.selectionStart = el.selectionEnd = start + v.length;
                            el.focus();
                            setForm(prev => ({ ...prev, body: newBody }));
                            setHasUnsaved(true);
                          }
                        }}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                  <p className="adm-help" style={{ marginTop: '0.5rem' }}>
                    Press a variable to insert it where the cursor is in the body.
                  </p>
                </div>

                {/* Subject */}
                <div style={{ marginBottom: '1rem' }}>
                  <label className="adm-label" htmlFor="et-subject">Subject line</label>
                  <input
                    id="et-subject"
                    className="adm-input"
                    value={form.subject}
                    onChange={e => { setForm(prev => ({ ...prev, subject: e.target.value })); setHasUnsaved(true); }}
                    placeholder="Email subject…"
                  />
                </div>

                {/* Body — uncontrolled with ref to preserve cursor position */}
                <div style={{ marginBottom: '1rem' }}>
                  <label className="adm-label" htmlFor="body-textarea">Email body</label>
                  <textarea
                    id="body-textarea"
                    className="adm-textarea"
                    ref={bodyRef}
                    defaultValue={form.body}
                    onBlur={e => { setForm(prev => ({ ...prev, body: e.target.value })); }}
                    onChange={() => setHasUnsaved(true)}
                    rows={16}
                    style={{ lineHeight: 1.7 }}
                    placeholder="Write your email…"
                  />
                </div>

                {saveError && <p role="alert" className="adm-bad" style={{ marginBottom: '0.75rem' }}>{saveError}</p>}

                <div className="adm-row-actions">
                  <button type="button" className="adm-btn adm-btn--primary" onClick={handleSave} disabled={saving}>
                    {saving ? 'Saving…' : 'Save template'}
                  </button>
                  {success ? <span role="status" className="adm-good">{success}</span>
                    : hasUnsaved ? <span className="adm-help">You have changes that are not saved yet.</span> : null}
                </div>
              </section>
            ) : !showNewForm ? (
              <div className="adm-card">
                <EmptyState title="Select a template to edit">Choose one from the list, or create a new one.</EmptyState>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
