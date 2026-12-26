export function analyzeStoryGraph({ startSceneId, scenes }) {
  const scenesById = new Map(scenes.map((scene) => [scene.id, scene]));
  const startSceneExists = scenesById.has(startSceneId);
  const reachable = new Set();
  const queue = [];

  if (startSceneExists) {
    reachable.add(startSceneId);
    queue.push(startSceneId);
  }

  for (let index = 0; index < queue.length; index += 1) {
    const scene = scenesById.get(queue[index]);
    for (const choice of scene.choicesFrom) {
      if (scenesById.has(choice.targetSceneId) && !reachable.has(choice.targetSceneId)) {
        reachable.add(choice.targetSceneId);
        queue.push(choice.targetSceneId);
      }
    }
  }

  const summarize = (scene) => ({ id: scene.id, title: scene.title });

  return {
    startSceneExists,
    unreachable: scenes.filter((scene) => !reachable.has(scene.id)).map(summarize),
    deadEnds: scenes
      .filter((scene) =>
        !scene.isEnding &&
        !scene.choicesFrom.some((choice) => scenesById.has(choice.targetSceneId))
      )
      .map(summarize),
  };
}
