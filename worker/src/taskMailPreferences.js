import { taskMailDefaultSelection } from '../../shared/taskMailPreferences.js'

export async function handleTaskMailPreferences(request, env, config, { requireUser, parseBody, apiJson }) {
  const user = await requireUser(request, env, config)
  const key = 'task-mail-fields:' + user.id
  if (request.method === 'PUT') {
    const body = await parseBody(request)
    const fieldIds = taskMailDefaultSelection(body?.fieldIds)
    if (!fieldIds) return apiJson(request, { error: 'בחירת שדות לא תקינה' }, 400)
    await env.CONFIG.put(key, JSON.stringify(fieldIds))
    return apiJson(request, { fieldIds })
  }
  return apiJson(request, { fieldIds: taskMailDefaultSelection(await env.CONFIG.get(key, 'json')) })
}
