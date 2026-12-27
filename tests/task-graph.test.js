import test from "node:test";
import assert from "node:assert/strict";
import { findDependentTasks, findUnfinishedPrerequisites } from "../conversation-context.js";

test("finds unfinished tasks that depend on a prerequisite", () => {
  const tasks = [
    { id: "a", title: "Prerequisite", status: "done" },
    { id: "b", title: "Build", status: "active", dependsOn: ["a"] },
    { id: "c", title: "Review", status: "in_progress", dependsOn: ["a", "b"] },
    { id: "d", title: "Archived", status: "done", dependsOn: ["a"] },
    { id: "e", title: "Cancelled", status: "cancelled", dependsOn: ["a"] },
    { id: "f", title: "Independent", status: "active", dependsOn: [] }
  ];
  assert.deepEqual(findDependentTasks("a", tasks).map(task => task.id), ["b", "c"]);
});

test("returns no dependents for an unknown or blank prerequisite", () => {
  const tasks = [{ id: "b", status: "active", dependsOn: ["a"] }];
  assert.deepEqual(findDependentTasks("missing", tasks), []);
  assert.deepEqual(findDependentTasks("", tasks), []);
  assert.deepEqual(findDependentTasks("a", null), []);
});

test("does not treat a task's self-reference as another dependent", () => {
  const tasks = [{ id: "a", status: "active", dependsOn: ["a"] }];
  assert.deepEqual(findDependentTasks("a", tasks), []);
});


test("finds missing and unfinished prerequisites before completion", () => {
  const task = { id: "c", dependsOn: ["a", "b", "missing"] };
  const tasks = [
    { id: "a", status: "done" },
    { id: "b", status: "in_progress" }
  ];
  assert.deepEqual(
    findUnfinishedPrerequisites(task, tasks).map(item => [item.id, item.status]),
    [["b", "in_progress"], ["missing", "missing"]]
  );
});

test("allows completion when all prerequisites are done or none are declared", () => {
  const tasks = [{ id: "a", status: "done" }];
  assert.deepEqual(findUnfinishedPrerequisites({ id: "b", dependsOn: ["a"] }, tasks), []);
  assert.deepEqual(findUnfinishedPrerequisites({ id: "c" }, tasks), []);
});
