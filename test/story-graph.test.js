import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeStoryGraph } from "../src/story-graph.js";

function scene(id, { isEnding = false, targets = [] } = {}) {
  return {
    id,
    title: `Scene ${id}`,
    isEnding,
    choicesFrom: targets.map((targetSceneId) => ({ targetSceneId })),
  };
}

test("valid graph reaches every scene and has no dead ends", () => {
  const result = analyzeStoryGraph({
    startSceneId: 1,
    scenes: [
      scene(1, { targets: [2] }),
      scene(2, { targets: [3] }),
      scene(3, { isEnding: true }),
    ],
  });

  assert.equal(result.startSceneExists, true);
  assert.deepEqual(result.unreachable, []);
  assert.deepEqual(result.deadEnds, []);
});

test("graph traversal handles cycles and still visits reachable scenes", () => {
  const result = analyzeStoryGraph({
    startSceneId: 1,
    scenes: [
      scene(1, { targets: [2] }),
      scene(2, { targets: [1, 3] }),
      scene(3, { isEnding: true }),
    ],
  });

  assert.deepEqual(result.unreachable, []);
  assert.deepEqual(result.deadEnds, []);
});

test("reports scenes that are unreachable from the start", () => {
  const result = analyzeStoryGraph({
    startSceneId: 1,
    scenes: [
      scene(1, { isEnding: true }),
      scene(2, { isEnding: true }),
    ],
  });

  assert.deepEqual(result.unreachable, [{ id: 2, title: "Scene 2" }]);
});

test("reports non-ending scenes with no outgoing choices", () => {
  const result = analyzeStoryGraph({
    startSceneId: 1,
    scenes: [
      scene(1, { targets: [2] }),
      scene(2),
      scene(3, { isEnding: true }),
    ],
  });

  assert.deepEqual(result.deadEnds, [{ id: 2, title: "Scene 2" }]);
});

test("a choice pointing outside this story does not count as a valid path", () => {
  const result = analyzeStoryGraph({
    startSceneId: 1,
    scenes: [
      scene(1, { targets: [99] }),
      scene(2, { isEnding: true }),
    ],
  });

  assert.deepEqual(result.unreachable, [{ id: 2, title: "Scene 2" }]);
  assert.deepEqual(result.deadEnds, [{ id: 1, title: "Scene 1" }]);
});

test("reports all scenes unreachable when the start scene is missing", () => {
  const result = analyzeStoryGraph({
    startSceneId: null,
    scenes: [scene(1), scene(2, { isEnding: true })],
  });

  assert.equal(result.startSceneExists, false);
  assert.deepEqual(result.unreachable, [
    { id: 1, title: "Scene 1" },
    { id: 2, title: "Scene 2" },
  ]);
});
