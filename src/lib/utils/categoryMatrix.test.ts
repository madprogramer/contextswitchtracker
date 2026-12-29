import assert from 'node:assert/strict';
import {
  categoryKey,
  inferCategoryTagMatrix,
  rollupOutcomesByTag,
  suggestListIdForTags,
  tagIdsForList,
} from './categoryMatrix';

assert.equal(categoryKey('Project X'), categoryKey('project-x'));
assert.equal(categoryKey('  Work  '), 'work');

const tags = [
  { id: 'tag-work', name: 'work', category: 'Career' },
  { id: 'tag-lead', name: 'leadership', category: 'Career' },
  { id: 'tag-project', name: 'project-x', category: 'Projects' },
  { id: 'tag-family', name: 'family', category: null },
];
const lists = [
  { id: 'list-work', name: 'Work' },
  { id: 'list-family', name: 'Family' },
  { id: 'list-px', name: 'Project X' },
];

// Name/category overlap inference: Work list matches category "Career"? No — exact only.
// Project X list matches tag project-x by normalized name.
let matrix = inferCategoryTagMatrix(tags, lists);
assert.deepEqual(matrix.listToTags['list-px'], ['tag-project']);
assert.deepEqual(matrix.tagToLists['tag-project'], ['list-px']);
// "Work" list already matches tag "work" by normalized name; co-occurrence later adds leadership.
assert.deepEqual(matrix.listToTags['list-work'], ['tag-work']);
assert.deepEqual(matrix.listToTags['list-family'], ['tag-family']);

// Co-occurrence support from linked tasks (source_event_id + event tags) fills missing mappings.
matrix = inferCategoryTagMatrix(tags, lists, [
  { list_id: 'list-work', source_event_id: 'ev-1' },
  { list_id: 'list-family', source_event_id: 'ev-2' },
  { list_id: 'list-work', source_event_id: null },
], [
  { event_id: 'ev-1', tag_id: 'tag-work' },
  { event_id: 'ev-1', tag_id: 'tag-lead' },
  { event_id: 'ev-2', tag_id: 'tag-family' },
  { event_id: 'ev-unlinked', tag_id: 'tag-project' },
]);
assert.deepEqual(matrix.listToTags['list-work'], ['tag-work', 'tag-lead']);
assert.deepEqual(matrix.listToTags['list-family'], ['tag-family']);
assert.deepEqual(matrix.listToTags['list-px'], ['tag-project']);
assert.deepEqual(matrix.tagToLists['tag-work'], ['list-work']);

// Suggest a single task category from many event tags; highest overlap wins.
assert.equal(suggestListIdForTags(['tag-work', 'tag-lead'], matrix, lists), 'list-work');
assert.equal(suggestListIdForTags(['tag-family'], matrix, lists), 'list-family');
assert.equal(suggestListIdForTags(['tag-project'], matrix, lists), 'list-px');
assert.equal(suggestListIdForTags([], matrix, lists), null);
assert.equal(tagIdsForList('list-work', matrix).join(','), 'tag-work,tag-lead');

// Outcomes roll up by inferred tags as secondary context.
const rollup = rollupOutcomesByTag([
  { listId: 'list-work', outcome: 'success' },
  { listId: 'list-work', outcome: 'failed' },
  { listId: 'list-work', outcome: 'success' },
  { listId: 'list-family', outcome: 'success' },
  { listId: null, outcome: 'failed' },
], matrix, tags);
assert.deepEqual(rollup, [
  { tagId: 'tag-lead', tagName: 'leadership', success: 2, failed: 1, total: 3 },
  { tagId: 'tag-work', tagName: 'work', success: 2, failed: 1, total: 3 },
  { tagId: 'tag-family', tagName: 'family', success: 1, failed: 0, total: 1 },
]);
console.log('category matrix tests: all passed');
