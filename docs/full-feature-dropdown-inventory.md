# Source selector inventory

Generated from src. 170 static control instances; mapped/rendered controls may produce multiple runtime selectors. This includes component wrappers and unreachable legacy exports. Source presence does not establish live functionality.

| Source | Scope | Control / label | Family | Classification |
| --- | --- | --- | --- | --- |
| src/App.tsx:725 | FinancialReports | BusinessSelect / סינון לפי סטטוס חיוב | quote_status | canonical read-only filter |
| src/App.tsx:726 | FinancialReports | select / לקוח |  | restricted existing-record/system selector; see per-surface exceptions |
| src/App.tsx:727 | FinancialReports | select / פרויקט |  | restricted existing-record/system selector; see per-surface exceptions |
| src/App.tsx:728 | FinancialReports | select / תשלום |  | restricted existing-record/system selector; see per-surface exceptions |
| src/App.tsx:729 | FinancialReports | select / תאריך לפי |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/BusinessRecordPicker.tsx:11 | BusinessRecordPicker | CreatableSelect / {label} |  | workspace option/record; explicit callback |
| src/components/BusinessSelect.tsx:41 | BusinessSelect | CreatableSelect /  |  | workspace option/record; explicit callback |
| src/components/CalendarFiles.tsx:186 | CalendarPage | select / פרויקט |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/CalendarFiles.tsx:187 | CalendarPage | select / סוג |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/CalendarFiles.tsx:188 | CalendarPage | select / תאריכי משימות ביומן |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/CalendarFiles.tsx:189 | CalendarPage | select / מקור אירוע |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/CalendarFiles.tsx:238 | CalendarPage | LinkedRecordSelect / פרויקט לאירוע | project | valid linked record workflow |
| src/components/CalendarFiles.tsx:263 | CalendarPage | LinkedRecordSelect / פרויקט | project | valid linked record workflow |
| src/components/CalendarFiles.tsx:264 | CalendarPage | LinkedRecordSelect / משימה | task | valid linked record workflow |
| src/components/CalendarFiles.tsx:359 | FilesPage | LinkedRecordSelect / שיוך קובץ לפרויקט | project | valid linked record workflow |
| src/components/CalendarFiles.tsx:359 | FilesPage | LinkedRecordSelect / שיוך קובץ למשימה | task | valid linked record workflow |
| src/components/CalendarFiles.tsx:363 | FilesPage | select / פרויקט |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/CalendarFiles.tsx:364 | FilesPage | select / משימה |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/CalendarFiles.tsx:365 | FilesPage | select / סינון קבצים לפי מקצוע |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/CalendarFiles.tsx:366 | FilesPage | select / סוג קובץ |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/CalendarFiles.tsx:373 | FilesPage | CategoryPicker /  |  | organization profession registry |
| src/components/CalendarFiles.tsx:373 | FilesPage | BusinessSelect / {`סטטוס תכנית ${file.name}`} | plan_status | durable organization option |
| src/components/Categories.tsx:14 | CategoryPicker | CreatableSelect / הוספת מקצוע לקובץ |  | workspace option/record; explicit callback |
| src/components/ClientCenter.tsx:56 | ClientTaskAssociation | BusinessRecordPicker / איש קשר חיצוני — שיוך פנימי |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ClientCenter.tsx:56 | ClientTaskAssociation | ProfessionPicker / professionId |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ClientCenter.tsx:124 | ClientDirectory | BusinessSelect / סינון לפי סטטוס לקוח | contact_status | durable organization option |
| src/components/ClientCenter.tsx:125 | ClientDirectory | BusinessSelect / סינון תגית | contact_tag | durable organization option |
| src/components/ClientCenter.tsx:126 | ClientDirectory | BusinessSelect / סינון תפקיד | contact_role | durable organization option |
| src/components/ClientCenter.tsx:127 | ClientDirectory | BusinessSelect / סינון סוג חברה | company_type | durable organization option |
| src/components/ClientCenter.tsx:128 | ClientDirectory | select / פרויקט |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ClientCenter.tsx:140 | ClientDirectory | BusinessSelect / סטטוס לקוח | contact_status | durable organization option |
| src/components/ClientCenter.tsx:385 | ClientWorkspace | BusinessSelect / סטטוס לקוח | contact_status | durable organization option |
| src/components/ClientCenter.tsx:406 | ClientWorkspace | BusinessSelect / סטטוס פרויקט | project_status | durable organization option |
| src/components/ClientCenter.tsx:414 | ClientWorkspace | CreatableSelect / סטטוס |  | workspace option/record; explicit callback |
| src/components/ClientCenter.tsx:415 | ClientWorkspace | InternalAssigneeSelect / אחראי |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ClientCenter.tsx:417 | ClientWorkspace | TaskColorSelect / צבע |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ClientCenter.tsx:431 | ClientWorkspace | BusinessSelect / סטטוס חיוב | quote_status | durable organization option |
| src/components/ClientCenter.tsx:439 | ClientWorkspace | LinkedRecordSelect / פרויקט | project | valid linked record workflow |
| src/components/ClientCenter.tsx:440 | ClientWorkspace | BusinessSelect / סטטוס חיוב | quote_status | durable organization option |
| src/components/ClientCenter.tsx:451 | ClientWorkspace | BusinessSelect / סטטוס לקוח | contact_status | durable organization option |
| src/components/ClientCenter.tsx:458 | ClientWorkspace | AddressAutocomplete / כתובת * |  | address suggestions; accepts required user address |
| src/components/ClientCenter.tsx:459 | ClientWorkspace | BusinessSelect / סטטוס פרויקט | project_status | durable organization option |
| src/components/ClientCenter.tsx:460 | ClientWorkspace | InternalAssigneeSelect / מנהל פרויקט |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ClientCenter.tsx:467 | ClientWorkspace | CreatableSelect / פרויקט |  | workspace option/record; explicit callback |
| src/components/ClientCenter.tsx:469 | ClientWorkspace | CreatableSelect / סטטוס |  | workspace option/record; explicit callback |
| src/components/ClientCenter.tsx:470 | ClientWorkspace | BusinessSelect / עדיפות | priority | durable organization option |
| src/components/ClientCenter.tsx:471 | ClientWorkspace | TaskColorSelect / צבע |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ClientCenter.tsx:472 | ClientWorkspace | InternalAssigneeSelect / אחראי |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ClientCenter.tsx:484 | ClientWorkspace | CreatableSelect / פרויקט |  | workspace option/record; explicit callback |
| src/components/ClientCenter.tsx:486 | ClientWorkspace | CreatableSelect / סטטוס |  | workspace option/record; explicit callback |
| src/components/ClientCenter.tsx:487 | ClientWorkspace | BusinessSelect / עדיפות | priority | durable organization option |
| src/components/ClientCenter.tsx:488 | ClientWorkspace | TaskColorSelect / צבע |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ClientCenter.tsx:489 | ClientWorkspace | InternalAssigneeSelect / אחראי |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ClientCenter.tsx:497 | ClientWorkspace | BusinessSelect / {column.label} | priority | durable organization option |
| src/components/ClientCenter.tsx:497 | ClientWorkspace | CreatableSelect / {column.label} |  | workspace option/record; explicit callback |
| src/components/ClientCenter.tsx:503 | ClientWorkspace | LinkedRecordSelect / פרויקט | project | valid linked record workflow |
| src/components/CommunicationJournal.tsx:44 | CommunicationJournal | LinkedRecordSelect / פרויקט ליומן | project | valid linked record workflow |
| src/components/CommunicationJournal.tsx:44 | CommunicationJournal | select / פרויקט ליומן |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/CommunicationJournal.tsx:45 | CommunicationJournal | LinkedRecordSelect / הוספת משימה ליומן | task | valid linked record workflow |
| src/components/CommunicationJournal.tsx:45 | CommunicationJournal | select / משימות מקושרות ליומן |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/CommunicationJournal.tsx:46 | CommunicationJournal | ClientMultiPicker / אנשי קשר ליומן |  | linked contacts; explicit callback |
| src/components/CommunicationJournal.tsx:46 | CommunicationJournal | select / אנשי קשר מקושרים ליומן |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ContactFields.tsx:18 | ContactFields | BusinessSelect / {label} | {key === "role" ? "contact_role" : "company_type"} | durable organization option |
| src/components/ContactFields.tsx:24 | ContactTags | BusinessSelect / בחירת תגית קיימת | contact_tag | durable organization option |
| src/components/CorePages.tsx:55 | ClientsPage | BusinessSelect / סטטוס לקוח | contact_status | durable organization option |
| src/components/CorePages.tsx:64 | PipelinePage | CreatableSelect / לקוח |  | workspace option/record; explicit callback |
| src/components/CorePages.tsx:71 | FinancePage | BusinessSelect / סטטוס חיוב | quote_status | durable organization option |
| src/components/CorePages.tsx:71 | FinancePage | CreatableSelect / לקוח |  | workspace option/record; explicit callback |
| src/components/CorePages.tsx:71 | FinancePage | CreatableSelect / פרויקט |  | workspace option/record; explicit callback |
| src/components/CorePages.tsx:77 | TeamPage | select / תפקיד |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/CorePages.tsx:156 | ImportCenter | select / פרויקט לדוגמה |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/CreatableSelect.tsx:86 | CreatableSelect | select / {ariaLabel \|\| label} |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/DisplaySettings.tsx:49 | DisplaySettings | select / קיבוץ משימות |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/DisplaySettings.tsx:49 | DisplaySettings | select / צפיפות טבלת משימות |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/DisplaySettings.tsx:61 | DisplaySettings | select / סוג עמודה חדשה |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/DisplaySettings.tsx:63 | DisplaySettings | select / מקצוע חלופי |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/DisplaySettings.tsx:65 | DisplaySettings | select / סטטוס חלופי |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/DriveConnection.tsx:81 | DriveConnection | select / בחירת מקצוע לתיקיית Drive |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/DriveConnection.tsx:84 | DriveConnection | select / תיקיית יעד להעברה |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/DriveConnection.tsx:90 | DriveConnection | datalist /  |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/DriveConnection.tsx:90 | DriveConnection | select / הרשאת שיתוף Drive |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ExternalTaskPage.tsx:32 | ExternalTaskPage | select / סטטוס המשימה שלי |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/GoogleCommunication.tsx:131 | MailComposer | select / קובץ מהמערכת |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/InternalAssigneeSelect.tsx:11 | InternalAssigneeSelect | CreatableSelect / {label} |  | workspace option/record; explicit callback |
| src/components/LinkedRecordSelect.tsx:16 | LinkedRecordSelect | CreatableSelect /  |  | workspace option/record; explicit callback |
| src/components/MeetingSummaries.tsx:76 | MeetingSummaries | select / סינון סיכום לפי אחראי |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/MeetingSummaries.tsx:76 | MeetingSummaries | select / סינון סיכום לפי מקצוע |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProfessionPicker.tsx:12 | ProfessionPicker | CreatableSelect / {label} |  | workspace option/record; explicit callback |
| src/components/ProjectMail.tsx:232 | ProjectMail | select / סינון לפי מצב קריאה |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectMail.tsx:232 | ProjectMail | select / סינון מייל לפי מקצוע |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectMail.tsx:244 | ProjectMail | BusinessRecordPicker / פרויקט לשיוך מייל |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectMail.tsx:245 | ProjectMail | select / משימה לשיוך מייל |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectMail.tsx:246 | ProjectMail | ProfessionPicker /  |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectMail.tsx:273 | ProjectMail | BusinessRecordPicker / פרויקט למשימה |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectMail.tsx:274 | ProjectMail | ProfessionPicker /  |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectMail.tsx:275 | ProjectMail | BusinessRecordPicker / איש קשר חיצוני |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectMail.tsx:276 | ProjectMail | InternalAssigneeSelect / אחראי למשימה |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectMail.tsx:277 | ProjectMail | CreatableSelect / סטטוס |  | workspace option/record; explicit callback |
| src/components/ProjectMail.tsx:278 | ProjectMail | BusinessSelect / עדיפות | priority | durable organization option |
| src/components/ProjectWorkspace.tsx:116 | ProjectsPage | BusinessSelect / סינון לפי סטטוס פרויקט | project_status | durable organization option |
| src/components/ProjectWorkspace.tsx:117 | ProjectsPage | select / מנהל פרויקט |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectWorkspace.tsx:119 | ProjectsPage | select / לקוח |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectWorkspace.tsx:120 | ProjectsPage | select / סינון פרויקטים לפי מקצוע |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectWorkspace.tsx:121 | ProjectsPage | select / תאריך לפי |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectWorkspace.tsx:145 | ProjectsPage | AddressAutocomplete / כתובת * |  | address suggestions; accepts required user address |
| src/components/ProjectWorkspace.tsx:146 | ProjectsPage | BusinessSelect / סטטוס פרויקט | project_status | durable organization option |
| src/components/ProjectWorkspace.tsx:147 | ProjectsPage | InternalAssigneeSelect / מנהל פרויקט |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectWorkspace.tsx:150 | ProjectsPage | ClientMultiPicker / clientIds |  | linked contacts; explicit callback |
| src/components/ProjectWorkspace.tsx:152 | ProjectsPage | LinkedRecordSelect / תבנית דוח ברירת מחדל | report_template | valid linked record workflow |
| src/components/ProjectWorkspace.tsx:153 | ProjectsPage | ProjectReportTypes /  |  | template checkboxes; adjacent template creation |
| src/components/ProjectWorkspace.tsx:213 | ProjectWorkspace | BusinessSelect / סטטוס פרויקט | project_status | durable organization option |
| src/components/ProjectWorkspace.tsx:214 | ProjectWorkspace | AddressAutocomplete / כתובת * |  | address suggestions; accepts required user address |
| src/components/ProjectWorkspace.tsx:214 | ProjectWorkspace | InternalAssigneeSelect / מנהל פרויקט |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/ProjectWorkspace.tsx:214 | ProjectWorkspace | ClientMultiPicker /  |  | linked contacts; explicit callback |
| src/components/ProjectWorkspace.tsx:214 | ProjectWorkspace | LinkedRecordSelect / תבנית דוח ברירת מחדל | report_template | valid linked record workflow |
| src/components/ProjectWorkspace.tsx:214 | ProjectWorkspace | ProjectReportTypes /  |  | template checkboxes; adjacent template creation |
| src/components/ProjectWorkspace.tsx:216 | ProjectWorkspace | ClientMultiPicker / אנשי קשר |  | linked contacts; explicit callback |
| src/components/ProjectWorkspace.tsx:283 | ProjectCalendar | LinkedRecordSelect / בחירת משימה לתזכורת | task | valid linked record workflow |
| src/components/RecipientChips.tsx:23 | RecipientChips | datalist /  |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/Reports.tsx:95 | ReportsPage | select / פרויקט |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/Reports.tsx:96 | ReportsPage | select / מפקח |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/Reports.tsx:97 | ReportsPage | select / מצב |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/Reports.tsx:114 | ReportsPage | LinkedRecordSelect / פרויקט | project | valid linked record workflow |
| src/components/Reports.tsx:118 | ReportsPage | LinkedRecordSelect / תבנית דוח | report_template | valid linked record workflow |
| src/components/Reports.tsx:199 | ReportEditor | select / פורמט הדוח |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/Reports.tsx:204 | ReportEditor | BusinessSelect / סטטוס סעיף בדוח | report_status | durable organization option |
| src/components/RichTextEditor.tsx:46 | RichTextEditor | select / גודל טקסט |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/RichTextEditor.tsx:47 | RichTextEditor | select / גופן |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/Settings.tsx:134 | OrganizationSettings | select / אזור זמן לתאריכי יעד ושליחה |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskBoard.tsx:370 | TaskBoard | LinkedRecordSelect / תבנית דוח | report_template | valid linked record workflow |
| src/components/TaskBoard.tsx:378 | TaskBoard | CreatableSelect / סינון משימות לפי מקצוע |  | workspace option/record; explicit callback |
| src/components/TaskBoard.tsx:382 | TaskBoard | LinkedRecordSelect / סינון לפי פרויקט | project | valid linked record workflow |
| src/components/TaskBoard.tsx:383 | TaskBoard | CreatableSelect / סינון לפי סטטוס |  | workspace option/record; explicit callback |
| src/components/TaskBoard.tsx:384 | TaskBoard | select / סינון לפי אחראי |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskBoard.tsx:385 | TaskBoard | select / סינון לפי אחראי חיצוני |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskBoard.tsx:386 | TaskBoard | select / סינון לפי צבע |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskBoard.tsx:387 | TaskBoard | BusinessSelect / סינון לפי עדיפות | priority | durable organization option |
| src/components/TaskBoard.tsx:388 | TaskBoard | LinkedRecordSelect / לקוח | contact | valid linked record workflow |
| src/components/TaskBoard.tsx:389 | TaskBoard | select / תאריך לפי |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskBoard.tsx:393 | TaskBoard | LinkedRecordSelect / החלת צ׳ק ליסט | checklist | valid linked record workflow |
| src/components/TaskBoard.tsx:399 | TaskBoard | select / פתיחת מייל למשימה |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskBoard.tsx:411 | TaskBoard | TaskProfessionSelect /  |  | organization profession registry |
| src/components/TaskBoard.tsx:413 | TaskBoard | TaskColorSelect / {`צבע קטלוג עבור ${task.title}`} |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskBoard.tsx:414 | TaskBoard | CreatableSelect / {`פרויקט עבור ${task.title}`} |  | workspace option/record; explicit callback |
| src/components/TaskBoard.tsx:417 | TaskBoard | CreatableSelect / {`${column.label} עבור ${task.title}`} |  | workspace option/record; explicit callback |
| src/components/TaskBoard.tsx:418 | TaskBoard | InternalAssigneeSelect / {`${column.label} עבור ${task.title}`} |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskBoard.tsx:420 | TaskBoard | CreatableSelect / {`${column.label} עבור ${task.title}`} |  | workspace option/record; explicit callback |
| src/components/TaskBoard.tsx:422 | TaskBoard | BusinessSelect / {`${column.label} עבור ${task.title}`} | priority | durable organization option |
| src/components/TaskBoard.tsx:434 | TaskBoard | TaskContactAssignment /  |  | access-controlled invitation workflow |
| src/components/TaskBoard.tsx:440 | TaskBoard | BusinessRecordPicker / פרויקט |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskBoard.tsx:441 | TaskBoard | InternalAssigneeSelect / אחראי פנימי |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskBoard.tsx:442 | TaskBoard | BusinessRecordPicker / איש קשר חיצוני |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskBoard.tsx:444 | TaskBoard | CreatableSelect / סטטוס |  | workspace option/record; explicit callback |
| src/components/TaskBoard.tsx:445 | TaskBoard | BusinessSelect / עדיפות | priority | durable organization option |
| src/components/TaskBoard.tsx:446 | TaskBoard | TaskColorSelect / צבע |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskBoard.tsx:453 | TaskBoard | ProfessionPicker / taskProfession |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskBoard.tsx:454 | TaskBoard | BusinessSelect / {column.label} | priority | durable organization option |
| src/components/TaskBoard.tsx:454 | TaskBoard | CreatableSelect / {column.label} |  | workspace option/record; explicit callback |
| src/components/TaskBoard.tsx:454 | TaskBoard | CreatableSelect / {column.label} |  | workspace option/record; explicit callback |
| src/components/TaskColorSelect.tsx:19 | TaskColorSelect | CreatableSelect /  |  | workspace option/record; explicit callback |
| src/components/TaskContactAssignment.tsx:8 | TaskContactAssignment | BusinessRecordPicker / איש קשר להקצאת משימה |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskDetails.tsx:21 | TaskDetails | InternalAssigneeSelect / אחראי פנימי |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskDetails.tsx:21 | TaskDetails | BusinessRecordPicker / איש קשר חיצוני |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskDetails.tsx:22 | TaskDetails | CreatableSelect / סטטוס |  | workspace option/record; explicit callback |
| src/components/TaskDetails.tsx:23 | TaskDetails | BusinessSelect / עדיפות | priority | durable organization option |
| src/components/TaskDetails.tsx:24 | TaskDetails | TaskColorSelect / צבע |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskDetails.tsx:25 | TaskDetails | ProfessionPicker /  |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/TaskProfessionSelect.tsx:21 | TaskProfessionSelect | CreatableSelect / {`מקצוע עבור ${task.title}`} |  | workspace option/record; explicit callback |
| src/components/UserManagement.tsx:276 | UserManagement | select / {`תפקיד עבור ${member.displayName \|\| member.email}`} |  | restricted existing-record/system selector; see per-surface exceptions |
| src/components/UserManagement.tsx:317 | UserManagement | select / תפקיד |  | restricted existing-record/system selector; see per-surface exceptions |
