export class MissingStorageFileError extends Error {
  constructor() { super('קובץ המקור חסר באחסון. יש להעלות אותו מחדש.'); this.name = 'MissingStorageFileError' }
}

export function isMissingStorageFile(error: unknown) {
  if (error instanceof MissingStorageFileError) return true
  const source = error as { code?: string; message?: string } | null
  return ['NoSuchKey', 'NoSuchObject', 'not_found'].includes(source?.code || '')
    || /^(object not found|the resource was not found|the specified key does not exist)[.!]?$/i.test(source?.message || '')
}
