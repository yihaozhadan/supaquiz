# Question Groups

SupaQuiz lets a quiz organize its question pool into **groups** (sections) —
for example _Geography_, _Science_, and _History_ — and optionally serve a
**random pick** from each group on every attempt.

## Why use it

- Structure a large pool into topics while keeping one quiz.
- Sample a fixed number of questions from each section, so every attempt
  covers the same spread of topics with different questions.
- Combine per-group picks with the global **Questions per Attempt** setting
  for fine-grained control over quiz length.

## Setting it up (quiz owner)

1. Open a quiz in the admin dashboard (**Create New Quiz** or **Edit Quiz**).
2. Go to the **Questions** tab.
3. Scroll to the **Groups** panel:
   - Enter a **name** (e.g. `Geography`).
   - Optionally set **Pick** — the number of questions to randomly serve
     from the group per attempt. Leave empty (or `0`) to serve **every
     question** in the group.
   - Optionally enter a **description** (up to 2000 characters) — shown
     above the group's questions on the take page.
   - Optionally turn on **Pin to top** — keeps the description visible
     (sticky) at the top of the viewport while participants scroll through
     the group's questions.
   - Click **Add Group**.
4. Assign questions to groups:
   - **Drag and drop** a question or composite onto a group in the question
     tree, or drop it at the top / bottom to move it out of a group.
   - Or use the **Group** dropdown when creating or editing a question or
     composite. Composite sub-questions inherit their parent's group.
5. Edit a group's name, pick count, description, or pin setting, or delete
   it with the icons on the group header. Deleting a group only
   **ungroups** its questions and composites — they are never deleted.

A group member can be a regular question or a
[composite question](CompositeQuestions.md). A composite counts as **one**
member for pick counts and sampling, no matter how many sub-questions it has.

A quiz can hold up to **250 groups** (half the 500-question pool cap).

## How questions are selected per attempt

- **Ungrouped questions always serve.**
- Each group contributes `pick` random questions — or all of them when the
  pick count is unset or not smaller than the group size.
- The global **Questions per Attempt** cap (see
  [Random Question Subset](RandomQuestionSubset.md)) applies **after**
  per-group sampling, capping the combined pool.
- The served questions keep their pool order unless **Shuffle Questions**
  is enabled, which additionally randomizes the order.

## How it behaves for participants

- The quiz start page shows the number of questions they will actually
  answer (accounting for group picks and the global subset).
- With **Question Display Mode = All on one page**, each group's served
  questions render together as one **section** on the page, headed by the
  group name. Ungrouped questions come first, then groups in their
  configured order; within a section the served order is kept. This
  sectioning applies even when **Shuffle Questions** is on — shuffling
  then only randomizes the order inside each section. When a group contains
  multiple composites, each composite also repeats the group description as a
  top sticker on its card.
- The group **description** appears above the section's questions. With
  **Pin to top** enabled, it stays sticky at the top of the viewport while
  the participant scrolls through that group's questions (the group name is
  repeated in the pinned bar for context). Without it, the description
  scrolls away with the section header.
- With **Question Display Mode = One at a time**, questions are served one
  per step as usual; group sections do not apply, but each grouped question
  still shows its group's name and description above the question. With
  **Pin to top** enabled, that banner stays sticky at the top of the viewport
  while the participant scrolls.
- The served set is frozen for the whole session, so page refreshes don't
  reshuffle it.
- Each new attempt draws a fresh random pick from each group.

## Interaction with other settings

| Setting                     | Effect                                                                                                                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Shuffle Questions off**   | Sampled questions appear in their original pool order.                                                                                                                            |
| **Shuffle Questions on**    | Sampled questions additionally appear in random order — but on the one-page view, group sections still keep each group's questions together (shuffle randomizes within sections). |
| **Question Display Mode**   | `All on one page` renders each group as a headed section with its description; `One at a time` shows the group name and description above each grouped question.                  |
| **Questions per Attempt**   | Caps the combined pool of ungrouped questions and group samples.                                                                                                                  |
| **Preview mode**            | Admin previews use the same selection, so owners see what participants will get.                                                                                                  |
| **Import / Export**         | Groups are exported with the quiz (questions reference groups by name; descriptions and pin settings included); restored on import.                                               |
| **Duplicate Quiz**          | Copies all groups, their pick counts, descriptions, pin settings, and group assignments.                                                                                          |
| **Questions deleted later** | If a group shrinks below its pick count, the whole group is served.                                                                                                               |

## Notes

- Group membership and order are saved together when you reorder questions.
- Group names are unique per quiz; on import, a question referencing an
  unknown group name becomes ungrouped (with a warning).
- Descriptions are optional and limited to 2000 characters. Export files
  from older versions (without a group description) import fine — the
  description stays empty and pinning stays off.
- Adding, editing, or regrouping questions only affects attempts started
  after the change.
