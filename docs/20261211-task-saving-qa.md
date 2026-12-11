# December 11 task persistence and notification QA

Incident: P0001 / External assignee requires project access. The October workflow trigger compares nullable project IDs with ordinary equality, rejecting unchanged historical projectless external-account assignments. The new migration preserves those historical assignments; it does not grant project membership or allow new unauthorized account assignments. The December contact validation still applies. Verify the actual staging schema before deployment.

- [ ] Save a projectless task with an external contact and no external account assignee.
- [ ] Edit an unrelated task when a historical projectless external account assignment exists.
- [ ] Confirm a new external account assignment without a collaborator grant is rejected.
- [ ] Confirm a project contact outside the selected project is rejected.
- [ ] Send from the external assignment review while changes are dirty; confirm a successful save precedes queueing.
- [ ] Force a failed workspace save; confirm no email is queued and the editable review remains open. Retry after recovery with the same request key.
- [ ] Click a notification from overview, project view and filtered tasks; confirm task details open, including archived/projectless tasks.
- [ ] Fail notification read mutation; navigation still succeeds.
- [ ] Open the same notification after closing its details. Refresh a direct task URL. Try a deleted or inaccessible task.

Deployment: apply the versioned migration only after isolated database tests and migration review. Do not deploy or send real client email as part of this PR.
