const app = document.querySelector("#app");
const statusMessage = document.querySelector("#status");
const search = new URLSearchParams(window.location.search);
const storyId = search.get("story");
const sceneId = search.get("scene");
const playId = search.get("play");

function showStatus(message, state) { // keep request feedback visible
  statusMessage.textContent = message;
  statusMessage.dataset.state = state;
}

function element(tag, text, className) { // create safe page elements
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function addField(form, labelText, name, value, options = {}) { // add a labeled form field
  const label = element(
    "label",
    labelText,
    options.type === "checkbox" ? "checkbox-field" : undefined,
  );
  let input;

  if (options.type === "textarea") {
    input = element("textarea");
    input.rows = options.rows ?? 4;
    input.value = value ?? "";
  } else if (options.type === "select") {
    input = element("select");
    for (const option of options.values) {
      const item = element("option", option.label);
      item.value = option.value;
      item.selected = option.value === value;
      input.append(item);
    }
  } else {
    input = element("input");
    input.type = options.type ?? "text";
    if (input.type === "checkbox") {
      input.checked = Boolean(value);
    } else {
      input.value = value ?? "";
    }
  }

  input.name = name;
  label.append(input);
  form.append(label);
  return input;
}

function addButton(form, text, className = "") { // add a form action
  const button = element("button", text, className);
  button.type = "submit";
  form.append(button);
  return button;
}

async function requestJson(url, options) { // make a checked api request
  const response = await fetch(url, options);
  if (response.status === 204) {
    if (!response.ok) throw new Error(`Request failed (${response.status}).`);
    return null;
  }

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok) {
    const error = new Error(result.error ?? `Request failed (${response.status}).`);
    error.details = result.details;
    throw error;
  }
  return result;
}

function addPageTitle(title, backHref, backText = "All stories") { // add page navigation
  const heading = element("h2", title);
  if (backHref) {
    const link = element("a", backText);
    link.href = backHref;
    heading.append(" ", link);
  }
  app.append(heading);
}

async function loadStoryList(successMessage = "Stories loaded.", page = 1, filters = {}) {
  showStatus("Loading stories…", "loading");
  app.replaceChildren();

  try {
    const currentFilters = {
      q: filters.q ?? "",
      published: filters.published ?? "",
    };
    const query = new URLSearchParams({
      page: String(page),
      perPage: "10",
    });
    if (currentFilters.q.trim()) query.set("q", currentFilters.q.trim());
    if (currentFilters.published) {
      query.set("published", currentFilters.published);
    }

    const result = await requestJson(`/api/stories?${query}`);
    addPageTitle("Stories");

    const form = element("form", undefined, "editor-form");
    form.append(element("h3", "Create a story"));
    addField(form, "Title", "title");
    addField(form, "Summary (optional)", "summary", "", { type: "textarea" });
    addButton(form, "Create story");
    app.append(form);

    const filterForm = element("form", undefined, "editor-form");
    filterForm.append(element("h3", "Filter stories"));
    addField(filterForm, "Search", "q", currentFilters.q);
    addField(
      filterForm,
      "Publication status",
      "published",
      currentFilters.published,
      {
        type: "select",
        values: [
          { value: "", label: "All stories" },
          { value: "true", label: "Published" },
          { value: "false", label: "Draft" },
        ],
      },
    );
    addButton(filterForm, "Apply filters");
    app.append(filterForm);

    filterForm.addEventListener("submit", (event) => {
      event.preventDefault();
      loadStoryList("Stories loaded.", 1, {
        q: filterForm.elements.q.value,
        published: filterForm.elements.published.value,
      });
    });

    const list = element("ul", undefined, "story-list");
    for (const story of result.items) {
      const item = element("li");
      item.append(element("strong", story.title));
      if (story.summary) item.append(element("p", story.summary));
      const link = element("a", "Edit story");
      link.href = `/?story=${story.id}`;
      item.append(link);

      const playButton = element("button", "Play");
      playButton.type = "button";
      playButton.addEventListener("click", async () => {
        playButton.disabled = true;
        showStatus("Starting story…", "loading");
        try {
          const play = await requestJson("/api/plays", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ storyId: story.id }),
          });
          window.location.assign(`/?play=${play.id}`);
        } catch (error) {
          showStatus(error.message, "error");
          playButton.disabled = false;
        }
      });
      item.append(playButton);
      list.append(item);
    }
    if (result.items.length === 0) {
      list.append(element("li", result.total === 0 && !currentFilters.q && !currentFilters.published
        ? "No stories yet."
        : "No stories match these filters."));
    }
    app.append(list);

    const pagination = element("div", undefined, "story-list");
    const previous = element("button", "Previous");
    previous.type = "button";
    previous.disabled = result.page <= 1;
    previous.addEventListener("click", () => {
      loadStoryList("Stories loaded.", result.page - 1, currentFilters);
    });
    const pageStatus = element(
      "span",
      result.total === 0
        ? "No matching stories."
        : `Page ${result.page} of ${result.totalPages} (${result.total} stories)`,
    );
    const next = element("button", "Next");
    next.type = "button";
    next.disabled = result.page >= result.totalPages;
    next.addEventListener("click", () => {
      loadStoryList("Stories loaded.", result.page + 1, currentFilters);
    });
    pagination.append(previous, pageStatus, next);
    app.append(pagination);

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const title = form.elements.title.value.trim();
      if (!title) {
        showStatus("A non-empty title is required.", "error");
        form.elements.title.focus();
        return;
      }

      const submit = form.querySelector("button");
      submit.disabled = true;
      showStatus("Creating story…", "loading");
      try {
        const story = await requestJson("/api/stories", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            summary: form.elements.summary.value.trim() || null,
          }),
        });
        await loadStoryList(`Created "${story.title}".`, page, currentFilters);
      } catch (error) {
        showStatus(error.message, "error");
      } finally {
        submit.disabled = false;
      }
    });

    showStatus(result.items.length === 0 && result.total === 0
      ? "No stories found."
      : successMessage, "success");
  } catch (error) {
    showStatus(error.message, "error");
  }
}

async function loadStoryEditor(id, successMessage = "Story loaded.") { // load story and scenes
  showStatus("Loading story…", "loading");
  app.replaceChildren();

  try {
    const story = await requestJson(`/api/stories/${id}`);
    addPageTitle("Edit story", "/");

    const form = element("form", undefined, "editor-form");
    addField(form, "Title", "title", story.title);
    addField(form, "Summary (optional)", "summary", story.summary, { type: "textarea" });
    const startOptions = [
      { value: "", label: "No start scene" },
      ...story.scenes.map((scene) => ({
        value: String(scene.id),
        label: scene.title,
      })),
    ];
    addField(
      form,
      "Start scene",
      "startSceneId",
      story.startSceneId === null ? "" : String(story.startSceneId),
      { type: "select", values: startOptions },
    );
    addButton(form, "Save story");

    const deleteStory = element("button", "Delete story", "danger");
    deleteStory.type = "button";
    form.append(deleteStory);
    const publishStory = element("button", "Publish story");
    publishStory.type = "button";
    form.append(publishStory);
    app.append(form);

    const publishFeedback = element("section", undefined, "scene-section");
    publishFeedback.hidden = true;
    app.append(publishFeedback);

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const title = form.elements.title.value.trim();
      if (!title) {
        showStatus("A non-empty title is required.", "error");
        form.elements.title.focus();
        return;
      }

      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      showStatus("Saving story…", "loading");
      try {
        const selectedStart = form.elements.startSceneId.value;
        await requestJson(`/api/stories/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            summary: form.elements.summary.value.trim() || null,
            startSceneId: selectedStart ? Number(selectedStart) : null,
          }),
        });
        await loadStoryEditor(id, "Story saved.");
      } catch (error) {
        showStatus(error.message, "error");
      } finally {
        submit.disabled = false;
      }
    });

    deleteStory.addEventListener("click", async () => {
      if (!window.confirm(`Delete "${story.title}" and all its scenes?`)) return;
      deleteStory.disabled = true;
      showStatus("Deleting story…", "loading");
      try {
        await requestJson(`/api/stories/${id}`, { method: "DELETE" });
        window.location.assign("/");
      } catch (error) {
        showStatus(error.message, "error");
        deleteStory.disabled = false;
      }
    });

    publishStory.addEventListener("click", async () => {
      publishStory.disabled = true;
      publishFeedback.hidden = true;
      publishFeedback.replaceChildren();
      showStatus("Publishing story…", "loading");
      try {
        await requestJson(`/api/stories/${id}/publish`, { method: "POST" });
        await loadStoryEditor(id, "Story published.");
      } catch (error) {
        showStatus(error.message, "error");
        if (error.details) {
          publishFeedback.append(element("h3", "Fix these issues before publishing"));

          for (const [field, heading] of [
            ["unreachable", "Unreachable scenes"],
            ["deadEnds", "Dead ends"],
          ]) {
            const scenes = error.details[field] ?? [];
            if (scenes.length === 0) continue;

            publishFeedback.append(element("h4", heading));
            const list = element("ul", undefined, "story-list");
            for (const scene of scenes) {
              list.append(element("li", `${scene.title} (#${scene.id})`));
            }
            publishFeedback.append(list);
          }

          if (error.details.startSceneMissing) {
            publishFeedback.append(element("p", "Choose a start scene before publishing."));
          }
          publishFeedback.hidden = false;
        }
        publishStory.disabled = false;
      }
    });

    const sceneSection = element("section", undefined, "scene-section");
    sceneSection.append(element("h3", "Scenes"));
    const sceneList = element("ul", undefined, "story-list");
    for (const scene of story.scenes) {
      const item = element("li");
      const link = element("a", scene.title);
      link.href = `/?scene=${scene.id}`;
      item.append(link);
      if (scene.isEnding) item.append(element("span", "Ending", "badge"));
      const choices = scene.choicesFrom.length > 0
        ? scene.choicesFrom
          .map((choice) => `${choice.text} → ${choice.targetScene.title}`)
          .join("; ")
        : "No choices.";
      item.append(element("p", `Choices: ${choices}`));

      const remove = element("button", "Delete", "danger");
      remove.type = "button";
      const removeMessage = element("p", undefined, "action-error");
      removeMessage.setAttribute("role", "alert");
      removeMessage.hidden = true;
      remove.addEventListener("click", async () => {
        if (!window.confirm(`Delete the scene "${scene.title}"?`)) return;
        remove.disabled = true;
        showStatus("Deleting scene…", "loading");
        try {
          await requestJson(`/api/scenes/${scene.id}`, { method: "DELETE" });
          await loadStoryEditor(id, "Scene deleted.");
        } catch (error) {
          showStatus(error.message, "error");
          removeMessage.textContent = error.message;
          removeMessage.hidden = false;
          remove.disabled = false;
        }
      });
      item.append(remove, removeMessage);
      sceneList.append(item);
    }
    if (story.scenes.length === 0) sceneList.append(element("li", "No scenes yet."));
    sceneSection.append(sceneList);

    const sceneForm = element("form", undefined, "editor-form");
    sceneForm.append(element("h3", "Add a scene"));
    addField(sceneForm, "Title", "title");
    addField(sceneForm, "Scene text", "body", "", { type: "textarea", rows: 6 });
    addField(sceneForm, "This is an ending", "isEnding", false, { type: "checkbox" });
    addButton(sceneForm, "Add scene");
    sceneSection.append(sceneForm);
    app.append(sceneSection);

    sceneForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const title = sceneForm.elements.title.value.trim();
      if (!title) {
        showStatus("A non-empty title is required.", "error");
        sceneForm.elements.title.focus();
        return;
      }

      const submit = sceneForm.querySelector('button[type="submit"]');
      submit.disabled = true;
      showStatus("Adding scene…", "loading");
      try {
        await requestJson(`/api/stories/${id}/scenes`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            body: sceneForm.elements.body.value,
            isEnding: sceneForm.elements.isEnding.checked,
          }),
        });
        await loadStoryEditor(id, "Scene added.");
      } catch (error) {
        showStatus(error.message, "error");
      } finally {
        submit.disabled = false;
      }
    });

    showStatus(successMessage, "success");
  } catch (error) {
    showStatus(error.message, "error");
  }
}

async function loadSceneEditor(id, successMessage = "Scene loaded.") { // load and edit one scene
  showStatus("Loading scene…", "loading");
  app.replaceChildren();

  try {
    const scene = await requestJson(`/api/scenes/${id}`);
    const storyScenes = await requestJson(`/api/stories/${scene.storyId}/scenes`);
    const targetOptions = storyScenes.map((storyScene) => ({
      value: String(storyScene.id),
      label: storyScene.title,
    }));
    addPageTitle("Edit scene", `/?story=${scene.storyId}`, "Back to story");

    const form = element("form", undefined, "editor-form");
    addField(form, "Title", "title", scene.title);
    addField(form, "Scene text", "body", scene.body, { type: "textarea", rows: 8 });
    addField(form, "This is an ending", "isEnding", scene.isEnding, { type: "checkbox" });
    addButton(form, "Save scene");

    const remove = element("button", "Delete scene", "danger");
    remove.type = "button";
    const removeMessage = element("p", undefined, "action-error");
    removeMessage.setAttribute("role", "alert");
    removeMessage.hidden = true;
    form.append(remove, removeMessage);
    app.append(form);

    const choicesSection = element("section", undefined, "scene-section");
    choicesSection.append(element("h3", "Choices"));
    const choicesList = element("ul", undefined, "story-list");

    for (const choice of scene.choicesFrom) {
      const item = element("li");
      const choiceForm = element("form", undefined, "editor-form");
      addField(choiceForm, "Choice text", "text", choice.text);
      addField(
        choiceForm,
        "Leads to",
        "targetSceneId",
        String(choice.targetSceneId),
        { type: "select", values: targetOptions },
      );
      const saveChoice = addButton(choiceForm, "Save choice");

      const deleteChoice = element("button", "Delete", "danger");
      deleteChoice.type = "button";
      choiceForm.append(deleteChoice);
      item.append(choiceForm);
      choicesList.append(item);

      choiceForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const text = choiceForm.elements.text.value.trim();
        if (!text) {
          showStatus("Choice text cannot be empty.", "error");
          choiceForm.elements.text.focus();
          return;
        }

        saveChoice.disabled = true;
        showStatus("Saving choice…", "loading");
        try {
          await requestJson(`/api/choices/${choice.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              text,
              targetSceneId: Number(choiceForm.elements.targetSceneId.value),
            }),
          });
          await loadSceneEditor(id, "Choice saved.");
        } catch (error) {
          showStatus(error.message, "error");
          saveChoice.disabled = false;
        }
      });

      deleteChoice.addEventListener("click", async () => {
        if (!window.confirm(`Delete the choice "${choice.text}"?`)) return;
        deleteChoice.disabled = true;
        showStatus("Deleting choice…", "loading");
        try {
          await requestJson(`/api/choices/${choice.id}`, { method: "DELETE" });
          await loadSceneEditor(id, "Choice deleted.");
        } catch (error) {
          showStatus(error.message, "error");
          deleteChoice.disabled = false;
        }
      });
    }

    if (scene.choicesFrom.length === 0) {
      choicesList.append(
        element("li", scene.isEnding ? "This scene is an ending." : "No choices yet."),
      );
    }
    choicesSection.append(choicesList);

    const choiceForm = element("form", undefined, "editor-form");
    choiceForm.append(element("h3", "Add a choice"));
    addField(choiceForm, "Choice text", "text");
    addField(
      choiceForm,
      "Leads to",
      "targetSceneId",
      undefined,
      { type: "select", values: targetOptions },
    );
    const addChoice = addButton(choiceForm, "Add choice");
    choicesSection.append(choiceForm);
    app.append(choicesSection);

    choiceForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const text = choiceForm.elements.text.value.trim();
      const targetSceneId = choiceForm.elements.targetSceneId.value;
      if (!text) {
        showStatus("Choice text cannot be empty.", "error");
        choiceForm.elements.text.focus();
        return;
      }
      if (!targetSceneId) {
        showStatus("Select a target scene.", "error");
        choiceForm.elements.targetSceneId.focus();
        return;
      }

      addChoice.disabled = true;
      showStatus("Adding choice…", "loading");
      try {
        await requestJson(`/api/scenes/${id}/choices`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, targetSceneId: Number(targetSceneId) }),
        });
        await loadSceneEditor(id, "Choice added.");
      } catch (error) {
        showStatus(error.message, "error");
        addChoice.disabled = false;
      }
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const title = form.elements.title.value.trim();
      if (!title) {
        showStatus("A non-empty title is required.", "error");
        form.elements.title.focus();
        return;
      }

      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      showStatus("Saving scene…", "loading");
      try {
        await requestJson(`/api/scenes/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            body: form.elements.body.value,
            isEnding: form.elements.isEnding.checked,
          }),
        });
        await loadSceneEditor(id);
        showStatus("Scene saved.", "success");
      } catch (error) {
        showStatus(error.message, "error");
      } finally {
        submit.disabled = false;
      }
    });

    remove.addEventListener("click", async () => {
      if (!window.confirm(`Delete the scene "${scene.title}"?`)) return;
      remove.disabled = true;
      showStatus("Deleting scene…", "loading");
      try {
        await requestJson(`/api/scenes/${id}`, { method: "DELETE" });
        window.location.assign(`/?story=${scene.storyId}`);
      } catch (error) {
        showStatus(error.message, "error");
        removeMessage.textContent = error.message;
        removeMessage.hidden = false;
        remove.disabled = false;
      }
    });

    showStatus(successMessage, "success");
  } catch (error) {
    showStatus(error.message, "error");
  }
}

async function loadPlayer(id) {
  showStatus("Loading playthrough…", "loading");
  app.replaceChildren();

  try {
    const play = await requestJson(`/api/plays/${id}`);
    addPageTitle(play.story.title, "/", "All stories");

    const sceneSection = element("section", undefined, "scene-section");
    sceneSection.append(element("h3", play.currentScene.title));
    sceneSection.append(element("p", play.currentScene.body));

    if (play.currentScene.isEnding) {
      sceneSection.append(element("p", "The End.", "badge"));
      const replay = element("button", "Play again");
      replay.type = "button";
      sceneSection.append(replay);
      replay.addEventListener("click", async () => {
        replay.disabled = true;
        showStatus("Starting a new playthrough…", "loading");
        try {
          const newPlay = await requestJson("/api/plays", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ storyId: play.storyId }),
          });
          window.location.assign(`/?play=${newPlay.id}`);
        } catch (error) {
          showStatus(error.message, "error");
          replay.disabled = false;
        }
      });
    } else if (play.currentScene.choicesFrom.length > 0) {
      const choicesList = element("ul", undefined, "story-list");
      const choiceButtons = [];

      for (const choice of play.currentScene.choicesFrom) {
        const item = element("li");
        const button = element("button", choice.text);
        button.type = "button";
        choiceButtons.push(button);
        item.append(button);
        choicesList.append(item);

        button.addEventListener("click", async () => {
          for (const choiceButton of choiceButtons) {
            choiceButton.disabled = true;
          }
          showStatus("Moving to the next scene…", "loading");
          try {
            await requestJson(`/api/plays/${id}/choices`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ choiceId: choice.id }),
            });
            await loadPlayer(id);
          } catch (error) {
            showStatus(error.message, "error");
            for (const choiceButton of choiceButtons) {
              choiceButton.disabled = false;
            }
          }
        });
      }

      sceneSection.append(choicesList);
    } else {
      sceneSection.append(element("p", "No choices are available."));
    }

    app.append(sceneSection);
    showStatus("Playthrough loaded.", "success");
  } catch (error) {
    showStatus(error.message, "error");
  }
}

if (playId) {
  loadPlayer(playId);
} else if (sceneId) {
  loadSceneEditor(sceneId);
} else if (storyId) {
  loadStoryEditor(storyId);
} else {
  loadStoryList();
}
