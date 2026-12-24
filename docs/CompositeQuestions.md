# Composite Questions

A **composite question** bundles one shared context — a passage, instructions,
image, video, or code snippet — with several standard sub-questions. It is the
SupaQuiz equivalent of a reading section: participants see all of the
sub-questions together under the same stem instead of repeating the context on
every question.

Composite questions are also **group-aware**. A composite parent can be assigned
to a [question group](QuestionGroups.md), and the whole composite is treated as
one unit for sampling, shuffling, and display ordering.

## Data model

- The **composite parent** is a `question` row with `type = 'composite'`.
  It stores the shared `text`, optional `mediaUrl`, optional `codeSnippet`, and
  optionally a `groupId`.
- The **sub-questions** are normal questions (`mcq_single`, `mcq_multi`,
  `true_false`, `writing`, or `ordering`) whose `parentId` points at the
  composite parent.
- The parent has no answer and is never graded or served as an answerable
  question. Each sub-question keeps its own options, correct answer, score,
  explanation, and media.
- Only one level is allowed: a composite cannot be a sub-question, and
  sub-questions cannot have their own children.

## Setting it up (quiz owner)

1. Open a quiz in the admin dashboard and go to the **Questions** tab.
2. Add a question and choose **Composite (shared context)**.
3. Enter the shared context in **Context text** and attach media/code if needed.
4. Optionally choose a **Group**. The group applies to the whole composite.
5. Add the standard questions that belong under the passage and set their
   **Composite parent** to the composite question.
6. Reorder or drag the composite like any other question. In the question tree,
   grouped composites appear inside their group alongside regular questions.

A group may contain any mix of regular questions and composites. Each composite
counts as **one group member** for the group's pick count, the global
[Questions per Attempt](RandomQuestionSubset.md) cap, and shuffle ordering —
regardless of how many sub-questions it contains.

## How it behaves for participants

- A composite is always shown as one block: the shared context appears once at
  the top, followed by its sub-questions on the same page/step.
- Sub-questions are answered and scored independently. A `writing`
  sub-question still goes through manual review like any other writing answer.
- With **Question Display Mode = One at a time**, the composite is a single
  step. If it belongs to a group, the group name/description banner appears
  above it as usual.
- With **Question Display Mode = All on one page**, grouped questions render in
  group sections. If a group contains **multiple composites**, each composite
  card repeats the group name and description as a top sticker so participants
  keep the shared instructions visible next to every passage.
- If a composite has no sub-questions, it serves nothing and is not counted as
  a question on public quiz listings.

## Interaction with other settings

| Setting                   | Effect                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Group pick count**      | Samples whole composites, not individual sub-questions. Picking a composite serves all of its sub-questions together.    |
| **Questions per Attempt** | Caps serving units; one composite counts as one unit even though it may contain several scored sub-questions.            |
| **Shuffle Questions**     | Randomizes the order of serving units. Inside a composite, sub-questions keep their configured order.                    |
| **Question Display Mode** | `All on one page` shows each composite's sub-questions together; `One at a time` treats the whole composite as one step. |
| **Preview mode**          | Admin previews use the same selection and rendering, including grouped composites and stickers.                          |
| **Import / Export**       | Exports `parentIndex` for sub-questions and `groupName` for the composite parent; import restores both.                  |
| **Duplicate Quiz**        | Copies composite parents, sub-question links, group assignments, and group settings.                                     |
| **Delete composite**      | Deletes the parent and all of its sub-questions.                                                                         |
| **Delete group**          | Ungroups the composite parent; the composite and its sub-questions are kept.                                             |

## Notes

- Sub-questions inherit the composite's group through their parent; they do not
  have independent group assignments.
- Group descriptions are optional. The repeated top sticker only appears when
  the group has a description and at least two composites from that group are
  served on the one-page view.
- Adding, editing, regrouping, or deleting questions only affects attempts
  started after the change. In-progress sessions keep their frozen question set.
