// These are the only fields safe for automatic inclusion in a future draft.
export const taskMailDefaultIds = ['title', 'project', 'description', 'dueDate', 'dueTime']
export function taskMailDefaultSelection(value) {
  if (!Array.isArray(value) || value.length > taskMailDefaultIds.length ||
    value.some(id => !taskMailDefaultIds.includes(id))) return null
  return [...new Set(value)]
}
