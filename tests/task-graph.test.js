import test from "node:test";
import assert from "node:assert/strict";
import { findDependentTasks } from "../conversation-context.js";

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
