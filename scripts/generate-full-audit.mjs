// Preserve every list item from the supplied specification. Evidence is kept
// separately so this generator cannot silently promote unverified features.
import {readFile,writeFile} from 'node:fs/promises'
const source=await readFile('docs/full-feature-request.md','utf8')
const evidence=JSON.parse(await readFile('docs/full-feature-evidence.json','utf8'))
const rows=[];let section='1',heading='',index=0
for(const [line,text] of source.split(/\r?\n/).entries()){
 const title=text.match(/^#{2,3}\s+(\d+(?:\.\d+)?)\.?\s+(.+)/)
 if(title){section=title[1];heading=title[2];index=0;continue}
 const item=text.match(/^(?:-\s+|\d+\.\s+)(.+)/) || text.match(/^((?:Do not|Ensure|Prevent|Preserve|Use |Verify |Implement |Audit |Inspect |Test |Run |Write |Maintain |Create |Provide |Clearly |Pull |Resolve |Determine |Reuse |Avoid |Separate |Distinguish |Define |Improve |Begin by|Make it practical|For requirements|If |Every visible|Every task|Users must|The user must|Contacts must|A feature is not|Mock tests).+)/)
 if(!item)continue
 const id=`R${section}-${String(++index).padStart(3,'0')}`
 const group=evidence.groups[section] || evidence.groups[section.split('.')[0]] || evidence.groups[section.split('.')[0]+'.1']
 if(!group)throw Error('Missing evidence group '+section)
 const override=evidence.overrides?.find(rule=>(!rule.section || rule.section===section) && new RegExp(rule.pattern,'i').test(item[1]))
 rows.push({id,section,heading,requirement:item[1],sourceLine:line+1,...group,...override?.values})
}
const statuses=['IMPLEMENTED_AND_VERIFIED','IMPLEMENTED_BUT_UNVERIFIED','PARTIALLY_IMPLEMENTED','IMPLEMENTED_BUT_BROKEN','NOT_IMPLEMENTED','BLOCKED_BY_EXTERNAL_DEPENDENCY']
for(const row of rows)if(!statuses.includes(row.initialStatus)||!statuses.includes(row.finalStatus))throw Error('Invalid status '+row.id)
const esc=value=>String(value??'').replaceAll('|','\\|').replaceAll('\n',' ')
const counts=field=>Object.fromEntries(statuses.map(status=>[status,rows.filter(row=>row[field]===status).length]))
await writeFile('docs/full-feature-requirements.json',JSON.stringify({auditedAt:evidence.auditedAt,baseline:evidence.baseline,counts:{total:rows.length,initial:counts('initialStatus'),final:counts('finalStatus')},requirements:rows},null,2)+'\n')
let report=await readFile('docs/full-feature-release-notes.md','utf8')
report+=`\n## Complete requirements matrix\n\n${rows.length} source list items and explicit directives are individually indexed below. This count includes operational, reporting and acceptance obligations as well as product features; it is not a count of independently shipped features. The source is [the supplied request](full-feature-request.md). Other paragraph-level context applies to every row and is addressed in the release notes. Exact machine-readable fields, initial/final status, issue/change, code, test evidence, staging, production and limitations are in [the JSON matrix](full-feature-requirements.json).\n\n`
report+='| Requirement | Feature / obligation | Initial status | Final status | Code / endpoint | Evidence and limitation | Manual QA |\n| --- | --- | --- | --- | --- | --- | --- |\n'
for(const row of rows)report+=`| ${row.id} | ${esc(row.requirement)} | ${row.initialStatus} | ${row.finalStatus} | ${esc(row.code)} | ${esc(row.tests)}; ${esc(row.limitation)} | ${esc(row.qa)} |\n`
await writeFile('docs/full-feature-audit-and-release.md',report)
console.log(JSON.stringify({requirements:rows.length,initial:counts('initialStatus'),final:counts('finalStatus')}))
