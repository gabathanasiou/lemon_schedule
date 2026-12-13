# Modal Studio review index

[Back to the audit](../2026-12-12-design-print-performance-tests.md) · [Visual comparison](sheet.png)

Open a preview on a dev build with `#/lab/modals/<id>`. Counts are Studio contrast/consistency flags for dark and light respectively. Zero means the built-in scan raised no flag in this state. It does not certify the surface. The action column records the end of the visible control sequence, not an assertion that the button works. The last column is a design judgment or a specific verification question. Use a disposable sandbox for editing.

## Schedule

| ID | Action | D/L | Judgment |
|---|---|---:|---|
| banner-add | Add Banners | 1/0 | Match singular/plural to the number being added. |
| banner-edit-color | Apply | 0/0 | Good for a draft. Keep the result visible while choosing. |
| banner-delete | Delete Selected | 5/0 | Put the selected count on the action. Strengthen the summary text. |
| auto-daybreak | Place Day Breaks | 1/0 | Use Review changes… when a second decision follows. |
| stripboard-prepare | Place Day Breaks | 0/0 | Valuable impact summary. Name replacement explicitly. |
| scene-new | Create | 0/0 | Appropriate. “Create scene” is clearer when stacked. |
| scene-sort | Sort | 0/0 | Keep the example order. Make the affected range explicit. |
| violations | Close | 0/0 | Appropriate for inspection. Distinguish the selected day in the title. |
| shoot-violations | Close | 0/0 | Keep aggregate counts and use the same terms as the day view. |
| scene-collision | Swap numbers | 0/0 | Good action verb. Show both resulting numbers. |
| delete-scenes | Delete | 0/0 | Include the count and recovery destination before offering suppression. |
| csv-import | Import | 0/0 | Match the counted action in Import preview. |

## Calendar

| ID | Action | D/L | Judgment |
|---|---|---:|---|
| event-editor | Save | 1/0 | Clear edit contract. Keep Delete separate. |
| event-adder | Create | 0/0 | Prefer “Create events” with count when multiple people are selected. |
| day-events | Done | 0/0 | If nested changes already took effect, use Close. |
| production-dates | Save | 0/0 | Good draft pattern. Check that changed schedule dates are clear before saving. |
| day-type-add | Create | 0/0 | Good pair with Edit. |
| day-type-edit | Save | 0/0 | Keep. |
| color-rule | Save | 0/0 | Keep the sample treatment next to the controls. |
| rule-editor | Save Changes | 1/0 | Standardize to Save alongside color rules. |
| palette-colour | Apply | 0/0 | Keep the color sample; flag low-contrast combinations. |
| scene-cell-edit | Apply | 0/0 | Keep consistent with the palette. Indicate whether style affects one cell or the whole scene. |

## Production, elements and links

| ID | Action | D/L | Judgment |
|---|---|---:|---|
| production-details | Close | 0/0 | Appropriate for live editing. Explain when edits save. |
| copy-day | Copy to this day | 1/0 | Good explicit direction. Include both dates near the action. |
| call-times | Close | 0/0 | The tabs earn their space. Preserve the stage-order explanation. |
| crew-add | Add member | 0/0 | Clear. Keep the chosen department visible. |
| element-view | Close | 6/0 | Strong grouping. Improve contrast of small property labels. |
| link-manager | Apply All Links | 4/1 | Distinguish editing associations from pushing them into existing scenes. |
| crew-links | Close | 0/0 | A different action is justified because crew links are associations. Explain this in the body. |
| merge-rows | Merge | 0/0 | Keep affected scene counts. Call out the surviving record. |
| category-add | Create | 0/0 | Good add/edit pair. |
| category-edit | Save | 0/0 | Keep. |
| category-rename | Save | 0/0 | Show the old label alongside the new one. |
| label-edit | Save | 0/0 | Match Rename category while distinguishing display labels from data keys. |
| location-picker | Attach pin | 1/0 | Concrete action. Make the selected destination easy to verify. |
| trash | Close | 0/0 | Restore belongs on each item. Keep Empty away from Close. |

## Reports, print and import

| ID | Action | D/L | Judgment |
|---|---|---:|---|
| print-schedule | Print / Save PDF | 40/10 | Rename “Page Size” and fix strip contrast. Explain that this is system print. |
| print-report | Print / Save PDF | 0/0 | Fixture omits the production PDF callback. Review the actual two-action footer. |
| page-setup | Done | 0/0 | Good diagram. “Apply page setup” would distinguish the draft from live panels. |
| dood | Print / Save PDF | 32/0 | Increase contrast of small headings. Use Print… for the system action. |
| breakdown-sheet | Print / Save PDF | 1/0 | Same action and terminology as Schedule. |
| element-breakdown | Print | 0/0 | Align with the other system-print actions. |
| text-styles | Done | 0/1 | Keep the text sample. Check italic toggle contrast. |
| import | Import 3 Scenes | 0/0 | Best example of a specific, counted action. |
| heading-map | Import 4 values | 0/0 | Keep count and mapping together. |

## Budget

| ID | Action | D/L | Judgment |
|---|---|---:|---|
| budget-line | Done | 0/0 | Live total is useful. Use Close for committed fields. |
| budget-node | Done | 0/0 | Match Budget Line. Keep destructive work on the left. |
| budget-group | Done | 0/0 | Use the same live-edit cue as the other budget panels. |
| budget-global | Done | 0/0 | Explain which lines a changed global affects. |
| expense | Done | 1/0 | Improve the missing-budget message and clarify what remains saved. |
| overtime-policy | Save policy | 0/0 | Clear draft action. Keep policy scope visible. |
| schedule-review | Apply 1 change | 6/0 | Good counted action. Improve status contrast. |
| budget-trash | Close | 1/0 | Match Trash. The fixture showed “1 lines”; correct the singular. |
| formula-book | Done | 0/0 | Insert is the meaningful operation. Close is clearer for leaving. |

## Script, app and account

| ID | Action | D/L | Judgment |
|---|---|---:|---|
| scene-cut | Cut scene | 0/0 | Specific. Keep the split point visible. |
| scene-duplicate | Duplicate | 3/0 | Replace the hardcoded “6 → 6A” hint with the selected scene. |
| split-break | Sandbox scan only | 0/1 | Requires a split. Check before/after context and readability. |
| split-manager | Done | 0/0 | Empty state explains how to start. Populated sandbox raised one extra light flag. |
| script-update | Sandbox scan only | 3/2 | Review changed text contrast in both themes. |
| new-cast-naming | Save | 0/0 | Explain what Cancel does to the pending tag or edit. |
| help | Close | 0/0 | Appropriate for reference. |
| whats-new | Close | 0/0 | Appropriate for reading. |
| account | Sign in | 0/0 | Direct action. |
| account-settings | Save | 0/0 | Keep Delete account separate. |
| password-recovery | Save password | 0/0 | Clear action. Explain what Not now means for recovery. |
| agent-bridge-help | Turn on bridge | 0/0 | Clear opt-in. Distinguish suppressing a prompt from granting access. |
| new-project | Create | 0/0 | Correctly compact. |
| project-manager | New Project | 0/0 | Good hierarchy with Import secondary. |
| offline | Retry Connection | 0/0 | Replace ambiguous OK with the resulting state, e.g. “Continue read-only” if applicable. |
| restore-folder | Restore (3) | 0/0 | Good count. Include destination before committing. |
| share-link | Opening… | 0/0 | Loading state only. Verify an error and a way back on failure. |

## Collaboration and generic dialogs

| ID | Action | D/L | Judgment |
|---|---|---:|---|
| sharing | Done | 0/1 | Separate existing access from pending invitations. Preview data cannot verify live changes. |
| collaborate | Collaborate | 0/0 | Name the operation “Create shared copy” if that is what will happen. |
| dialog-confirm | Confirm | 0/0 | Prefer an action verb supplied by the caller. |
| dialog-danger | Confirm | 0/0 | The version example deserves “Move to Trash”. Keep the 30-day explanation. |
| dialog-suppress | Confirm | 0/0 | Specify the action and exactly what will be suppressed. |
| dialog-prompt | Save | 0/0 | Good for naming or editing a single value. |
| dialog-alert | OK | 0/0 | Appropriate when no follow-up action is required. |
