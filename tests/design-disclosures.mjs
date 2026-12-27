// Existing workflow tests explicitly operate the redesigned disclosures before exercising the same fields.
export async function revealDesignControls(page) {
 await page.locator('.topbar').waitFor()
 const dialog=page.getByRole('dialog').last()
 // Direct task routes mount their editor asynchronously; never click behind that modal.
 if(/[#&]task=/.test(page.url()))await dialog.waitFor()
 if(await dialog.count()&&await dialog.isVisible()){
  for(const selector of ['.workflow-advanced:not([open])>summary','.ui-form-section:not([open])>summary']){
   const summary=dialog.locator(selector).first()
   if(await summary.count()&&await summary.isVisible())await summary.click()
  }
  return
 }
 for(const selector of ['.task-filter-disclosure:not(.task-full-table-disclosure):not([open])>summary','.task-full-table-disclosure:not([open])>summary','.project-advanced-filters:not([open])>summary','.ui-list-filters:not([open])>summary']){
  const summary=page.locator(selector).first()
  if(await summary.count()&&await summary.isVisible())await summary.click()
 }
 const columns=page.getByRole('button',{name:'כל העמודות בטבלה',exact:true})
 if(await columns.count()&&await columns.first().isVisible())await columns.first().click()
}
export async function revealTaskActions(row) {
 const trigger=row.locator('.action-menu-trigger')
 await trigger.scrollIntoViewIfNeeded();await trigger.click()
 const menu=row.page().getByRole('dialog',{name:'פעולות במשימה',exact:true});await menu.waitFor();return menu
}
export async function selectDesignTab(page,label) {
 const tab=page.getByRole('tab',{name:label,exact:true})
 if(await tab.count()&&await tab.first().isVisible()){await tab.first().click();return}
 const select=page.getByRole('combobox',{name:/^מעבר (בפרויקט|בהגדרות)$/})
 if(await select.count()&&await select.isVisible()){await select.selectOption({label});return}
 await tab.click()
}
