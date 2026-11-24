import type { Workspace } from '../types'

export const professionKey = (name: string) => name.normalize('NFKC').replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g, '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('he')
// Client-supplied November 24 list. This is an import source, not a closed enum.
export const clientProfessions = ['אדריכלות', 'קונסטרוקציה', 'אינסטלציה', 'חשמל', 'מיזוג אוויר', 'בטיחות אש', 'תקשורת ומתח נמוך', 'מעליות', 'מערכות חניה', 'אדריכלות נוף ופיתוח', 'עיצוב פנים', 'קרקע וביסוס', 'מדידות', 'איטום', 'אלומיניום', 'מסגרות', 'מיגון', 'נגישות', 'אקוסטיקה', 'בנייה ירוקה', 'הריסה', 'שלד', 'עבודות גמר', 'תיאום מערכות', 'פיקוח עליון', 'בטיחות באתר', 'בדיקות ובקרת איכות', 'ליקויים ותיקונים', 'רישוי והיתר בנייה', 'אישורי רשויות', 'טופס 4 ואכלוס', 'לוחות זמנים', 'מכרזים', 'הצעות מחיר', 'חוזים והתקשרויות', 'רכש ואספקות', 'חשבונות ותשלומים', 'חריגים ותוספות', 'שינויי דיירים', 'עדכוני דיירים', 'מסירות', 'בדק ואחריות']

export function addProfession(workspace: Workspace, name: string, projectId?: string, newId?: string): { workspace: Workspace; id: string } {
  const key = professionKey(name)
  if (!key || key.length > 120) throw new Error('יש להזין שם מקצוע באורך עד 120 תווים')
  const existing = workspace.categories.find(category => professionKey(category.name) === key)
  const id = existing?.id || newId || `profession-${crypto.randomUUID()}`
  return { id, workspace: { ...workspace, categories: existing ? workspace.categories : [...workspace.categories, { id, name: name.trim().replace(/\s+/g, ' ') }], projects: workspace.projects.map(project => project.id === projectId ? { ...project, categoryIds: [...new Set([...(project.categoryIds || []), id])] } : project) } }
}

export function importProfessions(workspace: Workspace, names = clientProfessions) {
  return names.reduce((current, name) => addProfession(current, name).workspace, workspace)
}
