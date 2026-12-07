const form = document.querySelector("#story-form");
const titleInput = document.querySelector("#story-title");
const summaryInput = document.querySelector("#story-summary");
const storiesList = document.querySelector("#stories-list");
const statusMessage = document.querySelector("#status");

function showStatus(message, state) { // update visible request feedback
  statusMessage.textContent = message;
  statusMessage.dataset.state = state;
}

async function requestJson(url, options) { // send an api request
  const response = await fetch(url, options); // call the server
  const result = await response.json();

  if (!response.ok) { // show http errors to the user
    throw new Error(result.error ?? `Request failed (${response.status}).`);
  }

  return result;
}

function renderStories(stories) { // display stories safely
  storiesList.replaceChildren();

  for (const story of stories) {
    const item = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = story.title;
    item.append(title);

    if (story.summary) {
      const summary = document.createElement("p");
      summary.textContent = story.summary;
      item.append(summary);
    }

    storiesList.append(item);
  }
}

async function loadStories(successMessage = "Stories loaded.") { // refresh the list
  showStatus("Loading stories…", "loading");

  try {
    const stories = await requestJson("/api/stories");
    renderStories(stories);
    showStatus(
      stories.length === 0 ? "No stories yet." : successMessage,
      "success",
    );
  } catch (error) {
    showStatus(error.message, "error");
  }
}

form.addEventListener("submit", async (event) => { // create a story from the form
  event.preventDefault();
  const title = titleInput.value.trim();

  if (!title) { // catch blank titles before sending
    showStatus("A non-empty title is required.", "error");
    titleInput.focus();
    return;
  }

  const submitButton = form.querySelector("button[type=submit]");
  submitButton.disabled = true; // prevent duplicate submissions
  showStatus("Creating story…", "loading");

  try {
    const story = await requestJson("/api/stories", { // save the story
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        summary: summaryInput.value.trim() || null,
      }),
    });
    form.reset();
    await loadStories(`Created "${story.title}".`); // show the new story
  } catch (error) {
    showStatus(error.message, "error");
  } finally {
    submitButton.disabled = false; // allow another submission
  }
});

loadStories(); // load stories when the page opens
