import FilterDisclosure from './FilterDisclosure'
import BoundedSelect from './BoundedSelect'
import LinkedRecordSelect from './LinkedRecordSelect'
import BusinessSelect from './BusinessSelect'
import DocumentColumns from './DocumentColumns'
import { documentColumns, reportColumnDefaults } from '../lib/documentColumns'
import { downloadTable } from '../lib/tableExport'
import { reportWeekPeriod } from '../lib/reportPeriod'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Camera, ChevronLeft, Download, FileText, Plus, Printer, Trash2, X } from 'lucide-react'
import { getCurrentUser, uploadFile } from '../lib/backend'
import type { InspectionItem, InspectionReport, InspectionSection, ReportLayout, Workspace } from '../types'
import type { AreaPermissions } from '../lib/permissions'
import { Chip, EmptyState, Field, Modal, StoredImage, confirmDelete, dateLabel, nowIso, uid } from './common'

import DeleteButton from './RecordDelete'
import ReportHistory from './ReportHistory'
import { SaveButton } from './WorkspaceSave'

const reportStatuses = ['פתוח', 'לא תקין', 'בוצע חלקית', 'לא בוצע', 'תקין', 'בוצע', 'סגור']
const isClosed = (status: string) => ['תקין', 'בוצע', 'סגור'].includes(status)

export default function ReportsPage({ workspace, setWorkspace, orgId, projectId, onProject, onSelectReport, startCreating = false, canEdit = true, permissions, canUploadFiles = canEdit, initialReportId, focusItemId }: { workspace: Workspace; setWorkspace: React.Dispatch<React.SetStateAction<Workspace>>; orgId: string; projectId?: string; onProject?: (id: string) => void; onSelectReport?: (id: string | null) => void; startCreating?: boolean; canEdit?: boolean; permissions?: AreaPermissions; canUploadFiles?: boolean; initialReportId?: string | null; focusItemId?: string | null }) {
  const reportPermissions: AreaPermissions = permissions || { view: true, create: canEdit, edit: canEdit, status: canEdit, delete: canEdit }
  const canCreate = reportPermissions.create
  const [editingId, setEditingId] = useState<string | null>(null)
  const [creating, setCreating] = useState(startCreating && canCreate)
  const [currentEmail, setCurrentEmail] = useState('')
  const [currentName, setCurrentName] = useState('')
  const [search, setSearch] = useState('')
  const [projectFilter, setProjectFilter] = useState('הכל')
  const [inspectorFilter, setInspectorFilter] = useState('הכל')
  const [stateFilter, setStateFilter] = useState('הכל')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const baseReports = workspace.reports.filter((report) => !projectId || report.projectId === projectId)
  const inspectors = useMemo(() => [...new Set(baseReports.map((report) => report.inspector).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'he')), [baseReports])
  const reports = useMemo(() => baseReports.filter((report) => {
    const project = workspace.projects.find((item) => item.id === report.projectId)
    const items = report.sections.flatMap((section) => section.items)
    const open = items.some((item) => !isClosed(item.status))
    const q = search.trim().toLowerCase()
    if (q && !`${report.title} ${report.siteAddress} ${report.inspector} ${project?.name || ''}`.toLowerCase().includes(q)) return false
    if (!projectId && projectFilter !== 'הכל' && report.projectId !== projectFilter) return false
    if (inspectorFilter !== 'הכל' && report.inspector !== inspectorFilter) return false
    if (stateFilter === 'פתוחים' && !open) return false
    if (stateFilter === 'סגורים' && open) return false
    if (dateFrom && report.inspectionDate < dateFrom) return false
    if (dateTo && report.inspectionDate > dateTo) return false
    return true
  }).sort((a, b) => b.inspectionDate.localeCompare(a.inspectionDate)), [baseReports, workspace.projects, search, projectId, projectFilter, inspectorFilter, stateFilter, dateFrom, dateTo])
  const editing = workspace.reports.find((report) => report.id === editingId)

  useEffect(() => {
    let active = true
    void getCurrentUser().then((current) => { if (active) { setCurrentEmail(current?.email || ''); setCurrentName(String(current?.user_metadata?.full_name || current?.user_metadata?.name || '')) } }).catch(() => undefined)
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (initialReportId) setEditingId(initialReportId)
  }, [initialReportId])

  const currentInspector = workspace.team.find((member) => member.email.toLowerCase() === currentEmail.toLowerCase())?.name || currentName || workspace.settings.defaultInspector || currentEmail

  const createReport = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const selectedProjectId = projectId || String(data.get('projectId') || '')
    if (!selectedProjectId) return
    const project = workspace.projects.find((item) => item.id === selectedProjectId)
    const selectedTemplate = String(data.get('templateId') || '') || project?.reportTemplateId
    const template = workspace.reportTemplates.find((item) => item.id === selectedTemplate) || workspace.reportTemplates[0]
    const report: InspectionReport = {
      id: uid('report'),
      projectId: selectedProjectId,
      title: String(data.get('title') || `דוח פיקוח ${project?.name || ''}`),
      siteAddress: project?.address || '',
      inspectionDate: String(data.get('inspectionDate') || new Date().toISOString().slice(0, 10)),
      updatedAt: nowIso(),
      inspector: String(data.get('inspector') || currentInspector),
      layout: template?.layout || 'table',
      columns: template?.columns,
      sections: (template?.sectionTitles || ['בנייה']).map((title) => ({ id: uid('section'), title, items: [] })),
    }
    setWorkspace((current) => ({ ...current, reports: [...current.reports, report] }))
    setCreating(false)
    setEditingId(report.id)
    onSelectReport?.(report.id)
  }

  if (editing) return <ReportEditor workspace={workspace} setWorkspace={setWorkspace} report={editing} orgId={orgId} onBack={() => { setEditingId(null); onSelectReport?.(null) }} onProject={onProject} permissions={reportPermissions} canUploadFiles={canUploadFiles} focusItemId={focusItemId} />

  return <>
    {projectId && workspace.projects.find(project => project.id === projectId)?.reportTemplateIds?.length ? <p className="info-banner">סוגי דוחות לפרויקט: {workspace.reportTemplates.filter(template => workspace.projects.find(project => project.id === projectId)?.reportTemplateIds?.includes(template.id)).map(template => template.name).join(' · ')}</p> : null}
    <div className="list-filter-panel card report-filter-panel">
      <label className="list-filter-field filter-grow"><span>חיפוש</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="כותרת, כתובת, פרויקט או מפקח" /></label>
      <FilterDisclosure label={`מסננים נוספים (${[projectFilter !== 'הכל',inspectorFilter !== 'הכל',stateFilter !== 'הכל',!!dateFrom,!!dateTo].filter(Boolean).length})`} className="ui-list-filters" initiallyOpen><div className="ui-filter-grid">{!projectId && <label className="list-filter-field"><span>פרויקט</span><BoundedSelect aria-label="פרויקט" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}><option value="הכל">כל הפרויקטים</option>{workspace.projects.map((project) => <option key={project.id} value={project.id}>{project.name} — {project.address || 'כתובת חסרה'}</option>)}</BoundedSelect></label>}
      <label className="list-filter-field"><span>מפקח</span><select aria-label="מפקח" value={inspectorFilter} onChange={(e) => setInspectorFilter(e.target.value)}><option value="הכל">כל המפקחים</option>{inspectors.map((inspector) => <option key={inspector}>{inspector}</option>)}</select></label>
      <label className="list-filter-field"><span>מצב</span><select aria-label="מצב" value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}><option>הכל</option><option>פתוחים</option><option>סגורים</option></select></label>
      <label className="list-filter-field"><span>מתאריך</span><input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} /></label>
      <label className="list-filter-field"><span>עד תאריך</span><input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} /></label>
      <button type="button" className="secondary compact-filter-clear" onClick={() => { setSearch(''); setProjectFilter('הכל'); setInspectorFilter('הכל'); setStateFilter('הכל'); setDateFrom(''); setDateTo('') }}>ניקוי סינון</button>
      </div></FilterDisclosure><span className="filter-count">{reports.length} מתוך {baseReports.length} דוחות</span>
      {canCreate && <button type="button" className="primary" onClick={() => setCreating(true)}><Plus /> דוח חדש</button>}
    </div>
    <section className="card">
      <div className="card-head"><h2>דוחות</h2></div>
      <div className="report-list">{reports.map((report) => {
        const items = report.sections.flatMap((section) => section.items)
        const open = items.filter((item) => !isClosed(item.status)).length
        const project = workspace.projects.find((item) => item.id === report.projectId)
        return <div className="linked-report-row" key={report.id}><button type="button" className="report-row" onClick={() => { setEditingId(report.id); onSelectReport?.(report.id) }}><span className="report-icon"><FileText /></span><div><strong>{report.title}</strong><small>{dateLabel(report.inspectionDate)} · {report.siteAddress || 'ללא כתובת'} · {items.length} סעיפים</small></div><Chip tone={open ? 'warn' : 'good'}>{open ? `${open} פתוחים` : 'הכול סגור'}</Chip><ChevronLeft /></button>{reportPermissions.delete && <DeleteButton label="מחיקת דוח" message={`למחוק את הדוח "${report.title}" וכל סעיפיו?`} onConfirm={() => setWorkspace((current) => ({ ...current, reports: current.reports.filter((item) => item.id !== report.id) }))} />}{project && onProject && <div className="context-links"><button type="button" onClick={() => onProject(project.id)}>פרויקט: {project.name}</button></div>}</div>
      })}{!reports.length && <EmptyState title="אין דוחות תואמים" text={baseReports.length ? 'שנו את הסינון כדי לראות דוחות נוספים.' : 'צרו דוח חדש.'} />}</div>
    </section>
    {canCreate && creating && <Modal title="דוח חדש" onClose={() => setCreating(false)}><form className="form-grid" onSubmit={createReport}>
      {!projectId && <Field label="פרויקט"><LinkedRecordSelect family="project" label="פרויקט" workspace={workspace} setWorkspace={setWorkspace} name="projectId" required emptyOption={{value:"",label:"בחירת פרויקט"}} /></Field>}
      <Field label="כותרת"><input name="title" placeholder="דוח פיקוח" /></Field>
      <Field label="תאריך"><input name="inspectionDate" type="date" defaultValue={new Date().toISOString().slice(0, 10)} /></Field>
      <Field label="מפקח"><input name="inspector" defaultValue={currentInspector} /></Field>
      <Field label="פורמט"><LinkedRecordSelect family="report_template" label="תבנית דוח" name="templateId" workspace={workspace} setWorkspace={setWorkspace} emptyOption={{value:"",label:"ברירת המחדל של הפרויקט"}} /></Field>
      <div className="form-actions"><button className="primary">יצירת דוח</button></div>
    </form></Modal>}
  </>
}

function ReportEditor({ workspace, setWorkspace, report, orgId, onBack, onProject, permissions, canUploadFiles, focusItemId }: { workspace: Workspace; setWorkspace: React.Dispatch<React.SetStateAction<Workspace>>; report: InspectionReport; orgId: string; onBack: () => void; onProject?: (id: string) => void; permissions: AreaPermissions; canUploadFiles: boolean; focusItemId?: string | null }) {
  const [templateName, setTemplateName] = useState('')
  const columnSettingsRef = useRef<HTMLDivElement>(null)
  const canUpdate = permissions.edit
  const canStatus = permissions.status || permissions.edit
  const canDelete = permissions.delete
  const [showPrevious, setShowPrevious] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  useEffect(() => {
    if (!focusItemId) return
    const timer = window.setTimeout(() => {
      document.querySelector<HTMLElement>(`[data-report-item-id="${CSS.escape(focusItemId)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [focusItemId, report.id])

  const unresolved = useMemo(() => workspace.reports.filter((item) => item.projectId === report.projectId && item.id !== report.id && item.inspectionDate <= report.inspectionDate).flatMap((oldReport) => oldReport.sections.flatMap((section) => section.items.filter((item) => !isClosed(item.status)).map((item) => ({ ...item, oldReport, sectionTitle: section.title })))).filter((item) => !report.sections.some((section) => section.items.some((current) => current.sourceReportId === item.oldReport.id && current.description === item.description))), [workspace.reports, report])

  const patchReport = (patch: Partial<InspectionReport>) => setWorkspace((current) => ({ ...current, reports: current.reports.map((item) => item.id === report.id ? { ...item, ...patch, updatedAt: nowIso() } : item) }))
  const patchSection = (sectionId: string, updater: (section: InspectionSection) => InspectionSection) => setWorkspace((current) => ({ ...current, reports: current.reports.map((item) => item.id === report.id ? { ...item, ...(canUpdate ? { updatedAt: nowIso() } : {}), sections: item.sections.map((section) => section.id === sectionId ? updater(section) : section) } : item) }))
  const patchItem = (sectionId: string, itemId: string, patch: Partial<InspectionItem>) => patchSection(sectionId, (section) => ({ ...section, items: section.items.map((item) => item.id === itemId ? { ...item, ...patch } : item) }))
  const addItem = (sectionId: string, source?: InspectionItem & { oldReport?: InspectionReport }) => patchSection(sectionId, (section) => ({ ...section, items: [...section.items, source ? { id: uid('issue'), description: source.description, status: 'פתוח', treatment: source.treatment, responsible: source.responsible, sourceReportId: source.oldReport?.id, sourceTaskId: source.sourceTaskId, sourceTaskStatus: source.sourceTaskStatus, dueDate: source.dueDate, photos: source.photos.map((photo) => ({ ...photo, id: uid('photo') })) } : { id: uid('issue'), description: '', status: 'פתוח', treatment: '', photos: [] }] }))

  const attachPhoto = async (sectionId: string, item: InspectionItem, file: File) => {
    if (!canUpdate || !canUploadFiles || uploadingPhoto) return
    setUploadingPhoto(true)
    setPhotoError('')
    try {
      const result = await uploadFile(orgId, report.projectId, file)
      const photo = { id: uid('photo'), url: result.url, storagePath: result.path || undefined, caption: '' }
      patchSection(sectionId, (section) => ({ ...section, items: section.items.map((current) => current.id === item.id ? { ...current, photos: [...current.photos, photo] } : current) }))
    } catch (error) { setPhotoError(error instanceof Error ? error.message : 'העלאת התמונה נכשלה. נסו שוב.') }
    finally { setUploadingPhoto(false) }
  }

  const exportCsv = () => {
    const columns = documentColumns(report.columns, reportColumnDefaults).filter(column => column.visible)
    const rows = report.sections.flatMap(section => section.items.map((item, index) => {
      const values: Record<string, string> = { number: String(index + 1), description: item.description + (item.sourceTaskId ? `\nמשימת מקור: ${item.sourceTaskId} · ${item.sourceTaskStatus || ''}` : ''), status: item.status, treatment: item.treatment, responsible: [item.responsible, item.dueDate].filter(Boolean).join(' · '), photos: item.photos.map(photo => photo.caption || 'תמונה').join(', ') }
      return [section.title, ...columns.map(column => values[column.key] || '')]
    }))
    downloadTable(report.title, ['קטגוריה', ...columns.map(column => column.label)], rows)
  }

  const print = async () => {
    setPhotoError('')
    const printable = document.querySelector<HTMLElement>(`[data-report-id="${CSS.escape(report.id)}"]`)
    if (!printable) return
    try {
      await document.fonts.ready
      await Promise.race([
        Promise.all(Array.from(printable.querySelectorAll('img')).map(image => image.decode())),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('התמונות עדיין נטענות. נסו שוב לפני ההדפסה.')), 10000)),
      ])
      document.body.dataset.printReport = report.id
      window.addEventListener('afterprint', () => { delete document.body.dataset.printReport }, { once: true })
      window.print()
    } catch { setPhotoError('לא ניתן להכין את תמונות הדוח להדפסה. בדקו את החיבור ונסו שוב.') }
  }

  const project = workspace.projects.find((item) => item.id === report.projectId)
  return <div className="report-editor">
    <p className="info-banner">תבנית עבודה ניתנת לעריכה. יש לקבל את אישור הלקוח לתבנית לפני הנפקה רשמית.</p>
    {canUpdate && <button type="button" className="secondary report-template-controls" onClick={() => { try { patchReport(reportWeekPeriod(report.inspectionDate)) } catch (e) { setPhotoError(e instanceof Error ? e.message : 'תאריך לא תקין') } }}>תקופת דיווח שבועית לפי תאריך הביקורת</button>}
    {permissions.create && <details className="card report-template-controls"><summary>שמירת מבנה כתבנית חוזרת</summary><form onSubmit={event => {
      event.preventDefault()
      const name = templateName.trim()
      if (!name || workspace.reportTemplates.some(template => template.name === name)) { setPhotoError('יש לבחור שם תבנית חדש.'); return }
      setWorkspace(current => ({ ...current, reportTemplates: [...current.reportTemplates, { id: uid('report-template'), name, layout: report.layout, sectionTitles: report.sections.map(section => section.title), columns: documentColumns(report.columns, reportColumnDefaults) }] }))
      setTemplateName(''); setPhotoError('')
    }}><p>יישמרו הפורמט, העמודות ושמות המקצועות בלבד, ללא ממצאים, תמונות או פרטי לקוחות.</p><label>שם התבנית<input required value={templateName} onChange={e => setTemplateName(e.target.value)} /></label><button type="submit" className="secondary">שמירת תבנית</button></form></details>}
    {photoError && <div className="error-banner" role="alert">{photoError}</div>}
    {uploadingPhoto && <div className="info-banner" role="status">מעלה תמונה...</div>}
    {project && onProject && <div className="context-links report-project-links"><span>פרויקט:</span><button type="button" onClick={() => onProject(project.id)}>{project.name}</button></div>}
    <div className="editor-top"><button type="button" className="secondary" onClick={onBack}><ArrowRight /> דוחות</button><div className="editor-actions">{(canUpdate || canStatus) && <SaveButton />}{canDelete && <DeleteButton label="מחיקת דוח" message={`למחוק את הדוח "${report.title}" וכל סעיפיו?`} onConfirm={() => setWorkspace((current) => ({ ...current, reports: current.reports.filter((item) => item.id !== report.id) }))} />}<select aria-label="פורמט הדוח" disabled={!canUpdate} value={report.layout} onChange={(e) => patchReport({ layout: e.target.value as ReportLayout })}><option value="table">טבלה</option><option value="cards">כרטיסים</option><option value="photo">תמונות</option></select><button type="button" className="secondary" onClick={() => setShowPrevious((value) => !value)}>פתוחים קודמים {unresolved.length ? `(${unresolved.length})` : ''}</button><button type="button" className="secondary" onClick={exportCsv}><Download /> CSV</button><button type="button" className="secondary" onClick={() => { const details=columnSettingsRef.current?.querySelector('details'); if(details) details.open=true; columnSettingsRef.current?.scrollIntoView({block:'center',behavior:'smooth'}) }}>בחירת עמודות ועיצוב</button><button type="button" className="primary" onClick={() => void print()}><Printer /> הדפסה / PDF</button></div></div>
    <div ref={columnSettingsRef}><DocumentColumns value={report.columns} defaults={reportColumnDefaults} disabled={!canUpdate} onChange={columns => patchReport({ columns })} /></div>
    <section className="card report-meta"><div><label>כותרת<input disabled={!canUpdate} value={report.title} onChange={(e) => patchReport({ title: e.target.value })} /></label><label>כתובת<input disabled={!canUpdate} value={report.siteAddress} onChange={(e) => patchReport({ siteAddress: e.target.value })} /></label><label>תאריך<input disabled={!canUpdate} type="date" value={report.inspectionDate} onChange={(e) => patchReport({ inspectionDate: e.target.value })} /></label><label>מפקח<input disabled={!canUpdate} value={report.inspector} onChange={(e) => patchReport({ inspector: e.target.value })} /></label></div></section>
    {showPrevious && <section className="card previous-issues"><div className="card-head"><h2>פתוחים מדוחות קודמים</h2></div><div className="previous-grid">{unresolved.map((item) => <article key={`${item.oldReport.id}-${item.id}`}><div><strong>{item.description}</strong><small>{item.oldReport.title} · {item.sectionTitle} · {item.status}</small></div>{canUpdate && <button type="button" className="secondary" onClick={() => { const target = report.sections.find((section) => section.title === item.sectionTitle) || report.sections[0]; if (target) addItem(target.id, item) }}>הוספה לדוח</button>}</article>)}{!unresolved.length && <div className="table-empty">אין פריטים פתוחים.</div>}</div></section>}
    <section className="card report-meta"><label>תחילת תקופת הדיווח<input type="date" disabled={!canUpdate} value={report.periodStart || ''} max={report.periodEnd || undefined} onChange={event => patchReport({ periodStart: event.target.value })} /></label><label>סיום תקופת הדיווח<input type="date" disabled={!canUpdate} min={report.periodStart || undefined} value={report.periodEnd || ''} onChange={event => patchReport({ periodEnd: event.target.value })} /></label><label>סיכום והערות<textarea rows={3} disabled={!canUpdate} value={report.notes || ''} onChange={event => patchReport({ notes: event.target.value })} /></label></section>
    <div className="inspection-sections">{report.sections.map((section, sectionIndex) => <section className="card inspection-section" key={section.id}><div className="card-head"><div className="section-title-edit"><span>{sectionIndex + 1}</span><input aria-label={`שם קטגוריה ${sectionIndex + 1}`} disabled={!canUpdate} value={section.title} onChange={(e) => patchSection(section.id, (current) => ({ ...current, title: e.target.value }))} /></div><div>{canUpdate && <button type="button" className="secondary" onClick={() => addItem(section.id)}><Plus /> סעיף</button>}{canUpdate && canDelete && <button type="button" className="icon-btn danger" aria-label={`מחיקת קטגוריה ${section.title}`} onClick={() => { if (confirmDelete(`הקטגוריה "${section.title}"`)) patchReport({ sections: report.sections.filter((item) => item.id !== section.id) }) }}><Trash2 /></button>}</div></div><div className="inspection-item-list">{section.items.map((item, index) => <article className={`inspection-item ${focusItemId === item.id ? 'focused-report-item' : ''}`} data-report-item-id={item.id} key={item.id}><div className="issue-number">{index + 1}</div><div className="issue-main"><label>תיאור<textarea rows={3} disabled={!canUpdate} value={item.description} onChange={(e) => patchItem(section.id, item.id, { description: e.target.value })} /></label><div className="issue-fields"><label>סטטוס<BusinessSelect family="report_status" label="סטטוס סעיף בדוח" disabled={!canStatus} value={item.status} legacy={[...reportStatuses,...workspace.reports.flatMap(report => report.sections.flatMap(section => section.items.map(item => item.status)))]} onValueChange={value => patchItem(section.id,item.id,{status:value})} /></label><label>אחראי<input disabled={!canUpdate} value={item.responsible || ''} onChange={(e) => patchItem(section.id, item.id, { responsible: e.target.value })} /></label></div><label className="treatment-field">לטיפול / הערות<textarea disabled={!canUpdate} rows={3} value={item.treatment} onChange={(e) => patchItem(section.id, item.id, { treatment: e.target.value })} /></label>{item.sourceTaskId && <small>משימת מקור: <bdi>{item.sourceTaskTitle || workspace.tasks.find(task=>task.id===item.sourceTaskId)?.title || 'משימה מקושרת'}</bdi> · {item.sourceTaskStatus || ''}{!workspace.tasks.some(task => task.id === item.sourceTaskId) && ' · המשימה אינה זמינה; תוכן הדוח נשמר'}</small>}<div className="issue-actions">{canUpdate && canUploadFiles && <label className="secondary file-label"><Camera /> הוספת תמונה<input type="file" disabled={uploadingPhoto} accept="image/*" capture="environment" onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (file) void attachPhoto(section.id, item, file) }} /></label>}{canUpdate && canDelete && <button type="button" className="icon-btn danger" aria-label="מחיקת סעיף" onClick={() => { if (confirmDelete('הסעיף')) patchSection(section.id, (current) => ({ ...current, items: current.items.filter((currentItem) => currentItem.id !== item.id) })) }}><Trash2 /></button>}</div></div><div className="issue-photos">{item.photos.map((photo) => <figure key={photo.id}><StoredImage photo={photo} alt={photo.caption || item.description} /><input aria-label="כיתוב תמונה" disabled={!canUpdate} value={photo.caption || ''} onChange={(e) => patchItem(section.id, item.id, { photos: item.photos.map((current) => current.id === photo.id ? { ...current, caption: e.target.value } : current) })} placeholder="כיתוב" />{canUpdate && canDelete && <button type="button" aria-label="מחיקת תמונה" onClick={() => { if (confirmDelete('התמונה')) patchItem(section.id, item.id, { photos: item.photos.filter((current) => current.id !== photo.id) }) }}><X /></button>}</figure>)}</div></article>)}{!section.items.length && <div className="table-empty">אין סעיפים.</div>}</div></section>)}
      {canUpdate && <button type="button" className="add-section secondary" onClick={() => patchReport({ sections: [...report.sections, { id: uid('section'), title: 'קטגוריה חדשה', items: [] }] })}><Plus /> קטגוריה</button>}
    </div>
    <ReportHistory orgId={orgId} reportId={report.id} canCapture={canUpdate} />
    <PrintableReport report={report} projectName={project?.name || ''} settings={workspace.settings} />
  </div>
}

export function PrintableReport({ report, projectName, settings }: { report: InspectionReport; projectName: string; settings: Workspace['settings'] }) {
  const columns = documentColumns(report.columns, reportColumnDefaults).filter(column => column.visible)
  const field = (key: string, item: InspectionItem, index: number) => {
    if (key === 'number') return index + 1
    if (key === 'description') return <>{item.description}{item.sourceTaskId && <small className="print-source">משימת מקור: <bdi>{item.sourceTaskTitle || 'משימה מקושרת'}</bdi> · {item.sourceTaskStatus}</small>}</>
    if (key === 'status') return <span className={`print-status ${isClosed(item.status) ? 'closed' : 'open'}`}>{item.status}</span>
    if (key === 'treatment') return item.treatment
    if (key === 'responsible') return <>{item.responsible}<br />{item.dueDate && dateLabel(item.dueDate)}</>
    return <div className="print-photos">{item.photos.map(photo => <figure key={photo.id}><StoredImage photo={photo} alt={photo.caption || ''} />{photo.caption && <figcaption>{photo.caption}</figcaption>}</figure>)}</div>
  }
  return <div className={`print-report layout-${report.layout}`} data-report-id={report.id}>
    <header className="print-header"><div className="print-brand"><img className="print-logo-image" src="/ram-engineering-logo.png" alt="ראם הנדסה" /><div><strong>{settings.organizationName}</strong><span>ניהול ופיקוח פרויקטים</span></div></div><div className="print-title"><h1>{report.title}</h1><p>{projectName}</p></div><div className="print-meta"><span><b>כתובת האתר:</b> {report.siteAddress || '—'}</span><span><b>תאריך עדכון:</b> {dateLabel(report.inspectionDate)}</span><span><b>מפקח:</b> {report.inspector}</span></div></header>
    {(report.periodStart || report.periodEnd) && <p className="print-period">תקופת דיווח: {dateLabel(report.periodStart)} — {dateLabel(report.periodEnd)}</p>}
    <main>{report.sections.filter(section => section.items.length > 0).map((section, sectionIndex) => <section className="print-section" key={section.id}><h2>{sectionIndex + 1}. {section.title}</h2>{report.layout === 'table' ? <table><thead><tr>{columns.map(column => <th key={column.key} data-column={column.key}>{column.label}</th>)}</tr></thead><tbody>{section.items.map((item, index) => <tr key={item.id}>{columns.map(column => <td key={column.key} data-column={column.key}>{field(column.key, item, index)}</td>)}</tr>)}</tbody></table> : <div className="print-card-grid">{section.items.map((item, index) => <article key={item.id}>{columns.map(column => <div className={`print-card-field field-${column.key}`} key={column.key}><b>{column.label}</b><div>{field(column.key, item, index)}</div></div>)}</article>)}</div>}</section>)}</main>
    {report.notes && <section className="print-summary"><h2>סיכום והערות</h2><p>{report.notes}</p></section>}<footer className="print-footer">{settings.email && <span>{settings.email}</span>}{settings.secondaryEmail && <span>{settings.secondaryEmail}</span>}{settings.phone && <span>{settings.phone}</span>}{settings.website && <span>{settings.website.replace(/^https?:\/\//, '')}</span>}</footer>
  </div>
}
