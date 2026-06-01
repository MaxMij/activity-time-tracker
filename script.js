const addActivityForm = document.getElementById("add-activity-form");
const activityNameInput = document.getElementById("activity-name");
const activitiesList = document.getElementById("activities-list");
const statusMessage = document.getElementById("status-message");
const overallTimeElement = document.getElementById("overall-time");
const activityTemplate = document.getElementById("activity-template");
const toastRegion = document.getElementById("toast-region");

let activities = [];
let busy = false;
let loaded = false;
let loadError = "";

addActivityForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = activityNameInput.value.trim();
  if (!name) {
    return;
  }

  await runAction(async () => {
    await postJson("/api/activities", { name });
    addActivityForm.reset();
    activityNameInput.focus();
    showToast("Activity added");
  });
});

document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) {
    return;
  }

  const openPanel = activitiesList.querySelector(".activity__more[open]");
  if (!openPanel) {
    return;
  }

  if (event.target.closest(".activity__more") === openPanel) {
    return;
  }

  openPanel.removeAttribute("open");
});

function normalizeActivity(item) {
  const totalSeconds = Number(item.totalSeconds);
  const runningSinceMs = item.runningSince ? Date.parse(item.runningSince) : null;

  return {
    id: typeof item.id === "string" ? item.id : "",
    name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : "Unnamed",
    totalSeconds: Number.isFinite(totalSeconds) && totalSeconds >= 0 ? Math.floor(totalSeconds) : 0,
    runningSince: Number.isFinite(runningSinceMs) ? runningSinceMs : null
  };
}

async function requestJson(url, options = {}) {
  let response;

  try {
    response = await fetch(url, options);
  } catch {
    throw new Error("Could not reach the server. Is it running?");
  }

  let data = {};
  const text = await response.text();

  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = {};
    }
  }

  if (!response.ok) {
    const message = typeof data.error === "string"
      ? data.error
      : `Request failed (${response.status}).`;
    throw new Error(message);
  }

  return data;
}

function postJson(url, payload) {
  const options = { method: "POST" };

  if (payload !== undefined) {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(payload);
  }

  return requestJson(url, options);
}

function patchJson(url, payload) {
  return requestJson(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

function deleteJson(url) {
  return requestJson(url, { method: "DELETE" });
}

async function loadActivities() {
  try {
    const data = await requestJson("/api/activities");
    const list = Array.isArray(data.activities) ? data.activities : [];
    activities = list.map(normalizeActivity);
    loadError = "";
    loaded = true;
    render();
    return true;
  } catch (error) {
    activities = [];
    loadError = error.message;
    loaded = true;
    render();
    return false;
  }
}

async function runAction(actionFn) {
  if (busy) {
    return;
  }

  busy = true;
  render();

  try {
    await actionFn();
    await loadActivities();
  } catch (error) {
    showToast(error.message, true);
  } finally {
    busy = false;
    render();
  }
}

function runningActivityId(exceptId) {
  const running = activities.find(
    (activity) => activity.runningSince !== null && activity.id !== exceptId
  );
  return running ? running.id : null;
}

function displaySeconds(activity, now = Date.now()) {
  let seconds = activity.totalSeconds;

  if (activity.runningSince !== null) {
    const extra = Math.floor((now - activity.runningSince) / 1000);
    if (extra > 0) {
      seconds += extra;
    }
  }

  return seconds;
}

function formatDuration(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function showToast(message, isError = false) {
  const toast = document.createElement("p");
  toast.className = isError ? "toast toast--error" : "toast";
  toast.textContent = message;
  toastRegion.append(toast);

  window.setTimeout(() => {
    toast.remove();
  }, 3200);
}

function closePanels() {
  for (const panel of activitiesList.querySelectorAll(".activity__more[open]")) {
    panel.removeAttribute("open");
  }
}

function beginRename(nameButton, activity) {
  const currentName = activity.name;
  const input = document.createElement("input");
  input.type = "text";
  input.className = "rename-input";
  input.value = currentName;
  input.maxLength = 60;
  input.setAttribute("aria-label", "Activity name");

  nameButton.replaceWith(input);
  input.focus();
  input.select();

  const finish = async (save) => {
    const nextName = input.value.trim();

    if (!save || !nextName || nextName === currentName) {
      input.replaceWith(nameButton);
      nameButton.textContent = currentName;
      return;
    }

    await runAction(async () => {
      await patchJson(`/api/activities/${activity.id}`, { name: nextName });
      showToast("Renamed");
    });

    if (input.isConnected) {
      input.replaceWith(nameButton);
      nameButton.textContent = nextName;
    }
  };

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finish(false);
    }
  });

  input.addEventListener("blur", () => {
    finish(true);
  });
}

function render() {
  activitiesList.innerHTML = "";
  closePanels();

  if (!loaded) {
    statusMessage.hidden = false;
    statusMessage.className = "status-message";
    statusMessage.textContent = "Loading…";
    activitiesList.hidden = true;
    overallTimeElement.textContent = "00:00:00";
    return;
  }

  if (loadError) {
    statusMessage.hidden = false;
    statusMessage.className = "status-message status-message--error";
    statusMessage.textContent = loadError;
    activitiesList.hidden = true;
    overallTimeElement.textContent = "00:00:00";
    return;
  }

  if (activities.length === 0) {
    statusMessage.hidden = false;
    statusMessage.className = "status-message";
    statusMessage.textContent = "No activities yet. Add one above to get started.";
    activitiesList.hidden = true;
    overallTimeElement.textContent = "00:00:00";
    return;
  }

  statusMessage.hidden = true;
  activitiesList.hidden = false;

  const blockedBy = runningActivityId(null);

  for (const activity of activities) {
    const row = activityTemplate.content.firstElementChild.cloneNode(true);
    row.dataset.activityId = activity.id;

    const isRunning = activity.runningSince !== null;
    const isBlocked = !isRunning && blockedBy !== null && blockedBy !== activity.id;

    if (isRunning) {
      row.classList.add("activity--running");
    }
    if (isBlocked) {
      row.classList.add("activity--blocked");
    }

    const nameButton = row.querySelector(".activity__name");
    const durationEl = row.querySelector(".activity__duration");
    const startBtn = row.querySelector(".start-btn");
    const stopBtn = row.querySelector(".stop-btn");
    const manualInput = row.querySelector(".manual-minutes");
    const manualBtn = row.querySelector(".manual-add-btn");
    const resetBtn = row.querySelector(".reset-btn");
    const deleteBtn = row.querySelector(".delete-btn");
    const morePanel = row.querySelector(".activity__more");

    nameButton.textContent = activity.name;
    durationEl.textContent = formatDuration(displaySeconds(activity));

    startBtn.disabled = busy || isRunning || isBlocked;
    stopBtn.disabled = busy || !isRunning;
    manualInput.disabled = busy;
    manualBtn.disabled = busy;
    resetBtn.disabled = busy || isRunning;
    deleteBtn.disabled = busy;

    nameButton.addEventListener("click", () => {
      if (busy) {
        return;
      }
      beginRename(nameButton, activity);
    });

    startBtn.addEventListener("click", async () => {
      await runAction(async () => {
        await postJson(`/api/activities/${activity.id}/start`);
        showToast(`Started “${activity.name}”`);
      });
    });

    stopBtn.addEventListener("click", async () => {
      await runAction(async () => {
        await postJson(`/api/activities/${activity.id}/stop`);
        showToast(`Stopped “${activity.name}”`);
      });
    });

    manualBtn.addEventListener("click", async () => {
      const minutes = Number(manualInput.value);
      if (!Number.isFinite(minutes) || minutes <= 0) {
        showToast("Enter a valid number of minutes", true);
        return;
      }

      await runAction(async () => {
        await postJson(`/api/activities/${activity.id}/manual`, { minutes });
        manualInput.value = "15";
        morePanel.removeAttribute("open");
        showToast(`Added ${minutes} min`);
      });
    });

    resetBtn.addEventListener("click", async () => {
      if (!window.confirm(`Reset all tracked time for “${activity.name}”?`)) {
        return;
      }

      await runAction(async () => {
        await postJson(`/api/activities/${activity.id}/reset`);
        morePanel.removeAttribute("open");
        showToast("Time reset");
      });
    });

    deleteBtn.addEventListener("click", async () => {
      if (!window.confirm(`Delete “${activity.name}”? This cannot be undone.`)) {
        return;
      }

      await runAction(async () => {
        await deleteJson(`/api/activities/${activity.id}`);
        showToast("Activity deleted");
      });
    });

    activitiesList.append(row);
  }

  tick();
}

function tick() {
  if (!loaded || loadError || activities.length === 0) {
    return;
  }

  const now = Date.now();
  let overall = 0;
  const blockedBy = runningActivityId(null);

  for (const activity of activities) {
    const seconds = displaySeconds(activity, now);
    overall += seconds;

    const row = activitiesList.querySelector(`[data-activity-id="${activity.id}"]`);
    if (!row) {
      continue;
    }

    const isRunning = activity.runningSince !== null;
    const isBlocked = !isRunning && blockedBy !== null && blockedBy !== activity.id;

    row.classList.toggle("activity--running", isRunning);
    row.classList.toggle("activity--blocked", isBlocked);

    const durationEl = row.querySelector(".activity__duration");
    const startBtn = row.querySelector(".start-btn");
    const stopBtn = row.querySelector(".stop-btn");
    const resetBtn = row.querySelector(".reset-btn");

    durationEl.textContent = formatDuration(seconds);

    if (!busy) {
      startBtn.disabled = isRunning || isBlocked;
      stopBtn.disabled = !isRunning;
      resetBtn.disabled = isRunning;
    }
  }

  overallTimeElement.textContent = formatDuration(overall);
}

render();
loadActivities();
window.setInterval(tick, 1000);
