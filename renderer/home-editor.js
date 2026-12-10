// Home layout editor (zh-TW fork): the gear on each column of the expanded home picks what that column shows.
// notch.js keeps the saved layout and draws the home (syncHome); this file keeps the editor and its draft.
(() => {
  const { tr } = window.I18N;
  const $ = id => document.getElementById(id);
  const { defaults, labels, replace } = window.HomeLayout;
  const same = (a, b) => a.every((id, i) => id === b[i]);
  const slotNames = ["Left column", "Middle column", "Right column"];

  // notch: the notch element; getLayout / setLayout: the saved layout in notch.js;
  // blocked(): true while a panel or a permission prompt has the notch; sync(): redraw the home
  function create({ notch, getLayout, setLayout, blocked, sync }) {
    const fallback = $("homeGearFallback"), editor = $("homeLayoutEditor"), choiceList = $("homeLayoutChoices");
    const slotButtons = [...$("homeLayoutSlots").querySelectorAll("button")];
    let draft = null, slot = 0, saving = false, openingGear = null;

    const gears = slotNames.map((_, index) => {
      const gear = $("homeGearTemplate").content.firstElementChild.cloneNode(true);
      gear.dataset.homeSlot = index;
      gear.onclick = () => open(index, gear);
      fallback.append(gear);
      return gear;
    });
    for (const id of Object.keys(labels)) {
      const container = $(defaults.includes(id) ? "homeLayoutOriginal" : "homeLayoutTools");
      const button = Object.assign(document.createElement("button"), { type: "button", className: "home-choice" });
      button.dataset.layoutChoice = id;
      container.append(button);
    }
    const choices = [...choiceList.querySelectorAll("[data-layout-choice]")];

    function translate() {
      gears.forEach((gear, index) => {
        const title = tr("Configure {column}", { column: tr(slotNames[index]) });
        gear.title = title;
        gear.setAttribute("aria-label", title);
      });
      for (const button of choices) {
        const id = button.dataset.layoutChoice;
        button.textContent = id ? tr(labels[id]) : tr("Hide this column");
      }
      draw();
    }

    function draw() {
      if (!draft) return;
      slotButtons.forEach((button, i) => {
        const id = draft[i];
        button.querySelector("b").textContent = id ? tr(labels[id]) : tr("Hidden column");
        button.setAttribute("aria-pressed", i === slot);
        button.disabled = saving;
      });
      for (const button of choices) {
        button.setAttribute("aria-pressed", button.dataset.layoutChoice === draft[slot]);
        button.disabled = saving;
      }
      $("homeLayoutReset").disabled = saving || same(draft, defaults);
      $("homeLayoutSave").disabled = saving || same(draft, getLayout());
    }

    function open(index, gear) {
      if (blocked() || saving) return;
      openingGear = gear;
      slot = index;
      draft = [...getLayout()];
      $("homeLayoutError").textContent = "";
      editor.hidden = false;
      notch.classList.add("editing-home");
      choiceList.scrollTop = 0;
      draw();
      sync();
      slotButtons[index].focus();
    }

    function close(returnFocus = false) {
      if (!draft) return;
      const gear = openingGear;
      openingGear = draft = null;
      editor.hidden = true;
      notch.classList.remove("editing-home");
      if (!notch.classList.contains("open")) return;
      sync();
      if (returnFocus) (gear && !gear.hidden ? gear : gears.find(button => !button.hidden))?.focus();
    }

    // before an update restarts the app: keep a changed draft
    async function saveDraft() {
      if (!draft || same(draft, getLayout())) return;
      setLayout(await window.bridge.saveHomeLayout(draft));
      close();
    }

    slotButtons.forEach((button, index) => button.onclick = () => {
      slot = index;
      choiceList.scrollTop = 0;
      draw();
    });
    choiceList.onclick = event => {
      const choice = event.target.closest("[data-layout-choice]");
      if (!choice || !draft) return;
      draft = replace(draft, slot, choice.dataset.layoutChoice);
      draw();
    };
    $("homeLayoutCancel").onclick = () => close(true);
    $("homeLayoutReset").onclick = () => { draft = [...defaults]; draw(); };
    $("homeLayoutSave").onclick = async () => {
      saving = true;
      $("homeLayoutError").textContent = "";
      draw();
      try {
        setLayout(await window.bridge.saveHomeLayout(draft));
        close(true);
        sync();
      } catch (error) {
        if (draft) $("homeLayoutError").textContent = tr("Couldn't save: {error}", { error: error.message.replace(/^.*Error: /, "") });
      } finally {
        saving = false;
        draw();
      }
    };
    translate();

    return {
      gears, fallback, open, close, draw, translate, saveDraft,
      get editing() { return !!draft; },
      get openingGear() { return openingGear; },
    };
  }

  window.HomeEditor = { create, same };
})();
